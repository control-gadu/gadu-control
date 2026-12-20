-- ============================================================================
-- 620_prueba_pro.sql — VERIFICACIÓN LOCAL DE LA FASE 115 (PRUEBA PRO 15 DÍAS)
-- ============================================================================
-- SOLO PARA .pgtest. No ejecutar en Supabase.
-- Requiere la cadena 110–113 + 114 (tramos) + 115 (prueba).
--
-- Verifica:
--   * inicio: 15 días, sin cupo, sin precio pactado, sin tocar el contador Pro
--   * panel: plan efectivo Pro (prueba), 100 productos, equipo 1/1, sin bloqueo
--   * una sola prueba por negocio
--   * landing publicable durante la prueba y despublicada al vencer
--   * al vencer: Freemium 30 activos + excedentes pausados (sin borrar)
--   * intercambio de un pausado por un activo
--   * conversión a Pro: cupo/precio/garantía, republicación y reactivación
--   * f98 cuenta solo activos y respeta 100 en la prueba (101 rechazado)
--   * Fase 169: con 60 negocios Pro pago activos la compuerta queda abierta
-- ============================================================================

set client_min_messages = notice;

begin;

do $qa$
declare
    v_user        uuid := '77777777-7777-7777-7777-777777777777';
    v_super       uuid := '44444444-4444-4444-4444-444444444444';
    v_negocio     uuid;
    v_slug        text := 'qa-prueba-pro-lead';
    v_susc        public.suscripciones%rowtype;
    v_res         jsonb;
    v_panel       jsonb;
    v_cupos_antes bigint;
    v_cupos_desp  bigint;
    v_contador_a  bigint;
    v_contador_b  bigint;
    v_total       integer;
    v_activos     integer;
    v_pausados    integer;
    v_pausado_id  uuid;
    v_activo_id   uuid;
    v_bloqueado   boolean := false;
    v_hasta       timestamptz;
    v_i           integer;
    v_otro_usuario uuid;
    v_otro_negocio uuid;
begin
    -- ------------------------------------------------------------------
    -- 0. Fixture: usuario dueño + negocio + suscripción Freemium
    -- ------------------------------------------------------------------
    -- El bootstrap local no siempre trae raw_app_meta_data (Supabase sí).
    execute 'alter table auth.users add column if not exists raw_app_meta_data jsonb default ''{}''::jsonb';

    insert into auth.users (id, email)
    values (v_user, 'lead-prueba-pro@test.local')
    on conflict (id) do nothing;

    insert into public.usuarios (user_id, email, rol)
    values (v_super, 'superadmin@test.local', 'superadmin')
    on conflict (user_id) do update set rol = 'superadmin';

    perform set_config('request.jwt.claim.sub', v_user::text, true);

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_user, 'QA Prueba Pro Lead', v_slug)
    returning id into v_negocio;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_negocio;
    if v_susc.id is null then
        raise exception 'El alta del negocio no creó la suscripción Freemium';
    end if;

    -- Fase 162: la prueba está apagada por defecto; este test verifica el
    -- flujo con el flag global encendido.
    update public.configuracion_plataforma
       set prueba_pro_habilitada = true
     where id;

    -- Fase 169 / 171 / F-05: la compuerta de cupo 60 exige >= 60 negocios Pro
    -- pago activos. El alta de cada negocio crea su suscripción; luego se pasa
    -- a Pro pago activo y vigente y se le registra un pago real confirmado en
    -- suscripcion_pagos (la Fase 171 exige pago real, no activaciones sin
    -- pago). Todo queda dentro de la transacción que hace ROLLBACK.
    for v_i in 1..60 loop
        v_otro_usuario := gen_random_uuid();
        insert into auth.users (id, email)
        values (v_otro_usuario, 'lead-pro-gate-' || v_i || '@test.local');

        insert into public.negocios (dueno_id, nombre_negocio, slug)
        values (v_otro_usuario, 'QA Pro Pago ' || v_i, 'qa-prueba-pro-pago-' || v_i)
        returning id into v_otro_negocio;

        update public.suscripciones s
           set plan_id = (select id from public.planes where codigo = 'pro' limit 1),
               estado = 'activo',
               fecha_inicio = timezone('utc'::text, now()),
               fecha_visible_hasta = timezone('utc'::text, now()) + interval '30 days',
               fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
         where s.negocio_id = v_otro_negocio;

        insert into public.suscripcion_pagos (
            negocio_id, tipo, monto_ars, periodo_dias, desde, hasta, estado
        ) values (
            v_otro_negocio, 'alta', 15000, 30,
            timezone('utc'::text, now()),
            timezone('utc'::text, now()) + interval '30 days',
            'confirmado'
        );
    end loop;

    if public.f4_contar_pro_pagos_activos() < 60 then
        raise exception 'La compuerta de cupo 60 no ve los 60 Pro pago activos: %',
            public.f4_contar_pro_pagos_activos();
    end if;

    select count(*) into v_cupos_antes
      from public.pro_cupos c
     where c.negocio_id = v_negocio;
    select coalesce(max(ultimo_numero), 0) into v_contador_a
      from public.pro_contador;

    -- ------------------------------------------------------------------
    -- 1. Inicio de la prueba: 15 días, sin cupo ni precio
    -- ------------------------------------------------------------------
    v_res := public.iniciar_prueba_pro();
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'No se pudo iniciar la prueba: %', v_res;
    end if;
    v_hasta := (v_res->>'pro_trial_hasta')::timestamptz;
    if v_hasta is null
       or v_hasta < timezone('utc'::text, now()) + interval '14 days'
       or v_hasta > timezone('utc'::text, now()) + interval '16 days' then
        raise exception 'La prueba no dura ~15 días: %', v_hasta;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_negocio;
    if not coalesce(v_susc.pro_trial_usado, false) then
        raise exception 'pro_trial_usado no quedó en true';
    end if;
    if v_susc.cupo_numero is not null or v_susc.precio_pactado_ars is not null then
        raise exception 'La prueba tocó cupo/precio: % / %',
            v_susc.cupo_numero, v_susc.precio_pactado_ars;
    end if;

    select count(*) into v_cupos_desp
      from public.pro_cupos c
     where c.negocio_id = v_negocio;
    select coalesce(max(ultimo_numero), 0) into v_contador_b
      from public.pro_contador;
    if v_cupos_desp <> v_cupos_antes or v_contador_b <> v_contador_a then
        raise exception 'La prueba consumió cupo o movió el contador: cupos % -> %, contador % -> %',
            v_cupos_antes, v_cupos_desp, v_contador_a, v_contador_b;
    end if;

    -- ------------------------------------------------------------------
    -- 2. Panel: Pro (prueba), 100 productos, equipo 1/1, sin bloqueo
    -- ------------------------------------------------------------------
    v_panel := public.f4_panel_suscripcion_json(v_negocio);
    if (v_panel->>'estado_efectivo') <> 'trial' then
        raise exception 'estado_efectivo esperado trial, vino %', v_panel->>'estado_efectivo';
    end if;
    if (v_panel->'plan'->>'codigo') <> 'pro' then
        raise exception 'plan efectivo esperado pro, vino %', v_panel->'plan'->>'codigo';
    end if;
    if (v_panel->'plan'->>'nombre') <> 'Pro (prueba)' then
        raise exception 'nombre esperado Pro (prueba), vino %', v_panel->'plan'->>'nombre';
    end if;
    if coalesce((v_panel->>'bloqueada')::boolean, true) then
        raise exception 'La prueba no debe bloquear la libreta';
    end if;
    if coalesce((v_panel->>'es_gratis')::boolean, true) then
        raise exception 'La prueba no debe reportarse como Freemium';
    end if;
    if coalesce((v_panel->'limites'->>'productos')::integer, 0) <> 100 then
        raise exception 'Límite de productos de la prueba debe ser 100, vino %',
            v_panel->'limites'->>'productos';
    end if;
    if coalesce((v_panel->'limites'->>'empleados')::integer, 99) <> 1
       or coalesce((v_panel->'limites'->>'revendedores')::integer, 99) <> 1 then
        raise exception 'La prueba debe conservar equipo Freemium 1/1: %',
            v_panel->'limites';
    end if;

    v_res := public.mi_suscripcion();
    if coalesce((v_res->>'ok')::boolean, false) is not true
       or coalesce((v_res->>'es_prueba_pro')::boolean, false) is not true
       or (v_res->>'pro_trial_hasta') is null then
        raise exception 'mi_suscripcion no expone la prueba: %', v_res;
    end if;

    -- La segunda prueba se rechaza.
    v_res := public.iniciar_prueba_pro();
    if coalesce((v_res->>'ok')::boolean, false) is true
       or (v_res->>'motivo') <> 'ya_usado' then
        raise exception 'La segunda prueba no fue rechazada: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 3. Landing: se publica durante la prueba
    -- ------------------------------------------------------------------
    v_res := public.guardar_mi_landing(
        jsonb_build_object(
            'publicar', true,
            'tema', 'noir',
            'tema_variante', 1,
            'modo', 'dia',
            'diseno', 'editorial',
            'descripcion', 'Landing de prueba',
            'horarios', 'Lun a Vie 9 a 18',
            'formas_pago', 'Efectivo y transferencia',
            'envios', 'Retiro en el local',
            'whatsapp', '1122334455',
            'instagram', '@qa',
            'destacados', '[]'::jsonb,
            'mostrar_resenas', true,
            'comentarios', '[]'::jsonb,
            'mostrar_galeria', false,
            'galeria', '[]'::jsonb,
            'mostrar_consulta', false,
            'tipos_consulta', '[]'::jsonb,
            'preguntas_frecuentes', '[]'::jsonb
        )
    );
    if coalesce((v_res->>'ok')::boolean, false) is not true
       or coalesce((v_res->>'landing_publicada')::boolean, false) is not true then
        raise exception 'No se pudo publicar la landing en la prueba: %', v_res;
    end if;
    if not exists (
        select 1 from public.negocios n
         where n.id = v_negocio
           and n.landing_publicada
           and n.landing_publicada_previa
    ) then
        raise exception 'La landing no quedó publicada/recordada';
    end if;
    v_res := public.landing_publica(v_slug);
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'landing_publica no sirvió la landing en la prueba: %', v_res;
    end if;
    if (v_res->'landing'->>'tema') <> 'noir'
       or (v_res->'landing'->>'descripcion') <> 'Landing de prueba' then
        raise exception 'La landing pública perdió configuración: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 4. Tope de 100: se cargan 100 y el 101 se rechaza
    -- ------------------------------------------------------------------
    insert into public.productos (user_id, negocio_id, nombre, stock_actual, precio_venta)
    select v_user, v_negocio, 'QA Prueba ' || g, 1, 100
      from generate_series(1, 100) as g;

    begin
        insert into public.productos (user_id, negocio_id, nombre, stock_actual, precio_venta)
        values (v_user, v_negocio, 'QA Prueba 101', 1, 100);
    exception when others then
        v_bloqueado := true;
    end;
    if not v_bloqueado then
        raise exception 'El producto 101 debería estar bloqueado en la prueba (tope 100)';
    end if;

    -- ------------------------------------------------------------------
    -- 5. Vencimiento: Freemium permanente, landing despublicada y
    --    exactamente 30 activos + 70 pausados (sin borrar)
    -- ------------------------------------------------------------------
    update public.suscripciones
       set pro_trial_hasta = timezone('utc'::text, now()) - interval '1 minute'
     where negocio_id = v_negocio;

    v_panel := public.f4_panel_suscripcion_json(v_negocio);
    if (v_panel->>'estado_efectivo') <> 'activo' then
        raise exception 'Al vencer debe quedar activo, vino %', v_panel->>'estado_efectivo';
    end if;
    if (v_panel->'plan'->>'codigo') <> 'freemium' then
        raise exception 'Al vencer debe volver a Freemium, vino %', v_panel->'plan'->>'codigo';
    end if;
    if coalesce((v_panel->>'bloqueada')::boolean, true) then
        raise exception 'Al vencer no debe bloquear la libreta';
    end if;

    if not exists (
        select 1 from public.negocios n
         where n.id = v_negocio
           and not n.landing_publicada
           and n.landing_publicada_previa
           and n.landing_descripcion = 'Landing de prueba'
    ) then
        raise exception 'Al vencer debe despublicar y conservar los datos de la landing';
    end if;
    v_res := public.landing_publica(v_slug);
    if coalesce((v_res->>'ok')::boolean, true) is true
       or (v_res->>'motivo') <> 'no_publicada' then
        raise exception 'La landing debe quedar no publicada al vencer: %', v_res;
    end if;

    select count(*) filter (
               where coalesce(activo, true) and not coalesce(pausado_por_plan, false)
           ),
           count(*) filter (where pausado_por_plan),
           count(*)
      into v_activos, v_pausados, v_total
      from public.productos
     where negocio_id = v_negocio;

    if v_total <> 100 then
        raise exception 'Se perdieron productos: total % (esperado 100)', v_total;
    end if;
    if v_activos <> 30 or v_pausados <> 70 then
        raise exception 'Excedentes mal pausados: activos %, pausados %', v_activos, v_pausados;
    end if;

    -- ------------------------------------------------------------------
    -- 6. Gestión de pausados: primero falta lugar; después intercambio
    -- ------------------------------------------------------------------
    v_res := public.mis_productos_pausados();
    if coalesce((v_res->>'ok')::boolean, false) is not true
       or (v_res->>'total_activos')::integer <> 30
       or (v_res->>'total_pausados')::integer <> 70 then
        raise exception 'mis_productos_pausados inconsistente: %', v_res;
    end if;

    v_pausado_id := (v_res->'pausados'->0->>'id')::uuid;
    v_activo_id := (v_res->'activos'->0->>'id')::uuid;

    v_res := public.reactivar_producto_pausado(v_pausado_id, null);
    if coalesce((v_res->>'ok')::boolean, false) is true
       or (v_res->>'motivo') <> 'limite_alcanzado' then
        raise exception 'Sin lugar, reactivar debe dar limite_alcanzado: %', v_res;
    end if;

    v_res := public.reactivar_producto_pausado(v_pausado_id, v_activo_id);
    if coalesce((v_res->>'ok')::boolean, false) is not true
       or (v_res->>'total_activos')::integer <> 30
       or (v_res->>'total_pausados')::integer <> 70 then
        raise exception 'El intercambio falló: %', v_res;
    end if;
    if not exists (
        select 1 from public.productos
         where id = v_pausado_id and coalesce(activo, true) and not pausado_por_plan
    ) or not exists (
        select 1 from public.productos
         where id = v_activo_id and not coalesce(activo, true) and pausado_por_plan
    ) then
        raise exception 'El intercambio no movió los dos productos';
    end if;

    -- ------------------------------------------------------------------
    -- 7. Conversión a Pro: cupo/precio/garantía, republica y reactiva
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_super::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub', v_super,
            'email', 'superadmin@test.local',
            'aal', 'aal2'
        )::text,
        true
    );

    v_res := public.contratar_plan_pro(v_negocio, 30, 15000, 'test.alias', null, 'TEST-620');
    if coalesce((v_res->>'ok')::boolean, false) is not true then
        raise exception 'No se pudo convertir a Pro: %', v_res;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_negocio;
    if v_susc.pro_trial_hasta is not null then
        raise exception 'La conversión no cerró pro_trial_hasta';
    end if;
    if v_susc.pro_trial_convertido_en is null then
        raise exception 'La conversión no dejó pro_trial_convertido_en';
    end if;
    if v_susc.cupo_numero is null or v_susc.precio_pactado_ars is null then
        raise exception 'La conversión no asignó cupo/precio';
    end if;
    if v_susc.garantia_estado is distinct from 'vigente' then
        raise exception 'La conversión no abrió garantía: %', v_susc.garantia_estado;
    end if;

    if not exists (
        select 1 from public.negocios n
         where n.id = v_negocio
           and n.landing_publicada
           and n.landing_publicada_previa
    ) then
        raise exception 'Al convertir a Pro no se republicó la landing';
    end if;

    select count(*) filter (
               where coalesce(activo, true) and not coalesce(pausado_por_plan, false)
           ),
           count(*) filter (where pausado_por_plan)
      into v_activos, v_pausados
      from public.productos
     where negocio_id = v_negocio;
    if v_pausados <> 0 or v_activos <> 100 then
        raise exception 'Al pasar a Pro deben reactivarse los 100: activos %, pausados %',
            v_activos, v_pausados;
    end if;

    -- Con Pro pago (300) entra el producto 101.
    insert into public.productos (user_id, negocio_id, nombre, stock_actual, precio_venta)
    values (v_user, v_negocio, 'QA Prueba 101 Pro', 1, 100);

    raise notice 'TODO OK — 620 prueba Pro (15 días, overlay, pausados, conversión)';
end
$qa$;

rollback;
