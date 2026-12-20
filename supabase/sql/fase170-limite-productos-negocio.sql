-- ============================================================================
-- GADU CONTROL — FASE 170 · REFACTOR F-05 / TRAMO 1
-- f4_limite_productos_negocio(uuid): resolvedor único del tope de productos
-- ============================================================================
-- F-05 dejó el cálculo del tope de productos repetido en f98, en los tres
-- caminos de pausados y en el panel (base + guard). Esta migración crea un
-- único helper con la misma precedencia vigente y hace que esas funciones
-- deleguen en él. No cambia topes ni comportamiento:
--   * Freemium 30 · prueba Pro 100 · Pro pago 300 · Premium 1.000 ·
--     Founder sin tope · crédito Pro = límite vigente de planes.pro (300).
--
-- Para el panel se conserva el tope visible de Premium cuando hay crédito
-- vigente (el overlay de crédito no pisa Premium); el enforcement no cambia.
--
-- Requisitos: 20270142100000_prueba_pro_cupo60_100.sql aplicada.
-- Espejo: supabase/sql/fase170-limite-productos-negocio.sql
-- No ejecutar en remoto desde este entorno.
-- ============================================================================

begin;

do $guard$
begin
    if to_regclass('public.planes') is null
       or to_regclass('public.suscripciones') is null
       or to_regprocedure('public.f4_credito_pro_activo(uuid)') is null
       or to_regprocedure('public.es_prueba_pro_activa(uuid)') is null
       or to_regprocedure('public.f98_limite_productos_plan()') is null then
        raise exception
            'Faltan funciones de fases previas (115/147/166/169). Aplicá 20270142100000 primero.'
            using errcode = '42883';
    end if;
end;
$guard$;

-- ----------------------------------------------------------------------------
-- 1. Resolvedor único del límite de productos activos del negocio
-- ----------------------------------------------------------------------------
-- Espejo exacto de la regla que estaba repetida en f98, pausados y panel
-- (la precedencia es la misma del enforcement vigente):
--   * Founder/lifetime  -> 2147483647 (sin tope)
--   * crédito Pro       -> límite vigente de planes.pro (fallback 300)
--   * prueba Pro        -> 100
--   * resto             -> planes.limite_productos del plan (fallback 30)
-- Sin suscripción o sin fila de plan -> 30.
create or replace function public.f4_limite_productos_negocio(p_negocio_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce((
        select case
            when coalesce(s.es_lifetime, false) then 2147483647
            when public.f4_credito_pro_activo(p_negocio_id) then
                coalesce((
                    select pp.limite_productos
                      from public.planes pp
                     where pp.codigo = 'pro'
                     limit 1
                ), 300)
            when public.es_prueba_pro_activa(p_negocio_id) then 100
            else coalesce(p.limite_productos, 30)
        end
          from public.suscripciones s
          join public.planes p on p.id = s.plan_id
         where s.negocio_id = p_negocio_id
         limit 1
    ), 30);
$fn$;

comment on function public.f4_limite_productos_negocio(uuid) is
    'Fase 170 / F-05: resolvedor unico del tope de productos activos (Founder sin tope; credito Pro = planes.pro; prueba Pro 100; resto = limite del plan).';

revoke all on function public.f4_limite_productos_negocio(uuid)
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. f98_limite_productos_plan(): delega el tope en el resolvedor
-- ----------------------------------------------------------------------------
create or replace function public.f98_limite_productos_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite integer;
    v_total  integer;
    v_es_lifetime boolean;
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

    select coalesce(s.es_lifetime, false)
      into v_es_lifetime
      from public.suscripciones s
     where s.negocio_id = new.negocio_id
     limit 1;

    if coalesce(v_es_lifetime, false) then
        return new;
    end if;

    -- Fase 170 / F-05 refactor: el tope vive en un solo resolvedor.
    v_limite := public.f4_limite_productos_negocio(new.negocio_id);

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
    'Fase 148 + 166 + 169 + 170: Freemium 30, prueba Pro 100; credito Pro usa el limite vigente de planes.pro (300); Premium 1.000 y Founder sin tope; resuelve el negocio efectivo antes de validar. El tope lo calcula f4_limite_productos_negocio().';

-- ----------------------------------------------------------------------------
-- 3. Panel de suscripción: base y guard delegan el tope (prueba 100)
-- ----------------------------------------------------------------------------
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

    -- Fase 170 / F-05 refactor: el tope de prueba/plan lo resuelve el helper.
    -- Premium conserva su tope de plan aunque tenga crédito Pro vigente
    -- (comportamiento previo del panel; el overlay de crédito no pisa Premium).
    v_lim_prod := case
        when v_es_lifetime then 1000
        when coalesce(v_plan.codigo, '') = 'premium'
            then coalesce(v_plan.limite_productos, 30)
        else public.f4_limite_productos_negocio(p_negocio_id)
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
    'Fase 169 + 170: base del panel de suscripcion; prueba Pro 100; el tope de productos lo resuelve f4_limite_productos_negocio(); Pro/Premium no se bloquea por saldo prepago 0.';

revoke all on function public.f4_panel_suscripcion_json_base(uuid)
    from public, anon, authenticated;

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

    -- Fase 170 / F-05 refactor: mismo tope que el panel base (ver allí).
    v_lim_prod := case
        when v_es_lifetime then 1000
        when coalesce(v_plan.codigo, '') = 'premium'
            then coalesce(v_plan.limite_productos, 30)
        else public.f4_limite_productos_negocio(p_negocio_id)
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
    'Fase 156 + 169 + 170: panel no nulo para negocios con suscripcion; preserva el contrato Founder; prueba Pro 100; tope via f4_limite_productos_negocio().';

revoke all on function public.f4_panel_suscripcion_json(uuid)
    from public, anon, authenticated;
grant execute on function public.f4_panel_suscripcion_json(uuid)
    to service_role;

-- ----------------------------------------------------------------------------
-- 4. Pausados / limpieza de excedentes: delegan el tope en el resolvedor
-- ----------------------------------------------------------------------------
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

    v_limite := public.f4_limite_productos_negocio(p_negocio_id);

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
    'Fase 115 + 167 + 170: reactiva pausados hasta el tope del resolvedor unico f4_limite_productos_negocio().';

revoke all on function public.limpiar_excedentes_productos(uuid)
    from public, anon, authenticated;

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

    v_limite := public.f4_limite_productos_negocio(v_negocio);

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

    v_limite := public.f4_limite_productos_negocio(v_negocio);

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
    'Fase 167 + 170: productos pausados; limite via f4_limite_productos_negocio().';

comment on function public.reactivar_producto_pausado(uuid, uuid, uuid) is
    'Fase 167 + 170: reactivacion; limite via f4_limite_productos_negocio().';

notify pgrst, 'reload schema';

commit;
