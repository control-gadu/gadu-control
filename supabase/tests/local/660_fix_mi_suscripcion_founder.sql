-- ============================================================================
-- Test local: Fix mi_suscripcion respeta p_negocio_id y Founder (Fase 159)
-- ============================================================================
-- Verifica que mi_suscripcion(p_negocio_id) respeta el parámetro explícito
-- y devuelve es_lifetime = true para negocios Founder.
-- ============================================================================

begin;

-- 1. Preparar un negocio de prueba
delete from public.productos where negocio_id = '11111111-1111-4111-8111-111111111111';
delete from public.negocios where id = '11111111-1111-4111-8111-111111111111';
delete from public.suscripciones where negocio_id = '11111111-1111-4111-8111-111111111111';

insert into public.negocios (id, nombre_negocio, slug, dueno_id, modo_catalogo, tema_catalogo)
values (
    '11111111-1111-4111-8111-111111111111',
    'Test Founder Fix',
    'test-founder-fix',
    '22222222-2222-4222-8222-222222222222',
    'dia',
    'libreta'
);

-- 2. Producto Founder: es_lifetime = true
insert into public.suscripciones (id, negocio_id, plan_id, estado, es_lifetime, fecha_vencimiento, saldo_disponible, actualizado_en)
values (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    (select id from public.planes where codigo = 'freemium' limit 1),
    'activo',
    true,
    null,
    0,
    now()
);

-- 3. Otro negocio para probar que p_negocio_id se respeta
delete from public.negocios where id = '22222222-2222-4222-8222-222222222222';
delete from public.suscripciones where negocio_id = '22222222-2222-4222-8222-222222222222';

insert into public.negocios (id, nombre_negocio, slug, dueno_id, modo_catalogo, tema_catalogo)
values (
    '22222222-2222-4222-8222-222222222222',
    'Test Otro',
    'test-otro',
    '22222222-2222-4222-8222-222222222222',
    'dia',
    'libreta'
);

insert into public.suscripciones (id, negocio_id, plan_id, estado, es_lifetime, fecha_vencimiento, saldo_disponible, actualizado_en)
values (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    (select id from public.planes where codigo = 'freemium' limit 1),
    'activo',
    false,
    now() + interval '30 days',
    0,
    now()
);

-- 4. Ejecutar RPC y validar
do $test$
declare
    v_founder jsonb;
    v_otro jsonb;
begin
    -- 4.1 Llamar con p_negocio_id del Founder
    select public.mi_suscripcion('11111111-1111-4111-8111-111111111111') into v_founder;

    -- Debe devolver ok=true y es_lifetime=true
    assert (v_founder->>'ok')::boolean is true, 'mi_suscripcion debe devolver ok=true para Founder';
    assert (v_founder->>'es_lifetime')::boolean is true, 'mi_suscripcion debe devolver es_lifetime=true para Founder';
    assert v_founder->>'negocio_id' = '11111111-1111-4111-8111-111111111111', 'Debe devolver el negocio_id correcto';

    -- 4.2 Llamar con p_negocio_id del otro negocio
    select public.mi_suscripcion('22222222-2222-4222-8222-222222222222') into v_otro;

    -- Debe devolver ok=true y es_lifetime=false
    assert (v_otro->>'ok')::boolean is true, 'mi_suscripcion debe devolver ok=true para no-Founder';
    assert (v_otro->>'es_lifetime')::boolean is false, 'mi_suscripcion debe devolver es_lifetime=false para no-Founder';
    assert v_otro->>'negocio_id' = '22222222-2222-4222-8222-222222222222', 'Debe devolver el negocio_id correcto';

    -- 4.3 Llamar sin parámetro (debe usar f4_negocio_del_usuario)
    -- Nota: en este test no hay usuario autenticado, así que fallará con sin_sesion
    -- No testeamos esto aquí.

    raise notice 'Test Fase 159 OK: mi_suscripcion respeta p_negocio_id y preserva es_lifetime';
end
$test$;

rollback;