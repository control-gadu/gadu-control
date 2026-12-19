-- ============================================================================
-- GADU CONTROL — FASE 162 · PRUEBA PRO: FLAG GLOBAL
-- ============================================================================
-- La prueba Pro de 15 días queda APAGADA por defecto. Solo se puede iniciar
-- cuando public.configuracion_plataforma.prueba_pro_habilitada = true.
--
--   * La inicia el admin del negocio desde /suscripcion (origen 'manual').
--   * El origen interno 'superadmin' puede iniciar aunque el flag esté
--     apagado (lo usará el control manual de SuperAdmin en un tramo posterior).
--   * No corta ni modifica pruebas ya activas: es_prueba_pro_activa() no
--     cambia y pro_cerrar_prueba_pro conserva su lógica.
--   * No toca plan_id, cupos, precios pactados, pagos, landing ni productos.
--
-- Requisitos: 110–115 + 131 (prueba Pro vigente) + 118A (es_superadmin_aal2).
-- Espejo: supabase/sql/fase162-prueba-pro-flag-global.sql
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Flag global en la configuración singleton de plataforma
-- ----------------------------------------------------------------------------
alter table public.configuracion_plataforma
    add column if not exists prueba_pro_habilitada boolean not null default false;

comment on column public.configuracion_plataforma.prueba_pro_habilitada is
    'Fase 162: si es true, el admin de un negocio Freemium puede iniciar la prueba Pro de 15 días. false = apagada por defecto.';

-- ----------------------------------------------------------------------------
-- 2. Lectura del flag para authenticated
-- ----------------------------------------------------------------------------
create or replace function public.prueba_pro_global_estado()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select jsonb_build_object(
        'ok', true,
        'habilitada', coalesce((
            select c.prueba_pro_habilitada
              from public.configuracion_plataforma c
             where c.id
        ), false)
    );
$fn$;

comment on function public.prueba_pro_global_estado() is
    'Fase 162: estado global de la prueba Pro de 15 días. Solo lectura, sin PII.';

revoke all on function public.prueba_pro_global_estado() from public, anon;
grant execute on function public.prueba_pro_global_estado() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Guardado del flag (solo SuperAdmin con AAL2) + auditoría
-- ----------------------------------------------------------------------------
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
    'Fase 162: prende o apaga la prueba Pro de 15 días. Exige SuperAdmin AAL2 y audita prueba_pro_global_cambiada.';

revoke all on function public.admin_guardar_prueba_pro_global(boolean, text)
    from public, anon;
grant execute on function public.admin_guardar_prueba_pro_global(boolean, text)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Init interno: gate del flag (misma lógica vigente de la Fase 115)
-- ----------------------------------------------------------------------------
create or replace function public.iniciar_prueba_pro_interno(
    p_negocio_id uuid,
    p_origen text default 'manual'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc      public.suscripciones%rowtype;
    v_plan      text;
    v_hasta     timestamptz;
    v_habilitada boolean := false;
begin
    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    -- Fase 162: con el flag apagado solo pasa el origen interno SuperAdmin.
    -- El chequeo va antes de tocar la suscripción: el gate no tiene efectos.
    if btrim(coalesce(p_origen, '')) <> 'superadmin' then
        select coalesce(c.prueba_pro_habilitada, false)
          into v_habilitada
          from public.configuracion_plataforma c
         where c.id;
        if coalesce(v_habilitada, false) is not true then
            return jsonb_build_object('ok', false, 'motivo', 'prueba_deshabilitada');
        end if;
    end if;

    perform public.f4_asegurar_suscripcion(p_negocio_id);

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

    if coalesce(v_susc.pro_trial_usado, false) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_usado');
    end if;

    select coalesce(pl.codigo, 'freemium') into v_plan
      from public.planes pl
     where pl.id = v_susc.plan_id;

    if coalesce(v_plan, 'freemium') <> 'freemium' then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    if exists (select 1 from public.pro_cupos c where c.negocio_id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    if to_regclass('public.suscripcion_pagos') is not null
       and exists (
           select 1
             from public.suscripcion_pagos p
            where p.negocio_id = p_negocio_id
              and p.tipo in ('alta', 'renovacion')
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    v_hasta := timezone('utc'::text, now()) + interval '15 days';

    update public.suscripciones s
       set pro_trial_iniciado_en = timezone('utc'::text, now()),
           pro_trial_hasta = v_hasta,
           pro_trial_usado = true,
           pro_trial_origen = coalesce(nullif(btrim(coalesce(p_origen, '')), ''), 'manual'),
           pro_trial_terminado_en = null,
           pro_trial_convertido_en = null
     where s.id = v_susc.id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select email from auth.users where id = auth.uid()),
        'pro_trial_iniciado',
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'origen', coalesce(p_origen, 'manual'),
            'desde', timezone('utc'::text, now()),
            'hasta', v_hasta
        )
    );

    return jsonb_build_object(
        'ok', true,
        'pro_trial_hasta', v_hasta,
        'dias', 15
    );
end;
$fn$;

revoke all on function public.iniciar_prueba_pro_interno(uuid, text)
    from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';
