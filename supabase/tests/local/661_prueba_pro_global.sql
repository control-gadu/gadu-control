-- ============================================================================
-- 661_prueba_pro_global.sql — VERIFICACIÓN LOCAL DE LA FASE 162
-- ============================================================================
-- SOLO `.pgtest`. No ejecutar en Supabase.
-- Requiere la cadena de migraciones hasta 20270142030000.
--
-- Verifica:
--   * flag default false y lectura prueba_pro_global_estado()
--   * flag off: iniciar_prueba_pro rechaza con prueba_deshabilitada sin tocar datos
--   * admin_guardar_prueba_pro_global exige SuperAdmin AAL2 (owner y aal1 no pasan)
--   * SuperAdmin AAL2 enciende el flag y audita prueba_pro_global_cambiada
--   * flag on: un admin de negocio Freemium inicia la prueba normalmente
--     (Fase 169: con la compuerta de cupo 60 abierta con 60 Pro pago activos)
--   * apagar el flag no corta una prueba ya activa
--   * origen interno 'superadmin' atraviesa el flag apagado
-- ============================================================================

begin;
set client_min_messages = notice;

do $qa$
declare
    v_owner   uuid := '66100000-0000-4000-8000-000000000001';
    v_owner_b uuid := '66100000-0000-4000-8000-000000000002';
    v_super   uuid := '44444444-4444-4444-4444-444444444444';
    v_a       uuid;
    v_b       uuid;
    v_susc    public.suscripciones%rowtype;
    v_res     jsonb;
    v_estado  jsonb;
    v_flag    boolean;
    v_audit   integer;
    v_i       integer;
    v_otro_usuario uuid;
    v_otro    uuid;
begin
    execute 'alter table auth.users add column if not exists raw_app_meta_data jsonb default ''{}''::jsonb';

    insert into auth.users (id, email)
    values
        (v_owner, 'owner661@test.local'),
        (v_owner_b, 'owner661b@test.local'),
        (v_super, 'superadmin@test.local')
    on conflict (id) do nothing;

    insert into public.usuarios (user_id, email, rol)
    values (v_super, 'superadmin@test.local', 'superadmin')
    on conflict (user_id) do update
       set rol = 'superadmin';

    -- ------------------------------------------------------------------
    -- 1. Flag por defecto en false + lectura para authenticated
    -- ------------------------------------------------------------------
    select c.prueba_pro_habilitada
      into strict v_flag
      from public.configuracion_plataforma c
     where c.id;
    if v_flag is not false then
        raise exception 'La prueba Pro debería estar apagada por defecto: %', v_flag;
    end if;

    v_estado := public.prueba_pro_global_estado();
    if coalesce((v_estado->>'ok')::boolean, false) is not true
       or coalesce((v_estado->>'habilitada')::boolean, true) is not false then
        raise exception 'prueba_pro_global_estado() no informa apagada: %', v_estado;
    end if;

    -- ------------------------------------------------------------------
    -- 2. Negocios Freemium elegibles
    -- ------------------------------------------------------------------
    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner, 'QA 661 Prueba Global A', 'qa-661-prueba-global-a')
    returning id into v_a;

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner_b, 'QA 661 Prueba Global B', 'qa-661-prueba-global-b')
    returning id into v_b;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_a;
    if v_susc.id is null then
        raise exception 'El alta del negocio A no creó una suscripción';
    end if;

    -- ------------------------------------------------------------------
    -- 3. Flag apagado: el admin no puede iniciar la prueba
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_owner::text, true);

    v_res := public.iniciar_prueba_pro(v_a);
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'prueba_deshabilitada' then
        raise exception 'Con flag off debía rechazar con prueba_deshabilitada: %', v_res;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_a;
    if coalesce(v_susc.pro_trial_usado, false)
       or v_susc.pro_trial_hasta is not null then
        raise exception 'El rechazo por flag modificó la prueba: %', row_to_json(v_susc);
    end if;

    -- ------------------------------------------------------------------
    -- 4. Guard AAL2: ni un owner ni un SuperAdmin aal1 pueden guardar
    -- ------------------------------------------------------------------
    v_res := public.admin_guardar_prueba_pro_global(true, 'QA 661 sin permiso');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'no_superadmin' then
        raise exception 'Un owner no debería poder guardar el flag: %', v_res;
    end if;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_super::text, true);

    v_res := public.admin_guardar_prueba_pro_global(true, 'QA 661 aal1');
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'no_superadmin' then
        raise exception 'SuperAdmin aal1 no debería poder guardar el flag: %', v_res;
    end if;

    select c.prueba_pro_habilitada
      into strict v_flag
      from public.configuracion_plataforma c
     where c.id;
    if v_flag is not false then
        raise exception 'El flag no debería haber cambiado tras los rechazos';
    end if;

    -- ------------------------------------------------------------------
    -- 5. SuperAdmin AAL2 enciende el flag y deja auditoría
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'role', 'authenticated', 'aal', 'aal2')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_super::text, true);

    v_res := public.admin_guardar_prueba_pro_global(true, 'QA 661 habilitar');
    if coalesce((v_res->>'ok')::boolean, false) is not true
       or coalesce((v_res->>'habilitada')::boolean, false) is not true then
        raise exception 'SuperAdmin AAL2 no pudo habilitar el flag: %', v_res;
    end if;

    select count(*) into v_audit
      from public.audit_log a
     where a.accion = 'prueba_pro_global_cambiada'
       and a.entidad = 'configuracion_plataforma'
       and a.entidad_id = 'singleton'
       and a.actor_user_id = v_super
       and coalesce((a.detalle->>'antes')::boolean, true) is false
       and coalesce((a.detalle->>'despues')::boolean, false) is true
       and a.detalle->>'motivo' = 'QA 661 habilitar';
    if v_audit < 1 then
        raise exception 'Falta auditoría prueba_pro_global_cambiada';
    end if;

    v_estado := public.prueba_pro_global_estado();
    if coalesce((v_estado->>'habilitada')::boolean, false) is not true then
        raise exception 'prueba_pro_global_estado() no refleja el flag encendido: %', v_estado;
    end if;

    -- ------------------------------------------------------------------
    -- 5b. Fase 169 / 171: abrir la compuerta de cupo 60 (60 Pro pago activos).
    --     El alta de cada negocio crea su suscripción; luego se pasa a Pro
    --     pago activo y vigente y se le registra un pago real confirmado en
    --     suscripcion_pagos (Fase 171: sin pago no cuenta). Todo dentro de
    --     la transacción con ROLLBACK.
    -- ------------------------------------------------------------------
    for v_i in 1..60 loop
        v_otro_usuario := gen_random_uuid();
        insert into auth.users (id, email)
        values (v_otro_usuario, 'owner661-pro-' || v_i || '@test.local');

        insert into public.negocios (dueno_id, nombre_negocio, slug)
        values (v_otro_usuario, 'QA 661 Pro Pago ' || v_i, 'qa-661-pro-pago-' || v_i)
        returning id into v_otro;

        update public.suscripciones s
           set plan_id = (select id from public.planes where codigo = 'pro' limit 1),
               estado = 'activo',
               fecha_inicio = timezone('utc'::text, now()),
               fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
               fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
         where s.negocio_id = v_otro;

        insert into public.suscripcion_pagos (
            negocio_id, tipo, monto_ars, periodo_dias, desde, hasta, estado
        ) values (
            v_otro, 'alta', 15000, 30,
            timezone('utc'::text, now()),
            timezone('utc'::text, now()) + interval '30 days',
            'confirmado'
        );
    end loop;

    if public.f4_contar_pro_pagos_activos() < 60 then
        raise exception 'La compuerta de cupo 60 no ve los 60 Pro pago activos: %',
            public.f4_contar_pro_pagos_activos();
    end if;

    -- ------------------------------------------------------------------
    -- 6. Flag encendido: el admin inicia la prueba normalmente
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_owner::text, true);

    v_res := public.iniciar_prueba_pro(v_a);
    if coalesce((v_res->>'ok')::boolean, false) is not true
       or coalesce((v_res->>'dias')::integer, 0) <> 15 then
        raise exception 'Con flag on debía iniciar la prueba: %', v_res;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_a;
    if not coalesce(v_susc.pro_trial_usado, false)
       or v_susc.pro_trial_hasta is null
       or v_susc.pro_trial_hasta <= timezone('utc'::text, now()) then
        raise exception 'La prueba iniciada no quedó registrada: %', row_to_json(v_susc);
    end if;

    -- ------------------------------------------------------------------
    -- 7. Apagar el flag no corta la prueba ya activa
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super, 'role', 'authenticated', 'aal', 'aal2')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_super::text, true);

    v_res := public.admin_guardar_prueba_pro_global(false, 'QA 661 apagar');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'SuperAdmin AAL2 no pudo apagar el flag: %', v_res;
    end if;

    if public.es_prueba_pro_activa(v_a) is not true then
        raise exception 'Apagar el flag cortó una prueba ya activa';
    end if;

    -- ------------------------------------------------------------------
    -- 8. Un negocio nuevo con flag apagado sigue rechazado
    -- ------------------------------------------------------------------
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner_b, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    perform set_config('request.jwt.claim.sub', v_owner_b::text, true);

    v_res := public.iniciar_prueba_pro(v_b);
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') is distinct from 'prueba_deshabilitada' then
        raise exception 'Negocio B debía quedar rechazado con flag off: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 9. Bypass interno: origen 'superadmin' atraviesa el flag apagado
    -- ------------------------------------------------------------------
    -- En producción lo invocará la RPC admin de un tramo posterior. Acá se
    -- llama directo como superusuario del harness (está revocada para
    -- authenticated).
    v_res := public.iniciar_prueba_pro_interno(v_b, 'superadmin');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'El origen superadmin debía atravesar el flag apagado: %', v_res;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_b;
    if not coalesce(v_susc.pro_trial_usado, false)
       or v_susc.pro_trial_origen is distinct from 'superadmin'
       or v_susc.pro_trial_hasta is null then
        raise exception 'El bypass superadmin no registró la prueba: %', row_to_json(v_susc);
    end if;

    raise notice 'TODO OK — 661 prueba Pro: flag global (default off, gate, admin AAL2, bypass superadmin)';
end
$qa$;

rollback;
