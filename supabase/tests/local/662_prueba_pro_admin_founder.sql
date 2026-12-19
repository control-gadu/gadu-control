-- ============================================================================
-- 662_prueba_pro_admin_founder.sql — VERIFICACIÓN LOCAL DE LA FASE 163
-- ============================================================================
-- SOLO `.pgtest`. No ejecutar en Supabase.
-- Requiere la cadena completa hasta 20270142040000 (incluye 162).
--
-- Verifica:
--   * admin_iniciar_prueba_pro / admin_terminar_prueba_pro exigen SuperAdmin AAL2
--   * admin_iniciar atraviesa el flag global apagado (origen superadmin)
--   * una sola prueba por negocio: repetir da ya_usado, incluso tras terminar
--   * admin_terminar cierra la prueba, conserva pro_trial_usado y audita motivo
--   * motivo inválido (>200) se rechaza y no toca la suscripción
--   * otorgar Founder (manual / invitación temporal) limpia pro_trial_hasta y
--     marca pro_trial_usado=true; no hay superposición ni reanudación
--   * misión admin/motivo queda en audit_log (pro_trial_*_admin)
-- ============================================================================

begin;
set client_min_messages = notice;

do $qa$
declare
    v_owner_a       uuid := '66200000-0000-4000-8000-000000000001';
    v_owner_b       uuid := '66200000-0000-4000-8000-000000000002';
    v_owner_c       uuid := '66200000-0000-4000-8000-000000000003';
    v_super         uuid := '44444444-4444-4444-4444-444444444444';
    v_inv           uuid := '66200000-0000-4000-8000-000000000010';
    v_a             uuid;
    v_b             uuid;
    v_c             uuid;
    v_res           jsonb;
    v_susc          public.suscripciones%rowtype;
    v_hasta_antes   timestamptz;
    v_audit         integer;
    v_cerro         boolean;
begin
    execute 'alter table auth.users add column if not exists raw_app_meta_data jsonb default ''{}''::jsonb';

    insert into auth.users (id, email)
    values
        (v_owner_a, 'owner662a@test.local'),
        (v_owner_b, 'owner662b@test.local'),
        (v_owner_c, 'owner662c@test.local'),
        (v_super, 'superadmin@test.local')
    on conflict (id) do nothing;

    insert into public.usuarios (user_id, email, rol)
    values (v_super, 'superadmin@test.local', 'superadmin')
    on conflict (user_id) do update set rol = 'superadmin';

    -- Flag global apagado: el admin con origen superadmin igual debe poder.
    update public.configuracion_plataforma
       set prueba_pro_habilitada = false
     where id;

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_a, 'QA 662 Admin A', 'qa-662-admin-a')
    returning id into v_a;
    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_b, 'QA 662 Founder B', 'qa-662-founder-b')
    returning id into v_b;
    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_c, 'QA 662 Founder C', 'qa-662-founder-c')
    returning id into v_c;

    -- ------------------------------------------------------------------
    -- 1. Guard AAL2 en las RPC admin
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner_a, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_owner_a::text, true);

    v_res := public.admin_iniciar_prueba_pro(v_a, 'QA 662 sin permiso');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'no_superadmin' then
        raise exception 'Owner no debería iniciar prueba admin: %', v_res;
    end if;
    v_res := public.admin_terminar_prueba_pro(v_a, 'QA 662 sin permiso');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'no_superadmin' then
        raise exception 'Owner no debería terminar prueba admin: %', v_res;
    end if;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_super::text, true);

    v_res := public.admin_iniciar_prueba_pro(v_a, 'QA 662 aal1');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'no_superadmin' then
        raise exception 'SuperAdmin aal1 no debería iniciar prueba admin: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 2. SuperAdmin AAL2 inicia con flag global apagado
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'role', 'authenticated', 'aal', 'aal2')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_super::text, true);

    v_res := public.admin_iniciar_prueba_pro(v_a, 'QA 662 alta manual');
    if coalesce((v_res->>'ok')::boolean, false) is not true
       or coalesce((v_res->>'dias')::integer, 0) <> 15 then
        raise exception 'admin_iniciar_prueba_pro debía iniciar con flag off: %', v_res;
    end if;
    v_hasta_antes := (v_res->>'pro_trial_hasta')::timestamptz;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_a;
    if not coalesce(v_susc.pro_trial_usado, false)
       or v_susc.pro_trial_hasta is null
       or v_susc.pro_trial_origen is distinct from 'superadmin'
       or v_susc.pro_trial_hasta <= timezone('utc'::text, now()) then
        raise exception 'La prueba admin no quedó con origen superadmin: %', row_to_json(v_susc);
    end if;

    select count(*) into v_audit
      from public.audit_log a
     where a.accion = 'pro_trial_iniciado_admin'
       and a.entidad = 'suscripcion'
       and a.entidad_id = v_a::text
       and a.actor_user_id = v_super
       and a.detalle->>'origen' = 'superadmin'
       and a.detalle->>'motivo' = 'QA 662 alta manual';
    if v_audit < 1 then
        raise exception 'Falta auditoría pro_trial_iniciado_admin con motivo';
    end if;

    -- Regla estricta de una sola prueba: el segundo intento no toca la fecha.
    v_res := public.admin_iniciar_prueba_pro(v_a, 'QA 662 intento repetido');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'ya_usado' then
        raise exception 'La segunda prueba admin debía ser ya_usado: %', v_res;
    end if;
    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_a;
    if v_susc.pro_trial_hasta is distinct from v_hasta_antes then
        raise exception 'El intento repetido movió pro_trial_hasta';
    end if;

    -- ------------------------------------------------------------------
    -- 3. Admin termina la prueba: cierra, conserva usado y audita motivo
    -- ------------------------------------------------------------------
    v_res := public.admin_terminar_prueba_pro(v_a, 'QA 662 terminar');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'admin_terminar_prueba_pro falló: %', v_res;
    end if;
    if public.es_prueba_pro_activa(v_a) is true then
        raise exception 'La prueba siguió activa después de terminar';
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_a;
    if not coalesce(v_susc.pro_trial_usado, false)
       or v_susc.pro_trial_terminado_en is null
       or v_susc.pro_trial_hasta > timezone('utc'::text, now()) then
        raise exception 'admin_terminar no cerró correctamente: %', row_to_json(v_susc);
    end if;

    select count(*) into v_audit
      from public.audit_log a
     where a.accion = 'pro_trial_terminado_admin'
       and a.entidad_id = v_a::text
       and a.actor_user_id = v_super
       and a.detalle->>'motivo' = 'QA 662 terminar';
    if v_audit < 1 then
        raise exception 'Falta auditoría pro_trial_terminado_admin con motivo';
    end if;

    v_res := public.admin_iniciar_prueba_pro(v_a, 'QA 662 reintento tras terminar');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'ya_usado' then
        raise exception 'Terminar no debe habilitar una nueva prueba: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 4. Motivo inválido (>200) se rechaza antes de tocar la suscripción
    -- ------------------------------------------------------------------
    v_res := public.admin_iniciar_prueba_pro(v_b, repeat('x', 201));
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'motivo_invalido' then
        raise exception 'Motivo de más de 200 debería rechazarse: %', v_res;
    end if;
    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_b;
    if coalesce(v_susc.pro_trial_usado, false)
       or v_susc.pro_trial_hasta is not null then
        raise exception 'El motivo inválido tocó la suscripción de B';
    end if;

    -- ------------------------------------------------------------------
    -- 5. Founder manual (lifetime): corta la prueba y bloquea para siempre
    -- ------------------------------------------------------------------
    v_res := public.admin_iniciar_prueba_pro(v_b, 'QA 662 trial previo founder');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'No se pudo iniciar trial previo en B: %', v_res;
    end if;

    v_res := public.admin_marcar_lifetime(v_b, true, 'QA 662 founder manual');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'No se pudo marcar Founder manual en B: %', v_res;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_b;
    if not coalesce(v_susc.es_lifetime, false)
       or v_susc.pro_trial_hasta is not null
       or coalesce(v_susc.pro_trial_usado, false) is not true
       or v_susc.pro_trial_terminado_en is null then
        raise exception 'Founder manual no consumió/limpió la prueba: %', row_to_json(v_susc);
    end if;

    v_res := public.admin_iniciar_prueba_pro(v_b, 'QA 662 intento founder');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'es_founder' then
        raise exception 'Founder vigente debía devolver es_founder: %', v_res;
    end if;
    v_res := public.admin_terminar_prueba_pro(v_b, 'QA 662 terminar founder');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'es_founder' then
        raise exception 'Founder vigente no debe poder terminar prueba: %', v_res;
    end if;

    v_res := public.admin_marcar_lifetime(v_b, false, 'QA 662 revocar founder');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'No se pudo revocar Founder en B: %', v_res;
    end if;
    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_b;
    if coalesce(v_susc.es_lifetime, false)
       or v_susc.pro_trial_hasta is not null
       or coalesce(v_susc.pro_trial_usado, false) is not true then
        raise exception 'Tras revocar Founder debería seguir bloqueada la prueba: %', row_to_json(v_susc);
    end if;
    v_res := public.admin_iniciar_prueba_pro(v_b, 'QA 662 tras revocar');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'ya_usado' then
        raise exception 'Ex-Founder no debe reanudar la prueba: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 6. Founder temporal por invitación: mismo hardening y vencimiento
    -- ------------------------------------------------------------------
    v_res := public.admin_iniciar_prueba_pro(v_c, 'QA 662 trial previo invitacion');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'No se pudo iniciar trial previo en C: %', v_res;
    end if;

    insert into public.founder_invitaciones (
        id, email, email_normalizado, nivel, token_hash, estado,
        negocio_id, creada_por, expira_en
    ) values (
        v_inv, 'owner662c@test.local', 'owner662c@test.local', '6m',
        'qa-662-token-hash', 'pendiente_negocio', v_c, v_super,
        timezone('utc'::text, now()) + interval '7 days'
    );

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner_c, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_owner_c::text, true);

    v_res := public.f4_aplicar_founder_invitacion(v_inv, v_c);
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'No se pudo aplicar la invitación Founder temporal: %', v_res;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_c;
    if not coalesce(v_susc.es_lifetime, false)
       or v_susc.founder_tipo is distinct from 'temporal'
       or v_susc.founder_hasta is null
       or v_susc.pro_trial_hasta is not null
       or coalesce(v_susc.pro_trial_usado, false) is not true
       or v_susc.pro_trial_terminado_en is null then
        raise exception 'Invitación Founder temporal no consumió/limpió la prueba: %', row_to_json(v_susc);
    end if;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'role', 'authenticated', 'aal', 'aal2')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_super::text, true);

    v_res := public.admin_iniciar_prueba_pro(v_c, 'QA 662 intento founder temporal');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'es_founder' then
        raise exception 'Founder temporal vigente debía devolver es_founder: %', v_res;
    end if;

    -- Vence el Founder temporal; la prueba debe seguir consumida.
    update public.suscripciones s
       set founder_hasta = timezone('utc'::text, now()) - interval '1 day'
     where s.negocio_id = v_c;
    v_cerro := public.f4_cerrar_founder_temporal(v_c);
    if v_cerro is not true then
        raise exception 'f4_cerrar_founder_temporal no cerró el Founder vencido';
    end if;
    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_c;
    if coalesce(v_susc.es_lifetime, false)
       or coalesce(v_susc.pro_trial_usado, false) is not true
       or v_susc.pro_trial_hasta is not null then
        raise exception 'Al vencer Founder temporal la prueba no debe reanudarse: %', row_to_json(v_susc);
    end if;

    v_res := public.admin_iniciar_prueba_pro(v_c, 'QA 662 tras founder temporal');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'ya_usado' then
        raise exception 'Ex-Founder temporal no debe reanudar la prueba: %', v_res;
    end if;

    raise notice 'TODO OK — 662 prueba Pro admin y bloqueo Founder (AAL2, motivo, 1 sola vez, hardening)';
end
$qa$;

rollback;
