-- ============================================================================
-- GADU CONTROL — FASE 169 · F-05: PRUEBA PRO 100 · COMPUERTA DE CUPO 60
-- ============================================================================
-- Regla comercial aprobada (F-05):
--   * Freemium: 30 productos (sin cambios).
--   * Prueba Pro de 15 días: 100 productos activos (antes 50).
--   * Pro pago: 300 productos. Premium: 1.000 productos.
--   * Compuerta de cupo 60: la Prueba Pro queda PAUSADA hasta que existan
--     al menos 60 negocios con Pro PAGO activo (Opción A). Se excluyen
--     Founder/lifetime, las pruebas y el crédito Pro por referidos.
--     Al llegar al cupo #61 se libera la prueba (una sola vez por negocio).
--   * El override manual de SuperAdmin (admin_iniciar_prueba_pro, origen
--     'superadmin') atraviesa la compuerta porque es una acción manual
--     auditada con motivo, igual que atraviesa el flag global de la 162.
--
-- Esta migración:
--   1. Agrega f4_contar_pro_pagos_activos(): conteo de negocios Pro pago
--      activos que alimenta la compuerta 60.
--   2. Extiende prueba_pro_global_estado() con el estado de la compuerta
--      (cupos_pro_pagos, cupos_pro_requeridos, compuerta_abierta) para la UI.
--   3. Recrea f98_limite_productos_plan() con la prueba en 100 (conserva
--      Freemium 30, Pro pago 300, crédito Pro 300, Premium 1.000 y Founder).
--   4. Recrea el panel de suscripción (base y guard) con la prueba en 100.
--   5. Recrea limpiar_excedentes_productos(), mis_productos_pausados() y
--      reactivar_producto_pausado() con la prueba en 100.
--   6. Recrea iniciar_prueba_pro_interno() con la compuerta de cupo 60.
--
-- NO se toca pro_cerrar_prueba_pro(): ya vuelve a Freemium con su tope real
-- (30), pausa los excedentes con marcar_excedentes_productos() y despublica
-- la landing conservando la memoria de publicación (Fase 115).
-- NO se toca es_prueba_pro_activa(): las pruebas ya activas no se cortan.
-- No modifica datos, cupos, precios, gastos, caja, balance ni syncEngine.
--
-- Requisitos: 162/163 (flag global y admin manual), 147 (crédito Pro),
--             164 (lectura anon del flag), 166 (f98), 167 (pausados).
-- Espejo: supabase/sql/fase169-prueba-pro-cupo60-100.sql
-- No ejecutar en remoto desde este entorno.
-- ============================================================================

begin;

do $guard$
begin
    if to_regclass('public.planes') is null
       or to_regclass('public.suscripciones') is null
       or to_regclass('public.pro_cupos') is null
       or to_regclass('public.configuracion_plataforma') is null then
        raise exception
            'Faltan tablas base (planes/suscripciones/pro_cupos/configuracion_plataforma).'
            using errcode = '42P01';
    end if;

    if to_regprocedure('public.f98_limite_productos_plan()') is null
       or to_regprocedure('public.f4_panel_suscripcion_json_base(uuid)') is null
       or to_regprocedure('public.f4_panel_suscripcion_json(uuid)') is null
       or to_regprocedure('public.f4_credito_pro_activo(uuid)') is null
       or to_regprocedure('public.iniciar_prueba_pro_interno(uuid, text)') is null
       or to_regprocedure('public.prueba_pro_global_estado()') is null then
        raise exception
            'Faltan funciones de fases previas (147/162/164/166). Aplicá las migraciones anteriores primero.'
            using errcode = '42883';
    end if;
end;
$guard$;

-- ----------------------------------------------------------------------------
-- 1. Compuerta de cupo 60: conteo de negocios Pro pago activos (Opción A)
-- ----------------------------------------------------------------------------
-- Criterio: plan Pro vigente (planes.codigo = 'pro'), suscripción activa y no
-- vencida. Se excluyen Founder (es_lifetime), la prueba Pro (la prueba no
-- cambia el plan, pero se deja explícito) y el crédito Pro por referidos
-- (overlay sin pago). No se usa pro_cupos: un cupo dado de baja o manual no
-- representa por sí solo un Pro pago vigente.
create or replace function public.f4_contar_pro_pagos_activos()
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select count(*)::integer
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where p.codigo = 'pro'
       and coalesce(s.es_lifetime, false) is false
       and coalesce(s.estado, '') = 'activo'
       and (
           s.fecha_vencimiento is null
           or s.fecha_vencimiento >= timezone('utc'::text, now())
       )
       and not public.es_prueba_pro_activa(s.negocio_id)
       and not public.f4_credito_pro_activo(s.negocio_id);
$fn$;

comment on function public.f4_contar_pro_pagos_activos() is
    'Fase 169 / F-05: negocios con Pro pago activo para la compuerta de cupo 60 de la Prueba Pro (excluye Founder, prueba y crédito por referidos).';

revoke all on function public.f4_contar_pro_pagos_activos()
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Estado global de la prueba + compuerta expuesta a la UI
-- ----------------------------------------------------------------------------
-- Se conserva el contrato previo (ok, habilitada) y se agregan los campos de
-- la compuerta. Fail-closed: sin fila de configuración, habilitada = false.
create or replace function public.prueba_pro_global_estado()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select jsonb_build_object(
        'ok', true,
        'habilitada', coalesce((
            select c.prueba_pro_habilitada
              from public.configuracion_plataforma c
             where c.id
        ), false),
        'cupos_pro_pagos', public.f4_contar_pro_pagos_activos(),
        'cupos_pro_requeridos', 60,
        'compuerta_abierta', public.f4_contar_pro_pagos_activos() >= 60
    );
$fn$;

comment on function public.prueba_pro_global_estado() is
    'Fase 162/164/169: estado global de la prueba Pro de 15 días y compuerta de cupo 60. Lectura pública (authenticated y anon), sin PII.';

revoke all on function public.prueba_pro_global_estado() from public;
grant execute on function public.prueba_pro_global_estado() to anon;
grant execute on function public.prueba_pro_global_estado() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. f98_limite_productos_plan(): prueba Pro 100 (resto sin cambios)
-- ----------------------------------------------------------------------------
-- Definición vigente: 20270142070000 (resuelve el negocio efectivo).
create or replace function public.f98_limite_productos_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite integer;
    v_limite_pro integer;
    v_total  integer;
    v_es_lifetime boolean;
    v_es_prueba boolean;
    v_credito boolean;
begin
    -- Fase 166: resolver el negocio efectivo antes de validar. Un INSERT de
    -- la app/API puede venir sin negocio_id; mt_completar_negocio_id corre
    -- después por orden alfabético de triggers.
    if new.negocio_id is null then
        new.negocio_id := public.negocio_actual();
    end if;
    if new.negocio_id is null then
        return new;
    end if;

    -- Sólo se valida un alta o una reactivación. Pausar/dar de baja no
    -- consume lugar; un UPDATE que no toca activo tampoco.
    if tg_op = 'UPDATE' then
        if not coalesce(new.activo, true) then
            return new;
        end if;
        if coalesce(old.activo, true) then
            return new;
        end if;
    end if;

    if not coalesce(new.activo, true) then
        return new;
    end if;

    v_es_prueba := public.es_prueba_pro_activa(new.negocio_id);
    v_credito := public.f4_credito_pro_activo(new.negocio_id);

    select coalesce(s.es_lifetime, false), p.limite_productos
      into v_es_lifetime, v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = new.negocio_id
     limit 1;

    if coalesce(v_es_lifetime, false) then
        return new;
    end if;

    if v_credito then
        select p.limite_productos
          into v_limite_pro
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    end if;

    v_limite := case
        when v_credito then coalesce(v_limite_pro, 300)
        when v_es_prueba then 100
        else coalesce(v_limite, 30)
    end;

    select count(*) into v_total
      from public.productos pr
     where pr.negocio_id = new.negocio_id
       and coalesce(pr.activo, true)
       and not coalesce(pr.pausado_por_plan, false);

    if v_total >= v_limite then
        raise exception 'plan_limite_productos'
            using errcode = 'P0001',
                  detail = format('El plan permite %s productos activos.', v_limite),
                  hint = 'Pasá a Pro o Premium para cargar más productos.';
    end if;

    return new;
end;
$fn$;

comment on function public.f98_limite_productos_plan() is
    'Fase 148 + 166 + 169: Freemium 30, prueba Pro 100; crédito Pro usa el límite vigente de planes.pro (300); Premium 1.000 y Founder sin tope; resuelve el negocio efectivo antes de validar.';

-- ----------------------------------------------------------------------------
-- 4. Panel de suscripción: prueba Pro 100
-- ----------------------------------------------------------------------------
-- 4a. Implementación base (definición vigente: 20270141590000 renombrada a
--     f4_panel_suscripcion_json_base en 20270141820000).
create or replace function public.f4_panel_suscripcion_json_base(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc      public.suscripciones%rowtype;
    v_plan      public.planes%rowtype;
    v_plan_pro  public.planes%rowtype;
    v_es_prueba boolean;
    v_efectivo  text;
    v_dias      integer;
    v_vencida   boolean;
    v_bloqueada boolean;
    v_motivo    text;
    v_es_gratis boolean;
    v_es_lifetime boolean;
    v_lim_prod  integer;
    v_lim_emp   integer;
    v_lim_rev   integer;
    v_admin     bigint;
    v_emp       bigint;
    v_rev       bigint;
begin
    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);

    -- Si la prueba venció, se cierra acá (idempotente) y se relee.
    if v_susc.pro_trial_hasta is not null
       and v_susc.pro_trial_hasta <= timezone('utc'::text, now())
       and v_susc.pro_trial_terminado_en is null then
        perform public.pro_cerrar_prueba_pro(p_negocio_id);
        v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
    end if;

    v_es_prueba := public.es_prueba_pro_activa(p_negocio_id);

    select * into v_plan from public.planes p where p.id = v_susc.plan_id;

    -- La prueba usa los temas/diseños de Pro, pero conserva el plan Freemium:
    -- el equipo sigue en 1/1 y el catálogo sube solo a 100.
    if v_es_prueba then
        select * into v_plan_pro
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    end if;

    v_es_lifetime := coalesce(v_susc.es_lifetime, false);
    v_es_gratis := (not v_es_lifetime)
                   and (not v_es_prueba)
                   and (coalesce(v_plan.codigo = 'freemium', false)
                        or coalesce(v_plan.precio_usd <= 0, false));

    v_lim_prod := case
        when v_es_lifetime then 1000
        when v_es_prueba then 100
        else coalesce(v_plan.limite_productos, 30)
    end;
    v_lim_emp := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_empleados, 0)
    end;
    v_lim_rev := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_revendedores, 0)
    end;

    v_efectivo := case
        when v_es_lifetime then 'activo'
        when v_es_prueba then 'trial'
        when v_es_gratis then 'activo'
        when v_susc.fecha_vencimiento < timezone('utc'::text, now()) then 'vencido'
        else v_susc.estado
    end;

    v_dias := case
        when v_es_lifetime or v_es_gratis then 0
        when v_es_prueba then greatest(
            0,
            (v_susc.pro_trial_hasta::date - current_date)
        )
        else greatest(0, (v_susc.fecha_vencimiento::date - current_date))
    end;
    v_vencida := (v_efectivo = 'vencido');

    if v_es_lifetime then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_es_gratis or v_es_prueba then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_vencida then
        v_bloqueada := true;
        v_motivo := 'vencida';
    -- P1.2: Pro/Premium se pagan por período, no con saldo prepago.
    elsif v_efectivo = 'activo'
          and v_susc.saldo_disponible <= 0
          and coalesce(v_plan.codigo, '') not in ('pro', 'premium') then
        v_bloqueada := true;
        v_motivo := 'sin_saldo';
    else
        v_bloqueada := false;
        v_motivo := 'ok';
    end if;

    select count(*) filter (where m.rol = 'admin'),
           count(*) filter (where m.rol = 'empleado'),
           count(*) filter (where m.rol = 'revendedor')
      into v_admin, v_emp, v_rev
      from public.miembros_negocio m
     where m.negocio_id = p_negocio_id
       and m.activo;

    return jsonb_build_object(
        'plan', jsonb_build_object(
            'id', v_plan.id,
            'codigo', case
                          when v_es_lifetime then 'premium'
                          when v_es_prueba then 'pro'
                          else v_plan.codigo
                      end,
            'nombre', case
                          when v_es_lifetime then 'Founder'
                          when v_es_prueba then 'Pro (prueba)'
                          else v_plan.nombre
                      end,
            'precio_usd', case when v_es_prueba then 0 else v_plan.precio_usd end,
            'limite_empleados', v_lim_emp,
            'limite_revendedores', v_lim_rev,
            'limite_productos', v_lim_prod,
            'libera_landing', (
                v_es_lifetime
                or v_es_prueba
                or coalesce(v_plan.libera_landing, false)
            ),
            'temas_landing', case
                                 when v_es_lifetime then
                                     '["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb
                                 when v_es_prueba then
                                     coalesce(v_plan_pro.temas_landing, v_plan.temas_landing, '["libreta"]'::jsonb)
                                 else coalesce(v_plan.temas_landing, '[]'::jsonb)
                             end,
            'disenos_landing', case
                                   when v_es_lifetime then
                                       '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb
                                   when v_es_prueba then
                                       coalesce(v_plan_pro.disenos_landing, v_plan.disenos_landing, '["clasico"]'::jsonb)
                                   else coalesce(v_plan.disenos_landing, '[]'::jsonb)
                               end,
            'dias_duracion', v_plan.dias_duracion,
            'es_gratis', v_es_gratis,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba
        ),
        'suscripcion', jsonb_build_object(
            'estado', v_susc.estado,
            'fecha_inicio', v_susc.fecha_inicio,
            'fecha_vencimiento', case
                when v_es_prueba then v_susc.pro_trial_hasta
                else v_susc.fecha_vencimiento
            end,
            'fecha_visible_hasta', case
                when v_es_prueba then v_susc.pro_trial_hasta
                else v_susc.fecha_visible_hasta
            end,
            'saldo_disponible', v_susc.saldo_disponible,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba,
            'pro_trial_hasta', v_susc.pro_trial_hasta,
            'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false)
        ),
        'estado_efectivo', v_efectivo,
        'dias_restantes', v_dias,
        'vencida', v_vencida,
        'bloqueada', v_bloqueada,
        'motivo', v_motivo,
        'es_gratis', v_es_gratis,
        'es_lifetime', v_es_lifetime,
        'es_prueba_pro', v_es_prueba,
        'pro_trial_hasta', v_susc.pro_trial_hasta,
        'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false),
        'pro_trial_terminado_en', v_susc.pro_trial_terminado_en,
        'uso', jsonb_build_object(
            'administradores', v_admin,
            'empleados', v_emp,
            'revendedores', v_rev
        ),
        'limites', jsonb_build_object(
            'empleados', v_lim_emp,
            'revendedores', v_lim_rev,
            'productos', v_lim_prod
        ),
        'sin_suscripcion', false
    );
end;
$fn$;

comment on function public.f4_panel_suscripcion_json_base(uuid) is
    'Fase 169 / F-05: base del panel de suscripción; prueba Pro 100 productos; Pro/Premium no se bloquea por saldo prepago 0.';

revoke all on function public.f4_panel_suscripcion_json_base(uuid)
    from public, anon, authenticated;

-- 4b. Guard del panel (definición vigente: 20270141970000). Actualiza el
--     fallback de límite de la prueba a 100; conserva el contrato Founder.
create or replace function public.f4_panel_suscripcion_json(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_panel        jsonb;
    v_susc         public.suscripciones%rowtype;
    v_plan         public.planes%rowtype;
    v_es_lifetime  boolean := false;
    v_es_prueba    boolean := false;
    v_es_gratis    boolean := false;
    v_plan_codigo  text := 'freemium';
    v_plan_nombre  text := 'Freemium';
    v_estado       text := 'activo';
    v_dias         integer := 0;
    v_vencida      boolean := false;
    v_bloqueada    boolean := false;
    v_motivo       text := 'ok';
    v_lim_prod     integer := 30;
    v_lim_emp      integer := 1;
    v_lim_rev      integer := 1;
    v_admin        bigint := 0;
    v_emp          bigint := 0;
    v_rev          bigint := 0;
begin
    if p_negocio_id is null then
        return null;
    end if;

    -- 1. Implementación vigente (con overlay de crédito). Si falla, caemos a
    --    base + overlay y finalmente a un panel mínimo.
    begin
        if to_regprocedure('public.f4_panel_suscripcion_json_credito(uuid)') is not null then
            v_panel := public.f4_panel_suscripcion_json_credito(p_negocio_id);
        end if;
    exception when others then
        v_panel := null;
    end;

    if v_panel is null
       and to_regprocedure('public.f4_panel_suscripcion_json_base(uuid)') is not null then
        begin
            if to_regprocedure('public.f4_aplicar_credito_json(jsonb,uuid)') is not null then
                v_panel := public.f4_aplicar_credito_json(
                    public.f4_panel_suscripcion_json_base(p_negocio_id),
                    p_negocio_id
                );
            else
                v_panel := public.f4_panel_suscripcion_json_base(p_negocio_id);
            end if;
        exception when others then
            v_panel := null;
        end;
    end if;

    -- 2. La suscripción manda para el contrato Founder. Sólo leemos; si el
    --    negocio existe pero aún no tiene fila, se asegura como hace el panel
    --    histórico.
    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if v_susc.id is null
       and exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        begin
            v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
        exception when others then
            v_susc := null;
        end;
    end if;

    if v_susc.id is null then
        -- No hay suscripción: no inventamos plan ni estado.
        return v_panel;
    end if;

    select * into v_plan
      from public.planes p
     where p.id = v_susc.plan_id
     limit 1;

    v_es_lifetime := coalesce(v_susc.es_lifetime, false);
    v_es_prueba := case
        when v_es_lifetime then false
        else public.es_prueba_pro_activa(p_negocio_id)
    end;
    v_es_gratis := (not v_es_lifetime)
                   and (not v_es_prueba)
                   and (coalesce(v_plan.codigo = 'freemium', false)
                        or coalesce(v_plan.precio_usd <= 0, false));

    v_plan_codigo := case
        when v_es_lifetime then 'premium'
        when v_es_prueba then 'pro'
        else coalesce(v_plan.codigo, 'freemium')
    end;
    v_plan_nombre := case
        when v_es_lifetime then 'Founder'
        when v_es_prueba then 'Pro (prueba)'
        else coalesce(v_plan.nombre, 'Freemium')
    end;

    v_estado := case
        when v_es_lifetime then 'activo'
        when v_es_prueba then 'trial'
        when v_es_gratis then 'activo'
        when v_susc.fecha_vencimiento is not null
             and v_susc.fecha_vencimiento < timezone('utc'::text, now()) then 'vencido'
        else coalesce(v_susc.estado, 'activo')
    end;
    v_vencida := (v_estado = 'vencido');

    v_dias := case
        when v_es_lifetime or v_es_gratis then 0
        when v_es_prueba then greatest(0, (v_susc.pro_trial_hasta::date - current_date))
        when v_susc.fecha_vencimiento is null then 0
        else greatest(0, (v_susc.fecha_vencimiento::date - current_date))
    end;

    if v_es_lifetime or v_es_prueba or v_es_gratis then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_vencida then
        v_bloqueada := true;
        v_motivo := 'vencida';
    elsif v_estado = 'activo'
          and coalesce(v_susc.saldo_disponible, 0) <= 0
          and v_plan_codigo not in ('pro', 'premium') then
        v_bloqueada := true;
        v_motivo := 'sin_saldo';
    else
        v_bloqueada := false;
        v_motivo := 'ok';
    end if;

    v_lim_prod := case
        when v_es_lifetime then 1000
        when v_es_prueba then 100
        else coalesce(v_plan.limite_productos, 30)
    end;
    v_lim_emp := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_empleados, 0)
    end;
    v_lim_rev := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_revendedores, 0)
    end;

    select count(*) filter (where m.rol = 'admin'),
           count(*) filter (where m.rol = 'empleado'),
           count(*) filter (where m.rol = 'revendedor')
      into v_admin, v_emp, v_rev
      from public.miembros_negocio m
     where m.negocio_id = p_negocio_id
       and m.activo;

    -- 3. Si el overlay/base devolvió NULL, armamos un panel estructuralmente
    --    completo y no nulo con los datos reales de la suscripción.
    if v_panel is null or jsonb_typeof(v_panel) <> 'object' then
        v_panel := jsonb_build_object(
            'plan', jsonb_build_object(
                'id', v_plan.id,
                'codigo', v_plan_codigo,
                'nombre', v_plan_nombre,
                'precio_usd', coalesce(v_plan.precio_usd, 0),
                'limite_empleados', v_lim_emp,
                'limite_revendedores', v_lim_rev,
                'limite_productos', v_lim_prod,
                'libera_landing', (
                    v_es_lifetime
                    or v_es_prueba
                    or coalesce(v_plan.libera_landing, false)
                ),
                'temas_landing', case
                    when v_es_lifetime then
                        '["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb
                    when v_es_prueba then
                        coalesce(v_plan.temas_landing, '["libreta"]'::jsonb)
                    else coalesce(v_plan.temas_landing, '[]'::jsonb)
                end,
                'disenos_landing', case
                    when v_es_lifetime then
                        '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb
                    when v_es_prueba then
                        coalesce(v_plan.disenos_landing, '["clasico"]'::jsonb)
                    else coalesce(v_plan.disenos_landing, '[]'::jsonb)
                end,
                'dias_duracion', coalesce(v_plan.dias_duracion, 0),
                'es_gratis', v_es_gratis,
                'es_lifetime', v_es_lifetime,
                'es_prueba_pro', v_es_prueba
            ),
            'suscripcion', jsonb_build_object(
                'estado', coalesce(v_susc.estado, v_estado),
                'fecha_inicio', v_susc.fecha_inicio,
                'fecha_vencimiento', case
                    when v_es_prueba then v_susc.pro_trial_hasta
                    else v_susc.fecha_vencimiento
                end,
                'fecha_visible_hasta', case
                    when v_es_prueba then v_susc.pro_trial_hasta
                    else v_susc.fecha_visible_hasta
                end,
                'saldo_disponible', coalesce(v_susc.saldo_disponible, 0),
                'es_lifetime', v_es_lifetime,
                'es_prueba_pro', v_es_prueba,
                'pro_trial_hasta', v_susc.pro_trial_hasta,
                'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false)
            ),
            'estado_efectivo', v_estado,
            'dias_restantes', coalesce(v_dias, 0),
            'vencida', v_vencida,
            'bloqueada', v_bloqueada,
            'motivo', v_motivo,
            'es_gratis', v_es_gratis,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba,
            'pro_trial_hasta', v_susc.pro_trial_hasta,
            'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false),
            'pro_trial_terminado_en', v_susc.pro_trial_terminado_en,
            'uso', jsonb_build_object(
                'administradores', v_admin,
                'empleados', v_emp,
                'revendedores', v_rev
            ),
            'limites', jsonb_build_object(
                'empleados', v_lim_emp,
                'revendedores', v_lim_rev,
                'productos', v_lim_prod
            ),
            'sin_suscripcion', false
        );
    end if;

    -- 4. Invariante Founder: aunque otro overlay haya pisado el plan, el
    --    estado visible y el plan Founder se restauran por completo.
    if v_es_lifetime then
        v_panel := jsonb_set(
            v_panel,
            '{plan}',
            coalesce(nullif(v_panel->'plan', 'null'::jsonb), '{}'::jsonb),
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{suscripcion}',
            coalesce(nullif(v_panel->'suscripcion', 'null'::jsonb), '{}'::jsonb),
            true
        );

        v_panel := jsonb_set(v_panel, '{plan,id}', to_jsonb(v_plan.id), true);
        v_panel := jsonb_set(v_panel, '{plan,codigo}', '"premium"', true);
        v_panel := jsonb_set(v_panel, '{plan,nombre}', '"Founder"', true);
        v_panel := jsonb_set(
            v_panel,
            '{plan,precio_usd}',
            to_jsonb(coalesce(v_plan.precio_usd, 0)),
            true
        );
        v_panel := jsonb_set(v_panel, '{plan,limite_empleados}', '2147483647', true);
        v_panel := jsonb_set(v_panel, '{plan,limite_revendedores}', '2147483647', true);
        v_panel := jsonb_set(v_panel, '{plan,limite_productos}', '1000', true);
        v_panel := jsonb_set(v_panel, '{plan,libera_landing}', 'true', true);
        v_panel := jsonb_set(
            v_panel,
            '{plan,temas_landing}',
            '["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb,
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{plan,disenos_landing}',
            '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb,
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{plan,dias_duracion}',
            to_jsonb(coalesce(v_plan.dias_duracion, 0)),
            true
        );
        v_panel := jsonb_set(v_panel, '{plan,es_gratis}', 'false', true);
        v_panel := jsonb_set(v_panel, '{plan,es_lifetime}', 'true', true);
        v_panel := jsonb_set(v_panel, '{plan,es_prueba_pro}', 'false', true);

        v_panel := jsonb_set(v_panel, '{suscripcion,estado}', '"activo"', true);
        v_panel := jsonb_set(v_panel, '{suscripcion,es_lifetime}', 'true', true);
        v_panel := jsonb_set(v_panel, '{suscripcion,es_prueba_pro}', 'false', true);

        v_panel := jsonb_set(v_panel, '{estado_efectivo}', '"activo"', true);
        v_panel := jsonb_set(v_panel, '{dias_restantes}', '0', true);
        v_panel := jsonb_set(v_panel, '{vencida}', 'false', true);
        v_panel := jsonb_set(v_panel, '{bloqueada}', 'false', true);
        v_panel := jsonb_set(v_panel, '{motivo}', '"ok"', true);
        v_panel := jsonb_set(v_panel, '{es_gratis}', 'false', true);
        v_panel := jsonb_set(v_panel, '{es_lifetime}', 'true', true);
        v_panel := jsonb_set(v_panel, '{es_prueba_pro}', 'false', true);

        v_panel := jsonb_set(
            v_panel,
            '{uso}',
            jsonb_build_object(
                'administradores', v_admin,
                'empleados', v_emp,
                'revendedores', v_rev
            ),
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{limites}',
            jsonb_build_object(
                'empleados', 2147483647,
                'revendedores', 2147483647,
                'productos', 1000
            ),
            true
        );
    end if;

    return v_panel;
end;
$fn$;

comment on function public.f4_panel_suscripcion_json(uuid) is
    'Fase 156 + 169: panel no nulo para negocios con suscripción; preserva el contrato Founder; prueba Pro 100 productos.';

revoke all on function public.f4_panel_suscripcion_json(uuid)
    from public, anon, authenticated;
grant execute on function public.f4_panel_suscripcion_json(uuid)
    to service_role;

-- ----------------------------------------------------------------------------
-- 5. Pausados / reactivación / limpieza de excedentes: prueba Pro 100
-- ----------------------------------------------------------------------------
-- 5a. limpiar_excedentes_productos (definición vigente: 20270142080000).
create or replace function public.limpiar_excedentes_productos(p_negocio_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite  integer := 30;
    v_activos integer := 0;
    v_cupo    integer := 0;
begin
    if p_negocio_id is null then
        return;
    end if;

    select case
               when coalesce(s.es_lifetime, false) then 2147483647
               when public.f4_credito_pro_activo(p_negocio_id) then 300
               when public.es_prueba_pro_activa(p_negocio_id) then 100
               else coalesce(p.limite_productos, 30)
           end
      into v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = p_negocio_id
     limit 1;

    v_limite := coalesce(v_limite, 30);

    select count(*) into v_activos
      from public.productos pr
     where pr.negocio_id = p_negocio_id
       and coalesce(pr.activo, true)
       and not coalesce(pr.pausado_por_plan, false);

    v_cupo := greatest(0, v_limite - v_activos);

    with ordenados as (
        select pr.id,
               row_number() over (
                   order by coalesce(pr.categoria, ''), pr.nombre, pr.id
               ) as rn
          from public.productos pr
         where pr.negocio_id = p_negocio_id
           and pr.pausado_por_plan
    )
    update public.productos pr
       set activo = true,
           pausado_por_plan = false,
           updated_at = timezone('utc'::text, now())
      from ordenados o
     where pr.id = o.id
       and o.rn <= v_cupo;
end;
$fn$;

comment on function public.limpiar_excedentes_productos(uuid) is
    'Fase 115 + 167 + 169: reactiva pausados hasta el tope; prueba Pro 100; crédito Pro 300.';

revoke all on function public.limpiar_excedentes_productos(uuid)
    from public, anon, authenticated;

-- 5b. mis_productos_pausados (definición vigente: 20270142080000).
CREATE OR REPLACE FUNCTION public.mis_productos_pausados(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_limite    integer := 30;
    v_activos   integer := 0;
    v_pausados  integer := 0;
    v_lista     jsonb := '[]'::jsonb;
    v_activa    jsonb := '[]'::jsonb;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    select case
               when coalesce(s.es_lifetime, false) then 2147483647
               when public.f4_credito_pro_activo(v_negocio) then 300
               when public.es_prueba_pro_activa(v_negocio) then 100
               else coalesce(p.limite_productos, 30)
           end
      into v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    select count(*) filter (
               where coalesce(pr.activo, true)
               and not coalesce(pr.pausado_por_plan, false)
           ),
           count(*) filter (where pr.pausado_por_plan)
      into v_activos, v_pausados
      from public.productos pr
     where pr.negocio_id = v_negocio;

    select coalesce(jsonb_agg(to_jsonb(pr) order by pr.created_at, pr.id), '[]'::jsonb)
      into v_lista
      from (
          select p.id,
                 p.nombre,
                 p.categoria,
                 p.precio_venta,
                 p.stock_actual,
                 p.imagen_url,
                 p.created_at
            from public.productos p
           where p.negocio_id = v_negocio
             and p.pausado_por_plan
           order by p.created_at, p.id
      ) pr;

    select coalesce(jsonb_agg(to_jsonb(pr) order by pr.nombre, pr.id), '[]'::jsonb)
      into v_activa
      from (
          select p.id,
                 p.nombre,
                 p.categoria
            from public.productos p
           where p.negocio_id = v_negocio
             and coalesce(p.activo, true)
             and not coalesce(p.pausado_por_plan, false)
           order by p.nombre, p.id
      ) pr;

    return jsonb_build_object(
        'ok', true,
        'limite', coalesce(v_limite, 30),
        'total_activos', v_activos,
        'total_pausados', v_pausados,
        'pausados', v_lista,
        'activos', v_activa
    );
end;
$function$;

-- 5c. reactivar_producto_pausado (definición vigente: 20270142080000).
CREATE OR REPLACE FUNCTION public.reactivar_producto_pausado(p_producto_id uuid, p_pausar uuid default null, p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_limite    integer := 30;
    v_activos   integer := 0;
    v_pausados  integer := 0;
    v_objetivo  public.productos%rowtype;
    v_sustituto public.productos%rowtype;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    select * into v_objetivo
      from public.productos p
     where p.id = p_producto_id
       and p.negocio_id = v_negocio
     for update;

    if not found or not coalesce(v_objetivo.pausado_por_plan, false) then
        return jsonb_build_object('ok', false, 'motivo', 'no_pausado');
    end if;

    select case
               when coalesce(s.es_lifetime, false) then 2147483647
               when public.f4_credito_pro_activo(v_negocio) then 300
               when public.es_prueba_pro_activa(v_negocio) then 100
               else coalesce(p.limite_productos, 30)
           end
      into v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    select count(*) into v_activos
      from public.productos p
     where p.negocio_id = v_negocio
       and coalesce(p.activo, true)
       and not coalesce(p.pausado_por_plan, false);

    if v_activos >= coalesce(v_limite, 30) then
        if p_pausar is null then
            return jsonb_build_object(
                'ok', false,
                'motivo', 'limite_alcanzado',
                'limite', coalesce(v_limite, 30),
                'activos', v_activos
            );
        end if;

        select * into v_sustituto
          from public.productos p
         where p.id = p_pausar
           and p.negocio_id = v_negocio
           and p.id <> p_producto_id
         for update;

        if not found
           or not coalesce(v_sustituto.activo, true)
           or coalesce(v_sustituto.pausado_por_plan, false) then
            return jsonb_build_object('ok', false, 'motivo', 'sustituto_invalido');
        end if;

        update public.productos
           set activo = false,
               pausado_por_plan = true,
               updated_at = timezone('utc'::text, now())
         where id = v_sustituto.id;
    end if;

    update public.productos
       set activo = true,
           pausado_por_plan = false,
           updated_at = timezone('utc'::text, now())
     where id = v_objetivo.id;

    select count(*) filter (
               where coalesce(p.activo, true)
               and not coalesce(p.pausado_por_plan, false)
           ),
           count(*) filter (where p.pausado_por_plan)
      into v_activos, v_pausados
      from public.productos p
     where p.negocio_id = v_negocio;

    return jsonb_build_object(
        'ok', true,
        'limite', coalesce(v_limite, 30),
        'total_activos', v_activos,
        'total_pausados', v_pausados
    );
end;
$function$;

comment on function public.mis_productos_pausados(uuid) is
    'P1.11-D3 + 167 + 169: productos pausados; prueba Pro 100; crédito Pro 300.';

comment on function public.reactivar_producto_pausado(uuid, uuid, uuid) is
    'P1.11-D3 + 167 + 169: reactivación; prueba Pro 100; crédito Pro 300.';

-- ----------------------------------------------------------------------------
-- 6. iniciar_prueba_pro_interno: compuerta de cupo 60
-- ----------------------------------------------------------------------------
-- Definición vigente: 20270142030000 (flag global). Se agrega, después del
-- gate del flag, la compuerta de cupo 60. El origen 'superadmin' (override
-- manual de SuperAdmin, admin_iniciar_prueba_pro) atraviesa ambos gates.
-- Con la compuerta cerrada no se toca la suscripción ni se inserta auditoría.
create or replace function public.iniciar_prueba_pro_interno(
    p_negocio_id uuid,
    p_origen text default 'manual'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc      public.suscripciones%rowtype;
    v_plan      text;
    v_hasta     timestamptz;
    v_habilitada boolean := false;
    v_cupos_pro integer := 0;
begin
    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    -- Fase 162: con el flag apagado solo pasa el origen interno SuperAdmin.
    -- El chequeo va antes de tocar la suscripción: el gate no tiene efectos.
    if btrim(coalesce(p_origen, '')) <> 'superadmin' then
        select coalesce(c.prueba_pro_habilitada, false)
          into v_habilitada
          from public.configuracion_plataforma c
         where c.id;
        if coalesce(v_habilitada, false) is not true then
            return jsonb_build_object('ok', false, 'motivo', 'prueba_deshabilitada');
        end if;
    end if;

    -- Fase 169 / F-05: compuerta de cupo 60 (Opción A). La Prueba Pro queda
    -- pausada hasta que existan >= 60 negocios con Pro pago activo
    -- (excluye Founder, prueba y crédito por referidos). Al llegar al #61 se
    -- libera. El origen 'superadmin' es el override manual auditado de
    -- SuperAdmin y atraviesa la compuerta, igual que el flag global.
    if btrim(coalesce(p_origen, '')) <> 'superadmin' then
        v_cupos_pro := public.f4_contar_pro_pagos_activos();
        if v_cupos_pro < 60 then
            return jsonb_build_object(
                'ok', false,
                'motivo', 'cupo_60_pendiente',
                'cupos_pro_pagos', v_cupos_pro,
                'cupos_pro_requeridos', 60
            );
        end if;
    end if;

    perform public.f4_asegurar_suscripcion(p_negocio_id);

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'sin_suscripcion');
    end if;

    if coalesce(v_susc.es_lifetime, false) then
        return jsonb_build_object('ok', false, 'motivo', 'es_founder');
    end if;

    if coalesce(v_susc.pro_trial_usado, false) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_usado');
    end if;

    select coalesce(pl.codigo, 'freemium') into v_plan
      from public.planes pl
     where pl.id = v_susc.plan_id;

    if coalesce(v_plan, 'freemium') <> 'freemium' then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    if exists (select 1 from public.pro_cupos c where c.negocio_id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    if to_regclass('public.suscripcion_pagos') is not null
       and exists (
           select 1
             from public.suscripcion_pagos p
            where p.negocio_id = p_negocio_id
              and p.tipo in ('alta', 'renovacion')
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    v_hasta := timezone('utc'::text, now()) + interval '15 days';

    update public.suscripciones s
       set pro_trial_iniciado_en = timezone('utc'::text, now()),
           pro_trial_hasta = v_hasta,
           pro_trial_usado = true,
           pro_trial_origen = coalesce(nullif(btrim(coalesce(p_origen, '')), ''), 'manual'),
           pro_trial_terminado_en = null,
           pro_trial_convertido_en = null
     where s.id = v_susc.id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select email from auth.users where id = auth.uid()),
        'pro_trial_iniciado',
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'origen', coalesce(p_origen, 'manual'),
            'desde', timezone('utc'::text, now()),
            'hasta', v_hasta
        )
    );

    return jsonb_build_object(
        'ok', true,
        'pro_trial_hasta', v_hasta,
        'dias', 15
    );
end;
$fn$;

comment on function public.iniciar_prueba_pro_interno(uuid, text) is
    'Fase 115 + 162 + 169: inicia la prueba Pro de 15 días; exige flag global y compuerta de cupo 60 (60 negocios Pro pago activos); origen superadmin es override manual.';

revoke all on function public.iniciar_prueba_pro_interno(uuid, text)
    from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
