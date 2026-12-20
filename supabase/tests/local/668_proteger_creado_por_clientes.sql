-- ============================================================================
-- 668_proteger_creado_por_clientes.sql — A-6 (sólo .pgtest)
-- ============================================================================
-- Requiere la migración 20270142150000_proteger_creado_por_clientes.sql.
-- SOLO entorno local .pgtest. Todo corre dentro de BEGIN/ROLLBACK.
--
-- Verifica:
--   * empleada NO puede reasignar cartera (cambiar creado_por → 42501);
--   * empleada SÍ edita el teléfono con creado_por intacto;
--   * empleada NO puede crear con creado_por ajeno (42501);
--   * empleada SÍ crea con creado_por = auth.uid();
--   * revendedora NO puede reasignar (42501);
--   * dueña SÍ reasigna;
--   * backend sin auth.uid() (postgres) puede reasignar.
-- ============================================================================

begin;
set client_min_messages = notice;

do $qa$
declare
    v_owner   uuid := gen_random_uuid();
    v_emp     uuid := gen_random_uuid();
    v_rev_a   uuid := gen_random_uuid();
    v_rev_b   uuid := gen_random_uuid();
    v_neg     uuid;
    v_cli     uuid;
    v_cli_emp uuid;
    v_err     text;
    v_autor   uuid;
    v_tel     text;
begin
    -- ------------------------------------------------------------------
    -- 0. Fixtures (como postgres: auth.uid() aún es NULL)
    -- ------------------------------------------------------------------
    insert into auth.users (id, email)
    values
        (v_owner, 'f172-owner@test.local'),
        (v_emp,   'f172-empleada@test.local'),
        (v_rev_a, 'f172-rev-a@test.local'),
        (v_rev_b, 'f172-rev-b@test.local');

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner, 'QA A-6 cartera', 'f172-cartera')
    returning id into v_neg;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values
        (v_neg, v_emp, 'empleado', true),
        (v_neg, v_rev_a, 'revendedor', true),
        (v_neg, v_rev_b, 'revendedor', true);

    insert into public.clientes (user_id, negocio_id, nombre, telefono, creado_por)
    values (v_rev_a, v_neg, 'Cliente de A', '111', v_rev_a)
    returning id into v_cli;

    -- ------------------------------------------------------------------
    -- 1. Empleada NO puede reasignar la cartera (UPDATE creado_por)
    -- ------------------------------------------------------------------
    execute 'set local role authenticated';
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_emp::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    v_err := null;
    begin
        update public.clientes set creado_por = v_rev_b where id = v_cli;
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err is distinct from '42501' then
        execute 'reset role';
        raise exception 'A-6 FALLÓ: empleada pudo reasignar cartera (sqlstate %)',
            coalesce(v_err, 'sin error');
    end if;

    select creado_por into v_autor from public.clientes where id = v_cli;
    if v_autor is distinct from v_rev_a then
        execute 'reset role';
        raise exception 'A-6 FALLÓ: creado_por cambió pese al rechazo';
    end if;

    -- ------------------------------------------------------------------
    -- 2. Empleada sigue pudiendo editar datos con creado_por intacto
    -- ------------------------------------------------------------------
    update public.clientes set telefono = '222' where id = v_cli;
    select telefono, creado_por into v_tel, v_autor
      from public.clientes where id = v_cli;
    if v_tel is distinct from '222' or v_autor is distinct from v_rev_a then
        execute 'reset role';
        raise exception 'A-6 FALLÓ: la empleada no pudo editar el teléfono o se movió la autoría';
    end if;

    -- ------------------------------------------------------------------
    -- 3. INSERT con creado_por ajeno → 42501
    -- ------------------------------------------------------------------
    v_err := null;
    begin
        insert into public.clientes (user_id, negocio_id, nombre, creado_por)
        values (v_emp, v_neg, 'Cliente con autoría ajena', v_rev_b);
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err is distinct from '42501' then
        execute 'reset role';
        raise exception 'A-6 FALLÓ: empleada creó un cliente con creado_por ajeno (sqlstate %)',
            coalesce(v_err, 'sin error');
    end if;

    -- ------------------------------------------------------------------
    -- 4. INSERT con creado_por = auth.uid() → OK
    -- ------------------------------------------------------------------
    insert into public.clientes (user_id, negocio_id, nombre, creado_por)
    values (v_emp, v_neg, 'Cliente de la empleada', v_emp)
    returning id into v_cli_emp;
    if v_cli_emp is null then
        execute 'reset role';
        raise exception 'A-6 FALLÓ: empleada no pudo crear un cliente propio';
    end if;

    -- ------------------------------------------------------------------
    -- 5. Revendedora NO puede reasignar (USING/WITH CHECK + trigger → 42501)
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev_a::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    v_err := null;
    begin
        update public.clientes set creado_por = v_rev_b where id = v_cli;
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err is distinct from '42501' then
        execute 'reset role';
        raise exception 'A-6 FALLÓ: la revendedora pudo reasignar cartera (sqlstate %)',
            coalesce(v_err, 'sin error');
    end if;

    -- ------------------------------------------------------------------
    -- 6. Dueña SÍ puede reasignar
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    update public.clientes set creado_por = v_rev_b where id = v_cli;
    select creado_por into v_autor from public.clientes where id = v_cli;
    if v_autor is distinct from v_rev_b then
        execute 'reset role';
        raise exception 'A-6 FALLÓ: la dueña no pudo reasignar la cartera';
    end if;

    -- ------------------------------------------------------------------
    -- 7. Backend sin auth.uid() (postgres) puede reasignar (bypass)
    -- ------------------------------------------------------------------
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    update public.clientes set creado_por = v_rev_a where id = v_cli;
    select creado_por into v_autor from public.clientes where id = v_cli;
    if v_autor is distinct from v_rev_a then
        raise exception 'A-6 FALLÓ: el backend (auth.uid() null) no pudo reasignar';
    end if;

    raise notice 'TODO OK — A-6: clientes.creado_por protegido (empleada 42501, dueña y backend OK)';
end
$qa$;

rollback;
