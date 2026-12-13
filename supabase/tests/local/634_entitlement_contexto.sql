-- ============================================================================
-- 634_entitlement_contexto.sql — VERIFICACIÓN LOCAL P1.11-D5
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141680000.
-- Dos negocios con planes distintos, fallback y rechazo de inactivo.
-- ============================================================================

begin;

create table if not exists pg_temp.d5_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.d5_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.d5_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e2100000-0000-4000-8000-000000000001';
    v_b uuid := 'e2100000-0000-4000-8000-000000000002';
    v_c uuid := 'e2100000-0000-4000-8000-000000000003';
    v_pro uuid;
    v_premium uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA D5 Pro', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA D5 Premium', '22222222-2222-2222-2222-222222222222'),
        (v_c, 'QA D5 Inactivo', '22222222-2222-2222-2222-222222222222');

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_b, '11111111-1111-1111-1111-111111111111', 'admin', true)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = true;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_c, '11111111-1111-1111-1111-111111111111', 'admin', false)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = false;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);

    select id into v_pro from public.planes where codigo = 'pro' limit 1;
    select id into v_premium from public.planes where codigo = 'premium' limit 1;

    update public.suscripciones
       set plan_id = v_pro,
           estado = 'activo',
           fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '40 days'
     where negocio_id = v_a;

    update public.suscripciones
       set plan_id = v_premium,
           estado = 'activo',
           fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '40 days'
     where negocio_id = v_b;
end
$fixture$;

do $test$
declare
    v_a uuid := 'e2100000-0000-4000-8000-000000000001';
    v_b uuid := 'e2100000-0000-4000-8000-000000000002';
    v_c uuid := 'e2100000-0000-4000-8000-000000000003';
    v_res jsonb;
    v_err text;
begin
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );

    v_res := public.mi_entitlement_turnos(v_a);
    perform pg_temp.d5_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_a::text
        and v_res->>'plan' = 'pro'
        and (v_res->>'pro')::boolean = true,
        'mi_entitlement_turnos(p) devuelve Pro para A'
    );

    v_res := public.mi_entitlement_turnos(v_b);
    perform pg_temp.d5_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_b::text
        and v_res->>'plan' = 'premium'
        and (v_res->>'pro')::boolean = true,
        'mi_entitlement_turnos(p) devuelve Premium para B'
    );

    v_res := public.mi_entitlement_turnos();
    perform pg_temp.d5_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and (v_res->>'negocio_id') is not null,
        'mi_entitlement_turnos() conserva el fallback'
    );

    v_err := null;
    begin
        perform public.mi_entitlement_turnos(v_c);
    exception when sqlstate '42501' then
        v_err := sqlstate;
    end;
    perform pg_temp.d5_ok(v_err = '42501',
        'mi_entitlement_turnos rechaza membresía inactiva');
end
$test$;

rollback;
