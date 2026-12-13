-- ============================================================================
-- 625_founder_invitaciones.sql — FASE 144
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * creación de invitación 6m con token hasheado y link;
--   * aceptación sin negocio -> pendiente_negocio -> aplicación post-onboarding;
--   * invitación lifetime sobre negocio existente;
--   * revocar/reenviar;
--   * defensa de entitlement y landing con Founder temporal vencido.
--
-- Requiere 110–144. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f144_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f144_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f144_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_admin       uuid := '44444444-4444-4444-4444-444444444444';
    v_new         uuid := gen_random_uuid();
    v_life        uuid := gen_random_uuid();
    v_other       uuid := gen_random_uuid();
    v_negocio_new uuid;
    v_negocio_life uuid;
    v_negocio_other uuid;
    v_token       text;
    v_id          uuid;
    v_res         jsonb;
    v_inv         public.founder_invitaciones%rowtype;
    v_susc        public.suscripciones%rowtype;
    v_plan_free   uuid;
begin
    insert into auth.users (id, email)
    values
        (v_new, 'founder-nuevo-144@test.local'),
        (v_life, 'founder-vida-144@test.local'),
        (v_other, 'founder-otro-144@test.local')
    on conflict (id) do nothing;

    select id into v_plan_free from public.planes where codigo = 'freemium' limit 1;

    -- SuperAdmin AAL2.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );

    -- 1. Invitación 6m para alguien que todavía no tiene negocio.
    v_res := public.admin_crear_invitacion_founder(
        'founder-nuevo-144@test.local', '6m', null, 'QA 144'
    );
    perform pg_temp.f144_ok(coalesce((v_res->>'ok')::boolean, false), 'crea invitación 6m');
    v_id := (v_res->>'id')::uuid;
    v_token := v_res->>'token';

    perform pg_temp.f144_ok(v_token is not null and length(v_token) >= 16, 'devuelve token');
    perform pg_temp.f144_ok(
        v_res->>'link' like '%/founder/%',
        'devuelve link /founder/<token>'
    );

    select * into v_inv from public.founder_invitaciones where id = v_id;
    perform pg_temp.f144_ok(v_inv.estado = 'pendiente', 'queda pendiente');
    perform pg_temp.f144_ok(v_inv.expira_en > timezone('utc'::text, now()) + interval '13 days', 'vence a 14 días');
    perform pg_temp.f144_ok(v_inv.token_hash <> v_token, 'no guarda token en claro');
    perform pg_temp.f144_ok(
        v_inv.token_hash = public.f4_founder_token_hash(v_token),
        'hash del token coincide'
    );

    -- 2. Aceptación sin negocio: queda pendiente_negocio.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_new::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );

    v_res := public.aceptar_invitacion_founder(v_token);
    perform pg_temp.f144_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and coalesce((v_res->>'pendiente_negocio')::boolean, false),
        'acepta sin negocio y queda pendiente'
    );

    insert into public.negocios (nombre_negocio, dueno_id, slug)
    values ('QA 144 NUEVO', v_new, 'qa-144-nuevo')
    returning id into v_negocio_new;

    perform public.f4_asegurar_suscripcion(v_negocio_new);

    v_res := public.aplicar_founder_pendiente();
    perform pg_temp.f144_ok(coalesce((v_res->>'ok')::boolean, false), 'aplica pendiente post-onboarding');

    select * into v_susc from public.suscripciones where negocio_id = v_negocio_new;
    perform pg_temp.f144_ok(v_susc.es_lifetime is true, 'queda Founder activo');
    perform pg_temp.f144_ok(v_susc.founder_tipo = 'temporal', 'nivel temporal');
    perform pg_temp.f144_ok(
        v_susc.founder_hasta > timezone('utc'::text, now()) + interval '5 months'
        and v_susc.founder_hasta < timezone('utc'::text, now()) + interval '7 months',
        'founder_hasta está a 6 meses'
    );

    -- 3. Invitación lifetime para un negocio existente.
    insert into public.negocios (nombre_negocio, dueno_id, slug)
    values ('QA 144 LIFE', v_life, 'qa-144-life')
    returning id into v_negocio_life;
    perform public.f4_asegurar_suscripcion(v_negocio_life);

    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );

    v_res := public.admin_crear_invitacion_founder(
        'founder-vida-144@test.local', 'lifetime', v_negocio_life, 'QA life'
    );
    perform pg_temp.f144_ok(coalesce((v_res->>'ok')::boolean, false), 'crea invitación lifetime');
    v_token := v_res->>'token';

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_life::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.aceptar_invitacion_founder(v_token);
    perform pg_temp.f144_ok(coalesce((v_res->>'ok')::boolean, false), 'acepta lifetime');

    select * into v_susc from public.suscripciones where negocio_id = v_negocio_life;
    perform pg_temp.f144_ok(v_susc.founder_tipo = 'lifetime', 'lifetime sin fecha');
    perform pg_temp.f144_ok(v_susc.founder_hasta is null, 'lifetime founder_hasta null');

    -- 4. Revocar y reenviar.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );
    v_res := public.admin_crear_invitacion_founder(
        'founder-otro-144@test.local', '1y', null, 'QA revoke'
    );
    v_id := (v_res->>'id')::uuid;

    perform pg_temp.f144_ok(
        coalesce((public.admin_revocar_invitacion_founder(v_id, 'QA revoke')->>'ok')::boolean, false),
        'revoca invitación'
    );
    perform pg_temp.f144_ok(
        not coalesce((public.admin_reenviar_invitacion_founder(v_id)->>'ok')::boolean, true),
        'no reenvía una revocada'
    );

    -- 5. Defensa: Founder temporal vencido no da Turnos ni landing.
    update public.suscripciones s
       set founder_hasta = timezone('utc'::text, now()) - interval '1 day',
           plan_id = v_plan_free,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '100 years'
     where s.negocio_id = v_negocio_new;

    update public.negocios n
       set landing_publicada = true
     where n.id = v_negocio_new;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_new::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    v_res := public.mi_entitlement_turnos();
    perform pg_temp.f144_ok(v_res->>'plan' = 'freemium', 'entitlement defensivo: freemium');
    perform pg_temp.f144_ok(
        coalesce((v_res->>'pro')::boolean, true) is false,
        'entitlement defensivo: pro=false'
    );

    v_res := public.landing_publica('qa-144-nuevo');
    perform pg_temp.f144_ok(
        coalesce((v_res->>'ok')::boolean, true) is false,
        'landing defensiva: no publicada'
    );

    -- 6. Barrido: no hace falta un segundo negocio; la limpieza normal ya está
    -- cubierta por 624. Acá verificamos que el listado no expone tokens.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );
    v_res := public.admin_founder_invitaciones(10);
    perform pg_temp.f144_ok(coalesce((v_res->>'ok')::boolean, false), 'lista invitaciones');
    perform pg_temp.f144_ok(
        not (v_res::text like '%' || v_token || '%'),
        'el listado no incluye tokens'
    );
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f144_checks;
    raise notice 'TODO OK — Fase 144 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
