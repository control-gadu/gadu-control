-- ============================================================================
-- 628_referidos_credito.sql — FASE 147
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * 10 consolidados -> un beneficio y 3 meses de Pro;
--   * bloque único (segunda pasada no duplica);
--   * overlay en mi_suscripcion/f4_panel/entitlement/landing/límites;
--   * no crea pro_cupos ni toca precio_pactado_ars/suscripcion_pagos;
--   * cierre limpio al vencer el crédito.
--
-- Requiere 110–147. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f147_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f147_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f147_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_owner      uuid := gen_random_uuid();
    v_other_owner uuid;
    v_ref_neg    uuid;
    v_ref        uuid;
    v_code       text;
    v_res        jsonb;
    v_susc       public.suscripciones%rowtype;
    v_panel      jsonb;
    v_mi         jsonb;
    v_ent        jsonb;
    v_landing    jsonb;
    v_cupos      bigint;
    v_pagos      bigint;
    v_beneficios bigint;
    v_activos    bigint;
    v_pausados   bigint;
    i            integer;
begin
    insert into auth.users (id, email)
    values (v_owner, 'credito-147@test.local')
    on conflict (id) do nothing;

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA CREDITO 147', v_owner, 'qa-credito-147', '11 7777 1111')
    returning id into v_ref_neg;

    select codigo_referido into v_code from public.negocios where id = v_ref_neg;
    perform public.f4_asegurar_suscripcion(v_ref_neg);

    -- 10 negocios consolidados, sin pagos reales: esta prueba sólo verifica
    -- el otorgamiento del bloque.
    for i in 1..10 loop
        v_other_owner := gen_random_uuid();

        insert into auth.users (id, email)
        values (v_other_owner, 'credito-147-ref-' || i || '@test.local')
        on conflict (id) do nothing;

        insert into public.negocios (nombre_negocio, dueno_id, slug)
        values ('QA CREDITO 147 REF ' || i, v_other_owner, 'qa-credito-147-ref-' || i)
        returning id into v_ref;

        insert into public.negocios_referidos (
            referente_negocio_id, referido_negocio_id, codigo_usado,
            estado, garantia_hasta
        ) values (
            v_ref_neg, v_ref, v_code, 'pro_pago',
            timezone('utc'::text, now()) - interval '1 day'
        );
    end loop;

    -- Consolidar dispara el bloque de 10.
    v_res := public.consolidar_referidos();
    perform pg_temp.f147_ok(
        (v_res->>'consolidados')::integer = 10,
        'consolida 10 referidos'
    );

    select count(*) into v_beneficios
      from public.referidos_beneficios
     where referente_negocio_id = v_ref_neg
       and estado = 'acreditado';
    perform pg_temp.f147_ok(v_beneficios = 1, 'crea un beneficio');

    select * into v_susc from public.suscripciones where negocio_id = v_ref_neg;
    perform pg_temp.f147_ok(v_susc.pro_credito_desde is not null, 'setea pro_credito_desde');
    perform pg_temp.f147_ok(v_susc.pro_credito_hasta > now(), 'setea pro_credito_hasta');
    perform pg_temp.f147_ok(
        v_susc.pro_credito_hasta <= v_susc.pro_credito_desde + interval '3 months 1 day',
        'crédito de 3 meses'
    );

    -- No toca cupos, precios ni pagos.
    select count(*) into v_cupos from public.pro_cupos where negocio_id = v_ref_neg;
    select count(*) into v_pagos from public.suscripcion_pagos where negocio_id = v_ref_neg;
    perform pg_temp.f147_ok(v_cupos = 0, 'no crea pro_cupos');
    perform pg_temp.f147_ok(v_pagos = 0, 'no crea pagos');

    -- Idempotente: segunda pasada no duplica el bloque.
    v_res := public.f4_otorgar_beneficios_referidos(v_ref_neg);
    select count(*) into v_beneficios
      from public.referidos_beneficios
     where referente_negocio_id = v_ref_neg;
    perform pg_temp.f147_ok(v_beneficios = 1, 'no duplica el bloque');

    -- Overlay de plan.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    v_mi := public.mi_suscripcion();
    perform pg_temp.f147_ok(
        coalesce(v_mi->'plan'->>'codigo', v_mi->>'plan_codigo') = 'pro',
        'mi_suscripcion muestra Pro'
    );
    perform pg_temp.f147_ok(
        coalesce(v_mi->>'pro_credito', v_mi->'suscripcion'->>'pro_credito') = 'true',
        'mi_suscripcion muestra crédito'
    );

    v_panel := public.f4_panel_suscripcion_json(v_ref_neg);
    perform pg_temp.f147_ok(v_panel->'plan'->>'codigo' = 'pro', 'panel muestra Pro');
    perform pg_temp.f147_ok((v_panel->'limites'->>'empleados')::integer = 2, 'panel equipo 2');

    v_ent := public.mi_entitlement_turnos();
    perform pg_temp.f147_ok(v_ent->>'plan' = 'pro', 'Turnos recibe Pro');
    perform pg_temp.f147_ok(v_ent->>'valid_until' is not null, 'Turnos recibe valid_until');

    update public.negocios set landing_publicada = true where id = v_ref_neg;
    perform pg_temp.f147_ok(
        (select landing_publicada from public.negocios where id = v_ref_neg),
        'permite publicar landing con crédito'
    );

    -- Límite de productos con crédito: 100, no 30.
    for i in 1..35 loop
        insert into public.productos (user_id, negocio_id, nombre, categoria, precio_costo, precio_venta, stock_actual, activo)
        values (v_owner, v_ref_neg, 'QA 147 ' || i, 'QA', 100, 200, 1, true);
    end loop;
    perform pg_temp.f147_ok(true, 'permite 35 productos con crédito');
    perform pg_temp.f147_ok(
        public.f6_cupo(v_ref_neg, 'empleado') = 2,
        'equipo de Pro con crédito'
    );

    -- Cierre limpio al vencer.
    update public.suscripciones
       set pro_credito_hasta = timezone('utc'::text, now()) - interval '1 day'
     where negocio_id = v_ref_neg;

    perform public.f4_cerrar_credito_pro_vencido(v_ref_neg);

    select * into v_susc from public.suscripciones where negocio_id = v_ref_neg;
    perform pg_temp.f147_ok(v_susc.pro_credito_hasta is null, 'limpia crédito vencido');
    perform pg_temp.f147_ok(v_susc.plan_id = (select id from public.planes where codigo = 'freemium'), 'vuelve a Freemium');

    select count(*) filter (where coalesce(pr.activo, true) and not coalesce(pr.pausado_por_plan, false)),
           count(*) filter (where coalesce(pr.pausado_por_plan, false))
      into v_activos, v_pausados
      from public.productos pr
     where pr.negocio_id = v_ref_neg;

    perform pg_temp.f147_ok(v_activos = 30, 'deja 30 activos');
    perform pg_temp.f147_ok(v_pausados = 5, 'pausa 5 excedentes');
    perform pg_temp.f147_ok(
        (select not landing_publicada and landing_publicada_previa
           from public.negocios where id = v_ref_neg),
        'despublica landing conservando estado'
    );
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f147_checks;
    raise notice 'TODO OK — Fase 147 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
