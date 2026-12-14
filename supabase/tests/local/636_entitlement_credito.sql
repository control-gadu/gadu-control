-- ============================================================================
-- 636_entitlement_credito.sql — FASE 151
-- ============================================================================
-- SOLO `.pgtest`. Verifica el contrato email -> Turnos con crédito Pro:
--   * crédito activo;
--   * crédito futuro;
--   * crédito vencido;
--   * Founder, Premium y Pro pago;
--   * trial activo sin que el crédito lo pise;
--   * selección multi-negocio con control_negocio_id.
--
-- BEGIN/ROLLBACK; no deja datos.
-- ============================================================================

begin;

-- El esquema auth local mínimo no trae estas columnas; producción sí.
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists deleted_at timestamptz;

create table if not exists pg_temp.f151_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f151_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
security definer
set search_path = pg_temp, public
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f151_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_owner      uuid := 'a1510000-0000-4000-8000-000000000001';
    v_email      text := 'f4-credito@test.local';
    v_a          uuid := 'a1510000-0000-4000-8000-00000000000a';
    v_b          uuid := 'a1510000-0000-4000-8000-00000000000b';
    v_freemium   uuid;
    v_pro        uuid;
    v_premium    uuid;
    v_res        jsonb;
    v_hasta      timestamptz;
    v_plan_venc  timestamptz;
begin
    insert into auth.users (id, email)
    values (v_owner, v_email)
    on conflict (id) do update set email = excluded.email;

    update auth.users
       set email_confirmed_at = timezone('utc'::text, now()),
           deleted_at = null
     where id = v_owner;

    insert into public.negocios (id, nombre_negocio, dueno_id, slug)
    values
        (v_a, 'QA F4 CREDITO A', v_owner, 'qa-f4-credito-a'),
        (v_b, 'QA F4 CREDITO B', v_owner, 'qa-f4-credito-b')
    on conflict (id) do nothing;

    -- A más antiguo que B para probar el fallback.
    update public.negocios
       set creado_en = timezone('utc'::text, now()) - interval '2 days'
     where id = v_a;
    update public.negocios
       set creado_en = timezone('utc'::text, now()) - interval '1 day'
     where id = v_b;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);

    select id into v_freemium from public.planes where codigo = 'freemium' limit 1;
    select id into v_pro from public.planes where codigo = 'pro' limit 1;
    select id into v_premium from public.planes where codigo = 'premium' limit 1;

    -- 1. Crédito activo sobre Freemium.
    update public.suscripciones
       set plan_id = v_freemium,
           es_lifetime = false,
           pro_trial_hasta = null,
           pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '1 year',
           pro_credito_desde = timezone('utc'::text, now()) - interval '1 day',
           pro_credito_hasta = timezone('utc'::text, now()) + interval '2 months'
     where negocio_id = v_a;
    select pro_credito_hasta into v_hasta
      from public.suscripciones where negocio_id = v_a;

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'plan' = 'pro'
        and coalesce((v_res->>'pro')::boolean, false)
        and v_res->>'source' = 'paid'
        and (v_res->>'valid_until')::timestamptz = v_hasta,
        'crédito activo devuelve Pro con valid_until'
    );

    -- 2. Crédito futuro: todavía Freemium.
    update public.suscripciones
       set pro_credito_desde = timezone('utc'::text, now()) + interval '5 days',
           pro_credito_hasta = timezone('utc'::text, now()) + interval '3 months'
     where negocio_id = v_a;

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'plan' = 'freemium'
        and coalesce((v_res->>'pro')::boolean, true) is false,
        'crédito futuro todavía no habilita Pro'
    );

    -- 3. Crédito vencido: Freemium.
    update public.suscripciones
       set pro_credito_desde = timezone('utc'::text, now()) - interval '2 months',
           pro_credito_hasta = timezone('utc'::text, now()) - interval '1 day'
     where negocio_id = v_a;

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        v_res->>'plan' = 'freemium'
        and coalesce((v_res->>'pro')::boolean, true) is false,
        'crédito vencido vuelve a Freemium'
    );

    -- 4. Founder manda sobre el crédito.
    update public.suscripciones
       set es_lifetime = true,
           pro_credito_desde = timezone('utc'::text, now()) - interval '1 day',
           pro_credito_hasta = timezone('utc'::text, now()) + interval '2 months'
     where negocio_id = v_a;

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        v_res->>'plan' = 'founder'
        and v_res->>'source' = 'founder'
        and v_res->>'valid_until' is null,
        'Founder conserva precedencia'
    );

    -- 5. Premium pago manda sobre el crédito.
    update public.suscripciones
       set es_lifetime = false,
           plan_id = v_premium,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days',
           pro_credito_desde = timezone('utc'::text, now()) - interval '1 day',
           pro_credito_hasta = timezone('utc'::text, now()) + interval '2 months'
     where negocio_id = v_a;
    select coalesce(fecha_visible_hasta, fecha_vencimiento) into v_plan_venc
      from public.suscripciones where negocio_id = v_a;

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        v_res->>'plan' = 'premium'
        and v_res->>'source' = 'paid'
        and (v_res->>'valid_until')::timestamptz = v_plan_venc,
        'Premium conserva su vencimiento'
    );

    -- 6. Pro pago manda sobre el crédito.
    update public.suscripciones
       set plan_id = v_pro,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '20 days',
           pro_credito_desde = timezone('utc'::text, now()) - interval '1 day',
           pro_credito_hasta = timezone('utc'::text, now()) + interval '2 months'
     where negocio_id = v_a;
    select coalesce(fecha_visible_hasta, fecha_vencimiento) into v_plan_venc
      from public.suscripciones where negocio_id = v_a;

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        v_res->>'plan' = 'pro'
        and v_res->>'source' = 'paid'
        and (v_res->>'valid_until')::timestamptz = v_plan_venc,
        'Pro pago conserva su vencimiento'
    );

    -- 7. Trial activo + crédito activo: el trial NO se pisa.
    -- Primero cambiamos el plan (el trigger limpia la prueba al cambiar plan)
    -- y recién después marcamos el trial activo.
    update public.suscripciones
       set plan_id = v_freemium,
           es_lifetime = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '1 year',
           pro_trial_hasta = null,
           pro_trial_usado = false,
           pro_credito_desde = timezone('utc'::text, now()) - interval '1 day',
           pro_credito_hasta = timezone('utc'::text, now()) + interval '2 months'
     where negocio_id = v_a;
    update public.suscripciones
       set pro_trial_hasta = timezone('utc'::text, now()) + interval '10 days',
           pro_trial_usado = true
     where negocio_id = v_a;

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        v_res->>'plan' = 'pro'
        and coalesce((v_res->>'trial')::boolean, false)
        and v_res->>'source' = 'trial'
        and (v_res->>'trial_hasta')::timestamptz =
            (select pro_trial_hasta from public.suscripciones where negocio_id = v_a),
        'trial activo conserva trial y su fecha'
    );

    -- 8. Multi-negocio: B Premium no se mezcla con A.
    update public.suscripciones
       set plan_id = v_premium,
           es_lifetime = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days',
           pro_trial_hasta = null,
           pro_trial_usado = false,
           pro_credito_desde = null,
           pro_credito_hasta = null
     where negocio_id = v_b;

    v_res := public.entitlement_turnos_por_email(v_email, v_b);
    perform pg_temp.f151_ok(
        v_res->>'negocio_id' = v_b::text
        and v_res->>'plan' = 'premium',
        'control_negocio_id selecciona B Premium'
    );

    v_res := public.entitlement_turnos_por_email(v_email, v_a);
    perform pg_temp.f151_ok(
        v_res->>'negocio_id' = v_a::text
        and v_res->>'plan' = 'pro'
        and coalesce((v_res->>'trial')::boolean, false),
        'control_negocio_id selecciona A con trial'
    );
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f151_checks;
    raise notice 'TODO OK — Fase 151 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
