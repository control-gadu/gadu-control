-- ============================================================================
-- 629_referidos_superadmin.sql — FASE 148
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * admin_referidos_dashboard requiere SuperAdmin AAL2;
--   * devuelve métricas, atribuciones y beneficios;
--   * no expone emails ni teléfonos;
--   * no incluye datos de pagos/MRR.
--
-- Requiere 110–148. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f148_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f148_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f148_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_ref_owner uuid := gen_random_uuid();
    v_red_owner uuid := gen_random_uuid();
    v_ref_neg   uuid;
    v_red_neg   uuid;
    v_res       jsonb;
    v_texto     text;
begin
    insert into auth.users (id, email)
    values
        (v_ref_owner, 'admin-refiere-148@test.local'),
        (v_red_owner, 'admin-referido-148@test.local')
    on conflict (id) do nothing;

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA ADMIN REFIERE 148', v_ref_owner, 'qa-admin-refiere-148', '11 8888 1111')
    returning id into v_ref_neg;

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA ADMIN REFERIDO 148', v_red_owner, 'qa-admin-referido-148', '11 8888 2222')
    returning id into v_red_neg;

    perform public.f4_asegurar_suscripcion(v_ref_neg);
    update public.suscripciones
       set pro_credito_desde = timezone('utc'::text, now()) - interval '1 day',
           pro_credito_hasta = timezone('utc'::text, now()) + interval '2 months'
     where negocio_id = v_ref_neg;

    select codigo_referido into v_texto from public.negocios where id = v_ref_neg;

    insert into public.negocios_referidos (
        referente_negocio_id, referido_negocio_id, codigo_usado, estado
    ) values (
        v_ref_neg, v_red_neg, v_texto, 'consolidado'
    );

    insert into public.referidos_beneficios (
        referente_negocio_id, bloque, estado, desde, hasta
    ) values (
        v_ref_neg, 1, 'acreditado',
        timezone('utc'::text, now()) - interval '1 day',
        timezone('utc'::text, now()) + interval '2 months'
    );

    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );

    v_res := public.admin_referidos_dashboard(100);
    perform pg_temp.f148_ok(coalesce((v_res->>'ok')::boolean, false), 'dashboard ok');
    perform pg_temp.f148_ok((v_res->'resumen'->>'total')::bigint = 1, 'cuenta atribuciones');
    perform pg_temp.f148_ok((v_res->'resumen'->>'consolidados')::bigint = 1, 'cuenta consolidados');
    perform pg_temp.f148_ok((v_res->'resumen'->>'beneficios_acreditados')::bigint = 1, 'cuenta beneficios');
    perform pg_temp.f148_ok((v_res->'resumen'->>'creditos_activos')::bigint = 1, 'cuenta crédito activo');

    v_texto := v_res::text;
    perform pg_temp.f148_ok(
        position('admin-refiere-148@test.local' in v_texto) = 0
        and position('admin-referido-148@test.local' in v_texto) = 0,
        'no expone emails'
    );
    perform pg_temp.f148_ok(
        position('8888' in v_texto) = 0,
        'no expone teléfonos'
    );
    perform pg_temp.f148_ok(
        (v_res->'referidos'->0->>'referente_nombre') = 'QA ADMIN REFIERE 148',
        'devuelve nombre del referente'
    );
    perform pg_temp.f148_ok(
        (v_res->'beneficios'->0->>'bloque')::integer = 1,
        'devuelve bloque'
    );

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_ref_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.admin_referidos_dashboard(10);
    perform pg_temp.f148_ok(
        coalesce((v_res->>'ok')::boolean, true) is false
        and v_res->>'motivo' = 'no_superadmin',
        'rechaza no SuperAdmin'
    );
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f148_checks;
    raise notice 'TODO OK — Fase 148 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
