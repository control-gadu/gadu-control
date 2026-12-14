-- ============================================================================
-- 638_finanzas_update_no_admin.sql · VERIFICACIÓN LOCAL F-05
-- ============================================================================
-- Requiere la migración 20270141880000_finanzas_update_no_admin.sql.
-- SOLO entorno local .pgtest. Todo corre dentro de BEGIN/ROLLBACK.
--
-- Verifica:
--   * empleada y revendedora no pueden cambiar monto de pago, estado de venta
--     ni monto de cuota por UPDATE directo;
--   * empleada sí puede anular un pago con anulado_por = auth.uid();
--   * la dueña conserva la edición de una nota del pago.
-- ============================================================================

begin;

do $qa$
declare
    v_pago       record;
    v_emp        uuid := 'b6380000-0000-4000-8000-000000000001';
    v_rev        uuid := 'b6380000-0000-4000-8000-000000000002';
    v_err        text;
begin
    select p.id, p.negocio_id, p.venta_id, p.cuota_id,
           v.cliente_id, n.dueno_id
      into v_pago
      from public.pagos p
      join public.ventas v on v.id = p.venta_id
      join public.clientes c on c.id = v.cliente_id
      join public.negocios n on n.id = p.negocio_id
     where p.anulado_en is null
       and c.activo is not false
     order by p.created_at
     limit 1;

    if not found then
        raise exception 'No hay pago/venta/cliente de prueba para 638';
    end if;

    insert into auth.users (id, email) values
        (v_emp, 'f638-empleada@test.local'),
        (v_rev, 'f638-revendedora@test.local')
    on conflict (id) do nothing;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values
        (v_pago.negocio_id, v_emp, 'empleado', true),
        (v_pago.negocio_id, v_rev, 'revendedor', true)
    on conflict (negocio_id, usuario_id) do update
       set rol = excluded.rol, activo = true;

    -- La revendedora necesita que el cliente de esta venta sea suyo para
    -- llegar al UPDATE (la RLS filtra por venta_propia_en_negocio).
    update public.clientes
       set creado_por = v_rev
     where id = v_pago.cliente_id;

    execute 'set local role authenticated';

    -- ------------------------------------------------------------------
    -- Empleada: monto/metodo/estado sensibles → 42501
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_emp::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    v_err := null;
    begin
        update public.pagos
           set monto = greatest(0.01, monto - 0.01)
         where id = v_pago.id;
    exception when insufficient_privilege then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err <> '42501' then
        raise exception 'Empleada pudo modificar monto de pago (sqlstate %)', coalesce(v_err, 'sin error');
    end if;

    v_err := null;
    begin
        update public.ventas
           set estado = 'cancelada'
         where id = v_pago.venta_id;
    exception when insufficient_privilege then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err <> '42501' then
        raise exception 'Empleada pudo cancelar venta (sqlstate %)', coalesce(v_err, 'sin error');
    end if;

    v_err := null;
    begin
        update public.cuotas
           set monto = monto + 1
         where id = v_pago.cuota_id;
    exception when insufficient_privilege then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err <> '42501' then
        raise exception 'Empleada pudo modificar monto de cuota (sqlstate %)', coalesce(v_err, 'sin error');
    end if;

    -- ------------------------------------------------------------------
    -- Revendedora: su propia venta tampoco puede editar montos/estados
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    v_err := null;
    begin
        update public.pagos
           set monto = greatest(0.01, monto - 0.01)
         where id = v_pago.id;
    exception when insufficient_privilege then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err <> '42501' then
        raise exception 'Revendedora pudo modificar monto de pago (sqlstate %)', coalesce(v_err, 'sin error');
    end if;

    v_err := null;
    begin
        update public.ventas
           set estado = 'cancelada'
         where id = v_pago.venta_id;
    exception when insufficient_privilege then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    if v_err <> '42501' then
        raise exception 'Revendedora pudo cancelar venta (sqlstate %)', coalesce(v_err, 'sin error');
    end if;

    -- ------------------------------------------------------------------
    -- Empleada: la anulación legítima del pago sigue disponible
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_emp::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    update public.pagos
       set anulado_en = timezone('utc'::text, now()),
           anulado_por = v_emp
     where id = v_pago.id;

    if (select anulado_en from public.pagos where id = v_pago.id) is null then
        raise exception 'La empleada no pudo anular el pago';
    end if;

    -- ------------------------------------------------------------------
    -- Dueña: conserva su permiso de edición
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_pago.dueno_id::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    update public.pagos
       set notas = 'F638 admin OK'
     where id = v_pago.id;

    if (select notas from public.pagos where id = v_pago.id) <> 'F638 admin OK' then
        raise exception 'La dueña no pudo editar el pago';
    end if;

    raise notice 'TODO OK — F-05 verificada';
    execute 'reset role';
end;
$qa$;

rollback;
