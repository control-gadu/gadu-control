-- ============================================================================
-- VERIFICACIÓN QA E2E — FASE 37.1
-- ============================================================================
-- Requiere haber ejecutado fase37-qa-seed.sql.
--
-- Los UUID de Auth NO son fijos: los busca por email. Cambiá los cuatro
-- emails de configuración si usaste otras cuentas QA en el seed.
--
-- NO hace ROLLBACK: los datos del seed quedan disponibles para verlos en la app.
-- ============================================================================

begin;

do $qa$
declare
    -- Deben coincidir con los emails configurados en fase37-qa-seed.sql.
    v_owner_email    text := 'paula@test.local';
    v_empleada_email text := 'empleada@test.local';
    v_rev1_email     text := 'revendedora@test.local';
    v_rev2_email     text := 'otra@test.local';

    v_negocio uuid;
    v_admin uuid;
    v_empleada uuid;
    v_rev1 uuid;
    v_rev2 uuid;

    v_clientes bigint;
    v_ventas bigint;
    v_cierres bigint;
    v_rendimiento jsonb;
    v_diferencia numeric;
begin
    -- IDs reales de Auth, sin hardcodear UUID.
    select id into v_admin
      from auth.users
     where lower(email) = lower(v_owner_email)
     limit 1;

    select id into v_empleada
      from auth.users
     where lower(email) = lower(v_empleada_email)
     limit 1;

    select id into v_rev1
      from auth.users
     where lower(email) = lower(v_rev1_email)
     limit 1;

    select id into v_rev2
      from auth.users
     where lower(email) = lower(v_rev2_email)
     limit 1;

    if v_admin is null or v_empleada is null or v_rev1 is null or v_rev2 is null then
        raise exception 'Faltan cuentas QA. Creá en Auth: %, %, %, %',
            v_owner_email, v_empleada_email, v_rev1_email, v_rev2_email;
    end if;

    select id into v_negocio
      from public.negocios
     where slug = 'boutique-qa-test'
     limit 1;

    if v_negocio is null then
        raise exception 'No existe el tenant QA. Ejecutá fase37-qa-seed.sql primero.';
    end if;

    execute 'set local role authenticated';

    -- ------------------------------------------------------------------
    -- ADMIN: ve todo el tenant y el cierre de caja.
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text,
        true
    );

    execute format(
        'select count(*) from public.clientes where negocio_id = %L',
        v_negocio
    ) into v_clientes;

    execute format(
        'select count(*) from public.ventas where negocio_id = %L',
        v_negocio
    ) into v_ventas;

    execute format(
        'select count(*) from public.cash_closures where negocio_id = %L',
        v_negocio
    ) into v_cierres;

    if v_clientes <> 10 or v_ventas <> 10 or v_cierres <> 1 then
        raise exception
            'Admin QA: esperaba 10 clientes/10 ventas/1 cierre, obtuvo %/%/%',
            v_clientes, v_ventas, v_cierres;
    end if;

    -- ------------------------------------------------------------------
    -- EMPLEADA: ve clientes/ventas del negocio, pero NO caja.
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_empleada, 'role', 'authenticated')::text,
        true
    );

    execute format(
        'select count(*) from public.clientes where negocio_id = %L',
        v_negocio
    ) into v_clientes;

    execute format(
        'select count(*) from public.ventas where negocio_id = %L',
        v_negocio
    ) into v_ventas;

    execute format(
        'select count(*) from public.cash_closures where negocio_id = %L',
        v_negocio
    ) into v_cierres;

    if v_clientes <> 10 or v_ventas <> 10 or v_cierres <> 0 then
        raise exception
            'Empleada QA: esperaba 10/10/0, obtuvo %/%/%',
            v_clientes, v_ventas, v_cierres;
    end if;

    -- ------------------------------------------------------------------
    -- REVENDEDORA 1: sólo sus 3 clientes y 3 ventas.
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev1, 'role', 'authenticated')::text,
        true
    );

    execute format(
        'select count(*) from public.clientes where negocio_id = %L',
        v_negocio
    ) into v_clientes;

    execute format(
        'select count(*) from public.ventas where negocio_id = %L',
        v_negocio
    ) into v_ventas;

    if v_clientes <> 3 or v_ventas <> 3 then
        raise exception
            'Rev1 QA: esperaba 3/3, obtuvo %/%',
            v_clientes, v_ventas;
    end if;

    -- ------------------------------------------------------------------
    -- REVENDEDORA 2: sólo sus 3 clientes y 3 ventas + comisión.
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev2, 'role', 'authenticated')::text,
        true
    );

    execute format(
        'select count(*) from public.clientes where negocio_id = %L',
        v_negocio
    ) into v_clientes;

    execute format(
        'select count(*) from public.ventas where negocio_id = %L',
        v_negocio
    ) into v_ventas;

    if v_clientes <> 3 or v_ventas <> 3 then
        raise exception
            'Rev2 QA: esperaba 3/3, obtuvo %/%',
            v_clientes, v_ventas;
    end if;

    v_rendimiento := public.calcular_rendimiento_revendedora(v_rev2);

    if (v_rendimiento->>'ventas_totales')::numeric <> 165000 then
        raise exception
            'Comisión QA: ventas esperadas 165000, obtuvo %',
            v_rendimiento->>'ventas_totales';
    end if;

    if (v_rendimiento->>'comision')::numeric <> 16500 then
        raise exception
            'Comisión QA: comisión esperada 16500, obtuvo %',
            v_rendimiento->>'comision';
    end if;

    -- ------------------------------------------------------------------
    -- ADMIN: cierre de caja con faltante de $500.
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_admin, 'role', 'authenticated')::text,
        true
    );

    execute format(
        'select diferencia from public.cash_closures where negocio_id = %L',
        v_negocio
    ) into v_diferencia;

    if v_diferencia <> -500 then
        raise exception
            'Caja QA: diferencia esperada -500, obtuvo %',
            v_diferencia;
    end if;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    raise notice
        'TODO OK — Admin 10/10/1, Empleada 10/10/0, Rev1 3/3, Rev2 3/3, comisión 16500, caja -500.';
end;
$qa$;

-- COMMIT: los datos del tenant QA quedan visibles en la app.
commit;
