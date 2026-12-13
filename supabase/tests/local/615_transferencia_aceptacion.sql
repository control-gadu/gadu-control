-- ============================================================================
-- 615_transferencia_aceptacion.sql — VERIFICACIÓN LOCAL G3
-- ============================================================================
-- SOLO `.pgtest`. Requiere 20270141730000_transferencia_aceptacion.sql.
-- Aceptación válida, comprador incorrecto, expiración, plan inválido y doble.
-- ============================================================================

begin;

create table if not exists pg_temp.g3_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.g3_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.g3_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e5100000-0000-4000-8000-000000000001';
    v_b uuid := 'e5100000-0000-4000-8000-000000000002';
    v_c uuid := 'e5100000-0000-4000-8000-000000000003';
    v_free uuid;
    v_pro uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA G3 A', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA G3 B', '11111111-1111-1111-1111-111111111111'),
        (v_c, 'QA G3 C', '11111111-1111-1111-1111-111111111111');

    select id into v_free from public.planes where codigo = 'freemium' limit 1;
    select id into v_pro from public.planes where codigo = 'pro' limit 1;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);
    perform public.f4_asegurar_suscripcion(v_c);

    update public.suscripciones
       set plan_id = v_pro, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id in (v_a, v_b, v_c);

    update public.negocios
       set pin_contabilidad = '1234'
     where id = v_a;

    insert into public.invitaciones_pendientes (
        negocio_id, email, rol, creado_por
    ) values (
        v_a, 'empleada@test.local', 'empleado',
        '11111111-1111-1111-1111-111111111111'
    );
end
$fixture$;

do $test$
declare
    v_a uuid := 'e5100000-0000-4000-8000-000000000001';
    v_b uuid := 'e5100000-0000-4000-8000-000000000002';
    v_c uuid := 'e5100000-0000-4000-8000-000000000003';
    v_seller uuid := '11111111-1111-1111-1111-111111111111';
    v_buyer uuid := '22222222-2222-2222-2222-222222222222';
    v_oferta_a uuid;
    v_oferta_b uuid;
    v_oferta_c uuid;
    v_res jsonb;
    v_dueno uuid;
    v_estado text;
    v_audit integer;
    v_detalle jsonb;
    v_opts jsonb := '{"catalogo":true,"clientes":true,"landing":true,"consentimiento_clientes":true}'::jsonb;
begin
    -- Ofertas A, B y C como vendedor.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","email":"paula@test.local","role":"authenticated"}',
        true
    );

    v_res := public.iniciar_transferencia_negocio(v_a, 'buyer@test.local', v_opts);
    v_oferta_a := (v_res->>'transferencia_id')::uuid;
    v_res := public.iniciar_transferencia_negocio(v_b, 'buyer@test.local', v_opts);
    v_oferta_b := (v_res->>'transferencia_id')::uuid;
    v_res := public.iniciar_transferencia_negocio(v_c, 'otro@test.local', v_opts);
    v_oferta_c := (v_res->>'transferencia_id')::uuid;

    perform pg_temp.g3_ok(
        v_oferta_a is not null and v_oferta_b is not null and v_oferta_c is not null,
        'se crean tres ofertas pendientes'
    );

    -- Aceptación válida de A por el comprador.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","email":"buyer@test.local","role":"authenticated"}',
        true
    );
    v_res := public.aceptar_transferencia_negocio(v_oferta_a);

    perform pg_temp.g3_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'estado' = 'aceptada',
        'el comprador acepta la oferta'
    );
    select dueno_id into v_dueno from public.negocios where id = v_a;
    perform pg_temp.g3_ok(v_dueno = v_buyer, 'A cambia de dueño al comprador');
    perform pg_temp.g3_ok(
        not exists (
            select 1 from public.miembros_negocio
             where negocio_id = v_a and usuario_id = v_seller and activo
        ),
        'la membresía del vendedor queda inactiva'
    );
    perform pg_temp.g3_ok(
        exists (
            select 1 from public.miembros_negocio
             where negocio_id = v_a and usuario_id = v_buyer and activo and rol = 'admin'
        ),
        'el comprador queda como admin activo'
    );
    perform pg_temp.g3_ok(
        (select pin_contabilidad from public.negocios where id = v_a) is null,
        'el PIN del vendedor se limpia'
    );
    perform pg_temp.g3_ok(
        (select count(*) from public.invitaciones_pendientes
          where negocio_id = v_a and not usado) = 0,
        'las invitaciones pendientes se revocan'
    );

    select estado into v_estado
      from public.negocio_transferencias where id = v_oferta_a;
    perform pg_temp.g3_ok(
        v_estado = 'aceptada'
        and (select comprador_id from public.negocio_transferencias where id = v_oferta_a) = v_buyer
        and (select aceptado_en from public.negocio_transferencias where id = v_oferta_a) is not null
        and (select corte_en from public.negocio_transferencias where id = v_oferta_a) is not null,
        'la oferta queda aceptada con comprador, corte y aceptado_en'
    );
    perform pg_temp.g3_ok(
        exists (select 1 from auth.users where id = v_seller)
        and exists (select 1 from auth.users where id = v_buyer),
        'no se borran las cuentas auth de las partes'
    );

    select count(*) into v_audit
      from public.audit_log
     where accion = 'negocio_transferencia_aceptada'
       and entidad_id = v_oferta_a::text;
    perform pg_temp.g3_ok(v_audit = 1, 'la aceptación queda auditada');
    select detalle into v_detalle
      from public.audit_log
     where accion = 'negocio_transferencia_aceptada'
       and entidad_id = v_oferta_a::text
     order by creado_en desc limit 1;
    perform pg_temp.g3_ok(
        not (v_detalle ? 'pin') and not (v_detalle ? 'token'),
        'la auditoría de aceptación no guarda PIN ni tokens'
    );

    -- Doble aceptación.
    v_res := public.aceptar_transferencia_negocio(v_oferta_a);
    perform pg_temp.g3_ok(v_res->>'motivo' = 'no_pendiente',
        'no se acepta dos veces la misma oferta');

    -- Comprador incorrecto sobre B.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","email":"otro@test.local","role":"authenticated"}',
        true
    );
    v_res := public.aceptar_transferencia_negocio(v_oferta_b);
    perform pg_temp.g3_ok(v_res->>'motivo' = 'no_comprador',
        'un comprador distinto no puede aceptar B');
    perform pg_temp.g3_ok(
        (select dueno_id from public.negocios where id = v_b) = v_seller,
        'B conserva el dueño tras comprador incorrecto'
    );

    -- Expiración de C.
    update public.negocio_transferencias
       set expira_en = timezone('utc'::text, now()) - interval '1 minute'
     where id = v_oferta_c;
    perform set_config(
        'request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","email":"otro@test.local","role":"authenticated"}',
        true
    );
    v_res := public.aceptar_transferencia_negocio(v_oferta_c);
    perform pg_temp.g3_ok(v_res->>'motivo' = 'expirada',
        'una oferta vencida no se acepta');
    perform pg_temp.g3_ok(
        (select estado from public.negocio_transferencias where id = v_oferta_c) = 'expirada'
        and (select dueno_id from public.negocios where id = v_c) = v_seller,
        'la oferta vencida queda expirada y no cambia dueño'
    );

    -- Plan inválido sobre B (sigue pendiente).
    update public.suscripciones
       set plan_id = (select id from public.planes where codigo = 'freemium' limit 1),
           estado = 'activo'
     where negocio_id = v_b;
    perform set_config(
        'request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","email":"buyer@test.local","role":"authenticated"}',
        true
    );
    v_res := public.aceptar_transferencia_negocio(v_oferta_b);
    perform pg_temp.g3_ok(v_res->>'motivo' = 'plan_no_elegible',
        'si el plan deja de ser elegible no se acepta');
    perform pg_temp.g3_ok(
        (select dueno_id from public.negocios where id = v_b) = v_seller,
        'B conserva el dueño tras plan inválido'
    );
end
$test$;

rollback;
