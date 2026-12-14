-- ============================================================================
-- 631_productos_costo_equipo.sql — FASE 150
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * precio_costo no es legible directo por authenticated;
--   * la vista productos_equipo lo muestra a dueña/admin y null a empleada/rev;
--   * la vista no filtra filas de otro negocio;
--   * las escrituras de la tabla siguen funcionando.
--
-- BEGIN/ROLLBACK; no deja datos.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f150_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f150_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
security definer
set search_path = pg_temp, public
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f150_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_owner    uuid := '11111111-1111-4111-8111-111111111111';
    v_empleado uuid := '22222222-2222-4222-8222-222222222222';
    v_rev      uuid := '33333333-3333-4333-8333-333333333333';
    v_negocio  uuid := '44444444-4444-4444-8444-444444444444';
    v_otro     uuid := '55555555-5555-4555-8555-555555555555';
    v_otro_owner uuid := '88888888-8888-4888-8888-888888888888';
    v_producto uuid := '66666666-6666-4666-8666-666666666666';
    v_ajeno    uuid := '77777777-7777-4777-8777-777777777777';
    v_precio   numeric;
    v_count    integer;
begin
    insert into auth.users (id, email) values
        (v_owner, 'f150-owner@test.local'),
        (v_empleado, 'f150-empleado@test.local'),
        (v_rev, 'f150-rev@test.local'),
        (v_otro_owner, 'f150-otro@test.local')
    on conflict (id) do nothing;

    insert into public.negocios (id, nombre_negocio, dueno_id, slug)
    values (v_negocio, 'QA F150 NEGOCIO', v_owner, 'qa-f150-negocio')
    on conflict (id) do nothing;

    insert into public.negocios (id, nombre_negocio, dueno_id, slug)
    values (v_otro, 'QA F150 OTRO', v_otro_owner, 'qa-f150-otro')
    on conflict (id) do nothing;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values
        (v_negocio, v_empleado, 'empleado', true),
        (v_negocio, v_rev, 'revendedor', true)
    on conflict (negocio_id, usuario_id) do nothing;

    insert into public.productos (
        id, user_id, negocio_id, nombre, precio_costo, precio_venta, stock_actual
    ) values
        (v_producto, v_owner, v_negocio, 'QA F150 PRODUCTO', 123.45, 200, 5),
        (v_ajeno, v_owner, v_otro, 'QA F150 AJENO', 999, 1000, 1)
    on conflict (id) do nothing;

    perform pg_temp.f150_ok(
        not has_column_privilege('authenticated', 'public.productos', 'precio_costo', 'SELECT'),
        'authenticated no tiene SELECT directo de precio_costo'
    );

    -- Dueña: la vista devuelve el costo real.
    set local role authenticated;
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    select p.precio_costo into v_precio
      from public.productos_equipo p
     where p.id = v_producto;
    perform pg_temp.f150_ok(v_precio = 123.45, 'dueña ve el costo por la vista');

    select count(*) into v_count
      from public.productos_equipo p
     where p.id = v_ajeno;
    perform pg_temp.f150_ok(v_count = 0, 'la vista no filtra el otro negocio');

    -- Escritura de dueña sobre la tabla base.
    update public.productos
       set nombre = 'QA F150 PRODUCTO EDITADO'
     where id = v_producto;
    perform pg_temp.f150_ok(
        (select nombre from public.productos where id = v_producto) = 'QA F150 PRODUCTO EDITADO',
        'dueña sigue escribiendo productos'
    );

    -- Empleada: no ve costo.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_empleado::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    select p.precio_costo into v_precio
      from public.productos_equipo p
     where p.id = v_producto;
    perform pg_temp.f150_ok(v_precio is null, 'empleada recibe null en la vista');

    select count(*) into v_count
      from public.productos_equipo p
     where p.id = v_ajeno;
    perform pg_temp.f150_ok(v_count = 0, 'empleada no ve otro negocio');

    -- Revendedora: no ve costo.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    select p.precio_costo into v_precio
      from public.productos_equipo p
     where p.id = v_producto;
    perform pg_temp.f150_ok(v_precio is null, 'revendedora recibe null en la vista');

    reset role;
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f150_checks;
    raise notice 'TODO OK — Fase 150 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
