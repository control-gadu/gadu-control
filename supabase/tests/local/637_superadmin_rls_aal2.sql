-- ============================================================================
-- 637_superadmin_rls_aal2.sql — FASE 152
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * superadmin AAL1 no lee/edita/borra usuarios ajenos;
--   * superadmin AAL1 no lee audit_log;
--   * superadmin AAL2 sí puede;
--   * el acceso propio de usuarios se conserva;
--   * DELETE directo de usuarios queda revocado.
--
-- BEGIN/ROLLBACK; no deja datos.
-- ============================================================================

begin;

create table if not exists pg_temp.f152_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f152_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
security definer
set search_path = pg_temp, public
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f152_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_super uuid := 'b1520000-0000-4000-8000-000000000001';
    v_otro  uuid := 'b1520000-0000-4000-8000-000000000002';
    v_count integer;
begin
    insert into auth.users (id, email) values
        (v_super, 'f152-super@test.local'),
        (v_otro, 'f152-otro@test.local')
    on conflict (id) do nothing;

    insert into public.usuarios (user_id, email, nombre, rol)
    values
        (v_super, 'f152-super@test.local', 'F152 SUPER', 'superadmin'),
        (v_otro, 'f152-otro@test.local', 'F152 OTRO', 'user')
    on conflict (user_id) do update
       set rol = excluded.rol, email = excluded.email;

    insert into public.audit_log (actor_user_id, actor_email, accion, entidad, entidad_id)
    values (v_otro, 'f152-otro@test.local', 'f152_test', 'test', '1');

    perform pg_temp.f152_ok(
        not has_table_privilege('authenticated', 'public.usuarios', 'DELETE'),
        'DELETE directo de usuarios revocado'
    );

    -- AAL1: sólo la propia fila y ninguna auditoría.
    set local role authenticated;
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    select count(*) into v_count from public.usuarios;
    perform pg_temp.f152_ok(v_count = 1, 'AAL1 sólo ve su propio usuario');

    update public.usuarios
       set nombre = 'F152 HACKEADO'
     where user_id = v_otro;
    get diagnostics v_count = row_count;
    perform pg_temp.f152_ok(v_count = 0, 'AAL1 no edita otro usuario');

    select count(*) into v_count from public.audit_log;
    perform pg_temp.f152_ok(v_count = 0, 'AAL1 no lee auditoría');

    -- AAL2: lectura completa y edición.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_super::text, 'role', 'authenticated', 'aal', 'aal2')::text,
        true
    );

    select count(*) into v_count from public.usuarios;
    perform pg_temp.f152_ok(v_count >= 2, 'AAL2 ve ambos usuarios');

    update public.usuarios
       set nombre = 'F152 EDITADO'
     where user_id = v_otro;
    get diagnostics v_count = row_count;
    perform pg_temp.f152_ok(v_count = 1, 'AAL2 edita otro usuario');

    select count(*) into v_count from public.audit_log;
    perform pg_temp.f152_ok(v_count >= 1, 'AAL2 lee auditoría');

    reset role;
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f152_checks;
    raise notice 'TODO OK — Fase 152 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
