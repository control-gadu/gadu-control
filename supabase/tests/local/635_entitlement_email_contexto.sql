-- ============================================================================
-- 635_entitlement_email_contexto.sql — VERIFICACIÓN LOCAL P1.11-F
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141690000.
-- Mismo email: A Pro (más antiguo) y B Premium; contexto explícito y fallback.
-- ============================================================================

begin;

-- El esquema auth local mínimo no trae estas columnas; producción sí.
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists deleted_at timestamptz;
update auth.users set email_confirmed_at = timezone('utc'::text, now()), deleted_at = null
 where id = '11111111-1111-1111-1111-111111111111';

create table if not exists pg_temp.d6_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.d6_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.d6_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_a uuid := 'e2200000-0000-4000-8000-000000000001';
    v_b uuid := 'e2200000-0000-4000-8000-000000000002';
    v_c uuid := 'e2200000-0000-4000-8000-000000000003';
    v_pro uuid;
    v_premium uuid;
begin
    insert into public.negocios (id, nombre_negocio, dueno_id) values
        (v_a, 'QA D6 A Pro', '11111111-1111-1111-1111-111111111111'),
        (v_b, 'QA D6 B Premium', '22222222-2222-2222-2222-222222222222'),
        (v_c, 'QA D6 Inactivo', '22222222-2222-2222-2222-222222222222');

    -- A más antiguo que B para probar el fallback.
    update public.negocios set creado_en = timezone('utc'::text, now()) - interval '2 days' where id = v_a;
    update public.negocios set creado_en = timezone('utc'::text, now()) - interval '1 day' where id = v_b;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_b, '11111111-1111-1111-1111-111111111111', 'admin', true)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = true;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_c, '11111111-1111-1111-1111-111111111111', 'admin', false)
    on conflict (negocio_id, usuario_id) do update set rol = 'admin', activo = false;

    perform public.f4_asegurar_suscripcion(v_a);
    perform public.f4_asegurar_suscripcion(v_b);

    select id into v_pro from public.planes where codigo = 'pro' limit 1;
    select id into v_premium from public.planes where codigo = 'premium' limit 1;

    update public.suscripciones
       set plan_id = v_pro, estado = 'activo',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_a;

    update public.suscripciones
       set plan_id = v_premium, estado = 'activo',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_b;
end
$fixture$;

do $test$
declare
    v_a uuid := 'e2200000-0000-4000-8000-000000000001';
    v_b uuid := 'e2200000-0000-4000-8000-000000000002';
    v_c uuid := 'e2200000-0000-4000-8000-000000000003';
    v_res jsonb;
    v_err text;
    v_esperado uuid;
begin
    select s.id into v_esperado
      from (
            select n.id, n.creado_en
              from public.negocios n
             where n.dueno_id = '11111111-1111-1111-1111-111111111111'
            union all
            select n.id, m.creado_en
              from public.miembros_negocio m
              join public.negocios n on n.id = m.negocio_id
             where m.usuario_id = '11111111-1111-1111-1111-111111111111'
               and m.activo
      ) s
     order by s.creado_en, s.id
     limit 1;
    -- A Pro explícito.
    v_res := public.entitlement_turnos_por_email('paula@test.local', v_a);
    perform pg_temp.d6_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_a::text
        and v_res->>'plan' = 'pro',
        'email + A devuelve Pro de A'
    );

    -- B Premium explícito: antes devolvía A por antigüedad.
    v_res := public.entitlement_turnos_por_email('PAULA@TEST.LOCAL', v_b);
    perform pg_temp.d6_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_b::text
        and v_res->>'plan' = 'premium',
        'email + B devuelve Premium de B, no A'
    );

    -- Sin negocio: fallback al más antiguo, igual que la regla histórica.
    v_res := public.entitlement_turnos_por_email('paula@test.local');
    perform pg_temp.d6_ok(
        coalesce((v_res->>'ok')::boolean, false)
        and v_res->>'negocio_id' = v_esperado::text,
        'sin p_negocio_id conserva el fallback al más antiguo'
    );

    -- Negocio inactivo: error explícito.
    v_err := null;
    begin
        perform public.entitlement_turnos_por_email('paula@test.local', v_c);
    exception when sqlstate '42501' then
        v_err := sqlstate;
    end;
    perform pg_temp.d6_ok(v_err = '42501',
        'email + negocio inactivo lanza 42501');
end
$test$;

rollback;
