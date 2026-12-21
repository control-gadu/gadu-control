-- ============================================================================
-- 20_rls_verificacion.sql — MATRIZ DE VERIFICACIÓN DE RLS MULTI-TENANT
-- ============================================================================
-- SOLO PARA EL ENTORNO LOCAL DE PRUEBAS (.pgtest). No ejecutar en Supabase.
--
-- Requisitos: haber corrido, en este orden, sobre la base de prueba:
--   1. supabase/tests/local/00_bootstrap.sql
--   2. schema.sql
--   3. supabase/tests/local/01_seed_datos.sql
--   4. supabase/sql/multi-tenant-fase1.sql   (dos veces: idempotencia)
--
-- Qué hace: se "pone en la piel" de cada cuenta con
--     set local role authenticated;
--     set local request.jwt.claims = '{"sub":"<uuid>","role":"authenticated"}';
-- y verifica la matriz completa de permisos (admin / empleado / revendedor /
-- superadmin / sin negocio / anon / aislamiento entre negocios).
--
-- Si UNA sola aserción no se cumple, hace RAISE EXCEPTION y aborta (el harness
-- devuelve exit code distinto de 0). Si todo está bien, imprime el detalle con
-- NOTICE y termina con "TODO OK".
--
-- El SELECT EXACTO que usa el frontend para resolver el acceso es:
--     select id, negocio_id, rol, activo, creado_en, negocios(nombre_negocio)
--       from miembros_negocio
--      where usuario_id = auth.uid() and activo = true
--      order by creado_en
--      limit 1;
-- En SQL puro la relación embebida `negocios(...)` se prueba con un JOIN a
-- public.negocios por la FK real (miembros_negocio.negocio_id → negocios.id).
-- ============================================================================

set client_min_messages = notice;

-- ----------------------------------------------------------------------------
-- 0. INFRAESTRUCTURA DE TEST (tabla + helper de aserciones)
-- ----------------------------------------------------------------------------
create table if not exists pg_temp.mt_checks (
    orden    serial primary key,
    mensaje  text not null
);

create or replace function pg_temp.ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.mt_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

-- ============================================================================
-- 1. BACKFILL E INTEGRIDAD ESTRUCTURAL (sin impersonar: rol postgres)
-- ============================================================================
do $t$
declare
    v_tabla      text;
    v_tablas     text[] := array[
        'clientes', 'productos', 'ventas', 'venta_items',
        'cuotas', 'pagos', 'cash_closures'
    ];
    v_cuantas    bigint;
    v_nego_paula uuid;
    v_nego_otra  uuid;
    v_dueno      uuid;
    v_esperado   bigint;
begin
    raise notice '--- 1. Backfill e integridad estructural ---';

    perform pg_temp.ok(to_regclass('public.negocios') is not null,
        'existe la tabla public.negocios');
    perform pg_temp.ok(to_regclass('public.miembros_negocio') is not null,
        'existe la tabla public.miembros_negocio');

    -- Columnas y backfill en las 7 tablas de negocio.
    foreach v_tabla in array v_tablas loop
        perform pg_temp.ok(
            exists (
                select 1 from information_schema.columns
                 where table_schema = 'public'
                   and table_name = v_tabla
                   and column_name = 'negocio_id'
            ),
            'existe la columna negocio_id en public.' || v_tabla
        );

        execute format('select count(*) from public.%I where negocio_id is null', v_tabla)
           into v_cuantas;
        perform pg_temp.ok(v_cuantas = 0,
            'backfill: 0 filas con negocio_id NULL en public.' || v_tabla);
    end loop;

    perform pg_temp.ok(
        exists (
            select 1 from information_schema.columns
             where table_schema = 'public'
               and table_name = 'clientes'
               and column_name = 'creado_por'
        ),
        'existe la columna clientes.creado_por'
    );

    select count(*) into v_cuantas from public.clientes where creado_por is null;
    perform pg_temp.ok(v_cuantas = 0,
        'backfill: 0 clientes con creado_por NULL');

    -- Cada negocio tiene dueño y al menos un admin activo.
    select count(*) into v_cuantas from public.negocios where dueno_id is null;
    perform pg_temp.ok(v_cuantas = 0, 'todos los negocios tienen dueno_id');

    select count(*) into v_cuantas
      from public.negocios n
     where not exists (
         select 1 from public.miembros_negocio m
          where m.negocio_id = n.id and m.activo and m.rol = 'admin'
     );
    perform pg_temp.ok(v_cuantas = 0,
        'cada negocio tiene al menos un admin activo');

    -- Negocios de Paula y de la otra dueña (modo automático del backfill).
    select n.id, n.dueno_id into v_nego_paula, v_dueno
      from public.negocios n
     where n.dueno_id = '11111111-1111-1111-1111-111111111111'
     order by n.creado_en
     limit 1;
    perform pg_temp.ok(v_nego_paula is not null,
        'existe el negocio de Paula');
    perform pg_temp.ok(
        (select count(*) from public.miembros_negocio
          where negocio_id = v_nego_paula
            and usuario_id = '11111111-1111-1111-1111-111111111111'
            and rol = 'admin' and activo) = 1,
        'Paula quedó como admin activa de su negocio (trigger de alta)'
    );

    select n.id into v_nego_otra
      from public.negocios n
     where n.dueno_id = '55555555-5555-5555-5555-555555555555'
     order by n.creado_en
     limit 1;
    perform pg_temp.ok(v_nego_otra is not null,
        'existe el negocio de la otra dueña (55555555)');
    perform pg_temp.ok(v_nego_otra is distinct from v_nego_paula,
        'el negocio de la otra dueña es distinto del de Paula');

    -- Backfill exacto: los datos de Paula quedaron en su negocio.
    select count(*) into v_esperado from public.clientes where negocio_id = v_nego_paula;
    perform pg_temp.ok(v_esperado = 3,
        'backfill: los 3 clientes de Paula quedaron en su negocio');
    select count(*) into v_esperado from public.ventas where negocio_id = v_nego_paula;
    perform pg_temp.ok(v_esperado = 2,
        'backfill: las 2 ventas de Paula quedaron en su negocio');
    select count(*) into v_esperado from public.cash_closures where negocio_id = v_nego_paula;
    perform pg_temp.ok(v_esperado = 2,
        'backfill: los 2 cierres de Paula quedaron en su negocio');

    -- Los datos de la otra dueña NO se mezclaron con los de Paula.
    select count(*) into v_cuantas
      from public.clientes
     where negocio_id = v_nego_paula
       and user_id = '55555555-5555-5555-5555-555555555555';
    perform pg_temp.ok(v_cuantas = 0,
        'backfill: ningún dato de la otra dueña quedó en el negocio de Paula');
    select count(*) into v_cuantas from public.clientes where negocio_id = v_nego_otra;
    perform pg_temp.ok(v_cuantas = 1,
        'backfill: el cliente de la otra dueña quedó en su propio negocio');

    -- RLS habilitada en las 9 tablas del modelo.
    select count(*) into v_cuantas
      from pg_tables
     where schemaname = 'public'
       and tablename = any (array[
            'negocios', 'miembros_negocio',
            'clientes', 'productos', 'ventas', 'venta_items',
            'cuotas', 'pagos', 'cash_closures'
       ])
       and not rowsecurity;
    perform pg_temp.ok(v_cuantas = 0,
        'RLS habilitada en las 9 tablas del modelo multi-tenant');
end;
$t$;

-- ============================================================================
-- 2. POLÍTICAS: se reemplazaron las viejas y la matriz está completa
-- ============================================================================
do $t$
declare
    v_cuantas bigint;
    v_tabla   text;
begin
    raise notice '--- 2. Políticas RLS (reemplazo de las *_own) ---';

    select count(*) into v_cuantas
      from pg_policies
     where schemaname = 'public'
       and tablename = any (array[
            'clientes', 'productos', 'ventas', 'venta_items',
            'cuotas', 'pagos', 'cash_closures'
       ])
       and right(policyname, 4) = '_own';
    perform pg_temp.ok(v_cuantas = 0,
        'ninguna política vieja *_own sobrevive en las 7 tablas de negocio');

    select count(*) into v_cuantas
      from pg_policies
     where schemaname = 'public'
       and tablename = any (array[
            'clientes', 'productos', 'ventas', 'venta_items',
            'cuotas', 'pagos', 'cash_closures'
       ])
       and policyname not like 'mt\_%' escape '\';
    perform pg_temp.ok(v_cuantas = 0,
        'las únicas políticas en las 7 tablas son las nuevas mt_*');

    select count(*) into v_cuantas
      from pg_policies
     where schemaname = 'public'
       and tablename = any (array['negocios', 'miembros_negocio'])
       and policyname not like 'mt\_%' escape '\';
    perform pg_temp.ok(v_cuantas = 0,
        'negocios y miembros_negocio solo tienen políticas mt_*');

    select count(*) into v_cuantas
      from (
          select tablename, policyname
            from pg_policies
           where schemaname = 'public'
           group by tablename, policyname
          having count(*) > 1
      ) d;
    perform pg_temp.ok(v_cuantas = 0, 'pg_policies no tiene políticas duplicadas');

    foreach v_tabla in array array[
        'negocios', 'miembros_negocio', 'clientes', 'productos',
        'ventas', 'venta_items', 'cuotas', 'pagos', 'cash_closures'
    ] loop
        select count(*) into v_cuantas
          from pg_policies
         where schemaname = 'public' and tablename = v_tabla;

        perform pg_temp.ok(
            v_cuantas = case v_tabla
                when 'negocios'         then 5
                when 'miembros_negocio' then 9
                when 'clientes'         then 10
                -- 8 = 7 de la Fase 1 + mt_productos_insert_empleado
                -- (20261215000000_productos_empleados.sql).
                when 'productos'        then 8
                when 'ventas'           then 10
                when 'venta_items'      then 8
                when 'cuotas'           then 10
                when 'pagos'            then 10
                when 'cash_closures'    then 4
            end,
            'matriz de políticas completa en ' || v_tabla || ' (' || v_cuantas || ' políticas)'
        );
    end loop;

    -- El script NO toca las políticas del panel de superadmin ni de profiles.
    select count(*) into v_cuantas from pg_policies
     where schemaname = 'public' and tablename = 'usuarios';
    perform pg_temp.ok(v_cuantas = 4, 'políticas de public.usuarios intactas (4)');
    select count(*) into v_cuantas from pg_policies
     where schemaname = 'public' and tablename = 'apps';
    perform pg_temp.ok(v_cuantas = 4, 'políticas de public.apps intactas (4)');
    select count(*) into v_cuantas from pg_policies
     where schemaname = 'public' and tablename = 'audit_log';
    perform pg_temp.ok(v_cuantas = 2, 'políticas de public.audit_log intactas (2)');
    select count(*) into v_cuantas from pg_policies
     where schemaname = 'public' and tablename = 'profiles';
    perform pg_temp.ok(v_cuantas = 3, 'políticas de public.profiles intactas (3)');
end;
$t$;

-- ============================================================================
-- 3. HELPERS Y PANEL DEL SUPERADMIN (usuarios / apps / audit_log)
-- ============================================================================
do $t$
declare
    v_es_super boolean;
    v_usuarios bigint;
    v_audit    bigint;
    v_apps     bigint;
begin
    raise notice '--- 3. Helpers y panel de superadmin ---';

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
    execute 'select public.es_superadmin()' into v_es_super;
    execute 'select count(*) from public.usuarios' into v_usuarios;
    execute 'select count(*) from public.audit_log' into v_audit;
    execute 'select count(*) from public.apps' into v_apps;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_es_super,
        'es_superadmin() devuelve true para el superadmin (4444)');
    perform pg_temp.ok(v_usuarios = 5,
        'el superadmin lee las 5 cuentas del panel public.usuarios');
    perform pg_temp.ok(v_audit >= 1,
        'el superadmin puede leer audit_log (no está vacío)');
    perform pg_temp.ok(v_apps >= 0,
        'el superadmin puede leer public.apps sin error');

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute 'select public.es_superadmin()' into v_es_super;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(not v_es_super,
        'es_superadmin() devuelve false para Paula (admin de negocio)');
end;
$t$;

-- ============================================================================
-- 4. PAULA (admin del negocio): ve y gestiona TODO lo de su negocio
-- ============================================================================
do $t$
declare
    v_nego_memb  uuid;
    v_nego_paula uuid;
    v_nego_otra  uuid;
    v_rol        text;
    v_nombre     text;
    v_activo     boolean;
    v_miembros   bigint;
    v_c          bigint;
    v_p          bigint;
    v_v          bigint;
    v_i          bigint;
    v_q          bigint;
    v_g          bigint;
    v_cc         bigint;
    v_ajenas     bigint;
    v_id_prod    uuid;
    v_id_cli     uuid;
    v_id_cc      uuid;
    v_r_upd      bigint;
    v_r_del_p    bigint;
    v_r_del_c    bigint;
    v_r_del_cc   bigint;
begin
    raise notice '--- 4. Paula (admin) ---';

    select id into v_nego_paula from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;
    select id into v_nego_otra from public.negocios
     where dueno_id = '55555555-5555-5555-5555-555555555555'
     order by creado_en limit 1;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

    -- 4.1 SELECT exacto de membresía con embed al negocio (1 fila).
    execute $q$
        select count(*)
          from (
                select m.id, m.negocio_id, m.rol, m.activo, m.creado_en, n.nombre_negocio
                  from public.miembros_negocio m
                  left join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = auth.uid()
                   and m.activo = true
                 order by m.creado_en
                 limit 1
          ) s
    $q$ into v_miembros;
    execute $q$
        select m.rol::text, n.nombre_negocio, m.activo, m.negocio_id
          from public.miembros_negocio m
          left join public.negocios n on n.id = m.negocio_id
         where m.usuario_id = auth.uid()
           and m.activo = true
         order by m.creado_en
         limit 1
    $q$ into v_rol, v_nombre, v_activo, v_nego_memb;

    -- 4.2 Paula ve TODAS las filas de su negocio (y ninguna del otro).
    execute 'select count(*) from public.clientes' into v_c;
    execute 'select count(*) from public.productos' into v_p;
    execute 'select count(*) from public.ventas' into v_v;
    execute 'select count(*) from public.venta_items' into v_i;
    execute 'select count(*) from public.cuotas' into v_q;
    execute 'select count(*) from public.pagos' into v_g;
    execute 'select count(*) from public.cash_closures' into v_cc;
    execute format('select count(*) from public.clientes where negocio_id = %L', v_nego_otra)
       into v_ajenas;

    -- 4.3 CRUD de admin (autocontenido: inserta, edita y borra lo de prueba).
    execute format(
        'insert into public.productos (user_id, negocio_id, nombre, precio_venta) values (%L, %L, %L, %s) returning id',
        '11111111-1111-1111-1111-111111111111', v_nego_paula, 'Producto temporal admin', 1000
    ) into v_id_prod;
    execute format('update public.productos set nombre = %L where id = %L',
        'Producto temporal admin (editado)', v_id_prod);
    get diagnostics v_r_upd = row_count;
    execute format('delete from public.productos where id = %L', v_id_prod);
    get diagnostics v_r_del_p = row_count;

    execute format(
        'insert into public.clientes (user_id, negocio_id, nombre, creado_por) values (%L, %L, %L, %L) returning id',
        '11111111-1111-1111-1111-111111111111', v_nego_paula, 'Cliente temporal admin',
        '11111111-1111-1111-1111-111111111111'
    ) into v_id_cli;
    execute format('delete from public.clientes where id = %L', v_id_cli);
    get diagnostics v_r_del_c = row_count;

    execute format(
        'insert into public.cash_closures (user_id, negocio_id, fecha) values (%L, %L, %L) returning id',
        '11111111-1111-1111-1111-111111111111', v_nego_paula, '2026-11-09'
    ) into v_id_cc;
    execute format('delete from public.cash_closures where id = %L', v_id_cc);
    get diagnostics v_r_del_cc = row_count;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_id_prod is not null and v_id_cli is not null and v_id_cc is not null,
        'Paula (admin) puede INSERTAR en productos, clientes y cash_closures');
    perform pg_temp.ok(v_r_upd = 1, 'Paula (admin) puede EDITAR productos (1 fila)');
    perform pg_temp.ok(v_r_del_p = 1 and v_r_del_c = 1 and v_r_del_cc = 1,
        'Paula (admin) puede BORRAR en productos, clientes y cash_closures');

    perform pg_temp.ok(v_miembros = 1,
        'Paula: el SELECT del frontend devuelve 1 membresía activa');
    perform pg_temp.ok(v_rol = 'admin' and v_activo is true
                       and v_nombre = 'Paula M Control'
                       and v_nego_memb = v_nego_paula,
        'Paula: membresía admin, activa, con el nombre del negocio embebido');
    perform pg_temp.ok(v_c = 3, 'Paula ve los 3 clientes de su negocio');
    perform pg_temp.ok(v_p = 3, 'Paula ve los 3 productos de su negocio');
    perform pg_temp.ok(v_v = 2, 'Paula ve las 2 ventas de su negocio');
    perform pg_temp.ok(v_i = 2, 'Paula ve los 2 ítems de venta de su negocio');
    perform pg_temp.ok(v_q = 5, 'Paula ve las 5 cuotas de su negocio');
    perform pg_temp.ok(v_g = 3, 'Paula ve los 3 pagos de su negocio');
    perform pg_temp.ok(v_cc = 2, 'Paula ve los 2 cierres de caja de su negocio');
    perform pg_temp.ok(v_ajenas = 0,
        'Paula NO ve ningún cliente del negocio de la otra dueña');
end;
$t$;

-- ============================================================================
-- 5. ALTA DE EMPLEADA Y REVENDEDORA POR LA ADMIN (panel de miembros)
-- ============================================================================
do $t$
declare
    v_nego     uuid;
    v_vistos   bigint;
    v_miembros bigint;
begin
    raise notice '--- 5. Alta de empleada y revendedora por la admin ---';

    select id into v_nego from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

    execute format(
        'insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
         values (%L, %L, %L, true)
         on conflict (negocio_id, usuario_id) do nothing',
        v_nego, '22222222-2222-2222-2222-222222222222', 'empleado'
    );
    execute format(
        'insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
         values (%L, %L, %L, true)
         on conflict (negocio_id, usuario_id) do nothing',
        v_nego, '33333333-3333-3333-3333-333333333333', 'revendedor'
    );

    -- Paula, como admin, ve la lista completa de miembros de su negocio.
    execute 'select count(*) from public.miembros_negocio' into v_vistos;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    select count(*) into v_miembros
      from public.miembros_negocio where negocio_id = v_nego;

    perform pg_temp.ok(v_miembros = 3,
        'Paula dio de alta a la empleada y a la revendedora (3 miembros en el negocio)');
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego
                   and usuario_id = '22222222-2222-2222-2222-222222222222'
                   and rol = 'empleado' and activo),
        'la empleada quedó activa con rol empleado'
    );
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego
                   and usuario_id = '33333333-3333-3333-3333-333333333333'
                   and rol = 'revendedor' and activo),
        'la revendedora quedó activa con rol revendedor'
    );
    perform pg_temp.ok(v_vistos = 3,
        'Paula (admin) ve la lista completa de miembros de su negocio');
end;
$t$;

-- ============================================================================
-- 6. EMPLEADA (mostrador): productos/clientes/ventas/pagos; NUNCA cash_closures
-- ============================================================================
do $t$
declare
    v_nego       uuid;
    v_nego_memb  uuid;
    v_nego_otra  uuid;
    v_rol        text;
    v_nombre     text;
    v_activo     boolean;
    v_miembros   bigint;
    v_visibles   bigint;
    v_c          bigint;
    v_p          bigint;
    v_v          bigint;
    v_i          bigint;
    v_q          bigint;
    v_g          bigint;
    v_cc         bigint;
    v_ajenas     bigint;
    v_ajenas_v   bigint;
    v_filas      bigint;
    v_filas2     bigint;
    v_filas3     bigint;
    v_filas4     bigint;
    v_id_cli     uuid;
    v_id_venta   uuid;
    v_err_cash   text;
    v_err_ajeno  text;
    v_err_mover  text;
    v_stock      bigint;
    v_nombre_cli text;
begin
    raise notice '--- 6. Empleada ---';

    select id into v_nego from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;
    select id into v_nego_otra from public.negocios
     where dueno_id = '55555555-5555-5555-5555-555555555555'
     order by creado_en limit 1;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

    -- 6.1 SELECT exacto del frontend (1 membresía con el negocio embebido).
    execute $q$
        select count(*)
          from (
                select m.id, m.negocio_id, m.rol, m.activo, m.creado_en, n.nombre_negocio
                  from public.miembros_negocio m
                  left join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = auth.uid()
                   and m.activo = true
                 order by m.creado_en
                 limit 1
          ) s
    $q$ into v_miembros;
    execute $q$
        select m.rol::text, n.nombre_negocio, m.activo, m.negocio_id
          from public.miembros_negocio m
          left join public.negocios n on n.id = m.negocio_id
         where m.usuario_id = auth.uid()
           and m.activo = true
         order by m.creado_en
         limit 1
    $q$ into v_rol, v_nombre, v_activo, v_nego_memb;

    -- 6.2 Visibilidad.
    execute 'select count(*) from public.clientes' into v_c;
    execute 'select count(*) from public.productos' into v_p;
    execute 'select count(*) from public.ventas' into v_v;
    execute 'select count(*) from public.venta_items' into v_i;
    execute 'select count(*) from public.cuotas' into v_q;
    execute 'select count(*) from public.pagos' into v_g;
    execute 'select count(*) from public.cash_closures' into v_cc;
    execute format('select count(*) from public.clientes where negocio_id = %L', v_nego_otra)
       into v_ajenas;
    execute format('select count(*) from public.ventas where negocio_id = %L', v_nego_otra)
       into v_ajenas_v;
    execute 'select count(*) from public.miembros_negocio' into v_visibles;

    -- 6.3 Edita un cliente y un producto creados por Paula (user_id de Paula).
    execute format('update public.clientes set nombre = %L where id = %L',
        'María López (editada)', 'c1a00000-0000-4000-8000-000000000001');
    get diagnostics v_filas = row_count;

    execute format('update public.productos set stock_actual = stock_actual + 1 where id = %L',
        'b0d00000-0000-4000-8000-000000000001');
    get diagnostics v_filas2 = row_count;

    -- 6.4 Intenta cambiar el negocio de una fila: debe fallar (RLS + trigger).
    v_err_mover := null;
    begin
        execute format('update public.clientes set negocio_id = %L where id = %L',
            v_nego_otra, 'c1a00000-0000-4000-8000-000000000001');
    exception when others then
        get stacked diagnostics v_err_mover = returned_sqlstate;
    end;

    -- 6.5 Crea un cliente y una venta en su negocio.
    execute format(
        'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
         values (%L, %L, %L, %L) returning id',
        '22222222-2222-2222-2222-222222222222', v_nego,
        'Cliente cargado por empleada', '22222222-2222-2222-2222-222222222222'
    ) into v_id_cli;

    execute format(
        'insert into public.ventas (user_id, negocio_id, cliente_id, total, tipo_pago, cantidad_cuotas)
         values (%L, %L, %L, %s, %L, 1) returning id',
        '22222222-2222-2222-2222-222222222222', v_nego,
        'c1a00000-0000-4000-8000-000000000001', 12345, 'credito'
    ) into v_id_venta;

    -- 6.6 Prohibiciones: cierre de caja y datos de otro negocio.
    v_err_cash := null;
    begin
        execute format(
            'insert into public.cash_closures (user_id, negocio_id, fecha, creado_por)
             values (%L, %L, %L, %L)',
            '22222222-2222-2222-2222-222222222222', v_nego, '2026-11-12',
            '22222222-2222-2222-2222-222222222222'
        );
    exception when others then
        get stacked diagnostics v_err_cash = returned_sqlstate;
    end;

    v_err_ajeno := null;
    begin
        execute format(
            'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
             values (%L, %L, %L, %L)',
            '22222222-2222-2222-2222-222222222222', v_nego_otra,
            'No debería entrar', '22222222-2222-2222-2222-222222222222'
        );
    exception when others then
        get stacked diagnostics v_err_ajeno = returned_sqlstate;
    end;

    -- 6.7 No puede tocar ni borrar datos de otro negocio, ni borrar productos.
    execute format('update public.productos set stock_actual = 1 where id = %L',
        'b2d00000-0000-4000-8000-000000000001');
    get diagnostics v_filas3 = row_count;

    execute format('delete from public.productos where id = %L',
        'b0d00000-0000-4000-8000-000000000001');
    get diagnostics v_filas4 = row_count;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    -- 6.8 Aserciones.
    perform pg_temp.ok(v_miembros = 1,
        'Empleada: el SELECT del frontend devuelve 1 membresía activa');
    perform pg_temp.ok(v_rol = 'empleado' and v_activo is true
                       and v_nombre = 'Paula M Control' and v_nego_memb = v_nego,
        'Empleada: membresía empleado, activa, con el nombre del negocio embebido');
    perform pg_temp.ok(v_c = 3, 'Empleada ve los clientes del negocio');
    perform pg_temp.ok(v_p = 3, 'Empleada ve los productos del negocio');
    perform pg_temp.ok(v_v = 2, 'Empleada ve las ventas del negocio');
    perform pg_temp.ok(v_i = 2, 'Empleada ve los ítems de venta del negocio');
    perform pg_temp.ok(v_q = 5, 'Empleada ve las cuotas del negocio (para poder cobrar)');
    perform pg_temp.ok(v_g = 3, 'Empleada ve los pagos del negocio');
    perform pg_temp.ok(v_cc = 0, 'Empleada NO ve NINGÚN cierre de caja (0 filas)');
    perform pg_temp.ok(v_ajenas = 0 and v_ajenas_v = 0,
        'Empleada NO ve datos del otro negocio');
    perform pg_temp.ok(v_filas = 1,
        'Empleada edita un cliente creado por Paula: 1 fila afectada');
    perform pg_temp.ok(v_filas2 = 1,
        'Empleada edita un producto creado por Paula: 1 fila afectada');
    perform pg_temp.ok(v_err_mover = '42501',
        'Empleada NO puede cambiar negocio_id de una fila a otro negocio (42501)');
    perform pg_temp.ok(v_id_cli is not null,
        'Empleada puede crear clientes en su negocio');
    perform pg_temp.ok(v_id_venta is not null,
        'Empleada puede crear ventas en su negocio');
    perform pg_temp.ok(v_err_cash = '42501',
        'Empleada NO puede crear cierres de caja (42501)');
    perform pg_temp.ok(v_err_ajeno = '42501',
        'Empleada NO puede insertar clientes en otro negocio (42501)');
    perform pg_temp.ok(v_filas3 = 0,
        'Empleada NO puede editar productos de otro negocio (0 filas)');
    perform pg_temp.ok(v_filas4 = 0,
        'Empleada NO puede borrar productos (0 filas)');
    perform pg_temp.ok(v_visibles = 1,
        'Empleada solo ve su propia membresía (no la lista completa)');

    -- Verificación como postgres de lo que realmente quedó guardado.
    select nombre into v_nombre_cli from public.clientes
     where id = 'c1a00000-0000-4000-8000-000000000001';
    perform pg_temp.ok(v_nombre_cli = 'María López (editada)',
        'la edición de la empleada al cliente de Paula quedó guardada');
    select stock_actual into v_stock from public.productos
     where id = 'b0d00000-0000-4000-8000-000000000001';
    perform pg_temp.ok(v_stock = 6,
        'el stock editado por la empleada quedó guardado (5 + 1)');
    perform pg_temp.ok(
        exists (select 1 from public.clientes
                 where id = v_id_cli
                   and user_id = '22222222-2222-2222-2222-222222222222'
                   and creado_por = '22222222-2222-2222-2222-222222222222'
                   and negocio_id = v_nego),
        'el cliente creado por la empleada quedó con su user_id/creado_por y su negocio'
    );
    perform pg_temp.ok(
        exists (select 1 from public.ventas
                 where id = v_id_venta and negocio_id = v_nego),
        'la venta creada por la empleada quedó en el negocio correcto'
    );
    select count(*) into v_c from public.clientes where negocio_id = v_nego;
    select count(*) into v_v from public.ventas where negocio_id = v_nego;
    perform pg_temp.ok(v_c = 4,
        'el negocio de Paula quedó con 4 clientes después del alta de la empleada');
    perform pg_temp.ok(v_v = 3,
        'el negocio de Paula quedó con 3 ventas después del alta de la empleada');
end;
$t$;

-- ============================================================================
-- 7. REVENDEDORA (calle): SOLO sus propios clientes y sus ventas/pagos
-- ============================================================================
do $t$
declare
    v_nego      uuid;
    v_nego_memb uuid;
    v_nego_otra uuid;
    v_rol       text;
    v_nombre    text;
    v_activo    boolean;
    v_miembros  bigint;
    v_c         bigint;
    v_c2        bigint;
    v_p         bigint;
    v_v         bigint;
    v_v2        bigint;
    v_i         bigint;
    v_q         bigint;
    v_g         bigint;
    v_cc        bigint;
    v_ve_c1     bigint;
    v_ve_emp    bigint;
    v_ve_v1     bigint;
    v_id_cli    uuid;
    v_id_venta  uuid;
    v_id_item   uuid;
    v_id_cuota  uuid;
    v_id_pago   uuid;
    v_err_venta text;
    v_err_pago  text;
    v_err_prod  text;
    v_err_cash  text;
    v_err_ajeno text;
    v_err_creado text;
    v_err_mover text;
    v_filas     bigint;
    v_filas_del bigint;
begin
    raise notice '--- 7. Revendedora ---';

    select id into v_nego from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;
    select id into v_nego_otra from public.negocios
     where dueno_id = '55555555-5555-5555-5555-555555555555'
     order by creado_en limit 1;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);

    -- 7.1 SELECT exacto del frontend.
    execute $q$
        select count(*)
          from (
                select m.id, m.negocio_id, m.rol, m.activo, m.creado_en, n.nombre_negocio
                  from public.miembros_negocio m
                  left join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = auth.uid()
                   and m.activo = true
                 order by m.creado_en
                 limit 1
          ) s
    $q$ into v_miembros;
    execute $q$
        select m.rol::text, n.nombre_negocio, m.activo, m.negocio_id
          from public.miembros_negocio m
          left join public.negocios n on n.id = m.negocio_id
         where m.usuario_id = auth.uid()
           and m.activo = true
         order by m.creado_en
         limit 1
    $q$ into v_rol, v_nombre, v_activo, v_nego_memb;

    -- 7.2 Estado inicial: productos sí, clientes/ventas propios todavía no.
    execute 'select count(*) from public.clientes' into v_c;
    execute 'select count(*) from public.productos' into v_p;
    execute 'select count(*) from public.ventas' into v_v;
    execute 'select count(*) from public.venta_items' into v_i;
    execute 'select count(*) from public.cuotas' into v_q;
    execute 'select count(*) from public.pagos' into v_g;
    execute 'select count(*) from public.cash_closures' into v_cc;
    execute format('select count(*) from public.clientes where id = %L',
        'c1a00000-0000-4000-8000-000000000001') into v_ve_c1;
    execute 'select count(*) from public.clientes where nombre = ''Cliente cargado por empleada'' '
       into v_ve_emp;
    execute format('select count(*) from public.ventas where id = %L',
        'f1e00000-0000-4000-8000-000000000001') into v_ve_v1;

    -- 7.3 Crea su propio cliente, venta, ítem, cuota y pago.
    execute format(
        'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
         values (%L, %L, %L, %L) returning id',
        '33333333-3333-3333-3333-333333333333', v_nego,
        'Cliente de la revendedora', '33333333-3333-3333-3333-333333333333'
    ) into v_id_cli;

    execute format(
        'insert into public.ventas (user_id, negocio_id, cliente_id, total, tipo_pago, cantidad_cuotas)
         values (%L, %L, %L, %s, %L, 1) returning id',
        '33333333-3333-3333-3333-333333333333', v_nego, v_id_cli, 5000, 'contado'
    ) into v_id_venta;

    execute format(
        'insert into public.venta_items (user_id, negocio_id, venta_id, nombre_producto,
                                         cantidad, precio_unitario, subtotal)
         values (%L, %L, %L, %L, 1, %s, %s) returning id',
        '33333333-3333-3333-3333-333333333333', v_nego, v_id_venta,
        'Producto de la revendedora', 5000, 5000
    ) into v_id_item;

    execute format(
        'insert into public.cuotas (user_id, negocio_id, venta_id, numero_cuota, monto, fecha_vencimiento)
         values (%L, %L, %L, 1, %s, %L) returning id',
        '33333333-3333-3333-3333-333333333333', v_nego, v_id_venta, 5000, '2026-12-01'
    ) into v_id_cuota;

    execute format(
        'insert into public.pagos (user_id, negocio_id, cuota_id, venta_id, monto, metodo_pago)
         values (%L, %L, %L, %L, %s, %L) returning id',
        '33333333-3333-3333-3333-333333333333', v_nego, v_id_cuota, v_id_venta, 5000, 'efectivo'
    ) into v_id_pago;

    execute 'select count(*) from public.clientes' into v_c2;
    execute 'select count(*) from public.ventas' into v_v2;

    -- 7.4 Prohibiciones.
    v_err_venta := null;
    begin
        execute format(
            'insert into public.ventas (user_id, negocio_id, cliente_id, total, tipo_pago, cantidad_cuotas)
             values (%L, %L, %L, %s, %L, 1)',
            '33333333-3333-3333-3333-333333333333', v_nego,
            'c1a00000-0000-4000-8000-000000000001', 999, 'credito'
        );
    exception when others then
        get stacked diagnostics v_err_venta = returned_sqlstate;
    end;

    v_err_pago := null;
    begin
        execute format(
            'insert into public.pagos (user_id, negocio_id, cuota_id, venta_id, monto, metodo_pago)
             values (%L, %L, %L, %L, %s, %L)',
            '33333333-3333-3333-3333-333333333333', v_nego,
            'c0700000-0000-4000-8000-000000000003',
            'f1e00000-0000-4000-8000-000000000001', 70000, 'efectivo'
        );
    exception when others then
        get stacked diagnostics v_err_pago = returned_sqlstate;
    end;

    v_err_prod := null;
    begin
        execute format(
            'insert into public.productos (user_id, negocio_id, nombre, precio_venta)
             values (%L, %L, %L, %s)',
            '33333333-3333-3333-3333-333333333333', v_nego, 'Producto revendedora', 100
        );
    exception when others then
        get stacked diagnostics v_err_prod = returned_sqlstate;
    end;

    v_err_cash := null;
    begin
        execute format(
            'insert into public.cash_closures (user_id, negocio_id, fecha, creado_por)
             values (%L, %L, %L, %L)',
            '33333333-3333-3333-3333-333333333333', v_nego, '2026-11-12',
            '33333333-3333-3333-3333-333333333333'
        );
    exception when others then
        get stacked diagnostics v_err_cash = returned_sqlstate;
    end;

    v_err_ajeno := null;
    begin
        execute format(
            'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
             values (%L, %L, %L, %L)',
            '33333333-3333-3333-3333-333333333333', v_nego_otra,
            'No debería entrar', '33333333-3333-3333-3333-333333333333'
        );
    exception when others then
        get stacked diagnostics v_err_ajeno = returned_sqlstate;
    end;

    v_err_creado := null;
    begin
        execute format(
            'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
             values (%L, %L, %L, %L)',
            '33333333-3333-3333-3333-333333333333', v_nego,
            'Cliente con creado_por ajeno', '11111111-1111-1111-1111-111111111111'
        );
    exception when others then
        get stacked diagnostics v_err_creado = returned_sqlstate;
    end;

    -- 7.5 No puede editar/borrar clientes ajenos ni mover los propios de negocio.
    execute format('update public.clientes set telefono = %L where id = %L',
        '000', 'c1a00000-0000-4000-8000-000000000001');
    get diagnostics v_filas = row_count;

    v_err_mover := null;
    begin
        execute format('update public.clientes set negocio_id = %L where id = %L',
            v_nego_otra, v_id_cli);
    exception when others then
        get stacked diagnostics v_err_mover = returned_sqlstate;
    end;

    execute format('delete from public.clientes where id = %L', v_id_cli);
    get diagnostics v_filas_del = row_count;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    -- 7.6 Aserciones.
    perform pg_temp.ok(v_miembros = 1,
        'Revendedora: el SELECT del frontend devuelve 1 membresía activa');
    perform pg_temp.ok(v_rol = 'revendedor' and v_activo is true
                       and v_nombre = 'Paula M Control' and v_nego_memb = v_nego,
        'Revendedora: membresía revendedor, activa, con el nombre del negocio embebido');
    perform pg_temp.ok(v_c = 0,
        'Revendedora NO ve clientes al inicio (0 filas: no creó ninguno)');
    perform pg_temp.ok(v_p = 3,
        'Revendedora ve los productos del negocio (solo lectura)');
    perform pg_temp.ok(v_v = 0 and v_i = 0 and v_q = 0 and v_g = 0,
        'Revendedora NO ve ventas/ítems/cuotas/pagos ajenos al inicio');
    perform pg_temp.ok(v_cc = 0,
        'Revendedora NO ve NINGÚN cierre de caja (0 filas)');
    perform pg_temp.ok(v_ve_c1 = 0,
        'Revendedora NO ve el cliente de Paula');
    perform pg_temp.ok(v_ve_emp = 0,
        'Revendedora NO ve el cliente cargado por la empleada');
    perform pg_temp.ok(v_ve_v1 = 0,
        'Revendedora NO ve la venta de Paula');
    perform pg_temp.ok(v_c2 = 1,
        'Revendedora ve SOLO su propio cliente después de crearlo (1 fila)');
    perform pg_temp.ok(v_v2 = 1,
        'Revendedora ve SOLO su propia venta después de crearla (1 fila)');
    perform pg_temp.ok(v_id_cli is not null and v_id_venta is not null
                       and v_id_item is not null and v_id_cuota is not null
                       and v_id_pago is not null,
        'Revendedora puede crear cliente, venta, ítem, cuota y pago de su cliente');
    perform pg_temp.ok(v_err_venta = '42501',
        'Revendedora NO puede crear una venta para un cliente de Paula (42501)');
    perform pg_temp.ok(v_err_pago = '42501',
        'Revendedora NO puede crear un pago sobre una venta de Paula (42501)');
    perform pg_temp.ok(v_err_prod = '42501',
        'Revendedora NO puede crear productos (42501)');
    perform pg_temp.ok(v_err_cash = '42501',
        'Revendedora NO puede crear cierres de caja (42501)');
    perform pg_temp.ok(v_err_ajeno = '42501',
        'Revendedora NO puede insertar clientes en otro negocio (42501)');
    perform pg_temp.ok(v_err_creado = '42501',
        'Revendedora NO puede crear un cliente con creado_por de otra cuenta (42501)');
    perform pg_temp.ok(v_filas = 0,
        'Revendedora NO puede editar el cliente de Paula (0 filas)');
    perform pg_temp.ok(v_err_mover = '42501',
        'Revendedora NO puede mover su cliente a otro negocio (42501)');
    perform pg_temp.ok(v_filas_del = 0,
        'Revendedora NO puede borrar clientes (0 filas)');

    perform pg_temp.ok(
        exists (select 1 from public.clientes
                 where id = v_id_cli
                   and user_id = '33333333-3333-3333-3333-333333333333'
                   and creado_por = '33333333-3333-3333-3333-333333333333'
                   and negocio_id = v_nego),
        'el cliente de la revendedora quedó con su creado_por y su negocio'
    );
    perform pg_temp.ok(
        exists (select 1 from public.ventas where id = v_id_venta and negocio_id = v_nego)
        and exists (select 1 from public.cuotas where id = v_id_cuota and negocio_id = v_nego)
        and exists (select 1 from public.pagos where id = v_id_pago and negocio_id = v_nego)
        and exists (select 1 from public.venta_items where id = v_id_item and negocio_id = v_nego),
        'venta, ítem, cuota y pago de la revendedora quedaron en el negocio correcto'
    );
end;
$t$;

-- ============================================================================
-- 8. SUPERADMIN: SOLO negocios y miembros_negocio (0 filas de datos)
-- ============================================================================
do $t$
declare
    v_nego      uuid;
    v_negocios  bigint;
    v_miembros  bigint;
    v_c         bigint;
    v_p         bigint;
    v_v         bigint;
    v_i         bigint;
    v_q         bigint;
    v_g         bigint;
    v_cc        bigint;
    v_err_self  text;
    v_id_memb   uuid;
    v_filas_del bigint;
begin
    raise notice '--- 8. Superadmin ---';

    select id into v_nego from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);

    execute 'select count(*) from public.clientes' into v_c;
    execute 'select count(*) from public.productos' into v_p;
    execute 'select count(*) from public.ventas' into v_v;
    execute 'select count(*) from public.venta_items' into v_i;
    execute 'select count(*) from public.cuotas' into v_q;
    execute 'select count(*) from public.pagos' into v_g;
    execute 'select count(*) from public.cash_closures' into v_cc;
    execute 'select count(*) from public.negocios' into v_negocios;
    execute 'select count(*) from public.miembros_negocio' into v_miembros;

    -- No puede autoasignarse admin en el negocio de Paula (evita escalada).
    v_err_self := null;
    begin
        execute format(
            'insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
             values (%L, %L, %L, true)',
            v_nego, '44444444-4444-4444-4444-444444444444', 'admin'
        );
    exception when others then
        get stacked diagnostics v_err_self = returned_sqlstate;
    end;

    -- Sí puede gestionar la membresía de OTRA cuenta.
    execute format(
        'insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
         values (%L, %L, %L, true) returning id',
        v_nego, '55555555-5555-5555-5555-555555555555', 'revendedor'
    ) into v_id_memb;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_c = 0, 'Superadmin: 0 filas en clientes');
    perform pg_temp.ok(v_p = 0, 'Superadmin: 0 filas en productos');
    perform pg_temp.ok(v_v = 0, 'Superadmin: 0 filas en ventas');
    perform pg_temp.ok(v_i = 0, 'Superadmin: 0 filas en venta_items');
    perform pg_temp.ok(v_q = 0, 'Superadmin: 0 filas en cuotas');
    perform pg_temp.ok(v_g = 0, 'Superadmin: 0 filas en pagos');
    perform pg_temp.ok(v_cc = 0, 'Superadmin: 0 filas en cash_closures');
    perform pg_temp.ok(v_negocios = 2, 'Superadmin ve los 2 negocios existentes');
    perform pg_temp.ok(v_miembros = 4, 'Superadmin ve las 4 membresías existentes');
    perform pg_temp.ok(v_err_self = '42501',
        'Superadmin NO puede autoasignarse admin en un negocio ajeno (42501)');
    perform pg_temp.ok(v_id_memb is not null,
        'Superadmin SÍ puede gestionar la membresía de otra cuenta');

    -- La membresía creada por el superadmin existe, y luego la borra.
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where id = v_id_memb
                   and negocio_id = v_nego
                   and usuario_id = '55555555-5555-5555-5555-555555555555'
                   and rol = 'revendedor'),
        'la membresía gestionada por el superadmin quedó guardada'
    );

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
    execute format('delete from public.miembros_negocio where id = %L', v_id_memb);
    get diagnostics v_filas_del = row_count;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_filas_del = 1,
        'Superadmin puede borrar la membresía que gestiona (1 fila)');
    perform pg_temp.ok(
        not exists (select 1 from public.miembros_negocio where id = v_id_memb),
        'la membresía de prueba del superadmin quedó eliminada'
    );
end;
$t$;

-- ============================================================================
-- 9. OTRA DUEÑA (55555555): aislamiento total entre negocios
-- ============================================================================
do $t$
declare
    v_nego      uuid;
    v_nego_paula uuid;
    v_rol       text;
    v_nombre    text;
    v_activo    boolean;
    v_miembros  bigint;
    v_c         bigint;
    v_p         bigint;
    v_v         bigint;
    v_i         bigint;
    v_q         bigint;
    v_g         bigint;
    v_cc        bigint;
    v_ve_c1     bigint;
    v_ve_v1     bigint;
    v_err       text;
begin
    raise notice '--- 9. Otra dueña (aislamiento entre negocios) ---';

    select id into v_nego from public.negocios
     where dueno_id = '55555555-5555-5555-5555-555555555555'
     order by creado_en limit 1;
    select id into v_nego_paula from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"55555555-5555-5555-5555-555555555555","role":"authenticated"}', true);

    execute $q$
        select count(*)
          from (
                select m.id, m.negocio_id, m.rol, m.activo, m.creado_en, n.nombre_negocio
                  from public.miembros_negocio m
                  left join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = auth.uid()
                   and m.activo = true
                 order by m.creado_en
                 limit 1
          ) s
    $q$ into v_miembros;
    execute $q$
        select m.rol::text, n.nombre_negocio, m.activo
          from public.miembros_negocio m
          left join public.negocios n on n.id = m.negocio_id
         where m.usuario_id = auth.uid()
           and m.activo = true
         order by m.creado_en
         limit 1
    $q$ into v_rol, v_nombre, v_activo;

    execute 'select count(*) from public.clientes' into v_c;
    execute 'select count(*) from public.productos' into v_p;
    execute 'select count(*) from public.ventas' into v_v;
    execute 'select count(*) from public.venta_items' into v_i;
    execute 'select count(*) from public.cuotas' into v_q;
    execute 'select count(*) from public.pagos' into v_g;
    execute 'select count(*) from public.cash_closures' into v_cc;

    execute format('select count(*) from public.clientes where id = %L',
        'c1a00000-0000-4000-8000-000000000001') into v_ve_c1;
    execute format('select count(*) from public.ventas where id = %L',
        'f1e00000-0000-4000-8000-000000000001') into v_ve_v1;

    v_err := null;
    begin
        execute format(
            'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
             values (%L, %L, %L, %L)',
            '55555555-5555-5555-5555-555555555555', v_nego_paula,
            'No debería entrar', '55555555-5555-5555-5555-555555555555'
        );
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_miembros = 1,
        'Otra dueña: el SELECT del frontend devuelve su membresía');
    perform pg_temp.ok(v_rol = 'admin' and v_activo is true
                       and v_nombre = 'Otras Ventas',
        'Otra dueña: membresía admin con el nombre de SU negocio');
    perform pg_temp.ok(v_c = 1 and v_p = 1 and v_v = 1 and v_i = 1
                       and v_q = 1 and v_g = 1 and v_cc = 1,
        'Otra dueña ve exactamente sus propios datos (7 tablas)');
    perform pg_temp.ok(v_ve_c1 = 0,
        'Otra dueña NO ve el cliente de Paula (aislamiento)');
    perform pg_temp.ok(v_ve_v1 = 0,
        'Otra dueña NO ve la venta de Paula (aislamiento)');
    perform pg_temp.ok(v_err = '42501',
        'Otra dueña NO puede insertar datos en el negocio de Paula (42501)');
end;
$t$;

-- ============================================================================
-- 10. INTRUSA (6666): primer ingreso — crea su negocio y queda admin
-- ============================================================================
do $t$
declare
    v_nego_paula uuid;
    v_id_nego    uuid;
    v_id_memb    uuid;
    v_id_cli     uuid;
    v_rol        text;
    v_nombre     text;
    v_activo     boolean;
    v_c          bigint;
    v_p          bigint;
    v_v          bigint;
    v_i          bigint;
    v_q          bigint;
    v_g          bigint;
    v_cc         bigint;
    v_negocios   bigint;
    v_miembros   bigint;
    v_miembros2  bigint;
    v_miembros3  bigint;
    v_ve_c1      bigint;
    v_err_ajeno  text;
    v_err_ajeno2 text;
    v_dueno      uuid;
begin
    raise notice '--- 10. Intrusa (6666): sin negocio → crea el suyo ---';

    select id into v_nego_paula from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;

    -- 10.1 Antes de crear su negocio: 0 filas en TODO.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
    execute 'select count(*) from public.clientes' into v_c;
    execute 'select count(*) from public.productos' into v_p;
    execute 'select count(*) from public.ventas' into v_v;
    execute 'select count(*) from public.venta_items' into v_i;
    execute 'select count(*) from public.cuotas' into v_q;
    execute 'select count(*) from public.pagos' into v_g;
    execute 'select count(*) from public.cash_closures' into v_cc;
    execute 'select count(*) from public.negocios' into v_negocios;
    execute 'select count(*) from public.miembros_negocio' into v_miembros;
    execute $q$
        select count(*)
          from (
                select m.id, m.negocio_id, m.rol, m.activo, m.creado_en, n.nombre_negocio
                  from public.miembros_negocio m
                  left join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = auth.uid()
                   and m.activo = true
                 order by m.creado_en
                 limit 1
          ) s
    $q$ into v_miembros2;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_c = 0 and v_p = 0 and v_v = 0 and v_i = 0
                       and v_q = 0 and v_g = 0 and v_cc = 0,
        'Intrusa sin negocio: 0 filas en las 7 tablas de datos');
    perform pg_temp.ok(v_negocios = 0 and v_miembros = 0,
        'Intrusa sin negocio: no ve ningún negocio ni membresía');
    perform pg_temp.ok(v_miembros2 = 0,
        'Intrusa sin negocio: el SELECT del frontend devuelve 0 filas');

    -- 10.2 Crea su negocio (primer ingreso del frontend) → trigger la hace admin.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
    execute format(
        'insert into public.negocios (nombre_negocio, dueno_id)
         values (%L, auth.uid()) returning id',
        'Negocio nuevo'
    ) into v_id_nego;

    execute 'select count(*) from public.negocios' into v_negocios;
    execute 'select count(*) from public.miembros_negocio' into v_miembros;
    execute $q$
        select m.rol::text, n.nombre_negocio, m.activo
          from public.miembros_negocio m
          join public.negocios n on n.id = m.negocio_id
         where m.usuario_id = auth.uid()
           and m.activo = true
         order by m.creado_en
         limit 1
    $q$ into v_rol, v_nombre, v_activo;

    -- 10.3 Puede cargar datos en SU negocio y sigue sin ver los de Paula.
    execute format(
        'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
         values (%L, %L, %L, %L) returning id',
        '66666666-6666-6666-6666-666666666666', v_id_nego,
        'Cliente de la intrusa', '66666666-6666-6666-6666-666666666666'
    ) into v_id_cli;
    execute 'select count(*) from public.clientes' into v_c;
    execute format('select count(*) from public.clientes where id = %L',
        'c1a00000-0000-4000-8000-000000000001') into v_ve_c1;

    v_err_ajeno := null;
    begin
        execute format(
            'insert into public.clientes (user_id, negocio_id, nombre, creado_por)
             values (%L, %L, %L, %L)',
            '66666666-6666-6666-6666-666666666666', v_nego_paula,
            'No debería entrar', '66666666-6666-6666-6666-666666666666'
        );
    exception when others then
        get stacked diagnostics v_err_ajeno = returned_sqlstate;
    end;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_id_nego is not null,
        'Intrusa: el INSERT en negocios con dueno_id = auth.uid() funciona');
    perform pg_temp.ok(v_negocios = 1 and v_miembros = 1,
        'Intrusa: el trigger le creó 1 negocio y 1 membresía');
    perform pg_temp.ok(v_rol = 'admin' and v_activo is true and v_nombre = 'Negocio nuevo',
        'Intrusa quedó como admin activa de su negocio (trigger de alta)');
    perform pg_temp.ok(v_id_cli is not null and v_c = 1,
        'Intrusa puede cargar clientes en SU negocio');
    perform pg_temp.ok(v_ve_c1 = 0,
        'Intrusa NO ve datos del negocio de Paula (aislamiento)');
    perform pg_temp.ok(v_err_ajeno = '42501',
        'Intrusa NO puede insertar clientes en el negocio de Paula (42501)');

    select dueno_id into v_dueno from public.negocios where id = v_id_nego;
    perform pg_temp.ok(v_dueno = '66666666-6666-6666-6666-666666666666',
        'el negocio de la intrusa quedó con ella como dueña');

    -- 10.4 Camino alternativo (negocio propio sin membresía): insert directo.
    delete from public.miembros_negocio
     where negocio_id = v_id_nego
       and usuario_id = '66666666-6666-6666-6666-666666666666';

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);

    execute format(
        'insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
         values (%L, auth.uid(), %L, true) returning id',
        v_id_nego, 'admin'
    ) into v_id_memb;
    execute 'select count(*) from public.miembros_negocio' into v_miembros3;

    v_err_ajeno2 := null;
    begin
        execute format(
            'insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
             values (%L, %L, %L, true)',
            v_nego_paula, '66666666-6666-6666-6666-666666666666', 'admin'
        );
    exception when others then
        get stacked diagnostics v_err_ajeno2 = returned_sqlstate;
    end;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_id_memb is not null and v_miembros3 = 1,
        'Intrusa puede re-crear su propia membresía admin (policy es_dueno_negocio)');
    perform pg_temp.ok(v_err_ajeno2 = '42501',
        'Intrusa NO puede insertarse como admin en el negocio de Paula (42501)');
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_id_nego
                   and usuario_id = '66666666-6666-6666-6666-666666666666'
                   and rol = 'admin' and activo),
        'la membresía re-creada de la intrusa quedó admin y activa'
    );
end;
$t$;

-- ============================================================================
-- 11. TRIGGER DE TENANT: una fila no se puede mudar de negocio
-- ============================================================================
do $t$
declare
    v_nego       uuid;
    v_nego_otra  uuid;
    v_err        text;
    v_negocio_fila uuid;
begin
    raise notice '--- 11. Trigger protector de tenant (movimiento entre negocios) ---';

    select id into v_nego from public.negocios
     where dueno_id = '11111111-1111-1111-1111-111111111111'
     order by creado_en limit 1;
    select id into v_nego_otra from public.negocios
     where dueno_id = '55555555-5555-5555-5555-555555555555'
     order by creado_en limit 1;

    -- Escenario: una cuenta empleada en DOS negocios. La RLS le permitiría
    -- mover una fila entre ambos (es miembro de los dos); el trigger lo bloquea.
    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_nego_otra, '22222222-2222-2222-2222-222222222222', 'empleado', true)
    on conflict (negocio_id, usuario_id) do nothing;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

    v_err := null;
    begin
        execute format('update public.clientes set negocio_id = %L where id = %L',
            v_nego_otra, 'c1a00000-0000-4000-8000-000000000001');
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    select negocio_id into v_negocio_fila
      from public.clientes where id = 'c1a00000-0000-4000-8000-000000000001';

    perform pg_temp.ok(v_err = '42501',
        'el trigger mt_proteger_tenant impide mover una fila a otro negocio (42501)');
    perform pg_temp.ok(v_negocio_fila = v_nego,
        'la fila quedó en su negocio original después del intento');

    -- Limpieza del escenario.
    delete from public.miembros_negocio
     where negocio_id = v_nego_otra
       and usuario_id = '22222222-2222-2222-2222-222222222222';
end;
$t$;

-- ============================================================================
-- 12. SESIÓN NO AUTENTICADA (anon): no ve nada
-- ============================================================================
do $t$
declare
    v_c        bigint;
    v_p        bigint;
    v_negocios bigint;
    v_miembros bigint;
begin
    raise notice '--- 12. Sesión no autenticada (anon) ---';

    execute 'set local role anon';
    perform set_config('request.jwt.claims', '{}', true);
    execute 'select count(*) from public.clientes' into v_c;
    execute 'select count(*) from public.productos' into v_p;
    execute 'select count(*) from public.negocios' into v_negocios;
    execute 'select count(*) from public.miembros_negocio' into v_miembros;
    execute 'reset role';

    perform pg_temp.ok(v_c = 0 and v_p = 0,
        'anon: 0 filas en clientes y productos');
    perform pg_temp.ok(v_negocios = 0 and v_miembros = 0,
        'anon: 0 filas en negocios y miembros_negocio');
end;
$t$;

-- ============================================================================
-- 13. RESUMEN FINAL: TODO OK
-- ============================================================================
do $t$
declare
    v_total bigint;
begin
    select count(*) into v_total from pg_temp.mt_checks;
    if v_total < 150 then
        raise exception 'Se ejecutaron solo % verificaciones; se esperaban al menos 150', v_total;
    end if;
    raise notice '============================================================';
    raise notice 'MATRIZ RLS MULTI-TENANT: % verificaciones aprobadas', v_total;
    raise notice 'TODO OK';
    raise notice '============================================================';
end;
$t$;

select 'TODO OK — matriz RLS multi-tenant verificada (' ||
       (select count(*) from pg_temp.mt_checks) || ' aserciones)' as resultado;
