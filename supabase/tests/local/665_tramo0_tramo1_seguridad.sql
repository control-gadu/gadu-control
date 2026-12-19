-- ============================================================================
-- 665_tramo0_tramo1_seguridad.sql — Fases 165–168 (sólo .pgtest)
-- ============================================================================
-- Verifica comportamiento real de los fixes de los tramos 0/1:
--   F-02 INSERT sin negocio_id: f19 enmascara costo y f98 bloquea el tope.
--   F-03 empleada no puede cambiar activo/pausado_por_plan; dueña sí.
--   F-11 reactivar miembro respeta el cupo y no cuenta al target.
--   F-13 mis_productos_pausados / reactivar / limpiar usan 300 con crédito Pro.
--   F-14 admin_guardar_prueba_pro_global rechaza motivo nulo/vacío.
--
-- Corre en una transacción y hace ROLLBACK. No ejecutar contra Supabase.
-- ============================================================================

begin;
set client_min_messages = notice;

do $qa$
declare
    v_owner_cost   uuid := gen_random_uuid();
    v_emp_cost     uuid := gen_random_uuid();
    v_owner_limit  uuid := gen_random_uuid();
    v_emp_limit    uuid := gen_random_uuid();
    v_owner_team   uuid := gen_random_uuid();
    v_emp_a        uuid := gen_random_uuid();
    v_emp_b        uuid := gen_random_uuid();
    v_owner_credit uuid := gen_random_uuid();
    v_super        uuid := gen_random_uuid();
    v_neg_cost     uuid;
    v_neg_limit    uuid;
    v_neg_team     uuid;
    v_neg_credit   uuid;
    v_prod         uuid;
    v_neg_guardado uuid;
    v_costo        numeric;
    v_res          jsonb;
    v_bloqueado    boolean;
    v_activo       boolean;
    v_limite       integer;
    v_pausado      uuid;
begin
    -- ------------------------------------------------------------------
    -- 0. Fixtures
    -- ------------------------------------------------------------------
    insert into auth.users (id, email)
    values
        (v_owner_cost, 'f165-owner-cost@test.local'),
        (v_emp_cost, 'f165-emp-cost@test.local'),
        (v_owner_limit, 'f165-owner-limit@test.local'),
        (v_emp_limit, 'f165-emp-limit@test.local'),
        (v_owner_team, 'f165-owner-team@test.local'),
        (v_emp_a, 'f165-emp-a@test.local'),
        (v_emp_b, 'f165-emp-b@test.local'),
        (v_owner_credit, 'f165-owner-credit@test.local'),
        (v_super, 'f165-super@test.local');

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_cost, 'QA F165 costo', 'f165-costo')
    returning id into v_neg_cost;
    perform public.f4_asegurar_suscripcion(v_neg_cost);
    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_neg_cost, v_emp_cost, 'empleado', true);

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_limit, 'QA F165 tope', 'f165-tope')
    returning id into v_neg_limit;
    perform public.f4_asegurar_suscripcion(v_neg_limit);
    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_neg_limit, v_emp_limit, 'empleado', true);

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_team, 'QA F165 equipo', 'f165-equipo')
    returning id into v_neg_team;
    perform public.f4_asegurar_suscripcion(v_neg_team);
    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values
        (v_neg_team, v_emp_a, 'empleado', true),
        (v_neg_team, v_emp_b, 'empleado', false);

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_credit, 'QA F165 crédito', 'f165-credito')
    returning id into v_neg_credit;
    perform public.f4_asegurar_suscripcion(v_neg_credit);
    update public.suscripciones
       set pro_credito_desde = timezone('utc'::text, now()),
           pro_credito_hasta = timezone('utc'::text, now()) + interval '10 days'
     where negocio_id = v_neg_credit;

    -- 30 activos para el tope Freemium (insert explícito, como dueña).
    perform set_config('request.jwt.claim.sub', v_owner_limit::text, true);
    insert into public.productos (
        user_id, negocio_id, nombre, categoria, precio_costo, precio_venta,
        stock_actual, activo
    )
    select v_owner_limit, v_neg_limit, 'QA F165 tope ' || i, 'QA', 100, 200, 1, true
      from generate_series(1, 30) as i;

    -- ------------------------------------------------------------------
    -- 1. F-02/F19: empleada inserta SIN negocio_id y con costo 99999.
    --    El trigger debe resolver el tenant y enmascarar el costo a 0.
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_emp_cost::text, true);
    insert into public.productos (
        user_id, nombre, categoria, precio_costo, precio_venta,
        stock_actual, activo
    )
    values (v_emp_cost, 'QA F165 sin tenant', 'QA', 99999, 1000, 1, true)
    returning id, negocio_id, precio_costo
      into v_prod, v_neg_guardado, v_costo;

    if v_neg_guardado is distinct from v_neg_cost then
        raise exception 'F-02 FALLÓ: el INSERT sin negocio_id no resolvió el tenant (vino %)', v_neg_guardado;
    end if;
    if v_costo is distinct from 0 then
        raise exception 'F-02 FALLÓ: la empleada pudo fijar precio_costo=%', v_costo;
    end if;
    raise notice 'OK: F-02/F19 resuelve tenant y enmascara costo en INSERT sin negocio_id';

    -- ------------------------------------------------------------------
    -- 2. F-02/F98: dueña intenta el producto 31 SIN negocio_id.
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_owner_limit::text, true);
    v_bloqueado := false;
    begin
        insert into public.productos (
            user_id, nombre, categoria, precio_venta, stock_actual, activo
        )
        values (v_owner_limit, 'QA F165 extra sin tenant', 'QA', 200, 1, true);
    exception
        when others then
            if position('plan_limite_productos' in sqlerrm) > 0 then
                v_bloqueado := true;
            else
                raise;
            end if;
    end;
    if not v_bloqueado then
        raise exception 'F-02 FALLÓ: el producto 31 sin negocio_id no fue bloqueado';
    end if;
    raise notice 'OK: F-02/F98 bloquea el 31 aunque el INSERT no mande negocio_id';

    -- ------------------------------------------------------------------
    -- 3. F-03: empleada intenta baja lógica; después lo hace la dueña.
    -- ------------------------------------------------------------------
    select id into v_prod
      from public.productos
     where negocio_id = v_neg_limit and activo = true
     order by created_at, id
     limit 1;

    perform set_config('request.jwt.claim.sub', v_emp_limit::text, true);
    v_bloqueado := false;
    begin
        update public.productos
           set activo = false
         where id = v_prod;
        v_bloqueado := false;
    exception
        when others then
            v_bloqueado := position('solo_admin_puede_cambiar_estado_producto' in sqlerrm) > 0;
            if not v_bloqueado then raise; end if;
    end;
    if not v_bloqueado then
        raise exception 'F-03 FALLÓ: la empleada pudo cambiar activo';
    end if;
    select activo into v_activo from public.productos where id = v_prod;
    if v_activo is not true then
        raise exception 'F-03 FALLÓ: el producto quedó inactivo';
    end if;

    perform set_config('request.jwt.claim.sub', v_owner_limit::text, true);
    update public.productos set activo = false where id = v_prod;
    select activo into v_activo from public.productos where id = v_prod;
    if v_activo is not false then
        raise exception 'F-03 FALLÓ: la dueña no pudo dar de baja';
    end if;
    raise notice 'OK: F-03 empleada bloqueada; dueña puede dar de baja';

    -- ------------------------------------------------------------------
    -- 4. F-11: reactivar empleada B con A ya activa (Freemium 1 empleada).
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_owner_team::text, true);
    v_res := public.cambiar_estado_miembro(v_emp_b, true, v_neg_team);
    if coalesce((v_res->>'ok')::boolean, true)
       or (v_res->>'motivo') is distinct from 'limite_empleados' then
        raise exception 'F-11 FALLÓ: reactivar B debió dar limite_empleados: %', v_res;
    end if;
    select activo into v_activo
      from public.miembros_negocio
     where negocio_id = v_neg_team and usuario_id = v_emp_b;
    if v_activo is not false then
        raise exception 'F-11 FALLÓ: B quedó activa pese al tope';
    end if;
    raise notice 'OK: F-11 reactivar miembro respeta cupo y no cuenta al target';

    -- ------------------------------------------------------------------
    -- 5. F-13: crédito Pro con 30 activos + 1 pausado.
    -- ------------------------------------------------------------------
    -- Los 30 activos se insertan con dueña para que F19 no interfiera.
    perform set_config('request.jwt.claim.sub', v_owner_credit::text, true);
    insert into public.productos (
        user_id, negocio_id, nombre, categoria, precio_costo, precio_venta,
        stock_actual, activo
    )
    select v_owner_credit, v_neg_credit, 'QA F165 crédito ' || i, 'QA', 100, 200, 1, true
      from generate_series(1, 30) as i;
    insert into public.productos (
        user_id, negocio_id, nombre, categoria, precio_costo, precio_venta,
        stock_actual, activo, pausado_por_plan
    )
    values (v_owner_credit, v_neg_credit, 'QA F165 pausado', 'QA', 100, 200, 1, false, true)
    returning id into v_pausado;

    v_res := public.mis_productos_pausados(v_neg_credit);
    v_limite := (v_res->>'limite')::integer;
    if v_limite <> 300 then
        raise exception 'F-13 FALLÓ: mis_productos_pausados devolvió límite % (esperado 300)', v_limite;
    end if;

    v_res := public.reactivar_producto_pausado(v_pausado, null, v_neg_credit);
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'F-13 FALLÓ: reactivar con crédito Pro fue rechazado: %', v_res;
    end if;
    if (v_res->>'limite')::integer <> 300 then
        raise exception 'F-13 FALLÓ: reactivar devolvió límite %', v_res->>'limite';
    end if;

    -- limpiar_excedentes: con 31 activos + un nuevo pausado, debe reactivarlo
    -- al haber cupo de sobra (tope 300).
    insert into public.productos (
        user_id, negocio_id, nombre, categoria, precio_costo, precio_venta,
        stock_actual, activo, pausado_por_plan
    )
    values (v_owner_credit, v_neg_credit, 'QA F165 limpiar', 'QA', 100, 200, 1, false, true)
    returning id into v_pausado;
    perform public.limpiar_excedentes_productos(v_neg_credit);
    if not exists (
        select 1 from public.productos
         where id = v_pausado and activo = true and not pausado_por_plan
    ) then
        raise exception 'F-13 FALLÓ: limpiar_excedentes no reactivó con crédito Pro';
    end if;
    raise notice 'OK: F-13 mis/reactivar/limpiar usan crédito Pro 300';

    -- ------------------------------------------------------------------
    -- 6. F-14: switch global exige motivo en servidor (AAL2).
    -- ------------------------------------------------------------------
    insert into public.usuarios (user_id, email, rol)
    values (v_super, 'f165-super@test.local', 'superadmin')
    on conflict (user_id) do update set rol = 'superadmin';
    perform set_config('request.jwt.claim.sub', v_super::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', 'f165-super@test.local', 'aal', 'aal1')::text,
        true
    );
    v_res := public.admin_marcar_plan_pro(gen_random_uuid(), true);
    if coalesce((v_res->>'ok')::boolean, true)
       or (v_res->>'motivo') is distinct from 'no_superadmin' then
        raise exception 'F-01 FALLÓ: admin_marcar_plan_pro aal1 fue aceptado: %', v_res;
    end if;
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', 'f165-super@test.local', 'aal', 'aal2')::text,
        true
    );

    v_res := public.admin_guardar_prueba_pro_global(true, null);
    if coalesce((v_res->>'ok')::boolean, true)
       or (v_res->>'motivo') is distinct from 'motivo_invalido' then
        raise exception 'F-14 FALLÓ: motivo NULL fue aceptado: %', v_res;
    end if;
    v_res := public.admin_guardar_prueba_pro_global(true, '   ');
    if coalesce((v_res->>'ok')::boolean, true)
       or (v_res->>'motivo') is distinct from 'motivo_invalido' then
        raise exception 'F-14 FALLÓ: motivo vacío fue aceptado: %', v_res;
    end if;
    v_res := public.admin_guardar_prueba_pro_global(true, repeat('x', 201));
    if coalesce((v_res->>'ok')::boolean, true)
       or (v_res->>'motivo') is distinct from 'motivo_invalido' then
        raise exception 'F-14 FALLÓ: motivo >200 fue aceptado: %', v_res;
    end if;
    v_res := public.admin_guardar_prueba_pro_global(true, 'QA F165');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'F-14 FALLÓ: motivo válido fue rechazado: %', v_res;
    end if;
    raise notice 'OK: F-14 switch global valida motivo nulo/vacío/>200 y acepta uno válido';

    raise notice 'TODO OK — 665 tramo 0/1 (F-02, F-03, F-11, F-13, F-14)';
end
$qa$;

rollback;
