-- ============================================================================
-- 640_boveda_pin_negocio.sql · VERIFICACIÓN LOCAL F-01
-- ============================================================================
-- Requiere 20270141900000_boveda_pin_por_negocio.sql.
-- SOLO .pgtest. BEGIN/ROLLBACK.
--
-- Verifica que un dueño con dos negocios:
--   * usa el PIN correcto por negocio;
--   * el PIN de A no valida contra B;
--   * sin p_negocio_id y con dos negocios admin se rechaza por ambigüedad;
--   * un tercero sin membresía no puede consultar el PIN de A.
-- ============================================================================

begin;

do $qa$
declare
    v_owner uuid := 'b6400000-0000-4000-8000-000000000001';
    v_otro  uuid := 'b6400000-0000-4000-8000-000000000002';
    v_a     uuid;
    v_b     uuid;
    v_res   jsonb;
begin
    insert into auth.users (id, email) values
        (v_owner, 'f640-owner@test.local'),
        (v_otro, 'f640-otro@test.local')
    on conflict (id) do nothing;

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner, 'F640 Negocio A', 'f640-negocio-a-' || left(v_owner::text, 8))
    returning id into v_a;

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner, 'F640 Negocio B', 'f640-negocio-b-' || left(v_owner::text, 8))
    returning id into v_b;

    update public.negocios
       set pin_seguridad = crypt('1234', gen_salt('bf'))
     where id = v_a;
    update public.negocios
       set pin_seguridad = crypt('5678', gen_salt('bf'))
     where id = v_b;

    execute 'set local role authenticated';
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_owner::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );

    v_res := public.estado_pin_seguridad(p_negocio_id => v_a);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true
       or coalesce((v_res ->> 'has_pin')::boolean, false) is not true then
        raise exception 'F640: estado de PIN de A incorrecto: %', v_res;
    end if;

    v_res := public.verificar_pin_seguridad(
        p_pin => '1234', p_negocio_id => v_a
    );
    if coalesce((v_res ->> 'ok')::boolean, false) is not true
       or coalesce((v_res ->> 'valido')::boolean, false) is not true then
        raise exception 'F640: PIN de A no valida contra A: %', v_res;
    end if;

    v_res := public.verificar_pin_seguridad(
        p_pin => '1234', p_negocio_id => v_b
    );
    if coalesce((v_res ->> 'valido')::boolean, false) is true then
        raise exception 'F640: el PIN de A validó contra B';
    end if;

    v_res := public.verificar_pin_seguridad(
        p_pin => '5678', p_negocio_id => v_b
    );
    if coalesce((v_res ->> 'valido')::boolean, false) is not true then
        raise exception 'F640: PIN de B no valida contra B: %', v_res;
    end if;

    -- Sin negocio explícito y con dos negocios admin: no debe elegir el primero.
    v_res := public.verificar_pin_seguridad(p_pin => '1234');
    if v_res ->> 'motivo' <> 'negocio_requerido' then
        raise exception 'F640: falta rechazo por ambigüedad: %', v_res;
    end if;

    -- Cambiar el PIN de A no toca el PIN de B.
    v_res := public.actualizar_pin_seguridad(
        p_nuevo_pin => '4321', p_negocio_id => v_a
    );
    if coalesce((v_res ->> 'ok')::boolean, false) is not true then
        raise exception 'F640: no se pudo cambiar PIN de A: %', v_res;
    end if;

    v_res := public.verificar_pin_seguridad(
        p_pin => '4321', p_negocio_id => v_a
    );
    if coalesce((v_res ->> 'valido')::boolean, false) is not true then
        raise exception 'F640: PIN nuevo de A no valida: %', v_res;
    end if;

    v_res := public.verificar_pin_seguridad(
        p_pin => '5678', p_negocio_id => v_b
    );
    if coalesce((v_res ->> 'valido')::boolean, false) is not true then
        raise exception 'F640: cambiar A alteró PIN de B';
    end if;

    -- Un usuario sin membresía admin no puede operar el negocio A.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_otro::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );
    v_res := public.verificar_pin_seguridad(
        p_pin => '4321', p_negocio_id => v_a
    );
    if v_res ->> 'motivo' <> 'no_autorizado' then
        raise exception 'F640: usuario ajeno obtuvo acceso al PIN: %', v_res;
    end if;

    raise notice 'TODO OK — F-01 PIN por negocio verificado';
    execute 'reset role';
end;
$qa$;

rollback;
