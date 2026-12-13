-- ============================================================================
-- 618_metricas_trial.sql — FASE 141 (Tramo A)
-- ============================================================================
-- SOLO `.pgtest`. Verifica que admin_metricas_saas():
--   * cuente el trial con es_prueba_pro_activa,
--   * no lo sume a negocios_activos,
--   * mantenga vencidos sin doble conteo,
--   * exponga estado_efectivo = trial en admin_negocios.
--
-- Requiere 110–115 + 141. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.m141_checks (
    orden serial primary key,
    mensaje text not null
);

create table if not exists pg_temp.m141_ctx (
    k text primary key,
    v numeric not null
);

create or replace function pg_temp.m141_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.m141_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

-- Superadmin AAL2 para leer métricas.
select set_config(
    'request.jwt.claims',
    '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
    true
);

do $baseline$
declare
    v_antes jsonb;
begin
    v_antes := public.admin_metricas_saas();
    perform pg_temp.m141_ok(v_antes ? 'negocios_trial', 'métricas exponen negocios_trial');
    perform pg_temp.m141_ok(
        coalesce((v_antes->>'negocios_trial')::bigint, -1) >= 0,
        'negocios_trial es numérico'
    );
    insert into pg_temp.m141_ctx (k, v)
    values ('activos', (v_antes->>'negocios_activos')::numeric),
           ('trial', (v_antes->>'negocios_trial')::numeric),
           ('total', (v_antes->>'negocios_total')::numeric),
           ('vencidos', (v_antes->>'negocios_vencidos')::numeric);
end
$baseline$;

do $trial$
declare
    v_negocio uuid;
    v_despues jsonb;
    v_panel   jsonb;
begin
    insert into public.negocios (nombre_negocio, dueno_id)
    values ('QA METRICA TRIAL', '11111111-1111-1111-1111-111111111111')
    returning id into v_negocio;

    perform public.f4_asegurar_suscripcion(v_negocio);

    -- La prueba es un overlay de Fase 115. Para este test de métricas se
    -- marca el overlay directamente (no se prueba aquí el flujo de inicio).
    update public.suscripciones s
       set pro_trial_iniciado_en = timezone('utc'::text, now()),
           pro_trial_hasta = timezone('utc'::text, now()) + interval '15 days',
           pro_trial_usado = true,
           pro_trial_terminado_en = null
     where s.negocio_id = v_negocio;

    -- Superadmin AAL2 lee métricas.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );
    v_despues := public.admin_metricas_saas();

    perform pg_temp.m141_ok(
        (v_despues->>'negocios_trial')::bigint =
            (select v::bigint + 1 from pg_temp.m141_ctx where k = 'trial'),
        'el trial se cuenta con es_prueba_pro_activa'
    );
    perform pg_temp.m141_ok(
        (v_despues->>'negocios_activos')::bigint =
            (select v::bigint from pg_temp.m141_ctx where k = 'activos'),
        'el trial no infla negocios_activos'
    );
    perform pg_temp.m141_ok(
        (v_despues->>'negocios_total')::bigint =
            (select v::bigint + 1 from pg_temp.m141_ctx where k = 'total'),
        'el negocio nuevo suma al total'
    );
    perform pg_temp.m141_ok(
        (v_despues->>'negocios_vencidos')::bigint =
            (select v::bigint from pg_temp.m141_ctx where k = 'vencidos'),
        'vencidos no se duplica por el trial'
    );

    v_panel := public.admin_negocios();
    perform pg_temp.m141_ok(
        exists (
            select 1
              from jsonb_array_elements(v_panel->'negocios') n
             where n->>'id' = v_negocio::text
               and n->'suscripcion'->>'estado_efectivo' = 'trial'
        ),
        'admin_negocios expone estado_efectivo=trial'
    );
end
$trial$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.m141_checks;
    raise notice 'TODO OK — Fase 141 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
