-- ============================================================================
-- 639_soporte_sesion_15min.sql · VERIFICACIÓN LOCAL F-02
-- ============================================================================
-- Requiere 20270141890000_soporte_sesion_15min.sql.
-- Todo dentro de BEGIN/ROLLBACK. No deja datos.
-- ============================================================================

begin;

create table if not exists pg_temp.f639_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f639_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
security definer
set search_path = pg_temp, public
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ F639: %', p_mensaje;
    end if;
    insert into pg_temp.f639_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_actor  uuid := 'b6390000-0000-4000-8000-000000000001';
    v_target uuid := 'b6390000-0000-4000-8000-000000000002';
    v_imp    uuid := 'b6390000-0000-4000-8000-000000000003';
    v_sid    uuid := 'b6390000-0000-4000-8000-000000000004';
    v_otro   uuid := 'b6390000-0000-4000-8000-000000000005';
    v_res    jsonb;
    v_audit  integer;
    v_estado text;
begin
    insert into auth.users (id, email) values
        (v_actor, 'f639-actor@test.local'),
        (v_target, 'f639-target@test.local')
    on conflict (id) do nothing;

    insert into public.impersonaciones (
        id, actor_user_id, actor_email, target_user_id, target_email,
        motivo, estado, expira_en, session_id
    ) values (
        v_imp, v_actor, 'f639-actor@test.local', v_target,
        'f639-target@test.local', 'prueba f639', 'activa',
        timezone('utc'::text, now()) + interval '15 minutes', v_sid
    );

    execute 'set local role authenticated';
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_target::text,
            'role', 'authenticated',
            'aal', 'aal1',
            'session_id', v_sid::text
        )::text,
        true
    );

    v_res := public.validar_sesion_soporte();
    perform pg_temp.f639_ok(
        (v_res ->> 'ok')::boolean is true
        and (v_res ->> 'soporte')::boolean is true,
        'sesión de soporte vigente permitida'
    );

    -- Otra sesión del mismo usuario no queda marcada como soporte.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_target::text,
            'role', 'authenticated',
            'session_id', v_otro::text
        )::text,
        true
    );
    v_res := public.validar_sesion_soporte();
    perform pg_temp.f639_ok(
        (v_res ->> 'ok')::boolean is true
        and (v_res ->> 'soporte')::boolean is false,
        'sesión normal del dueño no se bloquea'
    );

    execute 'reset role';
    update public.impersonaciones
       set expira_en = timezone('utc'::text, now()) - interval '1 second'
     where id = v_imp;

    execute 'set local role authenticated';
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_target::text,
            'role', 'authenticated',
            'session_id', v_sid::text
        )::text,
        true
    );
    v_res := public.validar_sesion_soporte();
    perform pg_temp.f639_ok(
        (v_res ->> 'ok')::boolean is false
        and (v_res ->> 'motivo') = 'expirada',
        'sesión de soporte vencida bloqueada'
    );

    execute 'reset role';
    select estado into v_estado from public.impersonaciones where id = v_imp;
    perform pg_temp.f639_ok(v_estado = 'expirada', 'fila marcada como expirada');

    select count(*) into v_audit
      from public.audit_log
     where accion = 'impersonacion_fin'
       and entidad_id = v_imp::text
       and detalle ->> 'finalizada_por' = 'auto_expiracion';
    perform pg_temp.f639_ok(v_audit >= 1, 'auditoría impersonacion_fin automática');

    -- Repetir no duplica el cierre.
    execute 'set local role authenticated';
    v_res := public.validar_sesion_soporte();
    perform pg_temp.f639_ok(
        (v_res ->> 'ok')::boolean is false
        and (v_res ->> 'motivo') = 'expirada',
        'segunda llamada sigue bloqueada'
    );
    execute 'reset role';
    select count(*) into v_audit
      from public.audit_log
     where accion = 'impersonacion_fin'
       and entidad_id = v_imp::text
       and detalle ->> 'finalizada_por' = 'auto_expiracion';
    perform pg_temp.f639_ok(v_audit = 1, 'la segunda llamada no duplica auditoría');

    raise notice 'TODO OK — F-02 verificada (% aserciones).',
        (select count(*) from pg_temp.f639_checks);
end;
$fixture$;

rollback;
