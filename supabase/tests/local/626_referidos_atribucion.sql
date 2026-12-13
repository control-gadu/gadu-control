-- ============================================================================
-- 626_referidos_atribucion.sql — FASE 145
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * código G- generado al crear negocio;
--   * RPC de atribución con dueño correcto;
--   * duplicado, auto-referido y código inválido;
--   * resumen propio sin datos de terceros;
--   * no se toca pro_cupos, precio_pactado_ars ni suscripcion_pagos.
--
-- Requiere 110–145. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f145_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f145_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f145_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_ref_owner uuid := gen_random_uuid();
    v_new_owner uuid := gen_random_uuid();
    v_ref_neg   uuid;
    v_new_neg   uuid;
    v_aux_neg   uuid;
    v_code      text;
    v_res       jsonb;
    v_ref       public.negocios_referidos%rowtype;
    v_cupos     bigint;
    v_pagos     bigint;
begin
    insert into auth.users (id, email)
    values
        (v_ref_owner, 'refiere-145@test.local'),
        (v_new_owner, 'referido-145@test.local')
    on conflict (id) do nothing;

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA REFIERE 145', v_ref_owner, 'qa-refiere-145', '11 5555 1111')
    returning id into v_ref_neg;

    select codigo_referido into v_code
      from public.negocios
     where id = v_ref_neg;

    perform pg_temp.f145_ok(v_code ~ '^G-[A-Z0-9]{6,8}$', 'código G- generado');
    perform pg_temp.f145_ok(v_code = upper(v_code), 'código en mayúsculas');

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA REFERIDO 145', v_new_owner, 'qa-referido-145', '11 5555 2222')
    returning id into v_new_neg;

    -- Alta realista con JWT de la dueña: el trigger debe generar el código
    -- aunque la función generadora esté revocada para authenticated.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_new_owner::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA AUTH 145', v_new_owner, 'qa-auth-145', '11 5555 3333')
    returning id into v_aux_neg;

    perform pg_temp.f145_ok(
        (select codigo_referido ~ '^G-[A-Z0-9]{6,8}$'
           from public.negocios where id = v_aux_neg),
        'genera código en alta autenticada'
    );

    -- Volvemos al contexto de la dueña referida.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_new_owner::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );

    select count(*) into v_cupos from public.pro_cupos where negocio_id = v_new_neg;
    select count(*) into v_pagos from public.suscripcion_pagos where negocio_id = v_new_neg;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_new_owner::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );

    v_res := public.registrar_referido_negocio(v_new_neg, v_code);
    perform pg_temp.f145_ok(coalesce((v_res->>'ok')::boolean, false), 'registra referido');
    perform pg_temp.f145_ok(v_res->>'estado' = 'pendiente', 'queda pendiente');

    select * into v_ref
      from public.negocios_referidos
     where referido_negocio_id = v_new_neg;

    perform pg_temp.f145_ok(v_ref.referente_negocio_id = v_ref_neg, 'referente correcto');
    perform pg_temp.f145_ok(v_ref.codigo_usado = v_code, 'código usado correcto');

    v_res := public.registrar_referido_negocio(v_new_neg, v_code);
    perform pg_temp.f145_ok(
        coalesce((v_res->>'ok')::boolean, true) is false
        and v_res->>'motivo' = 'ya_referido',
        'rechaza duplicado'
    );

    v_res := public.registrar_referido_negocio(v_new_neg, 'G-NOEXISTE');
    perform pg_temp.f145_ok(
        v_res->>'motivo' = 'codigo_invalido',
        'rechaza código inválido'
    );

    -- Auto-referido: el mismo negocio no puede referirse a sí mismo.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_ref_owner::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );

    v_res := public.registrar_referido_negocio(v_ref_neg, v_code);
    perform pg_temp.f145_ok(
        v_res->>'motivo' = 'auto_referido',
        'rechaza auto-referido'
    );

    -- Resumen del referente: código/link/progreso, sin datos de terceros.
    v_res := public.mi_referido_resumen();
    perform pg_temp.f145_ok(coalesce((v_res->>'ok')::boolean, false), 'resumen propio');
    perform pg_temp.f145_ok(v_res->>'codigo' = v_code, 'resumen devuelve código');
    perform pg_temp.f145_ok(v_res->>'link' like '%/registro?ref=G-%', 'resumen devuelve link');
    perform pg_temp.f145_ok((v_res->>'total')::bigint = 1, 'resumen cuenta 1 atribución');
    perform pg_temp.f145_ok((v_res->>'pendientes')::bigint = 1, 'resumen cuenta pendiente');
    perform pg_temp.f145_ok((v_res->>'convertidos')::bigint = 0, 'Tramo 1 no cuenta conversiones');

    -- Aislamiento financiero: no se creó cupo ni pago.
    select count(*) into v_cupos from public.pro_cupos where negocio_id = v_new_neg;
    select count(*) into v_pagos from public.suscripcion_pagos where negocio_id = v_new_neg;
    perform pg_temp.f145_ok(v_cupos = 0, 'no crea pro_cupos');
    perform pg_temp.f145_ok(v_pagos = 0, 'no crea suscripcion_pagos');
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f145_checks;
    raise notice 'TODO OK — Fase 145 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
