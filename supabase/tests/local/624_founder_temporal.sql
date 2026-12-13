-- ============================================================================
-- 624_founder_temporal.sql — FASE 143
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * Founder vitalicio y temporal vigente no se cierran;
--   * Founder temporal vencido vuelve a Freemium por el helper central;
--   * landing despublicada con estado previo, productos >30 pausados;
--   * equipo intacto y precio de Pro limpiado al volver a Free;
--   * barrido global por service_role.
--
-- Requiere 110–115 + 143. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f143_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f143_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f143_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_owner    uuid := gen_random_uuid();
    v_empleado uuid := gen_random_uuid();
    v_negocio  uuid;
    v_negocio2 uuid;
    v_susc     public.suscripciones%rowtype;
    v_plan_premium uuid;
    v_plan_freemium uuid;
    v_res      jsonb;
    v_activos  bigint;
    v_pausados bigint;
    v_miembros bigint;
    i          integer;
begin
    insert into auth.users (id, email)
    values
        (v_owner, 'qa-founder-143@test.local'),
        (v_empleado, 'qa-founder-143-empleado@test.local')
    on conflict (id) do nothing;

    select id into v_plan_premium from public.planes where codigo = 'premium' limit 1;
    select id into v_plan_freemium from public.planes where codigo = 'freemium' limit 1;

    insert into public.negocios (nombre_negocio, dueno_id)
    values ('QA FOUNDER 143', v_owner)
    returning id into v_negocio;

    v_susc := public.f4_asegurar_suscripcion(v_negocio);

    update public.suscripciones s
       set plan_id = v_plan_premium,
           estado = 'activo',
           es_lifetime = true,
           founder_tipo = 'lifetime',
           founder_hasta = null,
           founder_invitacion_id = gen_random_uuid(),
           precio_pactado_ars = 12345,
           fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '40 days'
     where s.negocio_id = v_negocio;

    update public.negocios n
       set landing_publicada = true,
           landing_publicada_previa = false
     where n.id = v_negocio;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_negocio, v_owner, 'admin', true)
    on conflict (negocio_id, usuario_id) do nothing;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    select v_negocio, v_empleado, 'empleado', true
    where not exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio and m.rol = 'empleado'
    );

    for i in 1..35 loop
        insert into public.productos (
            user_id, negocio_id, nombre, categoria, precio_costo,
            precio_venta, stock_actual, activo
        ) values (
            v_owner, v_negocio, 'QA F143 ' || i, 'QA', 100, 200, 1, true
        );
    end loop;

    -- 1. Vitalicio no se cierra.
    perform pg_temp.f143_ok(
        public.f4_cerrar_founder_temporal(v_negocio) is false,
        'Founder vitalicio no se cierra'
    );

    -- 2. Temporal vigente no se cierra.
    update public.suscripciones s
       set founder_tipo = 'temporal',
           founder_hasta = timezone('utc'::text, now()) + interval '6 months'
     where s.negocio_id = v_negocio;

    perform pg_temp.f143_ok(
        public.f4_cerrar_founder_temporal(v_negocio) is false,
        'Founder temporal vigente no se cierra'
    );

    -- 3. Temporal vencido: el wrapper central normaliza antes de devolver.
    update public.suscripciones s
       set founder_hasta = timezone('utc'::text, now()) - interval '1 day'
     where s.negocio_id = v_negocio;

    v_susc := public.f4_asegurar_suscripcion(v_negocio);

    perform pg_temp.f143_ok(v_susc.es_lifetime is false, 'vuelve a es_lifetime=false');
    perform pg_temp.f143_ok(v_susc.plan_id = v_plan_freemium, 'vuelve al plan Freemium');
    perform pg_temp.f143_ok(v_susc.founder_tipo is null, 'limpia founder_tipo');
    perform pg_temp.f143_ok(v_susc.founder_hasta is null, 'limpia founder_hasta');
    perform pg_temp.f143_ok(v_susc.precio_pactado_ars is null, 'no arrastra precio Pro');

    perform pg_temp.f143_ok(
        (select not n.landing_publicada and n.landing_publicada_previa
           from public.negocios n where n.id = v_negocio),
        'despublica landing y conserva estado previo'
    );

    select count(*) filter (where coalesce(pr.activo, true)
                              and not coalesce(pr.pausado_por_plan, false)),
           count(*) filter (where coalesce(pr.pausado_por_plan, false))
      into v_activos, v_pausados
      from public.productos pr
     where pr.negocio_id = v_negocio;

    perform pg_temp.f143_ok(v_activos = 30, 'deja 30 productos activos');
    perform pg_temp.f143_ok(v_pausados = 5, 'pausa los 5 excedentes');

    select count(*) into v_miembros
      from public.miembros_negocio m
     where m.negocio_id = v_negocio
       and m.activo;

    perform pg_temp.f143_ok(v_miembros >= 2, 'no borra ni desactiva el equipo');

    -- 4. Barrido global: segundo negocio vencido.
    insert into public.negocios (nombre_negocio, dueno_id)
    values ('QA FOUNDER 143 BARRIDO', v_owner)
    returning id into v_negocio2;

    perform public.f4_asegurar_suscripcion(v_negocio2);
    update public.suscripciones s
       set es_lifetime = true,
           founder_tipo = 'temporal',
           founder_hasta = timezone('utc'::text, now()) - interval '2 days'
     where s.negocio_id = v_negocio2;

    v_res := public.f4_cerrar_founders_vencidos(10);
    perform pg_temp.f143_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and coalesce((v_res->>'cerrados')::integer, 0) >= 1,
        'el barrido global cierra al menos un temporal'
    );
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f143_checks;
    raise notice 'TODO OK — Fase 143 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
