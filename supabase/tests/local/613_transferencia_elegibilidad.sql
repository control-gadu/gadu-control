-- ============================================================================
-- 613_transferencia_elegibilidad.sql — VERIFICACIÓN LOCAL G1
-- ============================================================================
-- SOLO `.pgtest`. Requiere 20270141710000_transferencia_elegibilidad.sql.
-- Pro, Premium, Freemium, Prueba Pro, vencido y Founder/lifetime.
-- ============================================================================

begin;

create table if not exists pg_temp.g1_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.g1_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.g1_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e3100000-0000-4000-8000-000000000001';
    v_b uuid := 'e3100000-0000-4000-8000-000000000002';
    v_c uuid := 'e3100000-0000-4000-8000-000000000003';
    v_d uuid := 'e3100000-0000-4000-8000-000000000004';
    v_e uuid := 'e3100000-0000-4000-8000-000000000005';
    v_f uuid := 'e3100000-0000-4000-8000-000000000006';
    v_free uuid;
    v_pro uuid;
    v_premium uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA G1 Pro', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA G1 Premium', '11111111-1111-1111-1111-111111111111'),
        (v_c, 'QA G1 Freemium', '11111111-1111-1111-1111-111111111111'),
        (v_d, 'QA G1 Trial', '11111111-1111-1111-1111-111111111111'),
        (v_e, 'QA G1 Vencido', '11111111-1111-1111-1111-111111111111'),
        (v_f, 'QA G1 Founder', '11111111-1111-1111-1111-111111111111');

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_a, '22222222-2222-2222-2222-222222222222', 'admin', true)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = true;

    select id into v_free from public.planes where codigo = 'freemium' limit 1;
    select id into v_pro from public.planes where codigo = 'pro' limit 1;
    select id into v_premium from public.planes where codigo = 'premium' limit 1;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);
    perform public.f4_asegurar_suscripcion(v_c);
    perform public.f4_asegurar_suscripcion(v_d);
    perform public.f4_asegurar_suscripcion(v_e);
    perform public.f4_asegurar_suscripcion(v_f);

    update public.suscripciones
       set plan_id = v_pro, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_a;

    update public.suscripciones
       set plan_id = v_premium, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_b;

    update public.suscripciones
       set plan_id = v_free, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_c;

    update public.suscripciones
       set plan_id = v_free, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = timezone('utc'::text, now()) + interval '10 days',
           pro_trial_usado = true,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_d;

    update public.suscripciones
       set plan_id = v_pro, estado = 'vencido', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) - interval '1 day'
     where negocio_id = v_e;

    update public.suscripciones
       set plan_id = v_premium, estado = 'activo', es_lifetime = true,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_f;
end
$fixture$;

do $test$
declare
    v_a uuid := 'e3100000-0000-4000-8000-000000000001';
    v_b uuid := 'e3100000-0000-4000-8000-000000000002';
    v_c uuid := 'e3100000-0000-4000-8000-000000000003';
    v_d uuid := 'e3100000-0000-4000-8000-000000000004';
    v_e uuid := 'e3100000-0000-4000-8000-000000000005';
    v_f uuid := 'e3100000-0000-4000-8000-000000000006';
    v_admin uuid := '22222222-2222-2222-2222-222222222222';
    v_res jsonb;
begin
    -- Helper interno.
    perform pg_temp.g1_ok(public.negocio_plan_pago_activo(v_a),
        'negocio_plan_pago_activo detecta Pro');
    perform pg_temp.g1_ok(public.negocio_plan_pago_activo(v_b),
        'negocio_plan_pago_activo detecta Premium');
    perform pg_temp.g1_ok(not public.negocio_plan_pago_activo(v_c),
        'Freemium no es plan pago');
    perform pg_temp.g1_ok(not public.negocio_plan_pago_activo(v_d),
        'Prueba Pro no es plan pago');
    perform pg_temp.g1_ok(not public.negocio_plan_pago_activo(v_e),
        'plan vencido no es elegible');
    perform pg_temp.g1_ok(not public.negocio_plan_pago_activo(v_f),
        'Founder/lifetime no es elegible');

    -- Dueño real, negocio explícito.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );

    v_res := public.puede_transferir_negocio(v_a);
    perform pg_temp.g1_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and (v_res->>'puede_transferir')::boolean
        and v_res->>'motivo' = 'ok'
        and v_res->>'plan_codigo' = 'pro'
        and v_res->>'negocio_id' = v_a::text,
        'Pro activo puede transferirse'
    );

    v_res := public.puede_transferir_negocio(v_b);
    perform pg_temp.g1_ok(
        (v_res->>'puede_transferir')::boolean
        and v_res->>'plan_codigo' = 'premium'
        and v_res->>'negocio_id' = v_b::text,
        'Premium activo puede transferirse'
    );

    v_res := public.puede_transferir_negocio(v_c);
    perform pg_temp.g1_ok(
        not (v_res->>'puede_transferir')::boolean
        and v_res->>'motivo' = 'plan_no_elegible',
        'Freemium queda bloqueado con motivo'
    );

    v_res := public.puede_transferir_negocio(v_d);
    perform pg_temp.g1_ok(
        not (v_res->>'puede_transferir')::boolean
        and v_res->>'motivo' = 'prueba_pro',
        'Prueba Pro queda bloqueada con motivo'
    );

    v_res := public.puede_transferir_negocio(v_e);
    perform pg_temp.g1_ok(
        not (v_res->>'puede_transferir')::boolean
        and v_res->>'motivo' = 'plan_vencido',
        'plan vencido queda bloqueado con motivo'
    );

    v_res := public.puede_transferir_negocio(v_f);
    perform pg_temp.g1_ok(
        not (v_res->>'puede_transferir')::boolean
        and v_res->>'motivo' = 'founder',
        'Founder/lifetime queda bloqueado con motivo'
    );

    v_res := public.puede_transferir_negocio(null);
    perform pg_temp.g1_ok(
        not coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'motivo' = 'sin_negocio',
        'sin negocio no cae al más antiguo'
    );

    -- Admin no dueño no puede consultar como si fuera dueño.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', v_admin),
        true
    );
    v_res := public.puede_transferir_negocio(v_a);
    perform pg_temp.g1_ok(
        not coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'motivo' = 'no_dueno',
        'un admin no dueño no puede iniciar el traspaso'
    );
end
$test$;

rollback;
