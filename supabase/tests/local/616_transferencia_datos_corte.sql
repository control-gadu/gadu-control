-- ============================================================================
-- 616_transferencia_datos_corte.sql — VERIFICACIÓN LOCAL G4
-- ============================================================================
-- SOLO `.pgtest`. Requiere 20270141740000_transferencia_datos_corte.sql.
-- Opciones, consentimiento PII, corte y resguardo de históricos.
-- ============================================================================

begin;

create table if not exists pg_temp.g4_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.g4_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.g4_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e6100000-0000-4000-8000-000000000001';
    v_b uuid := 'e6100000-0000-4000-8000-000000000002';
    v_seller uuid := '11111111-1111-1111-1111-111111111111';
    v_pro uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA G4 A', v_seller),
        (v_b, 'QA G4 B', v_seller);

    select id into v_pro from public.planes where codigo = 'pro' limit 1;
    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);

    update public.suscripciones
       set plan_id = v_pro, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id in (v_a, v_b);

    insert into public.clientes (user_id, negocio_id, nombre, creado_por)
    values
        (v_seller, v_a, 'QA G4 Cliente 1', v_seller),
        (v_seller, v_a, 'QA G4 Cliente 2', v_seller);

    insert into public.productos (
        user_id, negocio_id, nombre, activo, pausado_por_plan,
        stock_actual, precio_costo, precio_venta
    ) values
        (v_seller, v_a, 'QA G4 Producto 1', true, false, 1, 0, 100),
        (v_seller, v_a, 'QA G4 Producto 2', true, false, 1, 0, 100);

    insert into public.cash_closures (user_id, negocio_id, fecha, estado)
    values (v_seller, v_a, current_date - 1, 'cerrado');
end
$fixture$;

do $test$
declare
    v_a uuid := 'e6100000-0000-4000-8000-000000000001';
    v_b uuid := 'e6100000-0000-4000-8000-000000000002';
    v_seller uuid := '11111111-1111-1111-1111-111111111111';
    v_buyer uuid := '22222222-2222-2222-2222-222222222222';
    v_opts jsonb := '{"catalogo":true,"clientes":true,"landing":true,"consentimiento_clientes":true}'::jsonb;
    v_res jsonb;
    v_oferta uuid;
    v_corte jsonb;
    v_clientes_antes integer;
    v_productos_antes integer;
    v_cash_antes integer;
    v_creado_por uuid;
begin
    select count(*) into v_clientes_antes from public.clientes where negocio_id = v_a;
    select count(*) into v_productos_antes from public.productos where negocio_id = v_a;
    select count(*) into v_cash_antes from public.cash_closures where negocio_id = v_a;

    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","email":"paula@test.local","role":"authenticated"}',
        true
    );

    -- Opciones incompletas y consentimiento faltante.
    v_res := public.iniciar_transferencia_negocio(
        v_b, 'buyer@test.local',
        '{"catalogo":true,"clientes":false,"landing":true,"consentimiento_clientes":true}'::jsonb
    );
    perform pg_temp.g4_ok(v_res->>'motivo' = 'opcion_no_disponible',
        'no se puede excluir catálogo/clientes/landing');

    v_res := public.iniciar_transferencia_negocio(
        v_b, 'buyer@test.local',
        '{"catalogo":true,"clientes":true,"landing":true,"consentimiento_clientes":false}'::jsonb
    );
    perform pg_temp.g4_ok(v_res->>'motivo' = 'consentimiento_requerido',
        'clientes sin consentimiento explícito se rechaza');

    -- Oferta válida y aceptación.
    v_res := public.iniciar_transferencia_negocio(v_a, 'buyer@test.local', v_opts);
    v_oferta := (v_res->>'transferencia_id')::uuid;
    perform pg_temp.g4_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'la oferta válida incluye consentimiento'
    );

    perform set_config(
        'request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","email":"buyer@test.local","role":"authenticated"}',
        true
    );
    v_res := public.aceptar_transferencia_negocio(v_oferta);
    perform pg_temp.g4_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'la aceptación válida continúa'
    );

    select corte_detalle into v_corte
      from public.negocio_transferencias where id = v_oferta;

    perform pg_temp.g4_ok(
        (v_corte->>'clientes')::int = v_clientes_antes
        and (v_corte->>'productos')::int = v_productos_antes
        and (v_corte->>'cash_closures')::int = v_cash_antes,
        'el corte snapshotea los conteos del negocio'
    );
    perform pg_temp.g4_ok(
        (v_corte->>'gastos')::int = 0,
        'el corte tolera la ausencia de gastos sin escribir'
    );

    perform pg_temp.g4_ok(
        (select count(*) from public.clientes where negocio_id = v_a) = v_clientes_antes
        and (select count(*) from public.productos where negocio_id = v_a) = v_productos_antes
        and (select count(*) from public.cash_closures where negocio_id = v_a) = v_cash_antes,
        'no se borran ni alteran clientes, productos ni caja'
    );

    select creado_por into v_creado_por
      from public.clientes
     where negocio_id = v_a and nombre = 'QA G4 Cliente 1';
    perform pg_temp.g4_ok(v_creado_por = v_seller,
        'no se reescribe creado_por de clientes históricos');

    perform pg_temp.g4_ok(
        (select count(*) from public.productos
          where negocio_id = v_a and user_id = v_seller) = v_productos_antes,
        'no se reescribe el user_id de productos históricos'
    );

    perform pg_temp.g4_ok(
        (select count(*) from public.cash_closures
          where negocio_id = v_a and estado = 'cerrado') = 1,
        'el cierre histórico queda intacto'
    );
end
$test$;

rollback;
