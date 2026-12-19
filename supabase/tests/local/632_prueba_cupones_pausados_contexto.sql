-- ============================================================================
-- 632_prueba_cupones_pausados_contexto.sql — VERIFICACIÓN LOCAL P1.11-D3
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141660000.
-- Dos negocios, cupón, productos pausados, fallback e invalidación y ROLLBACK.
-- ============================================================================

begin;

create table if not exists pg_temp.d3_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.d3_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.d3_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e1f00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1f00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1f00000-0000-4000-8000-000000000003';
    v_free uuid;
    v_pa uuid;
    v_pb uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA D3 A', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA D3 B', '22222222-2222-2222-2222-222222222222'),
        (v_c, 'QA D3 Inactivo', '22222222-2222-2222-2222-222222222222');

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_b, '11111111-1111-1111-1111-111111111111', 'admin', true)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = true;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_c, '11111111-1111-1111-1111-111111111111', 'admin', false)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = false;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);

    select id into v_free from public.planes where codigo = 'freemium' limit 1;
    update public.suscripciones
       set plan_id = v_free, estado = 'activo',
           pro_trial_hasta = null, pro_trial_usado = false,
           pro_trial_terminado_en = null,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id in (v_a, v_b);

    insert into public.productos (
        id, user_id, negocio_id, nombre, activo, pausado_por_plan,
        stock_actual, precio_costo, precio_venta
    ) values
        ('e1f10000-0000-4000-8000-000000000001',
         '11111111-1111-1111-1111-111111111111', v_a, 'QA D3 Pausado A',
         false, true, 1, 0, 100),
        ('e1f10000-0000-4000-8000-000000000002',
         '11111111-1111-1111-1111-111111111111', v_b, 'QA D3 Pausado B',
         false, true, 1, 0, 100);

    -- El RETURNING de multi-row no es estable; se buscan por nombre.
    select id into v_pa from public.productos where negocio_id = v_a and nombre = 'QA D3 Pausado A';
    select id into v_pb from public.productos where negocio_id = v_b and nombre = 'QA D3 Pausado B';

    insert into public.cupones_prepago (
        codigo, dias_duracion, monto_saldo, usos_totales, usos_restantes, activo
    ) values
        ('QA-D3-A', 5, 100, 1, 1, true),
        ('QA-D3-FOREIGN', 5, 100, 1, 1, true);
end
$fixture$;

-- Fase 162: la prueba está apagada por defecto; este test verifica el
-- flujo con el flag global encendido.
update public.configuracion_plataforma
   set prueba_pro_habilitada = true
 where id;

do $test$
declare
    v_a uuid := 'e1f00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1f00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1f00000-0000-4000-8000-000000000003';
    v_pa uuid;
    v_pb uuid;
    v_res jsonb;
    v_err text;
    v_saldo numeric;
begin
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );

    select id into v_pa from public.productos where negocio_id = v_a and nombre = 'QA D3 Pausado A';
    select id into v_pb from public.productos where negocio_id = v_b and nombre = 'QA D3 Pausado B';

    -- Prueba Pro A.
    v_res := public.iniciar_prueba_pro(v_a);
    perform pg_temp.d3_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'iniciar_prueba_pro(p) inicia la prueba en A'
    );
    v_res := public.terminar_prueba_pro(v_a);
    perform pg_temp.d3_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'terminar_prueba_pro(p) termina la prueba en A'
    );

    -- Cupón A.
    v_res := public.canjear_cupon_prepago('QA-D3-A', v_a);
    perform pg_temp.d3_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'canjear_cupon_prepago(p) canjea en A'
    );
    select saldo_disponible into v_saldo
      from public.suscripciones where negocio_id = v_a;
    perform pg_temp.d3_ok(
        v_saldo >= 100,
        'el cupón impactó el saldo del negocio A'
    );

    -- Productos pausados: A/B explícitos, fallback sin argumento.
    v_res := public.mis_productos_pausados(v_b);
    perform pg_temp.d3_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'mis_productos_pausados(p) lee el negocio B'
    );
    v_res := public.mis_productos_pausados();
    perform pg_temp.d3_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'mis_productos_pausados() conserva el fallback'
    );

    -- Reactivar en A no toca el producto pausado de B.
    v_res := public.reactivar_producto_pausado(v_pa, null, v_a);
    perform pg_temp.d3_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'reactivar_producto_pausado(p) reactiva en A'
    );
    perform pg_temp.d3_ok(
        (select activo from public.productos where id = v_pb) = false,
        'reactivar en A no toca el producto pausado de B'
    );

    -- Membresía inactiva: error explícito en las cinco RPC.
    v_err := null;
    begin
        perform public.iniciar_prueba_pro(v_c);
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.d3_ok(v_err = '42501', 'iniciar_prueba_pro rechaza membresía inactiva');

    v_err := null;
    begin
        perform public.terminar_prueba_pro(v_c);
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.d3_ok(v_err = '42501', 'terminar_prueba_pro rechaza membresía inactiva');

    v_err := null;
    begin
        perform public.mis_productos_pausados(v_c);
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.d3_ok(v_err = '42501', 'mis_productos_pausados rechaza membresía inactiva');

    v_err := null;
    begin
        perform public.reactivar_producto_pausado(v_pb, null, v_c);
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.d3_ok(v_err = '42501', 'reactivar_producto_pausado rechaza membresía inactiva');

    v_err := null;
    begin
        perform public.canjear_cupon_prepago('QA-D3-FOREIGN', v_c);
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.d3_ok(v_err = '42501', 'canjear_cupon_prepago rechaza membresía inactiva');
end
$test$;

rollback;
