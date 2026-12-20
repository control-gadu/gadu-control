-- ============================================================================
-- 643_credito_pro_300.sql — TRAMO 3A / FASE 148
-- ============================================================================
-- SOLO `.pgtest`. Verifica que f98_limite_productos_plan():
--   * crédito Pro vigente: 300 productos (301 rechazado);
--   * Freemium: 30;
--   * prueba Pro: 100;
--   * Pro pago: 300;
--   * Premium: 1.000;
--   * Founder: sin tope.
--
-- Requiere 20270141920000_plan_pro_300_productos.sql y
-- 20270141930000_f98_credito_pro_300.sql. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f643_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f643_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f643_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

-- Crea un usuario y un negocio con su suscripción inicial (Freemium).
create or replace function pg_temp.f643_crear_negocio(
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
    values ('QA 148 ' || p_slug, v_usuario, p_slug, '11 0000 0000')
    returning id into v_negocio;

    perform public.f4_asegurar_suscripcion(v_negocio);
    return v_negocio;
end;
$fn$;

-- Inserta productos activos en lote para disparar f98.
create or replace function pg_temp.f643_insertar(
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
           'QA 148 ' || p_negocio || ' ' || i,
           'QA',
           100,
           200,
           1,
           true
      from public.negocios n
      cross join generate_series(p_desde, p_hasta) as i
     where n.id = p_negocio;
$fn$;

create or replace function pg_temp.f643_esperar_bloqueo(
    p_negocio uuid
) returns void
language plpgsql
as $fn$
begin
    begin
        perform pg_temp.f643_insertar(p_negocio, 999999, 999999);
        raise exception 'F643_NO_BLOQUEO: el trigger permitió un producto extra';
    exception
        when others then
            if position('plan_limite_productos' in sqlerrm) = 0 then
                raise;
            end if;
    end;
end;
$fn$;

do $fixture$
declare
    v_credit   uuid;
    v_freemium uuid;
    v_trial    uuid;
    v_pro      uuid;
    v_premium  uuid;
    v_founder  uuid;
begin
    v_credit   := pg_temp.f643_crear_negocio('f148-credit@test.local', 'f148-credit');
    v_freemium := pg_temp.f643_crear_negocio('f148-free@test.local', 'f148-free');
    v_trial    := pg_temp.f643_crear_negocio('f148-trial@test.local', 'f148-trial');
    v_pro      := pg_temp.f643_crear_negocio('f148-pro@test.local', 'f148-pro');
    v_premium  := pg_temp.f643_crear_negocio('f148-premium@test.local', 'f148-premium');
    v_founder  := pg_temp.f643_crear_negocio('f148-founder@test.local', 'f148-founder');

    -- Crédito Pro vigente: la suscripción sigue en Freemium y el overlay manda.
    update public.suscripciones
       set pro_credito_desde = timezone('utc'::text, now()),
           pro_credito_hasta = timezone('utc'::text, now()) + interval '10 days'
     where negocio_id = v_credit;

    -- Prueba Pro vigente sobre Freemium.
    update public.suscripciones
       set pro_trial_usado = true,
           pro_trial_hasta = timezone('utc'::text, now()) + interval '5 days'
     where negocio_id = v_trial;

    -- Pro pagado.
    update public.suscripciones
       set plan_id = (select id from public.planes where codigo = 'pro' limit 1)
     where negocio_id = v_pro;

    -- Premium pagado.
    update public.suscripciones
       set plan_id = (select id from public.planes where codigo = 'premium' limit 1)
     where negocio_id = v_premium;

    -- Founder vitalicio.
    update public.suscripciones
       set es_lifetime = true
     where negocio_id = v_founder;

    perform pg_temp.f643_ok(
        public.f4_credito_pro_activo(v_credit),
        'crédito Pro vigente'
    );
    perform pg_temp.f643_ok(
        public.es_prueba_pro_activa(v_trial),
        'prueba Pro vigente'
    );

    -- La rama de crédito debe usar el límite real de Pro (300), no el 100
    -- histórico de la Fase 147.
    perform pg_temp.f643_insertar(v_credit, 1, 300);
    perform pg_temp.f643_ok(true, 'crédito Pro permite 300 productos');
    perform pg_temp.f643_esperar_bloqueo(v_credit);
    perform pg_temp.f643_ok(true, 'crédito Pro rechaza el 301');

    perform pg_temp.f643_insertar(v_freemium, 1, 30);
    perform pg_temp.f643_ok(true, 'Freemium permite 30 productos');
    perform pg_temp.f643_esperar_bloqueo(v_freemium);
    perform pg_temp.f643_ok(true, 'Freemium rechaza el 31');

    perform pg_temp.f643_insertar(v_trial, 1, 100);
    perform pg_temp.f643_ok(true, 'prueba Pro permite 100 productos');
    perform pg_temp.f643_esperar_bloqueo(v_trial);
    perform pg_temp.f643_ok(true, 'prueba Pro rechaza el 101');

    perform pg_temp.f643_insertar(v_pro, 1, 300);
    perform pg_temp.f643_ok(true, 'Pro pago permite 300 productos');
    perform pg_temp.f643_esperar_bloqueo(v_pro);
    perform pg_temp.f643_ok(true, 'Pro pago rechaza el 301');

    perform pg_temp.f643_insertar(v_premium, 1, 1000);
    perform pg_temp.f643_ok(true, 'Premium permite 1.000 productos');
    perform pg_temp.f643_esperar_bloqueo(v_premium);
    perform pg_temp.f643_ok(true, 'Premium rechaza el 1.001');

    perform pg_temp.f643_insertar(v_founder, 1, 1001);
    perform pg_temp.f643_ok(true, 'Founder permite más de 1.000 productos');
end
$fixture$;

do $cierre$
begin
    raise notice 'TODO OK — Tramo 3A / Fase 148 verificado (% aserciones).',
        (select count(*) from pg_temp.f643_checks);
end
$cierre$;

rollback;
