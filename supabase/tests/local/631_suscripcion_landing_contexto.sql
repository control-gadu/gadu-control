-- ============================================================================
-- 631_suscripcion_landing_contexto.sql — VERIFICACIÓN LOCAL P1.11-D2
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141650000 y la cadena previa.
-- Dos negocios con planes/landings distintos, una membresía inactiva y ROLLBACK.
-- ============================================================================

begin;

create table if not exists pg_temp.d2_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.d2_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.d2_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e1e00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1e00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1e00000-0000-4000-8000-000000000003';
    v_pro uuid;
    v_premium uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id, landing_descripcion) values
        (v_a, 'QA D2 Pro', '11111111-1111-1111-1111-111111111111', 'Landing A original'),
        (v_b, 'QA D2 Premium', '22222222-2222-2222-2222-222222222222', 'Landing B original'),
        (v_c, 'QA D2 Inactivo', '22222222-2222-2222-2222-222222222222', 'Landing C original');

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
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_a;

    update public.suscripciones
       set plan_id = v_premium,
           estado = 'activo',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_b;
end
$fixture$;

do $test$
declare
    v_a uuid := 'e1e00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1e00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1e00000-0000-4000-8000-000000000003';
    v_res jsonb;
    v_landing jsonb;
    v_err text;
    v_antes_a text;
    v_antes_b text;
begin
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );

    -- Suscripción del negocio A (Pro).
    v_res := public.mi_suscripcion(v_a);
    perform pg_temp.d2_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_a::text
        and v_res->'plan'->>'codigo' = 'pro',
        'mi_suscripcion(p) devuelve el plan Pro del negocio A'
    );

    -- Suscripción del negocio B (Premium), no la de A.
    v_res := public.mi_suscripcion(v_b);
    perform pg_temp.d2_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_b::text
        and v_res->'plan'->>'codigo' = 'premium',
        'mi_suscripcion(p) devuelve el plan Premium del negocio B'
    );

    -- Sin p sigue funcionando y devuelve un negocio válido.
    v_res := public.mi_suscripcion();
    perform pg_temp.d2_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' is not null,
        'mi_suscripcion() sin argumento conserva el comportamiento anterior'
    );

    -- Landing propia A/B.
    v_landing := public.mi_landing_propia(v_a);
    perform pg_temp.d2_ok(
        coalesce((v_landing->>'ok')::boolean, false)
        and v_landing->>'negocio_id' = v_a::text
        and v_landing->'landing'->>'descripcion' = 'Landing A original',
        'mi_landing_propia(p) devuelve la landing del negocio A'
    );

    v_landing := public.mi_landing_propia(v_b);
    perform pg_temp.d2_ok(
        coalesce((v_landing->>'ok')::boolean, false)
        and v_landing->>'negocio_id' = v_b::text
        and v_landing->'landing'->>'descripcion' = 'Landing B original',
        'mi_landing_propia(p) devuelve la landing del negocio B'
    );

    -- Guardar landing en B no debe tocar A.
    select landing_descripcion into v_antes_a from public.negocios where id = v_a;
    select landing_descripcion into v_antes_b from public.negocios where id = v_b;

    v_res := public.guardar_mi_landing(
        '{"descripcion":"Landing B actualizada","publicar":false}'::jsonb,
        v_b
    );
    perform pg_temp.d2_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_b::text,
        'guardar_mi_landing(p) actualiza el negocio B'
    );

    perform pg_temp.d2_ok(
        (select landing_descripcion from public.negocios where id = v_a) = v_antes_a,
        'guardar_mi_landing(p) no toca la landing A'
    );
    perform pg_temp.d2_ok(
        (select landing_descripcion from public.negocios where id = v_b) = 'Landing B actualizada',
        'guardar_mi_landing(p) sí actualiza la landing B'
    );

    -- Membresía inactiva: error explícito en las tres RPC.
    v_err := null;
    begin
        perform public.mi_suscripcion(v_c);
    exception when sqlstate '42501' then
        v_err := sqlstate;
    end;
    perform pg_temp.d2_ok(v_err = '42501', 'mi_suscripcion rechaza membresía inactiva');

    v_err := null;
    begin
        perform public.mi_landing_propia(v_c);
    exception when sqlstate '42501' then
        v_err := sqlstate;
    end;
    perform pg_temp.d2_ok(v_err = '42501', 'mi_landing_propia rechaza membresía inactiva');

    v_err := null;
    begin
        perform public.guardar_mi_landing('{}'::jsonb, v_c);
    exception when sqlstate '42501' then
        v_err := sqlstate;
    end;
    perform pg_temp.d2_ok(v_err = '42501', 'guardar_mi_landing rechaza membresía inactiva');
end
$test$;

rollback;
