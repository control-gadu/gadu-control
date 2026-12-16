-- ============================================================================
-- Test local: catálogo público solo productos en verde (Fase 158)
-- ============================================================================
-- Verifica que las RPC públicas filtren correctamente por verde.
-- Requiere: 20270141990000_catalogo_publico_solo_verde.sql
-- ============================================================================

begin;

-- 1. Preparar un negocio de prueba
delete from public.productos where negocio_id = '11111111-1111-4111-8111-111111111111';
delete from public.negocios where id = '11111111-1111-4111-8111-111111111111';

insert into public.negocios (id, nombre_negocio, slug, dueno_id, modo_catalogo, tema_catalogo)
values (
    '11111111-1111-4111-8111-111111111111',
    'Test Verde',
    'test-verde',
    '22222222-2222-4222-8222-222222222222',
    'dia',
    'libreta'
);

-- 2. Productos en cada estado del semáforo
-- Verde manual: debe aparecer
insert into public.productos (id, negocio_id, nombre, categoria, precio_venta, stock_actual, activo, imagen_url, foto_estado)
values (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'Producto Verde Manual',
    'Test',
    1000,
    10,
    true,
    'https://example.com/verde.jpg',
    'verde'
);

-- Verde automático (foto + timestamp): debe aparecer
insert into public.productos (id, negocio_id, nombre, categoria, precio_venta, stock_actual, activo, imagen_url, foto_estado, foto_actualizada_en)
values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '11111111-1111-4111-8111-111111111111',
    'Producto Verde Automático',
    'Test',
    2000,
    5,
    true,
    'https://example.com/auto.jpg',
    null,
    now() - interval '1 day'
);

-- Amarillo manual: NO debe aparecer
insert into public.productos (id, negocio_id, nombre, categoria, precio_venta, stock_actual, activo, imagen_url, foto_estado)
values (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    '11111111-1111-4111-8111-111111111111',
    'Producto Amarillo Manual',
    'Test',
    3000,
    7,
    true,
    'https://example.com/amarillo.jpg',
    'amarillo'
);

-- Rojo manual: NO debe aparecer
insert into public.productos (id, negocio_id, nombre, categoria, precio_venta, stock_actual, activo, imagen_url, foto_estado)
values (
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    '11111111-1111-4111-8111-111111111111',
    'Producto Rojo Manual',
    'Test',
    4000,
    3,
    true,
    'https://example.com/rojo.jpg',
    'rojo'
);

-- Amarillo automático (foto sin timestamp): NO debe aparecer
insert into public.productos (id, negocio_id, nombre, categoria, precio_venta, stock_actual, activo, imagen_url, foto_estado, foto_actualizada_en)
values (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    '11111111-1111-4111-8111-111111111111',
    'Producto Amarillo Automático',
    'Test',
    5000,
    2,
    true,
    'https://example.com/auto-amarillo.jpg',
    null,
    null
);

-- Rojo automático (sin foto): NO debe aparecer
insert into public.productos (id, negocio_id, nombre, categoria, precio_venta, stock_actual, activo, imagen_url, foto_estado)
values (
    'ffffffff-ffff-4fff-8fff-ffffffffffff',
    '11111111-1111-4111-8111-111111111111',
    'Producto Sin Foto',
    'Test',
    6000,
    1,
    true,
    null,
    null
);

-- Producto oculto vigente: NO debe aparecer (aunque sea verde)
insert into public.productos (id, negocio_id, nombre, categoria, precio_venta, stock_actual, activo, imagen_url, foto_estado, oculto, oculto_hasta)
values (
    '11111111-1111-4111-8111-111111111112',
    '11111111-1111-4111-8111-111111111111',
    'Producto Verde Oculto',
    'Test',
    7000,
    10,
    true,
    'https://example.com/oculto.jpg',
    'verde',
    true,
    current_date + interval '10 days'
);

-- 3. Ejecutar RPC y validar
do $test$
declare
    v_catalogo jsonb;
    v_ids text[];
begin
    select public.catalogo_publico('test-verde') into v_catalogo;

    -- Extraer IDs de productos devueltos
    select array_agg(p->>'id') into v_ids
      from jsonb_array_elements(v_catalogo->'productos') p;

    -- Debe devolver exactamente 2 productos: verde manual y verde automático
    assert v_ids is not null
        and array_length(v_ids, 1) = 2,
        'El catálogo debe devolver exactamente 2 productos (verde manual y verde automático)';

    assert 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' = any(v_ids),
        'Debe incluir verde manual (aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa)';

    assert 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' = any(v_ids),
        'Debe incluir verde automático (bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb)';

    assert 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' <> all(v_ids),
        'NO debe incluir amarillo manual';

    assert 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' <> all(v_ids),
        'NO debe incluir rojo manual';

    assert 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' <> all(v_ids),
        'NO debe incluir amarillo automático (foto sin timestamp)';

    assert 'ffffffff-ffff-4fff-8fff-ffffffffffff' <> all(v_ids),
        'NO debe incluir sin foto';

    assert '11111111-1111-4111-8111-111111111112' <> all(v_ids),
        'NO debe incluir verde oculto';

    raise notice 'Test Fase 158 OK: catálogo público filtra correctamente por verde';
end
$test$;

-- 4. Ficha por UUID
do $test_ficha$
declare
    v_ficha jsonb;
begin
    -- Verde manual → ok
    select public.catalogo_producto_publico('test-verde', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') into v_ficha;
    assert v_ficha is not null, 'Ficha verde manual debe existir';

    -- Verde automático → ok
    select public.catalogo_producto_publico('test-verde', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') into v_ficha;
    assert v_ficha is not null, 'Ficha verde automático debe existir';

    -- Amarillo manual → null
    select public.catalogo_producto_publico('test-verde', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc') into v_ficha;
    assert v_ficha is null, 'Ficha amarillo manual debe ser null';

    -- Rojo manual → null
    select public.catalogo_producto_publico('test-verde', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') into v_ficha;
    assert v_ficha is null, 'Ficha rojo manual debe ser null';

    -- Amarillo automático → null
    select public.catalogo_producto_publico('test-verde', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee') into v_ficha;
    assert v_ficha is null, 'Ficha amarillo automático debe ser null';

    -- Sin foto → null
    select public.catalogo_producto_publico('test-verde', 'ffffffff-ffff-4fff-8fff-ffffffffffff') into v_ficha;
    assert v_ficha is null, 'Ficha sin foto debe ser null';

    -- Verde oculto → null
    select public.catalogo_producto_publico('test-verde', '11111111-1111-4111-8111-111111111112') into v_ficha;
    assert v_ficha is null, 'Ficha verde oculto debe ser null';

    raise notice 'Test fichas Fase 158 OK';
end
$test_ficha$;

-- 5. Ficha por slug
do $test_ficha_slug$
declare
    v_ficha jsonb;
begin
    select public.catalogo_producto_publico_por_slug('test-verde', 'producto-verde-manual') into v_ficha;
    assert v_ficha is not null, 'Ficha por slug verde manual debe existir';

    select public.catalogo_producto_publico_por_slug('test-verde', 'producto-amarillo-manual') into v_ficha;
    assert v_ficha is null, 'Ficha por slug amarillo manual debe ser null';

    raise notice 'Test fichas por slug Fase 158 OK';
end
$test_ficha_slug$;

raise notice 'Todos los tests Fase 158 pasaron';

rollback;