-- ============================================================================
-- 614_negocio_transferencias_oferta.sql â€” VERIFICACIÃ“N LOCAL G2
-- ============================================================================
-- SOLO `.pgtest`. Requiere 20270141720000_negocio_transferencias_oferta.sql.
-- Oferta/cancelaciÃ³n, validaciones, caja abierta y auditorÃ­a.
-- ============================================================================

begin;

create table if not exists pg_temp.g2_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.g2_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÃ“ la verificaciÃ³n: %', p_mensaje;
    end if;
    insert into pg_temp.g2_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e4100000-0000-4000-8000-000000000001';
    v_b uuid := 'e4100000-0000-4000-8000-000000000002';
    v_c uuid := 'e4100000-0000-4000-8000-000000000003';
    v_d uuid := 'e4100000-0000-4000-8000-000000000004';
    v_e uuid := 'e4100000-0000-4000-8000-000000000005';
    v_f uuid := 'e4100000-0000-4000-8000-000000000006';
    v_free uuid;
    v_pro uuid;
    v_premium uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA G2 A', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA G2 B', '11111111-1111-1111-1111-111111111111'),
        (v_c, 'QA G2 Freemium', '11111111-1111-1111-1111-111111111111'),
        (v_d, 'QA G2 Trial', '11111111-1111-1111-1111-111111111111'),
        (v_e, 'QA G2 Vencido', '11111111-1111-1111-1111-111111111111'),
        (v_f, 'QA G2 Founder', '11111111-1111-1111-1111-111111111111');

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_a, '22222222-2222-2222-2222-222222222222', 'admin', true)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = true;

    select id into v_free from public.planes where codigo = 'freemium' limit 1;
    select id into v_pro from public.planes where codigo = 'pro' limit 1;
    select id into v_premium from public.planes where codigo = 'premium' limit 1;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);
    perform public.f4_asegurar_suscripcion(v_c);
    perform public.f4_asegurar_suscripcion(v_d);
    perform public.f4_asegurar_suscripcion(v_e);
    perform public.f4_asegurar_suscripcion(v_f);

    update public.suscripciones
       set plan_id = v_pro, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id in (v_a, v_b);

    update public.suscripciones
       set plan_id = v_free, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_c;

    update public.suscripciones
       set plan_id = v_free, estado = 'activo', es_lifetime = false,
           pro_trial_hasta = timezone('utc'::text, now()) + interval '10 days',
           pro_trial_usado = true,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_d;

    update public.suscripciones
       set plan_id = v_pro, estado = 'vencido', es_lifetime = false,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) - interval '1 day'
     where negocio_id = v_e;

    update public.suscripciones
       set plan_id = v_premium, estado = 'activo', es_lifetime = true,
           pro_trial_hasta = null, pro_trial_usado = false,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_f;
end
$fixture$;

do $test$
declare
    v_a uuid := 'e4100000-0000-4000-8000-000000000001';
    v_b uuid := 'e4100000-0000-4000-8000-000000000002';
    v_c uuid := 'e4100000-0000-4000-8000-000000000003';
    v_d uuid := 'e4100000-0000-4000-8000-000000000004';
    v_e uuid := 'e4100000-0000-4000-8000-000000000005';
    v_f uuid := 'e4100000-0000-4000-8000-000000000006';
    v_admin uuid := '22222222-2222-2222-2222-222222222222';
    v_res jsonb;
    v_id uuid;
    v_dueno uuid;
    v_estado text;
    v_opciones jsonb;
    v_audit integer;
    v_opts jsonb := '{"catalogo":true,"clientes":true,"landing":true,"consentimiento_clientes":true}'::jsonb;
begin
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );

    -- 1. Oferta vÃ¡lida.
    v_res := public.iniciar_transferencia_negocio(
        v_a,
        '  Compradora@Test.Local ',
        '{"catalogo":true,"clientes":true,"landing":true,"consentimiento_clientes":true,"pin":"NO","token":"NO"}'::jsonb
    );

    perform pg_temp.g2_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'estado' = 'pendiente',
        'iniciar_transferencia crea una oferta pendiente'
    );
    v_id := (v_res->>'transferencia_id')::uuid;

    perform pg_temp.g2_ok(
        (select dueno_id from public.negocios where id = v_a)
        = '11111111-1111-1111-1111-111111111111',
        'la oferta no cambia dueno_id'
    );

    select estado, opciones into v_estado, v_opciones
      from public.negocio_transferencias where id = v_id;
    perform pg_temp.g2_ok(v_estado = 'pendiente', 'la fila queda pendiente');
    perform pg_temp.g2_ok(
        not (v_opciones ? 'pin') and not (v_opciones ? 'token')
        and v_opciones->>'clientes' = 'true'
        and (v_opciones->>'catalogo')::boolean
        and (v_opciones->>'landing')::boolean
        and (v_opciones->>'consentimiento_clientes')::boolean,
        'las opciones se sanean y no guardan secretos'
    );

    v_res := public.transferencia_negocio_actual(v_a);
    perform pg_temp.g2_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->'transferencia'->>'id' = v_id::text
        and v_res->'transferencia'->>'comprador_email' = 'compradora@test.local',
        'el dueÃ±o puede leer la oferta normalizada'
    );

    select count(*) into v_audit from public.audit_log
     where accion = 'negocio_transferencia_ofertada'
       and entidad_id = v_id::text;
    perform pg_temp.g2_ok(v_audit = 1, 'la oferta queda auditada');

    -- 2. No se duplica una pendiente.
    v_res := public.iniciar_transferencia_negocio(v_a, 'otra@test.local', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'pendiente',
        'no se crea otra oferta pendiente para el mismo negocio');

    -- 3. Un admin no dueÃ±o no puede iniciar ni cancelar.
    perform set_config(
        'request.jwt.claims',
        format('{"sub":"%s","role":"authenticated"}', v_admin),
        true
    );
    v_res := public.iniciar_transferencia_negocio(v_a, 'otra@test.local', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'no_dueno',
        'un admin no dueÃ±o no puede ofertar');

    v_res := public.cancelar_transferencia_negocio(v_id, 'no autorizado');
    perform pg_temp.g2_ok(v_res->>'motivo' = 'no_autorizado',
        'un admin no dueÃ±o no puede cancelar');

    -- 4. El dueÃ±o cancela y puede volver a ofertar.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );
    v_res := public.cancelar_transferencia_negocio(v_id, 'me arrepentÃ­');
    perform pg_temp.g2_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'estado' = 'cancelada',
        'el dueÃ±o cancela la oferta'
    );
    v_res := public.transferencia_negocio_actual(v_a);
    perform pg_temp.g2_ok(
        (v_res->'transferencia')::text = 'null',
        'despuÃ©s de cancelar no queda oferta actual'
    );
    v_res := public.cancelar_transferencia_negocio(v_id, 'repetido');
    perform pg_temp.g2_ok(v_res->>'motivo' = 'no_pendiente',
        'no se cancela dos veces la misma oferta');

    -- 5. Motivos de inelegibilidad y validaciones.
    v_res := public.iniciar_transferencia_negocio(v_c, 'compra@test.local', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'plan_no_elegible',
        'Freemium no puede ofertar');

    v_res := public.iniciar_transferencia_negocio(v_d, 'compra@test.local', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'plan_no_elegible',
        'Prueba Pro no puede ofertar');

    v_res := public.iniciar_transferencia_negocio(v_e, 'compra@test.local', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'plan_no_elegible',
        'plan vencido no puede ofertar');

    v_res := public.iniciar_transferencia_negocio(v_f, 'compra@test.local', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'plan_no_elegible',
        'Founder/lifetime no puede ofertar');

    v_res := public.iniciar_transferencia_negocio(v_b, 'sin-arroba', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'email_invalido',
        'email invÃ¡lido se rechaza');

    v_res := public.iniciar_transferencia_negocio(v_b, 'PAULA@TEST.LOCAL', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'email_propio',
        'no se puede ofertar al propio email');

    -- 6. Caja abierta bloquea la oferta.
    insert into public.cash_closures (
        user_id, negocio_id, fecha, estado
    ) values (
        '11111111-1111-1111-1111-111111111111', v_b, current_date, 'abierto'
    );

    v_res := public.iniciar_transferencia_negocio(v_b, 'compra@test.local', v_opts);
    perform pg_temp.g2_ok(v_res->>'motivo' = 'caja_abierta',
        'caja abierta bloquea la oferta');

    -- 7. La titularidad tampoco cambiÃ³ en B.
    select dueno_id into v_dueno from public.negocios where id = v_b;
    perform pg_temp.g2_ok(
        v_dueno = '11111111-1111-1111-1111-111111111111',
        'B conserva su dueÃ±o durante toda la oferta'
    );
end
$test$;

rollback;

