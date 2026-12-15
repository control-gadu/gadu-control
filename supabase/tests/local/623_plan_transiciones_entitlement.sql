-- ============================================================================
-- 623_plan_transiciones_entitlement.sql — FASE 142 (Tramo C)
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * `contratar_plan_pro` rechaza bajar Premium → Pro;
--   * `admin_marcar_plan` pausa excedentes al bajar Premium → Pro;
--   * el entitlement usa `fecha_vencimiento` (corte real) y no la fecha visible.
--
-- Requiere F129 + F133 + F134 + 142.
-- No requiere F117/F118: esas firmas fueron reemplazadas por F133/F134.
-- Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.t142_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.t142_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.t142_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

-- Superadmin AAL2 para operar.
select set_config(
    'request.jwt.claims',
    '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
    true
);

do $fixture$
declare
    v_owner   uuid := gen_random_uuid();
    v_negocio uuid;
    v_premium uuid;
    v_pro     uuid;
    v_res     jsonb;
    v_activos bigint;
    v_pausados bigint;
    v_venc    timestamptz;
    v_visible timestamptz;
    i         integer;
begin
    -- Dueña aislada: evita que `f4_negocio_del_usuario()` elija otro negocio
    -- histórico de la dueña semilla.
    insert into auth.users (id, email)
    values (v_owner, 'qa-t142@test.local')
    on conflict (id) do nothing;

    select id into v_premium from public.planes where codigo = 'premium' limit 1;
    select id into v_pro from public.planes where codigo = 'pro' limit 1;

    insert into public.negocios (nombre_negocio, dueno_id)
    values ('QA TRANSICION PREMIUM', v_owner)
    returning id into v_negocio;

    perform public.f4_asegurar_suscripcion(v_negocio);

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    select v_negocio, v_owner, 'admin', true
    where not exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = v_owner
    );

    update public.suscripciones s
       set plan_id = v_premium,
           estado = 'activo',
           es_lifetime = false,
           fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '40 days'
     where s.negocio_id = v_negocio;

    -- 320 productos activos: Premium los permite; Pro (300) pausa 20.
    for i in 1..320 loop
        insert into public.productos (
            user_id, negocio_id, nombre, categoria, precio_costo,
            precio_venta, stock_actual, activo
        ) values (
            v_owner, v_negocio,
            'QA T142 ' || i, 'QA', 100, 200, 1, true
        );
    end loop;

    -- 1. No se puede bajar Premium → Pro con un cobro Pro.
    v_res := public.contratar_plan_pro(
        v_negocio, 30, 35000, 'alias.qa', null, 'QA-T142'
    );
    perform pg_temp.t142_ok(
        coalesce((v_res->>'ok')::boolean, true) is false,
        'contratar_plan_pro rechaza Premium'
    );
    perform pg_temp.t142_ok(
        v_res->>'motivo' = 'no_downgrade',
        'el motivo es no_downgrade'
    );

    -- 2. El cambio manual Premium → Pro pausa los excedentes.
    v_res := public.admin_marcar_plan(v_negocio, 'pro');
    perform pg_temp.t142_ok(
        coalesce((v_res->>'ok')::boolean, false),
        'admin_marcar_plan cambia a Pro'
    );

    select count(*) filter (where coalesce(pr.activo, true)
                              and not coalesce(pr.pausado_por_plan, false)),
           count(*) filter (where coalesce(pr.pausado_por_plan, false))
      into v_activos, v_pausados
      from public.productos pr
     where pr.negocio_id = v_negocio;

    perform pg_temp.t142_ok(v_activos = 300, 'quedan 300 productos activos en Pro');
    perform pg_temp.t142_ok(v_pausados = 20, '20 productos quedan pausados');

    -- 3. Entitlement: visible vencida, corte real vigente.
    v_visible := timezone('utc'::text, now()) - interval '1 day';
    v_venc := timezone('utc'::text, now()) + interval '5 days';

    update public.suscripciones s
       set plan_id = v_pro,
           estado = 'activo',
           fecha_visible_hasta = v_visible,
           fecha_vencimiento = v_venc
     where s.negocio_id = v_negocio;

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_owner::text,
            'role', 'authenticated',
            'aal', 'aal1'
        )::text,
        true
    );

    v_res := public.mi_entitlement_turnos();
    perform pg_temp.t142_ok(
        v_res->>'plan' = 'pro' and coalesce((v_res->>'pro')::boolean, false),
        'Pro sigue vigente durante la gracia'
    );
    perform pg_temp.t142_ok(
        (v_res->>'valid_until')::timestamptz = v_venc,
        'valid_until usa fecha_vencimiento (corte real)'
    );
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.t142_checks;
    raise notice 'TODO OK — Fase 142 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
