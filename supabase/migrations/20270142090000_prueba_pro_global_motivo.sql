-- ============================================================================
-- GADU CONTROL — FASE 168 · Prueba Pro: motivo obligatorio también en servidor
-- ============================================================================
-- F-14: `admin_guardar_prueba_pro_global` aceptaba motivo NULL/vacío o fuera
-- de rango: la obligatoriedad sólo estaba en el formulario. Ahora la RPC
-- devuelve motivo_invalido antes de tocar el flag o insertar auditoría.
--
-- Requisitos: 20270142030000 (flag global y RPC).
-- ============================================================================

begin;

create or replace function public.admin_guardar_prueba_pro_global(
    p_habilitada boolean,
    p_motivo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_antes    boolean := false;
    v_despues  boolean;
    v_motivo   text := nullif(btrim(coalesce(p_motivo, '')), '');
    v_actor_email text;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_habilitada is null then
        return jsonb_build_object('ok', false, 'motivo', 'parametro_invalido');
    end if;

    -- Fase 168: mismo contrato que las acciones manuales de un negocio.
    if v_motivo is null or char_length(v_motivo) < 3 or char_length(v_motivo) > 200 then
        return jsonb_build_object('ok', false, 'motivo', 'motivo_invalido');
    end if;

    v_despues := p_habilitada;

    select coalesce(c.prueba_pro_habilitada, false)
      into v_antes
      from public.configuracion_plataforma c
     where c.id;
    v_antes := coalesce(v_antes, false);

    if v_antes = v_despues then
        return jsonb_build_object(
            'ok', true,
            'habilitada', v_despues,
            'sin_cambios', true
        );
    end if;

    insert into public.configuracion_plataforma (
        id, prueba_pro_habilitada, actualizado_por, actualizado_en
    ) values (
        true, v_despues, auth.uid(), timezone('utc'::text, now())
    )
    on conflict (id) do update
       set prueba_pro_habilitada = excluded.prueba_pro_habilitada,
           actualizado_por = excluded.actualizado_por,
           actualizado_en = excluded.actualizado_en;

    select u.email
      into v_actor_email
      from auth.users u
     where u.id = auth.uid();

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        v_actor_email,
        'prueba_pro_global_cambiada',
        'configuracion_plataforma',
        'singleton',
        jsonb_build_object(
            'antes', v_antes,
            'despues', v_despues,
            'motivo', v_motivo
        )
    );

    return jsonb_build_object(
        'ok', true,
        'habilitada', v_despues,
        'sin_cambios', false
    );
end;
$fn$;

comment on function public.admin_guardar_prueba_pro_global(boolean, text) is
    'Fase 162 + 168: prende/apaga prueba Pro; exige SuperAdmin AAL2 y motivo de 3 a 200 caracteres.';

revoke all on function public.admin_guardar_prueba_pro_global(boolean, text)
    from public, anon;
grant execute on function public.admin_guardar_prueba_pro_global(boolean, text)
    to authenticated;

notify pgrst, 'reload schema';

commit;
