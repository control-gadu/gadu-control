-- ============================================================================
-- 667_limite_productos_negocio.sql — FASE 170 / F-05 refactor · VERIFICACIÓN LOCAL
-- ============================================================================
-- SOLO .pgtest. Corre en transacción y hace ROLLBACK.
-- Requiere 20270142110000_f4_limite_productos_negocio.sql aplicada.
--
-- Verifica el resolvedor único f4_limite_productos_negocio(uuid):
--   * Freemium = 30
--   * crédito Pro = 300 (y toma el límite vigente de planes.pro)
--   * prueba Pro = 100
--   * Pro pago = 300
--   * Premium = 1.000
--   * Founder = 2147483647 (sin tope)
--   * negocio inexistente = 30
--   * el panel de suscripción muestra el mismo tope (Founder sigue en 1000)
--   * f98 aplica el tope del resolvedor en la prueba (100; el 101 se rechaza)
-- ============================================================================

begin;
set client_min_messages = notice;

create or replace function pg_temp.f667_crear_negocio(
    p_email text,
    p_slug text
) returns uuid
language plpgsql
as $fn$
declare
    v_usuario uuid := gen_random_uuid();
    v_negocio uuid;
begin
    insert into auth.users (id, email)
    values (v_usuario, p_email);

    insert into public.negocios (nombre_negocio, dueno_id, slug, telefono)
    values ('QA 170 ' || p_slug, v_usuario, p_slug, '11 0000 0000')
    returning id into v_negocio;

    perform public.f4_asegurar_suscripcion(v_negocio);
    return v_negocio;
end;
$fn$;

create or replace function pg_temp.f667_insertar(
    p_negocio uuid,
    p_desde integer,
    p_hasta integer
) returns void
language sql
as $fn$
    insert into public.productos (
        user_id, negocio_id, nombre, categoria,
        precio_costo, precio_venta, stock_actual, activo
    )
    select n.dueno_id,
           p_negocio,
           'QA 170 ' || p_negocio || ' ' || i,
           'QA',
           100,
           200,
           1,
           true
      from public.negocios n
      cross join generate_series(p_desde, p_hasta) as i
     where n.id = p_negocio;
$fn$;

do $qa$
declare
    v_free     uuid;
    v_credito  uuid;
    v_prueba   uuid;
    v_pro      uuid;
    v_premium  uuid;
    v_founder  uuid;
    v_panel    jsonb;
    v_bloqueado boolean := false;
begin
    v_free    := pg_temp.f667_crear_negocio('f170-free@test.local', 'f170-free');
    v_credito := pg_temp.f667_crear_negocio('f170-credit@test.local', 'f170-credit');
    v_prueba  := pg_temp.f667_crear_negocio('f170-trial@test.local', 'f170-trial');
    v_pro     := pg_temp.f667_crear_negocio('f170-pro@test.local', 'f170-pro');
    v_premium := pg_temp.f667_crear_negocio('f170-premium@test.local', 'f170-premium');
    v_founder := pg_temp.f667_crear_negocio('f170-founder@test.local', 'f170-founder');

    update public.suscripciones
       set pro_credito_desde = timezone('utc'::text, now()),
           pro_credito_hasta = timezone('utc'::text, now()) + interval '10 days'
     where negocio_id = v_credito;

    update public.suscripciones
       set pro_trial_usado = true,
           pro_trial_hasta = timezone('utc'::text, now()) + interval '5 days'
     where negocio_id = v_prueba;

    update public.suscripciones
       set plan_id = (select id from public.planes where codigo = 'pro' limit 1)
     where negocio_id = v_pro;

    update public.suscripciones
       set plan_id = (select id from public.planes where codigo = 'premium' limit 1)
     where negocio_id = v_premium;

    update public.suscripciones
       set es_lifetime = true
     where negocio_id = v_founder;

    -- ------------------------------------------------------------------
    -- 1. Matriz de topes del resolvedor único
    -- ------------------------------------------------------------------
    if public.f4_limite_productos_negocio(v_free) <> 30 then
        raise exception 'Freemium debería dar 30, vino %',
            public.f4_limite_productos_negocio(v_free);
    end if;
    if public.f4_limite_productos_negocio(v_credito) <> 300 then
        raise exception 'crédito Pro debería dar 300, vino %',
            public.f4_limite_productos_negocio(v_credito);
    end if;
    if public.f4_limite_productos_negocio(v_prueba) <> 100 then
        raise exception 'prueba Pro debería dar 100, vino %',
            public.f4_limite_productos_negocio(v_prueba);
    end if;
    if public.f4_limite_productos_negocio(v_pro) <> 300 then
        raise exception 'Pro pago debería dar 300, vino %',
            public.f4_limite_productos_negocio(v_pro);
    end if;
    if public.f4_limite_productos_negocio(v_premium) <> 1000 then
        raise exception 'Premium debería dar 1000, vino %',
            public.f4_limite_productos_negocio(v_premium);
    end if;
    if public.f4_limite_productos_negocio(v_founder) <> 2147483647 then
        raise exception 'Founder debería quedar sin tope (2147483647), vino %',
            public.f4_limite_productos_negocio(v_founder);
    end if;
    if public.f4_limite_productos_negocio(gen_random_uuid()) <> 30 then
        raise exception 'Negocio inexistente debería caer a 30';
    end if;

    -- El crédito toma el límite vigente de planes.pro (no un 300 fijo).
    update public.planes set limite_productos = 321 where codigo = 'pro';
    if public.f4_limite_productos_negocio(v_credito) <> 321 then
        raise exception 'El crédito Pro debe usar planes.pro.limite_productos (321), vino %',
            public.f4_limite_productos_negocio(v_credito);
    end if;
    update public.planes set limite_productos = 300 where codigo = 'pro';

    -- ------------------------------------------------------------------
    -- 2. El panel de suscripción muestra el mismo tope
    -- ------------------------------------------------------------------
    v_panel := public.f4_panel_suscripcion_json(v_free);
    if (v_panel->'limites'->>'productos')::integer <> 30 then
        raise exception 'Panel Freemium debería mostrar 30: %', v_panel->'limites';
    end if;

    v_panel := public.f4_panel_suscripcion_json(v_credito);
    if (v_panel->'limites'->>'productos')::integer <> 300 then
        raise exception 'Panel crédito Pro debería mostrar 300: %', v_panel->'limites';
    end if;

    v_panel := public.f4_panel_suscripcion_json(v_prueba);
    if (v_panel->'limites'->>'productos')::integer <> 100 then
        raise exception 'Panel prueba Pro debería mostrar 100: %', v_panel->'limites';
    end if;

    v_panel := public.f4_panel_suscripcion_json(v_pro);
    if (v_panel->'limites'->>'productos')::integer <> 300 then
        raise exception 'Panel Pro pago debería mostrar 300: %', v_panel->'limites';
    end if;

    v_panel := public.f4_panel_suscripcion_json(v_premium);
    if (v_panel->'limites'->>'productos')::integer <> 1000 then
        raise exception 'Panel Premium debería mostrar 1000: %', v_panel->'limites';
    end if;

    -- Founder: el panel conserva el tope visible histórico 1000; el
    -- enforcement real (f98) no lo limita y el resolvedor devuelve INT_MAX.
    v_panel := public.f4_panel_suscripcion_json(v_founder);
    if (v_panel->'limites'->>'productos')::integer <> 1000 then
        raise exception 'Panel Founder debería conservar 1000: %', v_panel->'limites';
    end if;

    -- ------------------------------------------------------------------
    -- 3. f98 aplica el tope del resolvedor: prueba 100, rechaza el 101
    -- ------------------------------------------------------------------
    perform pg_temp.f667_insertar(v_prueba, 1, 100);
    begin
        perform pg_temp.f667_insertar(v_prueba, 101, 101);
    exception when others then
        if position('plan_limite_productos' in sqlerrm) = 0 then
            raise;
        end if;
        v_bloqueado := true;
    end;
    if not v_bloqueado then
        raise exception 'La prueba Pro debe rechazar el producto 101 (tope 100)';
    end if;

    raise notice 'TODO OK — 667 f4_limite_productos_negocio (Free 30 · crédito 300 · prueba 100 · Pro 300 · Premium 1000 · Founder sin tope; panel y f98 consistentes)';
end
$qa$;

rollback;
