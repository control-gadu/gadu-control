-- ============================================================================
-- 50_equipo_invitaciones.sql — VERIFICACIÓN REAL DE LA FASE 3 (EQUIPO)
-- ============================================================================
-- SOLO PARA EL ENTORNO LOCAL DE PRUEBAS (.pgtest). No ejecutar en Supabase.
--
-- Requisitos: haber corrido, en este orden, sobre la base de prueba:
--   1. supabase/tests/local/00_bootstrap.sql
--   2. schema.sql
--   3. supabase/tests/local/01_seed_datos.sql
--   4. supabase/sql/multi-tenant-fase1.sql
--   5. supabase/sql/fase2-1-catalogo-publico.sql
--   6. supabase/sql/fase3-equipo-invitaciones.sql   (dos veces: idempotencia)
--
-- Qué verifica: contrato JSON de las 3 RPC de equipo, permisos (solo
-- authenticated), invitación/actualización/reactivación, resolución del negocio
-- (dueño/admin, sin negocio, no admin), dos administradores, protecciones del
-- dueño/uno mismo, desactivación con efecto real en RLS, onboarding (INSERT
-- directo en negocios + equipo_negocio) y no-regresión de Fase 1/2.1.
--
-- Falla ruidosamente con RAISE EXCEPTION y termina con "TODO OK".
-- ============================================================================

set client_min_messages = notice;

-- ----------------------------------------------------------------------------
-- 0. INFRAESTRUCTURA DE TEST
-- ----------------------------------------------------------------------------
create table if not exists pg_temp.mt_checks (
    orden    serial primary key,
    mensaje  text not null
);

create or replace function pg_temp.ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.mt_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

-- ============================================================================
-- 1. ESTRUCTURA, CONTRATO Y ESTADO INICIAL
-- ============================================================================
do $t$
declare
    v_nego_paula uuid;
    v_json       jsonb;
    v_equipo     jsonb;
    v_miembro    jsonb;
    v_c          bigint;
    v_txt        text;
    v_err        text;
    v_e1         jsonb;
    v_e2         jsonb;
    v_e3         jsonb;
    v_e4         jsonb;
    v_sin_claims jsonb;
begin
    raise notice '--- 1. Estructura, contrato y estado inicial ---';

    select n.id into v_nego_paula
      from public.negocios n
     where n.slug = 'paula-m-control'
     order by n.creado_en, n.id
     limit 1;

    -- 1.1 Las 3 RPC (y el helper interno) existen, SECURITY DEFINER y search_path.
    select count(*) into v_c
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('invitar_miembro', 'equipo_negocio', 'cambiar_estado_miembro');
    perform pg_temp.ok(v_c = 3, 'existen las 3 RPC de Fase 3');

    select count(*) into v_c
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('invitar_miembro', 'equipo_negocio', 'cambiar_estado_miembro')
       and p.prosecdef;
    perform pg_temp.ok(v_c = 3, 'las 3 RPC son SECURITY DEFINER');

    select count(*) into v_c
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('invitar_miembro', 'equipo_negocio', 'cambiar_estado_miembro')
       and array_to_string(p.proconfig, '|') like '%search_path=public, pg_temp%';
    perform pg_temp.ok(v_c = 3, 'las 3 RPC tienen search_path = public, pg_temp');

    select count(*) into v_c
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'f3_negocio_gestionable'
       and p.prosecdef;
    perform pg_temp.ok(v_c = 1, 'existe el helper interno f3_negocio_gestionable (SECURITY DEFINER)');

    -- 1.2 Permisos: anon NO ejecuta; authenticated SÍ; helper interno sin grants.
    perform pg_temp.ok(
        not has_function_privilege('anon', 'public.invitar_miembro(text, text, uuid)', 'execute'),
        'anon NO puede ejecutar invitar_miembro');
    perform pg_temp.ok(
        not has_function_privilege('anon', 'public.equipo_negocio(uuid)', 'execute'),
        'anon NO puede ejecutar equipo_negocio');
    perform pg_temp.ok(
        not has_function_privilege('anon', 'public.cambiar_estado_miembro(uuid, boolean, uuid)', 'execute'),
        'anon NO puede ejecutar cambiar_estado_miembro');
    perform pg_temp.ok(
        has_function_privilege('authenticated', 'public.invitar_miembro(text, text, uuid)', 'execute'),
        'authenticated puede ejecutar invitar_miembro');
    perform pg_temp.ok(
        has_function_privilege('authenticated', 'public.equipo_negocio(uuid)', 'execute'),
        'authenticated puede ejecutar equipo_negocio');
    perform pg_temp.ok(
        has_function_privilege('authenticated', 'public.cambiar_estado_miembro(uuid, boolean, uuid)', 'execute'),
        'authenticated puede ejecutar cambiar_estado_miembro');
    perform pg_temp.ok(
        not has_function_privilege('authenticated', 'public.f3_negocio_gestionable(uuid)', 'execute'),
        'el helper interno NO se otorga a authenticated');

    -- 1.3 Estado inicial (la 2da corrida del script no duplica membresías).
    select count(*) into v_c from public.miembros_negocio;
    perform pg_temp.ok(v_c = 2,
        'estado inicial: 2 membresías (Paula y la otra dueña), sin duplicados');

    -- 1.4 equipo_negocio de Paula: contrato exacto.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_equipo;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_equipo->>'ok' = 'true', 'equipo_negocio de Paula responde ok');
    perform pg_temp.ok((v_equipo->>'negocio_id')::uuid = v_nego_paula,
        'equipo_negocio devuelve el negocio de Paula');
    perform pg_temp.ok(v_equipo->>'nombre_negocio' = 'Paula M Control',
        'equipo_negocio devuelve el nombre del negocio');
    perform pg_temp.ok((v_equipo->>'dueno_id')::uuid
                       = '11111111-1111-1111-1111-111111111111'::uuid,
        'equipo_negocio devuelve el dueno_id');
    perform pg_temp.ok(jsonb_array_length(v_equipo->'miembros') = 1,
        'equipo_negocio: 1 miembro inicial (Paula)');

    select count(*) into v_c
      from jsonb_object_keys(v_equipo) k
     where k not in ('ok', 'negocio_id', 'nombre_negocio', 'dueno_id', 'miembros');
    perform pg_temp.ok(v_c = 0, 'equipo_negocio: sin claves extra en el nivel raíz');
    select count(*) into v_c from jsonb_object_keys(v_equipo);
    perform pg_temp.ok(v_c = 5, 'equipo_negocio: exactamente 5 claves en el nivel raíz');

    v_miembro := v_equipo->'miembros'->0;
    select count(*) into v_c
      from jsonb_object_keys(v_miembro) k
     where k not in ('usuario_id', 'email', 'nombre', 'rol', 'activo', 'creado_en', 'es_dueno');
    perform pg_temp.ok(v_c = 0, 'miembro: solo las 7 claves del contrato');
    select count(*) into v_c from jsonb_object_keys(v_miembro);
    perform pg_temp.ok(v_c = 7, 'miembro: exactamente 7 claves');
    perform pg_temp.ok((v_miembro->>'usuario_id')::uuid
                       = '11111111-1111-1111-1111-111111111111'::uuid,
        'miembro: usuario_id de Paula');
    perform pg_temp.ok(v_miembro->>'email' = 'paula@test.local',
        'miembro: email de Paula');
    perform pg_temp.ok(v_miembro->>'nombre' = 'Paula',
        'miembro: nombre de Paula desde profiles');
    perform pg_temp.ok(v_miembro->>'rol' = 'admin', 'miembro: rol admin');
    perform pg_temp.ok((v_miembro->>'activo')::boolean is true, 'miembro: activo = true');
    perform pg_temp.ok((v_miembro->>'es_dueno')::boolean is true, 'miembro: es_dueno = true');
    perform pg_temp.ok(v_miembro->>'creado_en' is not null, 'miembro: trae creado_en');

    v_txt := v_equipo::text;
    perform pg_temp.ok(position('pin_contabilidad' in v_txt) = 0,
        'equipo_negocio no expone pin_contabilidad');
    perform pg_temp.ok(position('clientes' in v_txt) = 0
                       and position('ventas' in v_txt) = 0,
        'equipo_negocio no expone datos de clientes/ventas');

    -- 1.5 Cuentas sin negocio / sin sesión.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_e1;
    perform set_config('request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_e2;
    perform set_config('request.jwt.claims',
        '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_e3;
    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_e4;

    -- anon: sin permiso de ejecución (42501).
    execute 'set local role anon';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_err := null;
    begin
        execute 'select public.equipo_negocio()';
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;

    -- authenticated SIN claims: auth.uid() = null → sin_sesion.
    execute 'reset role';
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims', '{}', true);
    execute 'select public.equipo_negocio()' into v_sin_claims;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_e1->>'motivo' = 'sin_negocio',
        'empleada sin membresía: equipo_negocio → sin_negocio');
    perform pg_temp.ok(v_e2->>'motivo' = 'sin_negocio',
        'revendedora sin membresía: equipo_negocio → sin_negocio');
    perform pg_temp.ok(v_e3->>'motivo' = 'sin_negocio',
        'intrusa sin negocio: equipo_negocio → sin_negocio');
    perform pg_temp.ok(v_e4->>'motivo' = 'sin_negocio',
        'superadmin sin membresía: equipo_negocio → sin_negocio');
    perform pg_temp.ok(v_err = '42501',
        'anon no puede ejecutar equipo_negocio (42501)');
    perform pg_temp.ok(v_sin_claims->>'motivo' = 'sin_sesion',
        'authenticated sin claims: equipo_negocio → sin_sesion');
end;
$t$;

-- ============================================================================
-- 2. PAULA INVITA / ACTUALIZA MIEMBROS
-- ============================================================================
do $t$
declare
    v_nego_paula uuid;
    v_v1    jsonb;
    v_v2    jsonb;
    v_v3    jsonb;
    v_v4    jsonb;
    v_v5    jsonb;
    v_v6    jsonb;
    v_v7    jsonb;
    v_v8    jsonb;
    v_v9    jsonb;
    v_v10   jsonb;
    v_v11   jsonb;
    v_v12   jsonb;
    v_v13   jsonb;
    v_v14   jsonb;
    v_equipo1 jsonb;
    v_equipo2 jsonb;
    v_miembro jsonb;
    v_c      bigint;
    v_txt    text;
begin
    raise notice '--- 2. Invitaciones de Paula ---';

    select n.id into v_nego_paula
      from public.negocios n
     where n.slug = 'paula-m-control'
     order by n.creado_en, n.id limit 1;

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

    -- 2.1 Invita a la empleada (email con espacios/mayúsculas → se normaliza).
    execute format('select public.invitar_miembro(%L, %L)',
        ' empleada@test.local ', 'empleado') into v_v1;

    execute 'select public.equipo_negocio()' into v_equipo1;

    -- 2.2 Re-invita cambiando el rol.
    execute format('select public.invitar_miembro(%L, %L)',
        'empleada@test.local', 'revendedor') into v_v2;

    -- 2.3 Re-invita con mayúsculas y rol empleado otra vez.
    execute format('select public.invitar_miembro(%L, %L)',
        'EMPLEADA@TEST.LOCAL', 'empleado') into v_v3;

    -- 2.4 Errores de validación / destino.
    execute format('select public.invitar_miembro(%L, %L)',
        'fantasma@test.local', 'empleado') into v_v5;
    execute format('select public.invitar_miembro(%L, %L)',
        'paula@test.local', 'empleado') into v_v6;
    execute format('select public.invitar_miembro(%L, %L)',
        'sin-arroba', 'empleado') into v_v7;
    execute format('select public.invitar_miembro(%L, %L)',
        'a@b', 'empleado') into v_v8;
    execute format('select public.invitar_miembro(%L, %L)',
        '', 'empleado') into v_v9;
    execute format('select public.invitar_miembro(%L, %L)',
        'valido@test.local', 'admin') into v_v10;
    execute format('select public.invitar_miembro(%L, %L)',
        'valido@test.local', 'jefe') into v_v11;
    execute format('select public.invitar_miembro(%L, %L)',
        'valido@test.local', '') into v_v12;

    -- 2.5 Invita a la revendedora y la re-invita (sin duplicar).
    execute format('select public.invitar_miembro(%L, %L)',
        'revendedora@test.local', 'revendedor') into v_v13;
    execute format('select public.invitar_miembro(%L, %L)',
        'revendedora@test.local', 'revendedor') into v_v14;

    execute 'select public.equipo_negocio()' into v_equipo2;

    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    -- 2.6 Respuesta de la invitación.
    perform pg_temp.ok(v_v1->>'ok' = 'true' and v_v1->>'motivo' = 'invitado',
        'invitar empleada → ok/invitado');
    perform pg_temp.ok(v_v1->>'email' = 'empleada@test.local',
        'invitar normaliza el email (trim + lower)');
    perform pg_temp.ok((v_v1->>'usuario_id')::uuid
                       = '22222222-2222-2222-2222-222222222222'::uuid,
        'invitar devuelve el usuario_id de la empleada');
    perform pg_temp.ok((v_v1->>'negocio_id')::uuid = v_nego_paula,
        'invitar devuelve el negocio de Paula');
    perform pg_temp.ok(v_v1->>'rol' = 'empleado', 'invitar devuelve el rol aplicado');
    select count(*) into v_c from jsonb_object_keys(v_v1);
    perform pg_temp.ok(v_c = 6, 'respuesta invitado: exactamente 6 claves');

    -- 2.7 equipo_negocio después de invitar: orden dueño primero, datos completos.
    perform pg_temp.ok(jsonb_array_length(v_equipo1->'miembros') = 2,
        'equipo_negocio lista 2 miembros después de invitar');
    perform pg_temp.ok((v_equipo1->'miembros'->0->>'usuario_id')::uuid
                       = '11111111-1111-1111-1111-111111111111'::uuid,
        'equipo_negocio: el dueño va primero');
    v_miembro := v_equipo1->'miembros'->1;
    perform pg_temp.ok((v_miembro->>'usuario_id')::uuid
                       = '22222222-2222-2222-2222-222222222222'::uuid,
        'equipo_negocio: la empleada va segunda');
    perform pg_temp.ok(v_miembro->>'email' = 'empleada@test.local',
        'equipo_negocio: email de la empleada');
    perform pg_temp.ok(v_miembro->>'nombre' = 'Empleada',
        'equipo_negocio: nombre de la empleada desde profiles');
    perform pg_temp.ok(v_miembro->>'rol' = 'empleado', 'equipo_negocio: rol empleado');
    perform pg_temp.ok((v_miembro->>'activo')::boolean is true,
        'equipo_negocio: empleada activa');
    perform pg_temp.ok((v_miembro->>'es_dueno')::boolean is false,
        'equipo_negocio: la empleada NO es dueña');

    -- 2.8 Actualizaciones de rol.
    perform pg_temp.ok(v_v2->>'ok' = 'true' and v_v2->>'motivo' = 'actualizado',
        're-invitar a la empleada → ok/actualizado');
    perform pg_temp.ok(v_v2->>'rol' = 'revendedor',
        're-invitar actualiza el rol a revendedor');
    perform pg_temp.ok(v_v3->>'motivo' = 'actualizado'
                       and v_v3->>'email' = 'empleada@test.local'
                       and v_v3->>'rol' = 'empleado',
        're-invitar con mayúsculas normaliza y actualiza a empleado');

    -- 2.9 Errores. (Fase 6: un correo nuevo con el plan lleno responde límite,
    -- en vez del viejo "no_existe"; el flujo de link lo cubre el test 80.)
    perform pg_temp.ok(v_v5->>'ok' = 'false' and v_v5->>'motivo' = 'limite_empleados',
        'correo nuevo con plan lleno → limite_empleados');
    perform pg_temp.ok(v_v6->>'motivo' = 'es_dueno',
        'invitar a la dueña → es_dueno');
    perform pg_temp.ok(v_v7->>'motivo' = 'email_invalido'
                       and v_v8->>'motivo' = 'email_invalido'
                       and v_v9->>'motivo' = 'email_invalido',
        'emails inválidos → email_invalido (3 variantes)');
    perform pg_temp.ok(v_v10->>'motivo' = 'rol_invalido'
                       and v_v11->>'motivo' = 'rol_invalido'
                       and v_v12->>'motivo' = 'rol_invalido',
        'roles inválidos (admin/jefe/vacío) → rol_invalido');
    select count(*) into v_c from jsonb_object_keys(v_v5);
    perform pg_temp.ok(v_c = 3, 'respuesta de límite: ok, motivo y detalle');

    -- 2.10 Revendedora invitada y el equipo final.
    perform pg_temp.ok(v_v13->>'motivo' = 'invitado'
                       and v_v13->>'rol' = 'revendedor',
        'invitar a la revendedora → invitado/revendedor');
    perform pg_temp.ok(v_v14->>'motivo' = 'actualizado',
        're-invitar a la revendedora → actualizado (no duplica)');
    perform pg_temp.ok(jsonb_array_length(v_equipo2->'miembros') = 3,
        'equipo_negocio lista 3 miembros');
    perform pg_temp.ok((v_equipo2->'miembros'->1->>'usuario_id')::uuid
                       = '22222222-2222-2222-2222-222222222222'::uuid,
        'equipo_negocio mantiene el orden por creado_en');
    perform pg_temp.ok((v_equipo2->'miembros'->2->>'usuario_id')::uuid
                       = '33333333-3333-3333-3333-333333333333'::uuid,
        'equipo_negocio: la revendedora queda al final');

    -- 2.11 Estado real en la base.
    select count(*) into v_c from public.miembros_negocio where negocio_id = v_nego_paula;
    perform pg_temp.ok(v_c = 3, 'la base tiene 3 membresías en el negocio de Paula');
    select count(*) into v_c from public.miembros_negocio
     where negocio_id = v_nego_paula
       and usuario_id = '22222222-2222-2222-2222-222222222222';
    perform pg_temp.ok(v_c = 1, 'la empleada quedó en UN solo registro (no duplica)');
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego_paula
                   and usuario_id = '22222222-2222-2222-2222-222222222222'
                   and rol = 'empleado' and activo),
        'la empleada quedó con rol empleado y activa');
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego_paula
                   and usuario_id = '33333333-3333-3333-3333-333333333333'
                   and rol = 'revendedor' and activo),
        'la revendedora quedó con rol revendedor y activa');
    select count(*) into v_c from public.miembros_negocio;
    perform pg_temp.ok(v_c = 4, 'total de membresías = 4 (2 negocios)');
end;
$t$;

-- ============================================================================
-- 3. PERMISOS: empleada/revendedora/sin negocio NO pueden invitar
-- ============================================================================
do $t$
declare
    v_nego_paula uuid;
    v_emp   jsonb;
    v_rev   jsonb;
    v_intr  jsonb;
    v_super jsonb;
    v_err   text;
    v_sin_claims jsonb;
    v_c     bigint;
begin
    raise notice '--- 3. Permisos de invitación ---';

    select n.id into v_nego_paula
      from public.negocios n
     where n.slug = 'paula-m-control'
     order by n.creado_en, n.id limit 1;

    execute 'set local role authenticated';

    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    execute format('select public.invitar_miembro(%L, %L)',
        'nuevo@test.local', 'empleado') into v_emp;

    perform set_config('request.jwt.claims',
        '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);
    execute format('select public.invitar_miembro(%L, %L)',
        'nuevo@test.local', 'empleado') into v_rev;

    perform set_config('request.jwt.claims',
        '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
    execute format('select public.invitar_miembro(%L, %L)',
        'nuevo@test.local', 'empleado') into v_intr;

    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
    execute format('select public.invitar_miembro(%L, %L)',
        'nuevo@test.local', 'empleado') into v_super;

    -- authenticated sin claims → sin_sesion.
    perform set_config('request.jwt.claims', '{}', true);
    execute format('select public.invitar_miembro(%L, %L)',
        'nuevo@test.local', 'empleado') into v_sin_claims;

    -- anon → 42501 (sin permiso de ejecución).
    execute 'reset role';
    execute 'set local role anon';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_err := null;
    begin
        execute format('select public.invitar_miembro(%L, %L)',
            'nuevo@test.local', 'empleado');
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_emp->>'motivo' = 'no_admin',
        'empleada NO puede invitar (no_admin)');
    perform pg_temp.ok(v_rev->>'motivo' = 'no_admin',
        'revendedora NO puede invitar (no_admin)');
    perform pg_temp.ok(v_intr->>'motivo' = 'sin_negocio',
        'intrusa sin negocio NO puede invitar (sin_negocio)');
    perform pg_temp.ok(v_super->>'motivo' = 'sin_negocio',
        'superadmin sin membresía NO gestiona equipos por estas RPC (sin_negocio)');
    perform pg_temp.ok(v_sin_claims->>'motivo' = 'sin_sesion',
        'authenticated sin claims → sin_sesion');
    perform pg_temp.ok(v_err = '42501',
        'anon no puede ejecutar invitar_miembro (42501)');

    select count(*) into v_c from public.miembros_negocio where negocio_id = v_nego_paula;
    perform pg_temp.ok(v_c = 3,
        'los intentos sin permiso NO crearon membresías en el negocio de Paula');
end;
$t$;

-- ============================================================================
-- 4a. DOS ADMINISTRADORES: no degradar a un admin, un admin también gestiona
-- ============================================================================
do $t$
declare
    v_nego_paula uuid;
    v_inv    jsonb;
    v_equipo jsonb;
    v_inv2   jsonb;
    v_miembro jsonb;
    v_c      bigint;
begin
    raise notice '--- 4a. Dos administradores ---';

    select n.id into v_nego_paula
      from public.negocios n
     where n.slug = 'paula-m-control'
     order by n.creado_en, n.id limit 1;

    -- Fixture: 4444 queda como segundo admin (no dueño) del negocio de Paula.
    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_nego_paula, '44444444-4444-4444-4444-444444444444', 'admin', true)
    on conflict (negocio_id, usuario_id) do update
        set rol = 'admin', activo = true;

    -- 4a.1 Paula intenta invitar/bajar de rol al segundo admin → es_admin.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute format('select public.invitar_miembro(%L, %L)',
        'superadmin@test.local', 'empleado') into v_inv;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    -- 4a.2 El segundo admin puede listar el equipo y gestionar invitaciones.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_equipo;
    execute format('select public.invitar_miembro(%L, %L)',
        'nuevo@test.local', 'empleado') into v_inv2;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_inv->>'ok' = 'false' and v_inv->>'motivo' = 'es_admin',
        'invitar a un admin existente → es_admin (no lo degrada)');
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego_paula
                   and usuario_id = '44444444-4444-4444-4444-444444444444'
                   and rol = 'admin' and activo),
        'el segundo admin conserva rol admin y activo'
    );

    perform pg_temp.ok(v_equipo->>'ok' = 'true'
                       and (v_equipo->>'negocio_id')::uuid = v_nego_paula,
        'el segundo admin ve el mismo negocio en equipo_negocio');
    perform pg_temp.ok(jsonb_array_length(v_equipo->'miembros') = 4,
        'equipo_negocio lista 4 miembros (dueño + empleada + revendedora + admin)');
    perform pg_temp.ok((v_equipo->'miembros'->0->>'usuario_id')::uuid
                       = '11111111-1111-1111-1111-111111111111'::uuid,
        'el dueño sigue primero en la lista');
    v_miembro := v_equipo->'miembros'->3;
    perform pg_temp.ok((v_miembro->>'usuario_id')::uuid
                       = '44444444-4444-4444-4444-444444444444'::uuid
                       and v_miembro->>'rol' = 'admin'
                       and (v_miembro->>'es_dueno')::boolean is false,
        'el segundo admin aparece al final, rol admin y es_dueno=false');
    perform pg_temp.ok(v_inv2->>'motivo' = 'limite_empleados',
        'el segundo admin puede intentar invitar (el plan ya está lleno)');

    select count(*) into v_c from public.miembros_negocio where negocio_id = v_nego_paula;
    perform pg_temp.ok(v_c = 4, 'la base tiene 4 membresías en el negocio de Paula');
end;
$t$;

-- ============================================================================
-- 4b. PROTECCIONES: dueño, uno mismo, no miembro, no admin, sin sesión
-- ============================================================================
do $t$
declare
    v_nego_paula uuid;
    v_dueno   jsonb;
    v_ajeno   jsonb;
    v_yo      jsonb;
    v_dueno2  jsonb;
    v_nomiem  jsonb;
    v_random  jsonb;
    v_noadmin jsonb;
    v_sinneg  jsonb;
    v_err     text;
    v_sin_claims jsonb;
    v_c       bigint;
begin
    raise notice '--- 4b. Protecciones de estado ---';

    select n.id into v_nego_paula
      from public.negocios n
     where n.slug = 'paula-m-control'
     order by n.creado_en, n.id limit 1;

    execute 'set local role authenticated';

    -- Paula (dueña) intenta desactivarse a sí misma → es_dueno (precedencia).
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '11111111-1111-1111-1111-111111111111') into v_dueno;
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '66666666-6666-6666-6666-666666666666') into v_nomiem;
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '00000000-0000-4000-8000-000000000000') into v_random;

    -- Segundo admin (4444, no dueño): no puede desactivarse a sí mismo ni al dueño.
    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '44444444-4444-4444-4444-444444444444') into v_yo;
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '11111111-1111-1111-1111-111111111111') into v_dueno2;

    -- Empleada (no admin) intenta gestionar → no_admin.
    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '33333333-3333-3333-3333-333333333333') into v_noadmin;

    -- Intrusa sin negocio → sin_negocio.
    perform set_config('request.jwt.claims',
        '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '22222222-2222-2222-2222-222222222222') into v_sinneg;

    -- authenticated sin claims → sin_sesion.
    perform set_config('request.jwt.claims', '{}', true);
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '22222222-2222-2222-2222-222222222222') into v_sin_claims;

    -- anon → 42501.
    execute 'reset role';
    execute 'set local role anon';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_err := null;
    begin
        execute format('select public.cambiar_estado_miembro(%L, false)',
            '22222222-2222-2222-2222-222222222222');
    exception when others then
        get stacked diagnostics v_err = returned_sqlstate;
    end;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_dueno->>'motivo' = 'es_dueno',
        'el dueño no puede desactivarse (es_dueno)');
    perform pg_temp.ok(v_nomiem->>'motivo' = 'no_miembro',
        'target que no es miembro → no_miembro');
    perform pg_temp.ok(v_random->>'motivo' = 'no_miembro',
        'uuid inexistente → no_miembro');
    perform pg_temp.ok(v_yo->>'motivo' = 'es_yo',
        'un admin no puede desactivarse a sí mismo (es_yo)');
    perform pg_temp.ok(v_dueno2->>'motivo' = 'es_dueno',
        'otro admin tampoco puede desactivar al dueño (es_dueno)');
    perform pg_temp.ok(v_noadmin->>'motivo' = 'no_admin',
        'empleada no puede cambiar estados (no_admin)');
    perform pg_temp.ok(v_sinneg->>'motivo' = 'sin_negocio',
        'cuenta sin negocio no puede cambiar estados (sin_negocio)');
    perform pg_temp.ok(v_sin_claims->>'motivo' = 'sin_sesion',
        'authenticated sin claims → sin_sesion');
    perform pg_temp.ok(v_err = '42501',
        'anon no puede ejecutar cambiar_estado_miembro (42501)');

    -- Nadie cambió de estado con los intentos fallidos.
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego_paula
                   and usuario_id = '11111111-1111-1111-1111-111111111111'
                   and activo),
        'Paula sigue activa');
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego_paula
                   and usuario_id = '44444444-4444-4444-4444-444444444444'
                   and activo),
        'el segundo admin sigue activo');
    select count(*) into v_c from public.miembros_negocio where negocio_id = v_nego_paula;
    perform pg_temp.ok(v_c = 4, 'siguen 4 membresías en el negocio de Paula');
end;
$t$;

-- ============================================================================
-- 4c. DESACTIVAR/REACTIVAR: efecto real en RLS
-- ============================================================================
do $t$
declare
    v_nego_paula uuid;
    v_cli_antes    bigint;
    v_prod_antes   bigint;
    v_ventas_antes bigint;
    v_cli_desp     bigint;
    v_prod_desp    bigint;
    v_ventas_desp  bigint;
    v_cli_post     bigint;
    v_deact        jsonb;
    v_act          jsonb;
    v_equipo_2222  jsonb;
    v_inv_2222     jsonb;
    v_equipo_paula jsonb;
    v_equipo_2222_post jsonb;
    v_c            bigint;
    v_keys         bigint;
    v_activo       boolean;
begin
    raise notice '--- 4c. Desactivar/reactivar y RLS ---';

    select n.id into v_nego_paula
      from public.negocios n
     where n.slug = 'paula-m-control'
     order by n.creado_en, n.id limit 1;

    -- 4c.1 Antes de desactivar: la empleada ve los datos del negocio.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    execute 'select count(*) from public.clientes' into v_cli_antes;
    execute 'select count(*) from public.productos' into v_prod_antes;
    execute 'select count(*) from public.ventas' into v_ventas_antes;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_cli_antes = 3 and v_prod_antes = 3 and v_ventas_antes = 2,
        'antes de desactivar, la empleada ve 3 clientes / 3 productos / 2 ventas');

    -- 4c.2 Paula desactiva a la empleada.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute format('select public.cambiar_estado_miembro(%L, false)',
        '22222222-2222-2222-2222-222222222222') into v_deact;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    select activo into v_activo from public.miembros_negocio
     where negocio_id = v_nego_paula
       and usuario_id = '22222222-2222-2222-2222-222222222222';
    select count(*) into v_c from public.miembros_negocio
     where negocio_id = v_nego_paula
       and usuario_id = '22222222-2222-2222-2222-222222222222';

    perform pg_temp.ok(v_deact->>'ok' = 'true' and v_deact->>'motivo' = 'actualizado',
        'Paula desactiva a la empleada → ok/actualizado');
    perform pg_temp.ok((v_deact->>'activo')::boolean is false,
        'la respuesta confirma activo=false');
    select count(*) into v_keys from jsonb_object_keys(v_deact);
    perform pg_temp.ok(v_keys = 5,
        'respuesta de cambiar_estado: exactamente 5 claves');
    perform pg_temp.ok(v_activo is false, 'la fila de la empleada quedó activo=false');
    perform pg_temp.ok(v_c = 1,
        'la empleada sigue teniendo UNA sola fila (soft delete, no borra)');

    -- 4c.3 Con la membresía inactiva, RLS le devuelve 0 filas.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    execute 'select count(*) from public.clientes' into v_cli_desp;
    execute 'select count(*) from public.productos' into v_prod_desp;
    execute 'select count(*) from public.ventas' into v_ventas_desp;
    execute 'select public.equipo_negocio()' into v_equipo_2222;
    execute format('select public.invitar_miembro(%L, %L)',
        'nuevo@test.local', 'empleado') into v_inv_2222;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_cli_desp = 0 and v_prod_desp = 0 and v_ventas_desp = 0,
        'con la membresía inactiva, la empleada ve 0 filas (RLS)');
    perform pg_temp.ok(v_equipo_2222->>'motivo' = 'sin_negocio',
        'con la membresía inactiva, equipo_negocio → sin_negocio');
    perform pg_temp.ok(v_inv_2222->>'motivo' = 'sin_negocio',
        'con la membresía inactiva, invitar → sin_negocio');

    -- 4c.4 Paula ve a la empleada inactiva en el equipo (incluye inactivos).
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_equipo_paula;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(jsonb_array_length(v_equipo_paula->'miembros') = 4,
        'equipo_negocio sigue listando a la empleada inactiva (4 miembros)');
    perform pg_temp.ok(
        exists (
            select 1
              from jsonb_array_elements(v_equipo_paula->'miembros') x
             where (x->>'usuario_id')::uuid = '22222222-2222-2222-2222-222222222222'
               and (x->>'activo')::boolean is false
        ),
        'la empleada aparece con activo=false en equipo_negocio');

    -- 4c.5 Reactivar y comprobar que vuelve a ver los datos.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute format('select public.cambiar_estado_miembro(%L, true)',
        '22222222-2222-2222-2222-222222222222') into v_act;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
    execute 'select count(*) from public.clientes' into v_cli_post;
    execute 'select public.equipo_negocio()' into v_equipo_2222_post;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_act->>'motivo' = 'actualizado'
                       and (v_act->>'activo')::boolean is true,
        'reactivar a la empleada → ok/actualizado con activo=true');
    perform pg_temp.ok(v_cli_post = 3,
        'al reactivarla, la empleada vuelve a ver los 3 clientes');
    perform pg_temp.ok(v_equipo_2222_post->>'motivo' = 'no_admin',
        'empleada reactivada: equipo_negocio → no_admin');

    select count(*) into v_c from public.miembros_negocio
     where negocio_id = v_nego_paula
       and usuario_id = '22222222-2222-2222-2222-222222222222';
    perform pg_temp.ok(v_c = 1, 'reactivar no duplicó la fila de la empleada');
    perform pg_temp.ok(
        exists (select 1 from public.miembros_negocio
                 where negocio_id = v_nego_paula
                   and usuario_id = '22222222-2222-2222-2222-222222222222'
                   and activo),
        'la empleada quedó activa otra vez');
end;
$t$;

-- ============================================================================
-- 5. ONBOARDING: alta directa en negocios + equipo_negocio
-- ============================================================================
do $t$
declare
    v_id_nego  uuid;
    v_slug     text;
    v_equipo1  jsonb;
    v_inv      jsonb;
    v_equipo2  jsonb;
    v_equipo_paula jsonb;
    v_miembro  jsonb;
    v_c        bigint;
begin
    raise notice '--- 5. Onboarding de una cuenta nueva ---';

    -- 5.1 La intrusa (6666) crea su negocio con un INSERT directo (onboarding).
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"66666666-6666-6666-6666-666666666666","role":"authenticated"}', true);
    execute format(
        'insert into public.negocios (nombre_negocio, dueno_id)
         values (%L, auth.uid()) returning id, slug',
        'Equipo Nuevo'
    ) into v_id_nego, v_slug;

    execute 'select public.equipo_negocio()' into v_equipo1;

    execute format('select public.invitar_miembro(%L, %L)',
        'empleada@test.local', 'empleado') into v_inv;
    execute 'select public.equipo_negocio()' into v_equipo2;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    -- 5.2 El negocio de Paula no cambió.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
    execute 'select public.equipo_negocio()' into v_equipo_paula;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_id_nego is not null,
        'onboarding: INSERT directo en negocios funciona para una cuenta nueva');
    perform pg_temp.ok(v_slug is not null and btrim(v_slug) <> '',
        'onboarding: el trigger de Fase 2.1 generó el slug del negocio nuevo');
    perform pg_temp.ok(v_equipo1->>'ok' = 'true'
                       and (v_equipo1->>'negocio_id')::uuid = v_id_nego,
        'onboarding: equipo_negocio devuelve el negocio recién creado');
    perform pg_temp.ok((v_equipo1->>'dueno_id')::uuid
                       = '66666666-6666-6666-6666-666666666666'::uuid,
        'onboarding: la cuenta nueva figura como dueña');
    perform pg_temp.ok(jsonb_array_length(v_equipo1->'miembros') = 1,
        'onboarding: el trigger la dejó como única miembro (admin)');
    v_miembro := v_equipo1->'miembros'->0;
    perform pg_temp.ok(v_miembro->>'rol' = 'admin'
                       and (v_miembro->>'activo')::boolean is true
                       and (v_miembro->>'es_dueno')::boolean is true,
        'onboarding: la dueña nueva es admin activa (es_dueno=true)');
    perform pg_temp.ok(v_miembro->>'email' = 'intrusa@test.local'
                       and v_miembro->>'nombre' = 'intrusa',
        'onboarding: email y nombre de respaldo (parte local del email)');

    perform pg_temp.ok(v_inv->>'ok' = 'true' and v_inv->>'motivo' = 'invitado',
        'onboarding: la dueña nueva puede invitar a una cuenta existente');
    perform pg_temp.ok(jsonb_array_length(v_equipo2->'miembros') = 2,
        'onboarding: el equipo del negocio nuevo quedó con 2 miembros');
    perform pg_temp.ok(
        exists (
            select 1 from jsonb_array_elements(v_equipo2->'miembros') x
             where (x->>'usuario_id')::uuid = '22222222-2222-2222-2222-222222222222'
               and (x->>'rol') = 'empleado'
               and (x->>'es_dueno')::boolean is false
        ),
        'onboarding: la empleada quedó como empleada del negocio nuevo (multi-negocio)');

    perform pg_temp.ok(jsonb_array_length(v_equipo_paula->'miembros') = 4,
        'onboarding: el negocio de Paula no se vio afectado (4 miembros)');

    select count(*) into v_c from public.miembros_negocio;
    perform pg_temp.ok(v_c = 7,
        'total de membresías = 7 (Paula 4 + Otra 1 + negocio nuevo 2)');
end;
$t$;

-- ============================================================================
-- 6. NO-REGRESIÓN: Fase 1 y Fase 2.1 siguen intactas
-- ============================================================================
do $t$
declare
    v_cat   jsonb;
    v_c     bigint;
    v_super boolean;
begin
    raise notice '--- 6. No-regresión Fase 1 / Fase 2.1 ---';

    perform pg_temp.ok(to_regprocedure('public.catalogo_publico(text)') is not null,
        'sigue existiendo catalogo_publico (Fase 2.1)');
    perform pg_temp.ok(to_regprocedure('public.catalogo_producto_publico(text, uuid)') is not null,
        'sigue existiendo catalogo_producto_publico (Fase 2.1)');
    perform pg_temp.ok(to_regprocedure('public.es_admin_negocio(uuid)') is not null,
        'sigue existiendo es_admin_negocio (Fase 1)');
    perform pg_temp.ok(to_regprocedure('public.es_superadmin()') is not null,
        'sigue existiendo es_superadmin (Fase 1)');

    -- anon sigue usando el catálogo (Fase 2.1) y NO las RPC de equipo.
    execute 'set local role anon';
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    execute format('select public.catalogo_publico(%L)', 'paula-m-control') into v_cat;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_cat is not null,
        'anon sigue viendo el catálogo público de Paula');
    perform pg_temp.ok(jsonb_array_length(v_cat->'productos') = 2,
        'el catálogo público sigue mostrando solo los 2 productos visibles');
    perform pg_temp.ok(
        has_function_privilege('anon', 'public.catalogo_publico(text)', 'execute'),
        'anon conserva el permiso de la RPC de catálogo');
    perform pg_temp.ok(
        not has_function_privilege('anon', 'public.equipo_negocio(uuid)', 'execute'),
        'anon NO tiene permiso de las RPC de equipo');

    -- es_superadmin sigue funcionando con el segundo admin.
    execute 'set local role authenticated';
    perform set_config('request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated"}', true);
    execute 'select public.es_superadmin()' into v_super;
    execute 'reset role';
    perform set_config('request.jwt.claims', '{}', true);

    perform pg_temp.ok(v_super, 'es_superadmin() sigue devolviendo true para 4444');

    select count(*) into v_c
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('catalogo_publico', 'catalogo_producto_publico',
                         'es_admin_negocio', 'negocio_actual', 'rol_en_negocio');
    perform pg_temp.ok(v_c >= 5, 'las funciones de Fase 1/2.1 siguen presentes');
end;
$t$;

-- ============================================================================
-- 7. RESUMEN FINAL: TODO OK
-- ============================================================================
do $t$
declare
    v_total bigint;
begin
    select count(*) into v_total from pg_temp.mt_checks;
    if v_total < 100 then
        raise exception 'Se ejecutaron solo % verificaciones; se esperaban al menos 100', v_total;
    end if;
    raise notice '============================================================';
    raise notice 'EQUIPO E INVITACIONES (Fase 3): % verificaciones aprobadas', v_total;
    raise notice 'TODO OK';
    raise notice '============================================================';
end;
$t$;

select 'TODO OK — equipo e invitaciones verificado (' ||
       (select count(*) from pg_temp.mt_checks) || ' aserciones)' as resultado;
