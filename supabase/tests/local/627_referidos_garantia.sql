-- ============================================================================
-- 627_referidos_garantia.sql — FASE 146
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * pago Pro confirmado -> pro_pago + pago_id + garantía de 20 días;
--   * no consolida antes de la garantía;
--   * consolida después de la garantía;
--   * reversión manual y por reembolso;
--   * resumen con en_garantia/consolidados;
--   * no otorga pro_credito ni toca cupos/precios en este tramo.
--
-- Requiere 110–146. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f146_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f146_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f146_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_admin       uuid := '44444444-4444-4444-4444-444444444444';
    v_ref_owner   uuid := gen_random_uuid();
    v_new_owner   uuid := gen_random_uuid();
    v_new2_owner  uuid := gen_random_uuid();
    v_ref_neg     uuid;
    v_new_neg     uuid;
    v_code        text;
    v_res         jsonb;
    v_pago_id     uuid;
    v_ref         public.negocios_referidos%rowtype;
    v_resumen     jsonb;
    v_cupos_antes bigint;
    v_cupos_despues bigint;
    v_precio_antes numeric;
    v_precio_despues numeric;
begin
    insert into auth.users (id, email)
    values
        (v_ref_owner, 'refiere-146@test.local'),
        (v_new_owner, 'referido-146@test.local'),
        (v_new2_owner, 'referido-146-b@test.local')
    on conflict (id) do nothing;

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA REFIERE 146', v_ref_owner, 'qa-refiere-146', '11 6666 1111')
    returning id into v_ref_neg;

    select codigo_referido into v_code from public.negocios where id = v_ref_neg;

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA REFERIDO 146', v_new_owner, 'qa-referido-146', '11 6666 2222')
    returning id into v_new_neg;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_new_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.registrar_referido_negocio(v_new_neg, v_code);
    perform pg_temp.f146_ok(coalesce((v_res->>'ok')::boolean, false), 'atribuye referido');

    select count(*) into v_cupos_antes from public.pro_cupos where negocio_id = v_new_neg;
    select precio_pactado_ars into v_precio_antes from public.suscripciones where negocio_id = v_new_neg;

    -- Pago Pro real por la RPC existente.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );
    v_res := public.contratar_plan_pro(v_new_neg, 30, 35000, 'qa-146', null, 'REF-146');
    perform pg_temp.f146_ok(coalesce((v_res->>'ok')::boolean, false), 'pago Pro confirmado');
    v_pago_id := (v_res->>'pago_id')::uuid;

    select * into v_ref
      from public.negocios_referidos
     where referido_negocio_id = v_new_neg;

    perform pg_temp.f146_ok(v_ref.estado = 'pro_pago', 'pasa a pro_pago');
    perform pg_temp.f146_ok(v_ref.pago_id = v_pago_id, 'guarda pago_id');
    perform pg_temp.f146_ok(
        v_ref.garantia_hasta > timezone('utc'::text, now()) + interval '19 days',
        'garantía de 20 días'
    );

    select count(*) into v_cupos_despues from public.pro_cupos where negocio_id = v_new_neg;
    select precio_pactado_ars into v_precio_despues from public.suscripciones where negocio_id = v_new_neg;
    perform pg_temp.f146_ok(
        v_cupos_despues = v_cupos_antes + 1,
        'el pago Pro sí crea su cupo normal'
    );
    perform pg_temp.f146_ok(
        v_precio_despues > 0 and v_precio_antes is null,
        'el pago Pro setea el precio normal'
    );

    -- Antes de la garantía no consolida.
    v_res := public.consolidar_referidos();
    perform pg_temp.f146_ok(
        (v_res->>'consolidados')::integer = 0,
        'no consolida antes de la garantía'
    );

    -- Pasa la garantía y consolida.
    update public.negocios_referidos
       set garantia_hasta = timezone('utc'::text, now()) - interval '1 day'
     where id = v_ref.id;

    v_res := public.consolidar_referidos();
    perform pg_temp.f146_ok(
        (v_res->>'consolidados')::integer = 1,
        'consolida después de la garantía'
    );

    select * into v_ref from public.negocios_referidos where id = v_ref.id;
    perform pg_temp.f146_ok(v_ref.estado = 'consolidado', 'estado consolidado');
    perform pg_temp.f146_ok(v_ref.consolidado_en is not null, 'marca consolidado_en');

    -- Resumen con estados.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_ref_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_resumen := public.mi_referido_resumen();
    perform pg_temp.f146_ok((v_resumen->>'consolidados')::bigint = 1, 'resumen consolidados');
    perform pg_temp.f146_ok((v_resumen->>'convertidos')::bigint = 1, 'resumen convertidos');
    perform pg_temp.f146_ok((v_resumen->>'en_garantia')::bigint = 0, 'resumen sin garantía');

    -- Reversión manual.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );
    v_res := public.admin_revertir_referido(v_ref.id, 'QA fraude');
    perform pg_temp.f146_ok(coalesce((v_res->>'ok')::boolean, false), 'revierte manualmente');
    select * into v_ref from public.negocios_referidos where id = v_ref.id;
    perform pg_temp.f146_ok(v_ref.estado = 'revertido', 'estado revertido');

    -- Segundo referido: reembolso revierte automáticamente.
    declare
        v_new2 uuid;
        v_ref2 public.negocios_referidos%rowtype;
        v_pago2 uuid;
    begin
        insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
        values ('QA REFERIDO 146 B', v_new2_owner, 'qa-referido-146-b', '11 6666 3333')
        returning id into v_new2;

        perform set_config(
            'request.jwt.claims',
            jsonb_build_object(
                'sub', v_new2_owner::text,
                'role', 'authenticated',
                'aal', 'aal1'
            )::text,
            true
        );
        perform public.registrar_referido_negocio(v_new2, v_code);

        perform set_config(
            'request.jwt.claims',
            '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
            true
        );
        v_res := public.contratar_plan_pro(v_new2, 30, 35000, 'qa-146-b', null, 'REF-146-B');
        v_pago2 := (v_res->>'pago_id')::uuid;

        insert into public.suscripcion_pagos (
            negocio_id, cupo_numero, tipo, monto_ars, periodo_dias,
            metodo, desde, hasta, estado, reembolso_de, registrado_por
        ) values (
            v_new2, null, 'reembolso', -35000, 30,
            'transferencia', timezone('utc'::text, now()) - interval '10 days',
            timezone('utc'::text, now()), 'confirmado', v_pago2, auth.uid()
        );

        select * into v_ref2
          from public.negocios_referidos
         where referido_negocio_id = v_new2;

        perform pg_temp.f146_ok(v_ref2.estado = 'revertido', 'reembolso revierte referido');
        perform pg_temp.f146_ok(v_ref2.motivo = 'reembolso', 'motivo reembolso');
    end;
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f146_checks;
    raise notice 'TODO OK — Fase 146 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
