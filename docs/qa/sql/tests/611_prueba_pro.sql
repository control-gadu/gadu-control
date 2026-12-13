-- ============================================================================
-- 611_prueba_pro.sql — VERIFICACIÓN LOCAL FASE 115 / OVERLAY
-- ============================================================================
-- SOLO `.pgtest`. Usa la migración 20270141300000_prueba_pro_15_dias.sql.
-- Prueba: 15 días, una sola vez, sin tocar plan/cupo/precio, vencimiento,
-- pausado de excedentes, baja anticipada y conversión a Pro pago.
-- ============================================================================

begin;

create table if not exists pg_temp.p511_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.p511_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.p511_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e1a00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1a00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1a00000-0000-4000-8000-000000000003';
    v_d uuid := 'e1a00000-0000-4000-8000-000000000004';
    v_free uuid;
    v_pro uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA 611 Trial A', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA 611 Trial B', '11111111-1111-1111-1111-111111111111'),
        (v_c, 'QA 611 Conversión C', '11111111-1111-1111-1111-111111111111'),
        (v_d, 'QA 611 Ya Pro D', '11111111-1111-1111-1111-111111111111');

    select id into v_free from public.planes where codigo = 'freemium' limit 1;
    select id into v_pro from public.planes where codigo = 'pro' limit 1;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);
    perform public.f4_asegurar_suscripcion(v_c);
    perform public.f4_asegurar_suscripcion(v_d);

    update public.suscripciones
       set plan_id = v_free,
           estado = 'activo',
           pro_trial_iniciado_en = null,
           pro_trial_hasta = null,
           pro_trial_usado = false,
           pro_trial_terminado_en = null,
           pro_trial_convertido_en = null,
           pro_trial_origen = null,
           cupo_numero = null,
           precio_pactado_ars = null,
           es_lifetime = false
     where negocio_id in (v_a, v_b, v_c, v_d);

    update public.negocios
       set landing_publicada = false,
           landing_publicada_previa = false,
           plan_pro = false
     where id in (v_a, v_b, v_c, v_d);

    -- D ya es Pro de antes: la prueba no debe aplicarle.
    update public.suscripciones
       set plan_id = v_pro,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_d;

    -- Asegura el contador/tramos de Pro para la conversión de C.
    insert into public.pro_tramos (tramo, desde_cupo, hasta_cupo, precio_ars, etiqueta)
    values
        (1, 1, 20, 15000, 'QA 1'),
        (2, 21, 40, 20000, 'QA 2'),
        (3, 41, 60, 25000, 'QA 3'),
        (4, 61, null, 35000, 'QA 4')
    on conflict (tramo) do nothing;

    insert into public.pro_contador (id) values (true)
    on conflict (id) do nothing;

    insert into public.usuarios (user_id, email, rol)
    values ('11111111-1111-1111-1111-111111111111', 'paula@test.local', 'superadmin')
    on conflict (user_id) do update set rol = 'superadmin';
end
$fixture$;

do $test$
declare
    v_a uuid := 'e1a00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1a00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1a00000-0000-4000-8000-000000000003';
    v_d uuid := 'e1a00000-0000-4000-8000-000000000004';
    v_free uuid;
    v_pro uuid;
    v_res jsonb;
    v_susc public.suscripciones%rowtype;
    v_hasta timestamptz;
    v_activos integer;
    v_pausados integer;
    v_equipo integer;
    v_err text;
    v_pago integer;
    v_visible timestamptz;
begin
    select id into v_free from public.planes where codigo = 'freemium' limit 1;
    select id into v_pro from public.planes where codigo = 'pro' limit 1;

    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated","aal":"aal2"}',
        true
    );
    update public.usuarios
       set rol = 'superadmin'
     where user_id = '11111111-1111-1111-1111-111111111111';

    -- 1. Inicio: overlay, sin tocar plan/cupo/precio.
    v_res := public.iniciar_prueba_pro(v_a);
    select * into v_susc from public.suscripciones where negocio_id = v_a;
    v_hasta := v_susc.pro_trial_hasta;

    perform pg_temp.p511_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'iniciar_prueba_pro(A) devuelve ok'
    );
    perform pg_temp.p511_ok(
        v_susc.plan_id = v_free,
        'la prueba conserva plan_id Freemium'
    );
    perform pg_temp.p511_ok(
        v_susc.pro_trial_usado and v_hasta between timezone('utc'::text, now()) + interval '14 days 23 hours'
                                               and timezone('utc'::text, now()) + interval '15 days 1 hour',
        'la prueba dura 15 días y queda usada'
    );
    perform pg_temp.p511_ok(
        v_susc.cupo_numero is null and v_susc.precio_pactado_ars is null,
        'la prueba no asigna cupo ni precio pactado'
    );
    perform pg_temp.p511_ok(
        not exists (select 1 from public.pro_cupos c where c.negocio_id = v_a),
        'la prueba no crea pro_cupos'
    );
    perform pg_temp.p511_ok(
        public.es_prueba_pro_activa(v_a),
        'es_prueba_pro_activa(A) es true'
    );

    -- 2. Una sola vez.
    v_res := public.iniciar_prueba_pro(v_a);
    perform pg_temp.p511_ok(
        v_res->>'motivo' = 'ya_usado',
        'no se puede iniciar la prueba dos veces'
    );

    -- 3. Productos: el overlay permite hasta 50.
    for i in 1..35 loop
        insert into public.productos (
            user_id, negocio_id, nombre, activo, pausado_por_plan,
            stock_actual, precio_costo, precio_venta
        ) values (
            '11111111-1111-1111-1111-111111111111', v_a,
            format('QA 611 trial %s', i), true, false, 1, 0, 100
        );
    end loop;

    select count(*) filter (where activo and not pausado_por_plan),
           count(*) filter (where pausado_por_plan)
      into v_activos, v_pausados
      from public.productos where negocio_id = v_a;
    perform pg_temp.p511_ok(v_activos = 35 and v_pausados = 0,
        'durante la prueba hay 35 productos activos');

    select count(*) into v_equipo from public.miembros_negocio where negocio_id = v_a;

    -- 4. Vencimiento: Freemium limpio, landing apagada, excedentes pausados.
    update public.negocios set landing_publicada = true where id = v_a;
    update public.suscripciones
       set pro_trial_hasta = timezone('utc'::text, now()) - interval '1 minute'
     where negocio_id = v_a;

    perform public.pro_cerrar_prueba_pro(v_a);

    select * into v_susc from public.suscripciones where negocio_id = v_a;
    select count(*) filter (where activo and not pausado_por_plan),
           count(*) filter (where pausado_por_plan)
      into v_activos, v_pausados
      from public.productos where negocio_id = v_a;

    perform pg_temp.p511_ok(v_susc.plan_id = v_free and v_susc.pro_trial_usado,
        'al vencer sigue en Freemium y conserva pro_trial_usado');
    perform pg_temp.p511_ok(v_susc.pro_trial_terminado_en is not null,
        'el vencimiento queda marcado como terminado');
    perform pg_temp.p511_ok(v_activos = 30 and v_pausados = 5,
        'al vencer quedan 30 activos y 5 pausados');
    perform pg_temp.p511_ok(
        (select not landing_publicada and landing_publicada_previa from public.negocios where id = v_a),
        'al vencer apaga landing y conserva la memoria de publicación'
    );
    perform pg_temp.p511_ok(
        (select count(*) from public.miembros_negocio where negocio_id = v_a) = v_equipo,
        'el equipo existente no se toca al vencer'
    );

    -- No se pueden crear altas por encima del tope Freemium.
    v_err := null;
    begin
        insert into public.productos (
            user_id, negocio_id, nombre, activo, pausado_por_plan,
            stock_actual, precio_costo, precio_venta
        ) values (
            '11111111-1111-1111-1111-111111111111', v_a,
            'QA 611 por encima del tope', true, false, 1, 0, 100
        );
    exception when others then
        v_err := sqlstate;
    end;
    perform pg_temp.p511_ok(v_err is not null,
        'Freemium bloquea una alta por encima de 30');

    -- 5. Baja anticipada en B.
    v_res := public.iniciar_prueba_pro(v_b);
    update public.negocios set landing_publicada = true where id = v_b;
    v_res := public.terminar_prueba_pro(v_b);
    select * into v_susc from public.suscripciones where negocio_id = v_b;
    perform pg_temp.p511_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_susc.plan_id = v_free
        and v_susc.pro_trial_terminado_en is not null,
        'la baja anticipada vuelve a Freemium'
    );
    perform pg_temp.p511_ok(
        (select not landing_publicada and landing_publicada_previa from public.negocios where id = v_b),
        'la baja anticipada apaga landing sin borrar configuración'
    );

    -- 6. Conversión a Pro pago: asigna cupo/garantía y limpia la prueba.
    perform public.iniciar_prueba_pro(v_c);
    update public.negocios
       set landing_publicada_previa = true
     where id = v_c;
    v_res := public.contratar_plan_pro(v_c, 30, 1000, 'QA', null, 'QA-611');

    select * into v_susc from public.suscripciones where negocio_id = v_c;
    v_visible := v_susc.fecha_visible_hasta;

    perform pg_temp.p511_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'contratar_plan_pro(C) devuelve ok'
    );
    perform pg_temp.p511_ok(
        v_susc.plan_id = v_pro and v_susc.cupo_numero is not null,
        'la conversión asigna plan Pro y cupo'
    );
    perform pg_temp.p511_ok(
        v_susc.pro_trial_hasta is null
        and v_susc.pro_trial_convertido_en is not null
        and v_susc.pro_trial_terminado_en is not null,
        'la conversión limpia el estado de prueba'
    );
    perform pg_temp.p511_ok(
        v_visible between timezone('utc'::text, now()) + interval '29 days'
                     and timezone('utc'::text, now()) + interval '31 days',
        'la conversión no suma los días del trial'
    );
    select count(*) into v_pago
      from public.suscripcion_pagos
     where negocio_id = v_c and tipo = 'alta';
    perform pg_temp.p511_ok(v_pago = 1,
        'la conversión registra el pago de alta con garantía');

    -- 7. D ya era Pro: no puede iniciar prueba.
    v_res := public.iniciar_prueba_pro(v_d);
    perform pg_temp.p511_ok(v_res->>'motivo' = 'ya_tiene_plan',
        'un negocio Pro existente no puede iniciar la prueba');
end
$test$;

rollback;
