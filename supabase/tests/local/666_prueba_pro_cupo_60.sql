-- ============================================================================
-- 666_prueba_pro_cupo_60.sql — FASE 169 / 171 / F-05 · VERIFICACIÓN LOCAL
-- ============================================================================
-- SOLO .pgtest. Corre en transacción y hace ROLLBACK.
-- Requiere 20270142120000_prueba_pro_compuerta_contrato.sql aplicada.
--
-- Verifica:
--   * f4_contar_pro_pagos_activos() cuenta sólo negocios Pro pago activos:
--     exige pago real confirmado (suscripcion_pagos alta/renovacion), excluye
--     Founder, prueba, crédito Pro por referidos y activaciones manuales sin
--     pago (y pagos anulados).
--   * Con 59 Pro pago activos la compuerta está cerrada: iniciar_prueba_pro()
--     devuelve cupo_60_pendiente y prueba_pro_global_estado() lo informa.
--   * Con 60 Pro pago activos la compuerta se abre (el cupo #61 queda
--     liberado) e iniciar_prueba_pro() inicia la prueba.
--   * disponible = habilitada && compuerta_abierta (flag off => false).
--   * Orden de gates: es_founder / ya_usado / ya_tiene_plan responden su
--     motivo real antes de cupo_60_pendiente con la compuerta cerrada.
--   * El override manual de SuperAdmin (admin_iniciar_prueba_pro / origen
--     'superadmin') atraviesa la compuerta cerrada.
--   * Prueba Pro = 100 productos: entran 100 y el 101 se rechaza.
--   * Al vencer la prueba vuelve a 30 y pausa los excedentes.
-- ============================================================================

begin;
set client_min_messages = notice;

create or replace function pg_temp.f666_crear_negocio(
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
    values ('QA 169 ' || p_slug, v_usuario, p_slug, '11 0000 0000')
    returning id into v_negocio;

    perform public.f4_asegurar_suscripcion(v_negocio);
    return v_negocio;
end;
$fn$;

-- Pasa un negocio recién creado a Pro pago activo y vigente CON pago real
-- confirmado en suscripcion_pagos (requisito Fase 171).
create or replace function pg_temp.f666_hacer_pro_pago(
    p_negocio uuid
) returns void
language plpgsql
as $fn$
begin
    update public.suscripciones s
       set plan_id = (select id from public.planes where codigo = 'pro' limit 1),
           estado = 'activo',
           fecha_inicio = timezone('utc'::text, now()),
           fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where s.negocio_id = p_negocio;

    insert into public.suscripcion_pagos (
        negocio_id, tipo, monto_ars, periodo_dias, desde, hasta, estado
    ) values (
        p_negocio, 'alta', 15000, 30,
        timezone('utc'::text, now()),
        timezone('utc'::text, now()) + interval '30 days',
        'confirmado'
    );
end;
$fn$;

-- Pasa un negocio a Pro activo y vigente SIN pago (activación manual):
-- no debe contar para la compuerta (Fase 171 exige pago real confirmado).
create or replace function pg_temp.f666_hacer_pro_sin_pago(
    p_negocio uuid
) returns void
language plpgsql
as $fn$
begin
    update public.suscripciones s
       set plan_id = (select id from public.planes where codigo = 'pro' limit 1),
           estado = 'activo',
           fecha_inicio = timezone('utc'::text, now()),
           fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where s.negocio_id = p_negocio;
end;
$fn$;

-- Inserta n productos activos en lote (dispara f98).
create or replace function pg_temp.f666_insertar(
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
           'QA 169 ' || p_negocio || ' ' || i,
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
    v_admin      uuid := '44444444-4444-4444-4444-444444444444';
    v_admin_mail text := 'superadmin@test.local';
    v_negocio    uuid;
    v_otro       uuid;
    v_founder    uuid;
    v_usado      uuid;
    v_propago    uuid;
    v_owner      uuid;
    v_owner_mail text;
    v_res        jsonb;
    v_estado     jsonb;
    v_panel      jsonb;
    v_i          integer;
    v_activos    integer;
    v_pausados   integer;
    v_total      integer;
    v_bloqueado  boolean;
begin
    insert into public.usuarios (user_id, email, rol)
    values (v_admin, v_admin_mail, 'superadmin')
    on conflict (user_id) do update set rol = 'superadmin';

    -- ------------------------------------------------------------------
    -- 0. Dejar el tablero en cero (todo dentro de esta transacción que
    --    hace ROLLBACK): ningún Pro pago/Founder/prueba/crédito previo.
    -- ------------------------------------------------------------------
    update public.suscripciones s
       set plan_id = (select id from public.planes where codigo = 'freemium' limit 1),
           es_lifetime = false,
           estado = 'trial',
           pro_trial_hasta = null,
           pro_trial_usado = true,
           pro_trial_terminado_en = null,
           pro_credito_desde = null,
           pro_credito_hasta = null
     where s.es_lifetime
        or s.plan_id in (select id from public.planes where codigo in ('pro', 'premium'))
        or s.pro_trial_hasta is not null
        or s.pro_credito_hasta is not null;

    update public.configuracion_plataforma c
       set prueba_pro_habilitada = true
     where c.id;

    if public.f4_contar_pro_pagos_activos() <> 0 then
        raise exception 'La base de prueba debería arrancar con 0 Pro pago activos, hay %',
            public.f4_contar_pro_pagos_activos();
    end if;

    v_estado := public.prueba_pro_global_estado();
    if coalesce((v_estado->>'ok')::boolean, false) is not true
       or coalesce((v_estado->>'compuerta_abierta')::boolean, true) is not false
       or coalesce((v_estado->>'disponible')::boolean, true) is not false
       or (v_estado->>'cupos_pro_requeridos')::integer <> 60
       or (v_estado->>'cupos_pro_pagos')::integer <> 0 then
        raise exception 'prueba_pro_global_estado() no expone la compuerta cerrada: %', v_estado;
    end if;

    -- ------------------------------------------------------------------
    -- 1. Negocio candidato a la prueba (Freemium).
    -- ------------------------------------------------------------------
    v_negocio := pg_temp.f666_crear_negocio('f169-candidato@test.local', 'f169-candidato');
    select n.dueno_id, u.email into v_owner, v_owner_mail
      from public.negocios n
      join auth.users u on u.id = n.dueno_id
     where n.id = v_negocio;
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner, 'email', v_owner_mail)::text,
        true
    );

    -- Con 0 Pro pago activos: la compuerta bloquea el inicio normal.
    v_res := public.iniciar_prueba_pro();
    if coalesce((v_res->>'ok')::boolean, false) is true
       or (v_res->>'motivo') <> 'cupo_60_pendiente'
       or (v_res->>'cupos_pro_requeridos')::integer <> 60 then
        raise exception 'Con la compuerta cerrada el inicio debería dar cupo_60_pendiente: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 2. Excluidos: Founder, prueba, crédito, activación manual sin pago
    --    y pago anulado NO cuentan como Pro pago activo.
    -- ------------------------------------------------------------------
    -- Founder con plan Pro (es_lifetime = true) y pago confirmado: excluido.
    v_founder := pg_temp.f666_crear_negocio('f169-founder@test.local', 'f169-founder');
    perform pg_temp.f666_hacer_pro_pago(v_founder);
    update public.suscripciones s
       set es_lifetime = true,
           estado = 'activo'
     where s.negocio_id = v_founder;

    -- Prueba Pro vigente sobre Freemium (plan_id sigue Freemium): excluida.
    v_otro := pg_temp.f666_crear_negocio('f169-trial@test.local', 'f169-trial');
    update public.suscripciones s
       set pro_trial_usado = true,
           pro_trial_hasta = timezone('utc'::text, now()) + interval '5 days'
     where s.negocio_id = v_otro;

    -- Crédito Pro por referidos vigente: excluido (aunque el plan sea Pro).
    v_otro := pg_temp.f666_crear_negocio('f169-credito@test.local', 'f169-credito');
    perform pg_temp.f666_hacer_pro_pago(v_otro);
    update public.suscripciones s
       set pro_credito_desde = timezone('utc'::text, now()),
           pro_credito_hasta = timezone('utc'::text, now()) + interval '10 days'
     where s.negocio_id = v_otro;

    -- Activación manual: plan Pro activo y vigente pero SIN pago confirmado.
    v_otro := pg_temp.f666_crear_negocio('f169-manual@test.local', 'f169-manual');
    perform pg_temp.f666_hacer_pro_sin_pago(v_otro);

    -- Pago anulado: existe fila en suscripcion_pagos pero NO es válido.
    v_otro := pg_temp.f666_crear_negocio('f169-anulado@test.local', 'f169-anulado');
    perform pg_temp.f666_hacer_pro_pago(v_otro);
    update public.suscripcion_pagos
       set estado = 'anulado'
     where negocio_id = v_otro;

    if public.f4_contar_pro_pagos_activos() <> 0 then
        raise exception 'Founder/prueba/crédito/manual-sin-pago/anulado no deberían contar como Pro pago: %',
            public.f4_contar_pro_pagos_activos();
    end if;

    -- Orden de gates (Hallazgo F): con la compuerta cerrada (0 Pro pago),
    -- un Founder responde es_founder, no cupo_60_pendiente.
    v_res := public.iniciar_prueba_pro_interno(v_founder, 'manual');
    if coalesce((v_res->>'ok')::boolean, false) is true
       or (v_res->>'motivo') <> 'es_founder' then
        raise exception 'Un Founder debe responder es_founder antes que cupo_60_pendiente: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 3. 59 Pro pago activos: compuerta todavía cerrada.
    -- ------------------------------------------------------------------
    for v_i in 1..59 loop
        v_otro := pg_temp.f666_crear_negocio(
            'f169-pro-pago-' || v_i || '@test.local',
            'f169-pro-pago-' || v_i
        );
        perform pg_temp.f666_hacer_pro_pago(v_otro);
    end loop;
    v_propago := v_otro;

    if public.f4_contar_pro_pagos_activos() <> 59 then
        raise exception 'Con 59 Pro pago activos esperaba 59, hay %',
            public.f4_contar_pro_pagos_activos();
    end if;

    v_estado := public.prueba_pro_global_estado();
    if coalesce((v_estado->>'compuerta_abierta')::boolean, true) is not false
       or coalesce((v_estado->>'disponible')::boolean, true) is not false
       or (v_estado->>'cupos_pro_pagos')::integer <> 59 then
        raise exception 'Con 59 Pro pago la compuerta debe seguir cerrada: %', v_estado;
    end if;

    v_res := public.iniciar_prueba_pro();
    if coalesce((v_res->>'ok')::boolean, false) is true
       or (v_res->>'motivo') <> 'cupo_60_pendiente' then
        raise exception 'Con 59 Pro pago activos el inicio normal debe seguir bloqueado: %', v_res;
    end if;

    -- Orden de gates (Hallazgo F): con la compuerta cerrada (59 Pro pago),
    -- ya_usado y ya_tiene_plan responden su motivo real antes que el cupo 60.
    v_usado := pg_temp.f666_crear_negocio('f169-usado@test.local', 'f169-usado');
    update public.suscripciones s
       set pro_trial_usado = true
     where s.negocio_id = v_usado;

    v_res := public.iniciar_prueba_pro_interno(v_usado, 'manual');
    if coalesce((v_res->>'ok')::boolean, false) is true
       or (v_res->>'motivo') <> 'ya_usado' then
        raise exception 'Un negocio que ya usó la prueba debe responder ya_usado antes que la compuerta: %', v_res;
    end if;

    v_res := public.iniciar_prueba_pro_interno(v_propago, 'manual');
    if coalesce((v_res->>'ok')::boolean, false) is true
       or (v_res->>'motivo') <> 'ya_tiene_plan' then
        raise exception 'Un Pro pago debe responder ya_tiene_plan antes que la compuerta: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 4. Override manual de SuperAdmin: atraviesa la compuerta cerrada.
    -- ------------------------------------------------------------------
    v_otro := pg_temp.f666_crear_negocio('f169-override@test.local', 'f169-override');
    perform set_config('request.jwt.claim.sub', v_admin::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_admin,
            'email', v_admin_mail,
            'aal', 'aal2'
        )::text,
        true
    );
    v_res := public.admin_iniciar_prueba_pro(v_otro, 'F-05 override manual de prueba');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'El override manual de SuperAdmin debería atravesar la compuerta: %', v_res;
    end if;

    -- El override no movió el conteo de Pro pago activos.
    if public.f4_contar_pro_pagos_activos() <> 59 then
        raise exception 'El override no debe sumarse a los Pro pago activos: %',
            public.f4_contar_pro_pagos_activos();
    end if;

    -- ------------------------------------------------------------------
    -- 5. 60 Pro pago activos: se libera la prueba (el cupo #61 ya juega).
    -- ------------------------------------------------------------------
    v_otro := pg_temp.f666_crear_negocio('f169-pro-pago-60@test.local', 'f169-pro-pago-60');
    perform pg_temp.f666_hacer_pro_pago(v_otro);

    if public.f4_contar_pro_pagos_activos() <> 60 then
        raise exception 'Con 60 Pro pago activos esperaba 60, hay %',
            public.f4_contar_pro_pagos_activos();
    end if;

    v_estado := public.prueba_pro_global_estado();
    if coalesce((v_estado->>'compuerta_abierta')::boolean, false) is not true
       or coalesce((v_estado->>'habilitada')::boolean, false) is not true
       or coalesce((v_estado->>'disponible')::boolean, false) is not true
       or (v_estado->>'cupos_pro_pagos')::integer <> 60 then
        raise exception 'Con 60 Pro pago activos la compuerta debería estar abierta: %', v_estado;
    end if;

    -- disponible = habilitada && compuerta_abierta: con el flag apagado no
    -- se ofrece aunque la compuerta esté abierta.
    update public.configuracion_plataforma c
       set prueba_pro_habilitada = false
     where c.id;
    v_estado := public.prueba_pro_global_estado();
    if coalesce((v_estado->>'disponible')::boolean, true) is not false
       or coalesce((v_estado->>'compuerta_abierta')::boolean, false) is not true
       or coalesce((v_estado->>'habilitada')::boolean, true) is not false then
        raise exception 'Con flag apagado y compuerta abierta, disponible debe ser false: %', v_estado;
    end if;
    update public.configuracion_plataforma c
       set prueba_pro_habilitada = true
     where c.id;

    -- Volver al contexto del negocio candidato e iniciar la prueba normal.
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner, 'email', v_owner_mail)::text,
        true
    );

    v_res := public.iniciar_prueba_pro();
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'Con la compuerta abierta la prueba debía iniciar: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 6. Tope de la prueba: 100 productos (101 rechazado).
    -- ------------------------------------------------------------------
    v_panel := public.f4_panel_suscripcion_json(v_negocio);
    if (v_panel->>'estado_efectivo') <> 'trial'
       or (v_panel->'limites'->>'productos')::integer <> 100 then
        raise exception 'La prueba debe mostrar 100 productos: %', v_panel;
    end if;

    perform pg_temp.f666_insertar(v_negocio, 1, 100);

    v_bloqueado := false;
    begin
        perform pg_temp.f666_insertar(v_negocio, 101, 101);
    exception when others then
        if position('plan_limite_productos' in sqlerrm) = 0 then
            raise;
        end if;
        v_bloqueado := true;
    end;
    if not v_bloqueado then
        raise exception 'La prueba Pro debe rechazar el producto 101 (tope 100)';
    end if;

    -- ------------------------------------------------------------------
    -- 7. Vencimiento: vuelve a 30 activos y pausa los 70 excedentes.
    -- ------------------------------------------------------------------
    update public.suscripciones s
       set pro_trial_hasta = timezone('utc'::text, now()) - interval '1 minute'
     where s.negocio_id = v_negocio;

    v_panel := public.f4_panel_suscripcion_json(v_negocio);
    if (v_panel->>'estado_efectivo') <> 'activo'
       or (v_panel->'plan'->>'codigo') <> 'freemium'
       or (v_panel->'limites'->>'productos')::integer <> 30 then
        raise exception 'Al vencer la prueba debe volver a Freemium con 30: %', v_panel;
    end if;

    select count(*) filter (
               where coalesce(activo, true) and not coalesce(pausado_por_plan, false)
           ),
           count(*) filter (where pausado_por_plan),
           count(*)
      into v_activos, v_pausados, v_total
      from public.productos
     where negocio_id = v_negocio;

    if v_total <> 100 or v_activos <> 30 or v_pausados <> 70 then
        raise exception 'Al vencer deben quedar 100 productos: 30 activos + 70 pausados (activos %, pausados %, total %)',
            v_activos, v_pausados, v_total;
    end if;

    raise notice 'TODO OK — 666 compuerta cupo 60 (pago real, 59 bloquea, 60 libera, disponible, motivos propios primero, override admin, tope 100 → 101 rechazado, vence a 30)';
end
$qa$;

rollback;
