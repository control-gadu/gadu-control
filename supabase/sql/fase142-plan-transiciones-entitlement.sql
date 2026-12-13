-- ============================================================================
-- GADU Control — Fase 142 · Transiciones de plan y entitlement
-- ============================================================================
-- 1. `contratar_plan_pro` no permite bajar Premium → Pro.
-- 2. `admin_marcar_plan` pausa productos excedentes también al bajar
--    Premium → Pro (no solo al bajar a Freemium).
-- 3. `mi_entitlement_turnos(uuid)` (F133) y `_entitlement_turnos_de(uuid,uuid)`
--    (F134) usan el corte real (`fecha_vencimiento`) para planes pagos.
--    `fecha_visible_hasta` es el fin de los 30 días visibles;
--    `fecha_vencimiento` incluye los 10 días de gracia. Así Control y Turnos
--    consideran vigente el mismo período.
--
-- No depende de las firmas viejas de F117/F118: esas fases fueron
-- reemplazadas por F133/F134. No toca datos de clientes, ventas ni zonas
-- protegidas.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. Dependencias
-- ----------------------------------------------------------------------------
do $dep$
begin
    if to_regclass('public.planes') is null
       or to_regclass('public.suscripciones') is null
       or to_regclass('public.productos') is null then
        raise exception 'Faltan planes/suscripciones/productos (110-115)';
    end if;
    if to_regprocedure('public.contratar_plan_pro_base(uuid,integer,numeric,text,text,text)') is null then
        raise exception 'Falta contratar_plan_pro_base (Fase 115)';
    end if;
    if to_regprocedure('public.admin_marcar_plan_base(uuid,text)') is null then
        raise exception 'Falta admin_marcar_plan_base (Fase 115)';
    end if;
    if to_regprocedure('public.f4_negocio_del_usuario(uuid)') is null then
        raise exception 'Falta f4_negocio_del_usuario(uuid) (Fase 129)';
    end if;
    if to_regprocedure('public.mi_entitlement_turnos(uuid)') is null then
        raise exception 'Falta mi_entitlement_turnos(uuid) (Fase 133)';
    end if;
    if to_regprocedure('public._entitlement_turnos_de(uuid, uuid)') is null then
        raise exception 'Falta _entitlement_turnos_de(uuid, uuid) (Fase 134)';
    end if;
end
$dep$;

-- ----------------------------------------------------------------------------
-- 1. Contratar/renovar Pro: no bajar un Premium existente
-- ----------------------------------------------------------------------------
create or replace function public.contratar_plan_pro(
    p_negocio_id uuid,
    p_dias integer default 30,
    p_monto numeric default null,
    p_alias text default null,
    p_comprobante_url text default null,
    p_referencia text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan_actual text;
    v_res         jsonb;
begin
    -- Un pago Pro no puede degradar un Premium vigente. La UI ya lo impide;
    -- esta guarda protege llamadas directas desde SQL/API.
    select coalesce(p.codigo, 'freemium')
      into v_plan_actual
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = p_negocio_id
     limit 1;

    if coalesce(v_plan_actual, 'freemium') = 'premium' then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'no_downgrade',
            'detalle', 'Un negocio Premium no se convierte a Pro desde este cobro.'
        );
    end if;

    v_res := public.contratar_plan_pro_base(
        p_negocio_id, p_dias, p_monto, p_alias, p_comprobante_url, p_referencia
    );

    if coalesce((v_res->>'ok')::boolean, false) then
        update public.suscripciones s
           set pro_trial_hasta = null,
               pro_trial_terminado_en = coalesce(
                   s.pro_trial_terminado_en,
                   timezone('utc'::text, now())
               ),
               pro_trial_convertido_en = coalesce(
                   s.pro_trial_convertido_en,
                   timezone('utc'::text, now())
               )
         where s.negocio_id = p_negocio_id
           and (s.pro_trial_hasta is not null or s.pro_trial_usado);

        perform public.limpiar_excedentes_productos(p_negocio_id);

        -- Republicación automática: si la landing estuvo publicada alguna vez,
        -- vuelve a estar online al confirmarse el pago Pro.
        update public.negocios n
           set landing_publicada = true,
               actualizado_en = timezone('utc'::text, now())
         where n.id = p_negocio_id
           and coalesce(n.landing_publicada_previa, false);
    end if;

    return v_res;
end;
$fn$;

revoke all on function public.contratar_plan_pro(uuid, integer, numeric, text, text, text)
    from public, anon;
grant execute on function public.contratar_plan_pro(uuid, integer, numeric, text, text, text)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Cambio manual de plan: ajustar pausados al tope del plan DESTINO
-- ----------------------------------------------------------------------------
create or replace function public.admin_marcar_plan(
    p_negocio_id uuid,
    p_plan_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_res            jsonb;
    v_codigo         text := lower(btrim(coalesce(p_plan_codigo, '')));
    v_landing_antes  boolean := false;
    v_limite_destino integer;
begin
    select coalesce(n.landing_publicada, false)
      into v_landing_antes
      from public.negocios n
     where n.id = p_negocio_id;

    v_res := public.admin_marcar_plan_base(p_negocio_id, p_plan_codigo);

    if coalesce((v_res->>'ok')::boolean, false) then
        update public.suscripciones s
           set pro_trial_hasta = null,
               pro_trial_terminado_en = coalesce(
                   s.pro_trial_terminado_en,
                   timezone('utc'::text, now())
               )
         where s.negocio_id = p_negocio_id
           and s.pro_trial_hasta is not null;

        -- Si la landing estaba online antes del cambio, queda recordada para
        -- poder republicarla automáticamente cuando vuelva a un plan pago.
        if v_landing_antes then
            update public.negocios n
               set landing_publicada_previa = true
             where n.id = p_negocio_id;
        end if;

        if v_codigo in ('pro', 'premium', 'founder') then
            -- Reactiva hasta el tope nuevo. Para Premium→Pro esto no alcanza:
            -- puede haber más de 100 activos; después se pausan los excedentes.
            perform public.limpiar_excedentes_productos(p_negocio_id);

            if v_codigo <> 'founder' then
                select greatest(0, coalesce(p.limite_productos, 30))
                  into v_limite_destino
                  from public.planes p
                 where p.codigo = v_codigo
                 limit 1;

                if v_limite_destino is not null then
                    perform public.marcar_excedentes_productos(
                        p_negocio_id, v_limite_destino
                    );
                end if;
            end if;

            update public.negocios n
               set landing_publicada = true,
                   actualizado_en = timezone('utc'::text, now())
             where n.id = p_negocio_id
               and coalesce(n.landing_publicada_previa, false);
        elsif v_codigo = 'freemium' then
            perform public.marcar_excedentes_productos(p_negocio_id, 30);
        end if;
    end if;

    return v_res;
end;
$fn$;

revoke all on function public.admin_marcar_plan_base(uuid, text)
    from public, anon, authenticated;
revoke all on function public.admin_marcar_plan(uuid, text)
    from public, anon;
grant execute on function public.admin_marcar_plan(uuid, text)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Entitlement Turnos: vigencia por corte real
-- ----------------------------------------------------------------------------
-- Reemplaza la firma vigente de F133 (p_negocio_id) y la de F134
-- (p_uid, p_negocio_id), no las firmas viejas de F117/F118.
CREATE OR REPLACE FUNCTION public.mi_entitlement_turnos(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid              uuid := auth.uid();
    v_negocio          uuid;
    v_ahora            timestamptz := timezone('utc'::text, now());
    v_plan_codigo      text;
    v_es_lifetime      boolean := false;
    v_pro_trial_hasta  timestamptz;
    v_pro_trial_usado  boolean := false;
    v_fecha_visible    timestamptz;
    v_fecha_vencimiento timestamptz;
    v_plan             text;
    v_pro              boolean := false;
    v_trial            boolean := false;
    v_source           text;
    v_valid_until      timestamptz;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select p.codigo,
           coalesce(s.es_lifetime, false),
           s.pro_trial_hasta,
           coalesce(s.pro_trial_usado, false),
           s.fecha_visible_hasta,
           s.fecha_vencimiento
      into v_plan_codigo,
           v_es_lifetime,
           v_pro_trial_hasta,
           v_pro_trial_usado,
           v_fecha_visible,
           v_fecha_vencimiento
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    if not found then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'sin_negocio',
            'error', 'El negocio no tiene una suscripción asociada.'
        );
    end if;

    if v_es_lifetime then
        v_plan := 'founder';
        v_pro := true;
        v_trial := false;
        v_source := 'founder';
        v_valid_until := null;
    elsif v_plan_codigo in ('pro', 'premium') then
        -- Un plan pago manda sobre cualquier resto de prueba.
        v_source := 'paid';
        -- Fase 142: el beneficio dura hasta el corte real de 40 días,
        -- no hasta el fin visible de 30. Control sigue activo en la gracia.
        v_valid_until := coalesce(v_fecha_vencimiento, v_fecha_visible);
        if v_valid_until is not null and v_valid_until > v_ahora then
            v_plan := v_plan_codigo;
            v_pro := true;
            v_trial := false;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    elsif v_pro_trial_hasta is not null then
        -- La prueba conserva plan_id Freemium; se reconoce por su fecha.
        v_source := 'trial';
        v_valid_until := v_pro_trial_hasta;
        if v_pro_trial_usado and v_pro_trial_hasta > v_ahora then
            v_plan := 'pro';
            v_pro := true;
            v_trial := true;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    else
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    end if;

    return jsonb_build_object(
        'ok', true,
        'version', 1,
        'subject', v_uid,
        'negocio_id', v_negocio,
        'plan', v_plan,
        'pro', v_pro,
        'trial', v_trial,
        'source', v_source,
        'valid_until', v_valid_until,
        'trial_hasta', case
            when v_source = 'trial' then v_valid_until
            else null
        end,
        'features', jsonb_build_object('turnos_pro', v_pro),
        'issued_at', v_ahora
    );
end;
$function$;


-- Contrato por uid y negocio explícito (F134).
create or replace function public._entitlement_turnos_de(p_uid uuid, p_negocio_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio           uuid;
    v_ahora             timestamptz := timezone('utc'::text, now());
    v_plan_codigo       text;
    v_es_lifetime       boolean := false;
    v_pro_trial_hasta   timestamptz;
    v_pro_trial_usado   boolean := false;
    v_fecha_visible     timestamptz;
    v_fecha_vencimiento timestamptz;
    v_plan              text;
    v_pro               boolean := false;
    v_trial             boolean := false;
    v_source            text;
    v_valid_until       timestamptz;
begin
    if p_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is not null then
        if not exists (
            select 1 from public.negocios n
             where n.id = p_negocio_id and n.dueno_id = p_uid
        ) and not exists (
            select 1 from public.miembros_negocio m
             where m.negocio_id = p_negocio_id
               and m.usuario_id = p_uid
               and m.activo
        ) then
            raise exception 'negocio_no_autorizado'
                using errcode = '42501',
                      detail = 'El negocio no pertenece a la cuenta o la membresía está inactiva.';
        end if;
        v_negocio := p_negocio_id;
    else
        select s.id
          into v_negocio
          from (
                select n.id, n.creado_en
                  from public.negocios n
                 where n.dueno_id = p_uid
                union all
                select n.id, m.creado_en
                  from public.miembros_negocio m
                  join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = p_uid
                   and m.activo
          ) s
         order by s.creado_en, s.id
         limit 1;
    end if;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select p.codigo,
           coalesce(su.es_lifetime, false),
           su.pro_trial_hasta,
           coalesce(su.pro_trial_usado, false),
           su.fecha_visible_hasta,
           su.fecha_vencimiento
      into v_plan_codigo,
           v_es_lifetime,
           v_pro_trial_hasta,
           v_pro_trial_usado,
           v_fecha_visible,
           v_fecha_vencimiento
      from public.suscripciones su
      join public.planes p on p.id = su.plan_id
     where su.negocio_id = v_negocio
     limit 1;

    if not found then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'sin_negocio',
            'error', 'El negocio no tiene una suscripciÃ³n asociada.'
        );
    end if;

    if v_es_lifetime then
        v_plan := 'founder';
        v_pro := true;
        v_trial := false;
        v_source := 'founder';
        v_valid_until := null;
    elsif v_plan_codigo in ('pro', 'premium') then
        -- Un plan pago manda sobre cualquier resto de prueba.
        v_source := 'paid';
        -- Fase 142: el beneficio dura hasta el corte real de 40 días,
        -- no hasta el fin visible de 30. Control sigue activo en la gracia.
        v_valid_until := coalesce(v_fecha_vencimiento, v_fecha_visible);
        if v_valid_until is not null and v_valid_until > v_ahora then
            v_plan := v_plan_codigo;
            v_pro := true;
            v_trial := false;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    elsif v_pro_trial_hasta is not null then
        -- La prueba conserva plan_id Freemium; se reconoce por su fecha.
        v_source := 'trial';
        v_valid_until := v_pro_trial_hasta;
        if v_pro_trial_usado and v_pro_trial_hasta > v_ahora then
            v_plan := 'pro';
            v_pro := true;
            v_trial := true;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    else
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    end if;

    return jsonb_build_object(
        'ok', true,
        'version', 1,
        'subject', p_uid,
        'negocio_id', v_negocio,
        'plan', v_plan,
        'pro', v_pro,
        'trial', v_trial,
        'source', v_source,
        'valid_until', v_valid_until,
        'trial_hasta', case
            when v_source = 'trial' then v_valid_until
            else null
        end,
        'features', jsonb_build_object('turnos_pro', v_pro),
        'issued_at', v_ahora
    );
end;
$fn$;

comment on function public.mi_entitlement_turnos(uuid) is
    'FASE 142: entitlement por negocio; para planes pagos usa fecha_vencimiento (corte real).';

revoke all on function public.mi_entitlement_turnos(uuid) from public, anon;
grant execute on function public.mi_entitlement_turnos(uuid) to authenticated, service_role;

comment on function public._entitlement_turnos_de(uuid, uuid) is
    'FASE 142: entitlement por uid; para planes pagos usa fecha_vencimiento (corte real).';

revoke all on function public._entitlement_turnos_de(uuid, uuid)
    from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';
