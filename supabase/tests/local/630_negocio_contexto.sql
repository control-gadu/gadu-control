-- ============================================================================
-- 630_negocio_contexto.sql — VERIFICACIÓN LOCAL P1.11-D1
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141640000.
-- Usa fixtures temporales y ROLLBACK al final.
-- ============================================================================

begin;

create table if not exists pg_temp.ctx_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.ctx_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.ctx_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e1d00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1d00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1d00000-0000-4000-8000-000000000003';
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA Contexto Propio', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA Contexto Miembro', '22222222-2222-2222-2222-222222222222'),
        (v_c, 'QA Contexto Inactivo', '22222222-2222-2222-2222-222222222222');

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_b, '11111111-1111-1111-1111-111111111111', 'empleado', true)
    on conflict (negocio_id, usuario_id) do update set activo = true, rol = 'empleado';

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_c, '11111111-1111-1111-1111-111111111111', 'empleado', false)
    on conflict (negocio_id, usuario_id) do update set activo = false;
end
$fixture$;

do $test$
declare
    v_a uuid := 'e1d00000-0000-4000-8000-000000000001';
    v_b uuid := 'e1d00000-0000-4000-8000-000000000002';
    v_c uuid := 'e1d00000-0000-4000-8000-000000000003';
    v_fallback uuid;
    v_esperado uuid;
    v_err text;
begin
    perform set_config(
        'request.jwt.claims',
        '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}',
        true
    );

    -- Fallback exacto: el mismo negocio más antiguo que devolvía la regla vieja.
    select s.id into v_esperado
      from (
            select n.id, n.creado_en
              from public.negocios n
             where n.dueno_id = auth.uid()
            union all
            select n.id, m.creado_en
              from public.miembros_negocio m
              join public.negocios n on n.id = m.negocio_id
             where m.usuario_id = auth.uid()
               and m.activo
      ) s
     order by s.creado_en, s.id
     limit 1;

    v_fallback := public.negocio_contexto(null);
    perform pg_temp.ctx_ok(
        v_fallback = v_esperado,
        'p_negocio_id NULL conserva el fallback al negocio más antiguo'
    );
    perform pg_temp.ctx_ok(
        public.f4_negocio_del_usuario() = v_fallback,
        'f4_negocio_del_usuario() sin argumento sigue funcionando'
    );
    perform pg_temp.ctx_ok(
        public.f4_negocio_del_usuario(null) = v_fallback,
        'f4_negocio_del_usuario(null) delega en el fallback'
    );

    -- Dueño del negocio.
    perform pg_temp.ctx_ok(
        public.negocio_contexto(v_a) = v_a,
        'acepta el negocio propio como dueño'
    );

    -- Membresía activa ajena.
    perform pg_temp.ctx_ok(
        public.negocio_contexto(v_b) = v_b,
        'acepta una membresía activa en otro negocio'
    );
    perform pg_temp.ctx_ok(
        public.f4_negocio_del_usuario(v_b) = v_b,
        'f4_negocio_del_usuario(p) usa el negocio explícito'
    );

    -- Membresía inactiva / negocio ajeno: error explícito, nunca fallback.
    v_err := null;
    begin
        perform public.negocio_contexto(v_c);
    exception when sqlstate '42501' then
        v_err := sqlstate;
    end;
    perform pg_temp.ctx_ok(v_err = '42501',
        'membresía inactiva lanza 42501 y no cae al negocio más antiguo');

    v_err := null;
    begin
        perform public.negocio_contexto('e1d00000-0000-4000-8000-000000000099');
    exception when sqlstate '42501' then
        v_err := sqlstate;
    end;
    perform pg_temp.ctx_ok(v_err = '42501',
        'negocio inexistente/ajeno lanza 42501');
end
$test$;

rollback;
