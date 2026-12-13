-- ============================================================================
-- 633_comisiones_contexto.sql — VERIFICACIÓN LOCAL P1.11-D4
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141670000.
-- Revendedora/admin en A/B, liquidaciones, comisiones y ROLLBACK.
-- ============================================================================

begin;

create table if not exists pg_temp.d4_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.d4_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.d4_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e2000000-0000-4000-8000-000000000001';
    v_b uuid := 'e2000000-0000-4000-8000-000000000002';
    v_c uuid := 'e2000000-0000-4000-8000-000000000003';
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA D4 A', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA D4 B', '22222222-2222-2222-2222-222222222222'),
        (v_c, 'QA D4 Inactivo', '22222222-2222-2222-2222-222222222222');

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values
        (v_a, '33333333-3333-3333-3333-333333333333', 'revendedor', true),
        (v_b, '11111111-1111-1111-1111-111111111111', 'admin', true),
        (v_b, '33333333-3333-3333-3333-333333333333', 'revendedor', true),
        (v_c, '11111111-1111-1111-1111-111111111111', 'admin', false),
        (v_c, '33333333-3333-3333-3333-333333333333', 'revendedor', false)
    on conflict (negocio_id, usuario_id) do update
        set rol = excluded.rol, activo = excluded.activo;

    -- Una liquidación en B para probar el filtro de mis_liquidaciones.
    insert into public.liquidaciones_revendedoras
        (negocio_id, revendedora_id, monto_pagado_a_duena, notas, creado_por)
    values
        (v_b, '33333333-3333-3333-3333-333333333333', 50, 'QA D4 B',
         '11111111-1111-1111-1111-111111111111');
end
$fixture$;

do $test$
declare
    v_a uuid := 'e2000000-0000-4000-8000-000000000001';
    v_b uuid := 'e2000000-0000-4000-8000-000000000002';
    v_c uuid := 'e2000000-0000-4000-8000-000000000003';
    v_rev uuid := '33333333-3333-3333-3333-333333333333';
    v_res jsonb;
    v_err text;
    v_count integer;
begin
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );

    -- Rendimiento explícito A/B.
    v_res := public.calcular_rendimiento_revendedora(v_rev, v_a);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_a::text,
        'calcular_rendimiento(p) usa A'
    );
    v_res := public.calcular_rendimiento_revendedora(v_rev, v_b);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_b::text,
        'calcular_rendimiento(p) usa B'
    );
    v_res := public.calcular_rendimiento_revendedora(v_rev);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'calcular_rendimiento() conserva el fallback'
    );

    -- RPC de admin A/B.
    v_res := public.rendimiento_revendedoras(v_b);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'rendimiento_revendedoras(p) usa B'
    );

    v_res := public.actualizar_comision_revendedora(v_rev, 12, v_a);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'actualizar_comision(p) actualiza A'
    );
    perform pg_temp.d4_ok(
        (select porcentaje_comision from public.miembros_negocio
          where negocio_id = v_a and usuario_id = v_rev) = 12,
        'la comisión de A quedó en 12'
    );
    perform pg_temp.d4_ok(
        (select porcentaje_comision from public.miembros_negocio
          where negocio_id = v_b and usuario_id = v_rev) = 0,
        'la comisión de B no se tocó'
    );

    v_res := public.registrar_liquidacion_revendedora(v_rev, 100, 'QA D4 A', v_a);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'registrar_liquidacion(p) usa A'
    );
    perform pg_temp.d4_ok(
        (select count(*) from public.liquidaciones_revendedoras
          where negocio_id = v_a and revendedora_id = v_rev) = 1,
        'la liquidación de A existe'
    );

    v_res := public.comisiones_equipo(v_b);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'comisiones_equipo(p) usa B'
    );

    -- Como revendedora: liquidaciones filtradas por negocio.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}',
        true
    );
    v_res := public.mis_liquidaciones_revendedora(v_a);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and jsonb_array_length(v_res->'liquidaciones') = 1,
        'mis_liquidaciones(p) filtra A'
    );
    v_res := public.mis_liquidaciones_revendedora(v_b);
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and jsonb_array_length(v_res->'liquidaciones') = 1,
        'mis_liquidaciones(p) filtra B'
    );
    v_res := public.mis_liquidaciones_revendedora();
    perform pg_temp.d4_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and jsonb_array_length(v_res->'liquidaciones') = 2,
        'mis_liquidaciones() conserva el fallback'
    );

    -- Rechazo de negocio inactivo (admin y revendedora).
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );
    foreach v_err in array array['calcular', 'rend', 'liq', 'com', 'equipo'] loop
        begin
            if v_err = 'calcular' then
                perform public.calcular_rendimiento_revendedora(v_rev, v_c);
            elsif v_err = 'rend' then
                perform public.rendimiento_revendedoras(v_c);
            elsif v_err = 'liq' then
                perform public.registrar_liquidacion_revendedora(v_rev, 100, null, v_c);
            elsif v_err = 'com' then
                perform public.actualizar_comision_revendedora(v_rev, 10, v_c);
            else
                perform public.comisiones_equipo(v_c);
            end if;
            raise exception 'No falló % con negocio inactivo', v_err;
        exception when sqlstate '42501' then
            null;
        end;
    end loop;
    perform pg_temp.d4_ok(true, 'las RPC de admin rechazan negocio inactivo');

    perform set_config(
        'request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}',
        true
    );
    v_count := 0;
    begin
        perform public.mis_liquidaciones_revendedora(v_c);
    exception when sqlstate '42501' then v_count := 1;
    end;
    perform pg_temp.d4_ok(v_count = 1, 'mis_liquidaciones rechaza negocio inactivo');
end
$test$;

rollback;
