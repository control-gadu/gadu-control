-- ============================================================================
-- GADU CONTROL — FASE 163 · PRUEBA PRO: ADMIN MANUAL Y BLOQUEO FOUNDER
-- ============================================================================
-- Tramo 4:
--   * SuperAdmin AAL2 puede iniciar/terminar la prueba Pro de 15 días de un
--     negocio puntual, con motivo y auditoría.
--   * La regla de una sola prueba por negocio se mantiene estricta: el admin
--     delega en iniciar_prueba_pro_interno, que rechaza ya_usado / ya_tiene_plan.
--   * Founder vigente (es_lifetime, lifetime o temporal) bloquea la prueba.
--     Al OTORGAR Founder se consume la prueba: se limpia pro_trial_hasta y se
--     marca pro_trial_usado=true, para que no haya superposición ni reanudación
--     al vencer o revocar el beneficio.
--
-- Requisitos: 113 (contador), 115/131 (prueba Pro), 118A (AAL2), 143/144,
--             162 (flag global). Espejo: supabase/sql/fase163-prueba-pro-admin-founder.sql
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Admin: iniciar la prueba de 15 días para un negocio puntual
--    (respetando el bloqueo de Founder y la regla de una sola vez)
-- ----------------------------------------------------------------------------
create or replace function public.admin_iniciar_prueba_pro(
    p_negocio_id uuid,
    p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_motivo      text := nullif(btrim(coalesce(p_motivo, '')), '');
    v_res         jsonb;
    v_hasta       timestamptz;
    v_actor_email text;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_negocio_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_motivo is null or char_length(v_motivo) < 3 or char_length(v_motivo) > 200 then
        return jsonb_build_object('ok', false, 'motivo', 'motivo_invalido');
    end if;

    -- Founder vigente (lifetime o temporal): no consume ni superpone la prueba.
    if exists (
        select 1
          from public.suscripciones s
         where s.negocio_id = p_negocio_id
           and coalesce(s.es_lifetime, false)
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'es_founder');
    end if;

    -- El origen 'superadmin' atraviesa el flag global apagado (Fase 162).
    v_res := public.iniciar_prueba_pro_interno(p_negocio_id, 'superadmin');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        return v_res;
    end if;

    v_hasta := (v_res->>'pro_trial_hasta')::timestamptz;
    select u.email
      into v_actor_email
      from auth.users u
     where u.id = auth.uid();

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        v_actor_email,
        'pro_trial_iniciado_admin',
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'origen', 'superadmin',
            'motivo', v_motivo,
            'desde', timezone('utc'::text, now()),
            'hasta', v_hasta
        )
    );

    return v_res;
end;
$fn$;

comment on function public.admin_iniciar_prueba_pro(uuid, text) is
    'Fase 163: SuperAdmin AAL2 inicia la prueba Pro de 15 días de un negocio puntual (una sola vez, bloqueada para Founder).';

revoke all on function public.admin_iniciar_prueba_pro(uuid, text)
    from public, anon;
grant execute on function public.admin_iniciar_prueba_pro(uuid, text)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Admin: terminar antes de tiempo la prueba de un negocio puntual
-- ----------------------------------------------------------------------------
create or replace function public.admin_terminar_prueba_pro(
    p_negocio_id uuid,
    p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_motivo      text := nullif(btrim(coalesce(p_motivo, '')), '');
    v_susc        public.suscripciones%rowtype;
    v_ahora       timestamptz := timezone('utc'::text, now());
    v_actor_email text;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_motivo is null or char_length(v_motivo) < 3 or char_length(v_motivo) > 200 then
        return jsonb_build_object('ok', false, 'motivo', 'motivo_invalido');
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'sin_suscripcion');
    end if;

    if coalesce(v_susc.es_lifetime, false) then
        return jsonb_build_object('ok', false, 'motivo', 'es_founder');
    end if;

    if not public.es_prueba_pro_activa(p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'sin_prueba');
    end if;

    update public.suscripciones s
       set pro_trial_hasta = v_ahora
     where s.id = v_susc.id
       and s.pro_trial_hasta > v_ahora;

    -- pro_cerrar_prueba_pro es idempotente: cierra la prueba vencida (aquí la
    -- acabamos de vencer a propósito), despublica landing y pausa excedentes.
    perform public.pro_cerrar_prueba_pro(p_negocio_id);

    select u.email
      into v_actor_email
      from auth.users u
     where u.id = auth.uid();

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        v_actor_email,
        'pro_trial_terminado_admin',
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'origen', 'superadmin',
            'motivo', v_motivo,
            'terminado_en', v_ahora
        )
    );

    return jsonb_build_object(
        'ok', true,
        'pro_trial_hasta', v_ahora
    );
end;
$fn$;

comment on function public.admin_terminar_prueba_pro(uuid, text) is
    'Fase 163: SuperAdmin AAL2 termina antes de tiempo la prueba Pro; conserva pro_trial_usado=true y audita motivo.';

revoke all on function public.admin_terminar_prueba_pro(uuid, text)
    from public, anon;
grant execute on function public.admin_terminar_prueba_pro(uuid, text)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Founder vigente consume la prueba (no superposición ni reanudación)
-- ----------------------------------------------------------------------------
-- Backfill: Founder existentes que todavía no estaban marcados. No toca plan_id,
-- cupo, precio ni pagos; sólo impide que después de vencer/revocar el Founder
-- quede habilitada una prueba Pro de 15 días.
update public.suscripciones s
   set pro_trial_hasta = null,
       pro_trial_usado = true,
       pro_trial_terminado_en = case
           when s.pro_trial_hasta is not null
             then coalesce(s.pro_trial_terminado_en, timezone('utc'::text, now()))
           else s.pro_trial_terminado_en
       end,
       actualizado_en = timezone('utc'::text, now())
 where coalesce(s.es_lifetime, false)
   and (
       s.pro_trial_hasta is not null
       or coalesce(s.pro_trial_usado, false) is not true
   );

-- admin_marcar_lifetime (definición vigente: 20270141510000, con hardening Fase 163)
create or replace function public.admin_marcar_lifetime(
    p_negocio_id  uuid,
    p_es_lifetime boolean,
    p_motivo      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc         public.suscripciones%rowtype;
    v_antes        boolean;
    v_es_lifetime  boolean := coalesce(p_es_lifetime, false);
    v_motivo       text;
    v_otorgado_en  timestamptz;
    v_otorgado_por uuid;
    v_actor_email  text;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id)
    then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
    v_antes := coalesce(v_susc.es_lifetime, false);

    -- Trazabilidad anterior (para el detalle de auditoría al revocar).
    v_otorgado_en  := v_susc.lifetime_otorgado_en;
    v_otorgado_por := v_susc.lifetime_otorgado_por;

    -- Idempotente: mismo estado pedido -> no toca nada y no duplica auditoría.
    if v_antes = v_es_lifetime then
        return jsonb_build_object(
            'ok', true,
            'negocio_id', p_negocio_id,
            'es_lifetime', v_antes,
            'sin_cambios', true,
            'otorgado_en', v_susc.lifetime_otorgado_en,
            'motivo', v_susc.lifetime_motivo
        );
    end if;

    v_motivo := nullif(btrim(coalesce(p_motivo, '')), '');

    if v_es_lifetime then
        update public.suscripciones s
           set es_lifetime = true,
               lifetime_otorgado_en = timezone('utc'::text, now()),
               lifetime_otorgado_por = auth.uid(),
               lifetime_motivo = v_motivo,
               pro_trial_hasta = null,
               pro_trial_usado = true,
               pro_trial_terminado_en = case
                   when s.pro_trial_hasta is not null
                     then coalesce(s.pro_trial_terminado_en, timezone('utc'::text, now()))
                   else s.pro_trial_terminado_en
               end,
               actualizado_en = timezone('utc'::text, now())
         where s.id = v_susc.id
         returning * into v_susc;
    else
        -- Revocar: la historia queda en audit_log, la fila no arrastra datos.
        -- pro_trial_usado sigue en true: el ex-Founder no puede consumir la prueba.
        update public.suscripciones s
           set es_lifetime = false,
               lifetime_otorgado_en = null,
               lifetime_otorgado_por = null,
               lifetime_motivo = null,
               actualizado_en = timezone('utc'::text, now())
         where s.id = v_susc.id
         returning * into v_susc;
    end if;

    -- Auditoría: quién otorgó/revocó, cuándo y por qué (misma transacción).
    select u.email into v_actor_email
      from auth.users u
     where u.id = auth.uid();

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        v_actor_email,
        case when v_es_lifetime then 'founder_activado' else 'founder_revocado' end,
        'suscripcion',
        p_negocio_id::text,
        case when v_es_lifetime then
            jsonb_build_object(
                'motivo', v_motivo,
                'plan_id', v_susc.plan_id,
                'estado', v_susc.estado,
                'fecha_vencimiento', v_susc.fecha_vencimiento,
                'otorgado_en', v_susc.lifetime_otorgado_en,
                'prueba_pro_consumida', true
            )
        else
            jsonb_build_object(
                'motivo', v_motivo,
                'otorgado_en_anterior', v_otorgado_en,
                'otorgado_por_anterior', v_otorgado_por
            )
        end
    );

    return jsonb_build_object(
        'ok', true,
        'negocio_id', p_negocio_id,
        'es_lifetime', v_susc.es_lifetime,
        'sin_cambios', false,
        'otorgado_en', v_susc.lifetime_otorgado_en,
        'motivo', v_susc.lifetime_motivo
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

revoke all on function public.admin_marcar_lifetime(uuid, boolean, text) from public;
revoke all on function public.admin_marcar_lifetime(uuid, boolean, text) from anon;
grant execute on function public.admin_marcar_lifetime(uuid, boolean, text) to authenticated;

-- f4_aplicar_founder_invitacion (definición vigente: 20270141790000, con hardening Fase 163)
create or replace function public.f4_aplicar_founder_invitacion(
    p_invitacion_id uuid,
    p_negocio_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_inv     public.founder_invitaciones%rowtype;
    v_susc    public.suscripciones%rowtype;
    v_hasta   timestamptz;
    v_tipo    text;
begin
    if p_invitacion_id is null or p_negocio_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
    end if;

    select * into v_inv
      from public.founder_invitaciones i
     where i.id = p_invitacion_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;
    if v_inv.estado not in ('pendiente', 'pendiente_negocio') then
        return jsonb_build_object('ok', false, 'motivo', 'ya_usada');
    end if;

    -- Solo la dueña puede recibir el Founder; no un miembro del equipo.
    if not exists (
        select 1
          from public.negocios n
         where n.id = p_negocio_id
           and n.dueno_id = auth.uid()
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'negocio_no_autorizado');
    end if;

    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
    if v_susc.id is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_suscripcion');
    end if;
    if public.f4_founder_vigente(p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_founder');
    end if;

    if v_inv.nivel = 'lifetime' then
        v_tipo := 'lifetime';
        v_hasta := null;
    else
        v_tipo := 'temporal';
        v_hasta := timezone('utc'::text, now())
                   + case v_inv.nivel
                         when '6m' then interval '6 months'
                         when '1y' then interval '1 year'
                         else interval '6 months'
                     end;
    end if;

    update public.suscripciones s
       set es_lifetime = true,
           founder_tipo = v_tipo,
           founder_hasta = v_hasta,
           founder_invitacion_id = p_invitacion_id,
           lifetime_otorgado_en = timezone('utc'::text, now()),
           lifetime_otorgado_por = auth.uid(),
           lifetime_motivo = 'founder_invitacion',
           pro_trial_hasta = null,
           pro_trial_usado = true,
           pro_trial_terminado_en = case
               when v_susc.pro_trial_hasta is not null
                 then coalesce(v_susc.pro_trial_terminado_en, timezone('utc'::text, now()))
               else v_susc.pro_trial_terminado_en
           end,
           actualizado_en = timezone('utc'::text, now())
     where s.negocio_id = p_negocio_id;

    update public.founder_invitaciones i
       set estado = 'aceptada',
           negocio_id = p_negocio_id,
           aceptada_por = coalesce(i.aceptada_por, auth.uid()),
           aceptada_en = coalesce(i.aceptada_en, timezone('utc'::text, now()))
     where i.id = p_invitacion_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        case when v_tipo = 'lifetime'
             then 'founder_lifetime_otorgado'
             else 'founder_temporal_otorgado'
        end,
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'invitacion_id', p_invitacion_id,
            'nivel', v_inv.nivel,
            'founder_tipo', v_tipo,
            'founder_hasta', v_hasta,
            'prueba_pro_consumida', true
        )
    );

    return jsonb_build_object(
        'ok', true,
        'negocio_id', p_negocio_id,
        'nivel', v_inv.nivel,
        'founder_tipo', v_tipo,
        'founder_hasta', v_hasta
    );
end;
$fn$;

revoke all on function public.f4_aplicar_founder_invitacion(uuid, uuid)
    from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';
