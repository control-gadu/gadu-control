-- ============================================================================
-- F-02 · ENFORCEMENT DE SESIÓN DE SOPORTE DE 15 MINUTOS
-- ============================================================================
-- La fila de impersonación se vincula al `session_id` del JWT target cuando
-- el navegador canjea el magic link. Middleware y RPC pueden entonces
-- distinguir la sesión asistida de las sesiones normales del dueño.
--
-- `validar_sesion_soporte()`:
--   * no hace nada para sesiones normales;
--   * permite una sesión asistida sólo si su fila está activa y no venció;
--   * si venció, la marca `expirada`, registra `impersonacion_fin` con
--     `finalizada_por = 'auto_expiracion'` y devuelve ok=false;
--   * si estaba finalizada/expirada, devuelve ok=false sin duplicar auditoría.
--
-- No toca gastos, caja, balance, syncEngine, productos ni catálogo.
-- ============================================================================

begin;

alter table public.impersonaciones
    add column if not exists session_id uuid;

create index if not exists idx_impersonaciones_session_id
    on public.impersonaciones(session_id)
    where session_id is not null;

-- Las filas activas anteriores a este enforcement no tienen session_id y no
-- podrían ser reconocidas por el middleware. Se cierran de forma segura.
do $legacy$
declare
    v_fila public.impersonaciones%rowtype;
begin
    for v_fila in
        select *
          from public.impersonaciones
         where estado = 'activa'
           and session_id is null
    loop
        update public.impersonaciones
           set estado = 'expirada',
               finalizada_en = timezone('utc'::text, now())
         where id = v_fila.id
           and estado = 'activa';

        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id,
            entidad_email, detalle
        ) values (
            v_fila.actor_user_id,
            v_fila.actor_email,
            'impersonacion_fin',
            'usuarios',
            v_fila.id::text,
            v_fila.target_email,
            jsonb_build_object(
                'impersonacion_id', v_fila.id,
                'finalizada_por', 'migracion_sesion'
            )
        );
    end loop;
end;
$legacy$;

create or replace function public.validar_sesion_soporte()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid           uuid := auth.uid();
    v_session_id    text := coalesce(auth.jwt() ->> 'session_id', '');
    v_ahora         timestamptz := timezone('utc'::text, now());
    v_fila          public.impersonaciones%rowtype;
begin
    if v_uid is null or btrim(v_session_id) = '' then
        return jsonb_build_object('ok', true, 'soporte', false);
    end if;

    select *
      into v_fila
      from public.impersonaciones i
     where i.target_user_id = v_uid
       and i.session_id::text = v_session_id
     order by i.creado_en desc
     limit 1
     for update;

    if not found then
        return jsonb_build_object('ok', true, 'soporte', false);
    end if;

    if v_fila.estado = 'activa'
       and v_fila.expira_en is not null
       and v_fila.expira_en > v_ahora then
        return jsonb_build_object(
            'ok', true,
            'soporte', true,
            'expira_en', v_fila.expira_en
        );
    end if;

    if v_fila.estado = 'activa' then
        update public.impersonaciones
           set estado = 'expirada',
               finalizada_en = v_ahora
         where id = v_fila.id
           and estado = 'activa';

        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id,
            entidad_email, detalle
        ) values (
            v_fila.actor_user_id,
            v_fila.actor_email,
            'impersonacion_fin',
            'usuarios',
            v_fila.id::text,
            v_fila.target_email,
            jsonb_build_object(
                'impersonacion_id', v_fila.id,
                'finalizada_por', 'auto_expiracion'
            )
        );

        return jsonb_build_object(
            'ok', false,
            'soporte', true,
            'motivo', 'expirada'
        );
    end if;

    return jsonb_build_object(
        'ok', false,
        'soporte', true,
        'motivo', v_fila.estado
    );
end;
$fn$;

revoke all on function public.validar_sesion_soporte() from public;
revoke execute on function public.validar_sesion_soporte() from anon, authenticated;
grant execute on function public.validar_sesion_soporte() to authenticated;

notify pgrst, 'reload schema';

commit;
