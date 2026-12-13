-- ============================================================================
-- 617_transferencia_comprador_lectura.sql — VERIFICACIÓN LOCAL G6
-- ============================================================================
-- SOLO `.pgtest`. Requiere 20270141750000_transferencia_comprador_lectura.sql.
-- ============================================================================

begin;

create table if not exists pg_temp.g6_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.g6_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.g6_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e7100000-0000-4000-8000-000000000001';
    v_b uuid := 'e7100000-0000-4000-8000-000000000002';
    v_pro uuid;
    v_opts jsonb := '{"catalogo":true,"clientes":true,"landing":true,"consentimiento_clientes":true}'::jsonb;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA G6 Boutique', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA G6 Otro', '11111111-1111-1111-1111-111111111111');

    select id into v_pro from public.planes where codigo = 'pro' limit 1;
    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);

    update public.suscripciones
       set plan_id = v_pro, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id in (v_a, v_b);

    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","email":"paula@test.local","role":"authenticated"}',
        true
    );
    perform public.iniciar_transferencia_negocio(v_a, 'buyer@test.local', v_opts);
    perform public.iniciar_transferencia_negocio(v_b, 'otro@test.local', v_opts);
end
$fixture$;

do $test$
declare
    v_res jsonb;
begin
    perform set_config(
        'request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","email":"buyer@test.local","role":"authenticated"}',
        true
    );

    v_res := public.transferencia_pendiente_comprador();
    perform pg_temp.g6_ok(
        jsonb_array_length(v_res) = 1
        and v_res->0->>'negocio_nombre' = 'QA G6 Boutique'
        and v_res->0->>'plan_codigo' = 'pro'
        and v_res->0->>'negocio_id' = 'e7100000-0000-4000-8000-000000000001',
        'el comprador ve solo su oferta con nombre de negocio'
    );

    perform set_config(
        'request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","email":"otro@test.local","role":"authenticated"}',
        true
    );
    v_res := public.transferencia_pendiente_comprador();
    perform pg_temp.g6_ok(
        jsonb_array_length(v_res) = 1
        and v_res->0->>'negocio_nombre' = 'QA G6 Otro',
        'otro email solo ve su propia oferta'
    );

    perform set_config(
        'request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","email":"nadie@test.local","role":"authenticated"}',
        true
    );
    v_res := public.transferencia_pendiente_comprador();
    perform pg_temp.g6_ok(
        jsonb_array_length(v_res) = 0,
        'un email sin ofertas no ve ofertas ajenas'
    );
end
$test$;

rollback;
