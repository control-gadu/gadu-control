-- ============================================================================
-- 622_superadmin_aal2.sql — VERIFICACIÓN LOCAL DE LA FASE 118
-- ============================================================================
-- SOLO PARA .pgtest. No ejecutar en Supabase remoto.
-- Requiere las 4 migraciones 118A–118D.
--
-- Verifica:
--   * es_superadmin() sigue igual; es_superadmin_aal2() exige aal2.
--   * RLS: aal1 no ve datos de superadmin; aal2 sí.
--   * RPC representativas: aal1 bloqueado; aal2 habilitado.
--   * Bootstrap: reclamar_superadmin() sigue funcionando en aal1.
--   * Roles normales (dueña) no se ven afectados.
--   * No se referencia public.gastos: en el esquema real esa tabla no existe.
-- ============================================================================

set client_min_messages = notice;

begin;

do $qa$
declare
    v_super       uuid := gen_random_uuid();
    v_owner       uuid := gen_random_uuid();
    v_bootstrap   uuid := gen_random_uuid();
    v_super_email text := 'aal2-super@test.local';
    v_negocio     uuid;
    v_res         jsonb;
    v_count       integer;
    v_qual        text;
    v_check       text;
    v_bloqueado   boolean := false;
begin
    -- ------------------------------------------------------------------
    -- 0. Fixtures
    -- ------------------------------------------------------------------
    execute 'alter table auth.users add column if not exists raw_app_meta_data jsonb default ''{}''::jsonb';

    insert into auth.users (id, email)
    values
        (v_super, v_super_email),
        (v_owner, 'aal2-owner@test.local')
    on conflict (id) do nothing;

    insert into public.usuarios (user_id, email, rol)
    values (v_super, v_super_email, 'superadmin')
    on conflict (user_id) do update set rol = 'superadmin';

    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner, 'email', 'aal2-owner@test.local', 'aal', 'aal1')::text,
        true
    );

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner, 'QA AAL2 Owner', 'qa-aal2-owner-' || left(v_owner::text, 8))
    returning id into v_negocio;

    -- ------------------------------------------------------------------
    -- 1. Helper: base rol intacta, aal2 separado
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_super::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', v_super_email, 'aal', 'aal1')::text,
        true
    );

    if public.es_superadmin() is not true then
        raise exception 'es_superadmin() debe seguir true en aal1 para bootstrap/rol';
    end if;
    if public.es_superadmin_aal2() is true then
        raise exception 'es_superadmin_aal2() debe ser false en aal1';
    end if;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', v_super_email, 'aal', 'aal2')::text,
        true
    );
    if public.es_superadmin_aal2() is not true then
        raise exception 'es_superadmin_aal2() debe ser true en aal2';
    end if;

    -- ------------------------------------------------------------------
    -- 2. RLS: usuarios / negocios / suscripciones
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', v_super_email, 'aal', 'aal1')::text,
        true
    );
    execute 'set local role authenticated';

    select count(*) into v_count from public.usuarios;
    if v_count <> 1 then
        raise exception 'RLS usuarios aal1: se esperaba solo la fila propia, vino %', v_count;
    end if;

    select count(*) into v_count from public.negocios;
    if v_count <> 0 then
        raise exception 'RLS negocios aal1: no debería ver negocios, vino %', v_count;
    end if;

    select count(*) into v_count from public.suscripciones;
    if v_count <> 0 then
        raise exception 'RLS suscripciones aal1: no debería ver suscripciones, vino %', v_count;
    end if;

    execute 'reset role';

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', v_super_email, 'aal', 'aal2')::text,
        true
    );
    execute 'set local role authenticated';

    select count(*) into v_count from public.usuarios;
    if v_count < 2 then
        raise exception 'RLS usuarios aal2: se esperaban todas las filas, vino %', v_count;
    end if;

    select count(*) into v_count from public.negocios;
    if v_count < 1 then
        raise exception 'RLS negocios aal2: se esperaba ver el negocio, vino %', v_count;
    end if;

    select count(*) into v_count from public.suscripciones;
    if v_count < 1 then
        raise exception 'RLS suscripciones aal2: se esperaba ver la suscripción, vino %', v_count;
    end if;

    execute 'reset role';

    -- ------------------------------------------------------------------
    -- 3. RPC representativas: aal1 bloqueado, aal2 habilitado
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', v_super_email, 'aal', 'aal1')::text,
        true
    );

    v_res := public.admin_negocios();
    if coalesce((v_res->>'ok')::boolean, true) then
        raise exception 'admin_negocios aal1 no debe ejecutar: %', v_res;
    end if;

    v_bloqueado := false;
    begin
        v_res := public.admin_metricas_saas();
        v_bloqueado := not coalesce((v_res->>'ok')::boolean, false);
    exception when others then
        -- La función puede denegar con excepción 42501; también es un bloqueo.
        v_bloqueado := true;
    end;
    if not v_bloqueado then
        raise exception 'admin_metricas_saas aal1 no debe ejecutar: %', v_res;
    end if;

    v_res := public.admin_suscripciones_resumen();
    if coalesce((v_res->>'ok')::boolean, true) then
        raise exception 'admin_suscripciones_resumen aal1 no debe ejecutar: %', v_res;
    end if;

    v_res := public.admin_tramos_pro();
    if coalesce((v_res->>'ok')::boolean, true) then
        raise exception 'admin_tramos_pro aal1 no debe ejecutar: %', v_res;
    end if;

    v_res := public.admin_marcar_plan(v_negocio, 'pro');
    if coalesce((v_res->>'ok')::boolean, true) then
        raise exception 'admin_marcar_plan aal1 no debe ejecutar: %', v_res;
    end if;

    v_res := public.contratar_plan_pro(v_negocio, 30, 15000);
    if coalesce((v_res->>'ok')::boolean, true) then
        raise exception 'contratar_plan_pro aal1 no debe ejecutar: %', v_res;
    end if;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'email', v_super_email, 'aal', 'aal2')::text,
        true
    );

    v_res := public.admin_negocios();
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'admin_negocios aal2 debe ejecutar: %', v_res;
    end if;

    v_res := public.admin_suscripciones_resumen();
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'admin_suscripciones_resumen aal2 debe ejecutar: %', v_res;
    end if;

    v_res := public.admin_tramos_pro();
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'admin_tramos_pro aal2 debe ejecutar: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 4. Políticas
    -- ------------------------------------------------------------------
    select qual, with_check
      into v_qual, v_check
      from pg_policies
     where schemaname = 'public'
       and tablename = 'usuarios'
       and policyname = 'usuarios_select_super';
    if v_qual is null or position('es_superadmin_aal2' in v_qual) = 0 then
        raise exception 'usuarios_select_super no exige aal2: %', v_qual;
    end if;

    -- ------------------------------------------------------------------
    -- 5. Bootstrap en aal1: reclamar_superadmin sigue funcionando
    -- ------------------------------------------------------------------
    delete from public.usuarios where rol = 'superadmin';
    insert into public.superadmin_bootstrap (id, email)
    values (true, 'aal2-bootstrap@test.local')
    on conflict (id) do update set email = excluded.email;

    insert into auth.users (id, email)
    values (v_bootstrap, 'aal2-bootstrap@test.local')
    on conflict (id) do nothing;

    perform set_config('request.jwt.claim.sub', v_bootstrap::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_bootstrap, 'email', 'aal2-bootstrap@test.local', 'aal', 'aal1')::text,
        true
    );

    v_res := public.reclamar_superadmin();
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'reclamar_superadmin debe funcionar en aal1: %', v_res;
    end if;
    if public.es_superadmin() is not true then
        raise exception 'El bootstrap no dejó el rol superadmin';
    end if;
    if public.es_superadmin_aal2() is true then
        raise exception 'El bootstrap no debe promover a aal2';
    end if;

    -- ------------------------------------------------------------------
    -- 6. Roles normales intactos
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner, 'email', 'aal2-owner@test.local', 'aal', 'aal1')::text,
        true
    );

    if public.es_superadmin() is true or public.es_superadmin_aal2() is true then
        raise exception 'La dueña normal no debe ser superadmin';
    end if;

    v_res := public.mi_suscripcion();
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'mi_suscripcion de dueña normal se rompió: %', v_res;
    end if;

    execute 'set local role authenticated';
    select count(*) into v_count from public.negocios;
    execute 'reset role';
    if v_count <> 1 then
        raise exception 'La dueña normal debe ver su negocio, vio %', v_count;
    end if;

    raise notice 'TODO OK — 622 superadmin AAL2 (RLS, RPC, bootstrap, roles normales)';
end;
$qa$;

rollback;
