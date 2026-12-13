-- ============================================================================
-- 612_negocio_dueno_guard.sql — VERIFICACIÓN LOCAL G0
-- ============================================================================
-- SOLO `.pgtest`. Requiere 20270141700000_negocio_dueno_guard.sql.
-- Admin, dueño, marca transaccional, service_role y auditoría.
-- ============================================================================

begin;

create table if not exists pg_temp.g0_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.g0_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.g0_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e3000000-0000-4000-8000-000000000001';
    v_b uuid := 'e3000000-0000-4000-8000-000000000002';
    v_c uuid := 'e3000000-0000-4000-8000-000000000003';
    v_owner uuid := '11111111-1111-1111-1111-111111111111';
    v_admin uuid := '22222222-2222-2222-2222-222222222222';
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA G0 A', v_owner),
        (v_b, 'QA G0 B', v_owner),
        (v_c, 'QA G0 Service', v_owner);

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values
        (v_a, v_admin, 'admin', true),
        (v_b, v_admin, 'admin', true)
    on conflict (negocio_id, usuario_id) do update
        set rol = 'admin', activo = true;
end
$fixture$;

do $test$
declare
    v_a uuid := 'e3000000-0000-4000-8000-000000000001';
    v_b uuid := 'e3000000-0000-4000-8000-000000000002';
    v_c uuid := 'e3000000-0000-4000-8000-000000000003';
    v_owner uuid := '11111111-1111-1111-1111-111111111111';
    v_admin uuid := '22222222-2222-2222-2222-222222222222';
    v_err text;
    v_dueno uuid;
    v_audit integer;
    v_detalle jsonb;
begin
    -- 1. Admin no dueño: UPDATE directo rechazado.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', v_admin),
        true
    );

    v_err := null;
    begin
        update public.negocios set dueno_id = v_admin where id = v_a;
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.g0_ok(v_err = '42501',
        'un admin no dueño no puede cambiar dueno_id');
    perform pg_temp.g0_ok(
        (select dueno_id from public.negocios where id = v_a) = v_owner,
        'el dueño de A no cambió tras el rechazo'
    );

    -- 2. Dueño actual: UPDATE directo sin marca también rechazado.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', v_owner),
        true
    );

    v_err := null;
    begin
        update public.negocios set dueno_id = v_admin where id = v_a;
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.g0_ok(v_err = '42501',
        'el dueño tampoco puede cambiar dueno_id sin la RPC');
    perform pg_temp.g0_ok(
        (select dueno_id from public.negocios where id = v_a) = v_owner,
        'el rechazo del dueño no alteró la titularidad'
    );

    -- 3. La marca sola no alcanza para un admin no dueño.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', v_admin),
        true
    );
    perform set_config('gadu.transferencia_titularidad', '1', true);
    v_err := null;
    begin
        update public.negocios set dueno_id = v_admin where id = v_a;
    exception when sqlstate '42501' then v_err := sqlstate;
    end;
    perform pg_temp.g0_ok(v_err = '42501',
        'la marca no permite transferir a un admin no dueño');
    perform set_config('gadu.transferencia_titularidad', '', true);

    -- 4. UPDATE normal de otras columnas sigue funcionando.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', v_admin),
        true
    );
    update public.negocios
       set nombre_negocio = 'QA G0 A renombrado'
     where id = v_a;
    perform pg_temp.g0_ok(
        (select nombre_negocio from public.negocios where id = v_a)
        = 'QA G0 A renombrado',
        'un admin puede editar columnas no sensibles'
    );
    perform pg_temp.g0_ok(
        (select dueno_id from public.negocios where id = v_a) = v_owner,
        'editar el nombre no cambia dueno_id'
    );

    -- 5. Dueño + marca transaccional: cambio permitido y auditado.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', v_owner),
        true
    );
    perform set_config('gadu.transferencia_titularidad', '1', true);
    update public.negocios set dueno_id = v_admin where id = v_b;

    select dueno_id into v_dueno from public.negocios where id = v_b;
    perform pg_temp.g0_ok(v_dueno = v_admin,
        'dueño + marca autorizada transfiere B');

    select count(*) into v_audit
      from public.audit_log
     where accion = 'negocio_titularidad'
       and entidad_id = v_b::text;
    perform pg_temp.g0_ok(v_audit = 1,
        'el cambio de titularidad queda auditado');

    select detalle into v_detalle
      from public.audit_log
     where accion = 'negocio_titularidad'
       and entidad_id = v_b::text
     order by creado_en desc
     limit 1;
    perform pg_temp.g0_ok(
        v_detalle->>'dueno_anterior' = v_owner::text
        and v_detalle->>'dueno_nuevo' = v_admin::text,
        'la auditoría guarda dueño anterior y nuevo'
    );
    perform pg_temp.g0_ok(
        not (v_detalle ? 'pin')
        and not (v_detalle ? 'token')
        and not (v_detalle ? 'secreto'),
        'la auditoría no guarda PIN, token ni secretos'
    );

    -- 6. service_role puede ejecutar mantenimiento explícito.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"service_role"}', v_owner),
        true
    );
    update public.negocios set dueno_id = v_admin where id = v_c;
    perform pg_temp.g0_ok(
        (select dueno_id from public.negocios where id = v_c) = v_admin,
        'service_role conserva la vía de mantenimiento'
    );
end
$test$;

rollback;
