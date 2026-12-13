-- ============================================================================
-- GADU CONTROL — FASE 115: PRUEBA PRO DE 15 DÍAS (OVERLAY)
-- ============================================================================
-- La prueba NO cambia plan_id, cupo_numero, precio_pactado_ars ni pro_cupos.
-- Es un derecho temporal sobre la suscripción Freemium:
--   * plan_id sigue siendo Freemium
--   * pro_trial_hasta marca el fin exacto (15 días)
--   * pro_trial_usado garantiza una sola prueba por negocio
-- Beneficios: catálogo hasta 50 productos y landing publicable. El equipo
-- sigue con los límites Freemium (1 empleada / 1 revendedora).
-- Al vencer, el plan efectivo vuelve a Freemium sin bloquear la libreta; los
-- productos por encima de 30 se pausan (activo=false + pausado_por_plan) y la
-- landing se despublica conservando los datos y la memoria de publicación.
--
-- REQUISITOS: 110, 111, 112, 113 (y 114 de tramos, si está aplicada).
-- NO toca gastos, caja, balance, syncEngine, /productos ni NuevoProductoModal.
-- ============================================================================

begin;

do $dep$
begin
    if to_regclass('public.suscripciones') is null
       or to_regclass('public.negocios') is null
       or to_regclass('public.planes') is null
       or to_regclass('public.pro_cupos') is null
       or to_regclass('public.suscripcion_pagos') is null then
        raise exception 'Faltan 110-113: la 115 necesita suscripciones, planes, pro_cupos y suscripcion_pagos'
            using errcode = '42P01';
    end if;
end
$dep$;

-- ----------------------------------------------------------------------------
-- 1. Columnas de prueba (sobre la suscripción Freemium)
-- ----------------------------------------------------------------------------
alter table public.suscripciones
    add column if not exists pro_trial_iniciado_en timestamptz,
    add column if not exists pro_trial_hasta timestamptz,
    add column if not exists pro_trial_usado boolean not null default false,
    add column if not exists pro_trial_origen text,
    add column if not exists pro_trial_terminado_en timestamptz,
    add column if not exists pro_trial_convertido_en timestamptz;

create index if not exists idx_suscripciones_pro_trial_hasta
    on public.suscripciones(pro_trial_hasta)
    where pro_trial_hasta is not null;

comment on column public.suscripciones.pro_trial_hasta is
    'Fase 115: fin exacto de la prueba Pro (overlay). null = sin prueba activa.';
comment on column public.suscripciones.pro_trial_usado is
    'Fase 115: la prueba Pro ya se usó; no se puede repetir por negocio.';

-- Regla de excedentes: se pausa (activo=false) y se marca; no se borra ni se
-- cambia stock, ventas ni historial.
alter table public.productos
    add column if not exists pausado_por_plan boolean not null default false;

comment on column public.productos.pausado_por_plan is
    'Fase 115: producto pausado por el límite del plan al vencer la prueba Pro. Se conserva y se puede reactivar.';

-- Memoria de publicación: permite republicar sola al volver a Pro/Premium.
alter table public.negocios
    add column if not exists landing_publicada_previa boolean not null default false;

comment on column public.negocios.landing_publicada_previa is
    'Fase 115: la landing estuvo publicada alguna vez. Al volver a Pro/Premium se republica automáticamente.';

-- Memoria para las landings que ya estaban online antes de esta migración.
update public.negocios
   set landing_publicada_previa = true
 where landing_publicada
   and not landing_publicada_previa;

-- Backfill de exclusión (Q7): los negocios que ya son Pro/Premium/Founder o
-- que ya tuvieron cupo/pagos no pueden iniciar la prueba después.
update public.suscripciones s
   set pro_trial_usado = true
  from public.planes p
 where p.id = s.plan_id
   and (
       coalesce(s.es_lifetime, false)
       or p.codigo in ('pro', 'premium')
       or s.cupo_numero is not null
       or exists (
           select 1
             from public.suscripcion_pagos pg
            where pg.negocio_id = s.negocio_id
              and pg.tipo in ('alta', 'renovacion')
       )
   )
   and not coalesce(s.pro_trial_usado, false);

-- ----------------------------------------------------------------------------
-- 2. Helpers de prueba
-- ----------------------------------------------------------------------------
create or replace function public.es_prueba_pro_activa(p_negocio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce((
        select s.pro_trial_hasta > timezone('utc'::text, now())
               and coalesce(s.pro_trial_usado, false)
               and not coalesce(s.es_lifetime, false)
               and exists (
                   select 1
                     from public.planes pl
                    where pl.id = s.plan_id
                      and pl.codigo = 'freemium'
               )
          from public.suscripciones s
         where s.negocio_id = p_negocio_id
         limit 1
    ), false);
$fn$;

comment on function public.es_prueba_pro_activa(uuid) is
    'Fase 114: true si el negocio tiene una prueba Pro vigente sobre Freemium.';

create or replace function public.plan_efectivo_negocio(p_negocio_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select case
        when coalesce(s.es_lifetime, false) then 'founder'
        when public.es_prueba_pro_activa(p_negocio_id) then 'pro'
        else coalesce(pl.codigo, 'freemium')
    end
      from public.suscripciones s
      join public.planes pl on pl.id = s.plan_id
     where s.negocio_id = p_negocio_id
     limit 1;
$fn$;

comment on function public.plan_efectivo_negocio(uuid) is
    'Fase 114: founder | pro (incluye prueba) | premium | freemium.';

-- Pausa los productos excedentes sin borrarlos ni tocar stock/ventas.
-- Se consideran solo los que están activos: los ya pausados o dados de baja
-- a mano no consumen lugar ni se resucitan.
create or replace function public.marcar_excedentes_productos(
    p_negocio_id uuid,
    p_limite integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite integer := greatest(0, coalesce(p_limite, 30));
begin
    if p_negocio_id is null then
        return;
    end if;

    with ordenados as (
        select pr.id,
               row_number() over (
                   order by coalesce(pr.categoria, ''), pr.nombre, pr.id
               ) as rn
          from public.productos pr
         where pr.negocio_id = p_negocio_id
           and coalesce(pr.activo, true)
    )
    update public.productos pr
       set activo = false,
           pausado_por_plan = true,
           updated_at = timezone('utc'::text, now())
      from ordenados o
     where pr.id = o.id
       and o.rn > v_limite;
end;
$fn$;

comment on function public.marcar_excedentes_productos(uuid, integer) is
    'Fase 115: pausa (activo=false + pausado_por_plan) los productos que exceden el límite, en el orden del catálogo. No borra datos.';

-- Reactiva los productos pausados por plan (al pasar a Pro/Premium), hasta el
-- tope del plan nuevo. Si había más pausados que lugares, el resto sigue
-- pausado y se puede gestionar desde la pantalla de productos pausados.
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
               when public.es_prueba_pro_activa(p_negocio_id) then 50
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
    'Fase 115: reactiva los productos pausados por el límite hasta el tope del plan nuevo.';

-- Cierra una prueba vencida (idempotente): despublica landing, recuerda que
-- estuvo publicada y pausa los excedentes. No cambia plan_id, cupo ni precio.
create or replace function public.pro_cerrar_prueba_pro(p_negocio_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite integer := 30;
begin
    if p_negocio_id is null then
        return;
    end if;

    if exists (
        select 1
          from public.suscripciones s
          join public.planes pl on pl.id = s.plan_id
         where s.negocio_id = p_negocio_id
           and pl.codigo = 'freemium'
           and coalesce(s.pro_trial_usado, false)
           and s.pro_trial_hasta is not null
           and s.pro_trial_hasta <= timezone('utc'::text, now())
           and s.pro_trial_terminado_en is null
    ) then
        update public.suscripciones s
           set pro_trial_terminado_en = timezone('utc'::text, now())
         where s.negocio_id = p_negocio_id
           and s.pro_trial_hasta is not null
           and s.pro_trial_hasta <= timezone('utc'::text, now())
           and s.pro_trial_terminado_en is null;

        update public.negocios n
           set landing_publicada_previa = (
                   coalesce(n.landing_publicada_previa, false)
                   or coalesce(n.landing_publicada, false)
               ),
               landing_publicada = false,
               plan_pro = false,
               actualizado_en = timezone('utc'::text, now())
         where n.id = p_negocio_id
           and (n.landing_publicada or n.plan_pro or n.landing_publicada_previa);

        select coalesce(pl.limite_productos, 30)
          into v_limite
          from public.suscripciones s
          join public.planes pl on pl.id = s.plan_id
         where s.negocio_id = p_negocio_id
           and pl.codigo = 'freemium'
         limit 1;

        perform public.marcar_excedentes_productos(
            p_negocio_id,
            coalesce(v_limite, 30)
        );

        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, detalle
        ) values (
            auth.uid(),
            (select email from auth.users where id = auth.uid()),
            'pro_trial_vencido',
            'suscripcion',
            p_negocio_id::text,
            jsonb_build_object(
                'landing_despublicada', true,
                'limite_productos', coalesce(v_limite, 30)
            )
        );
    end if;
end;
$fn$;

comment on function public.pro_cerrar_prueba_pro(uuid) is
    'Fase 115: cierra una prueba vencida; vuelve a Freemium, despublica y pausa excedentes.';

-- ----------------------------------------------------------------------------
-- 3. Inicio y fin de la prueba
-- ----------------------------------------------------------------------------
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
    v_susc public.suscripciones%rowtype;
    v_plan text;
    v_hasta timestamptz;
begin
    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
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

revoke all on function public.iniciar_prueba_pro_interno(uuid, text)
    from public, anon, authenticated;

create or replace function public.iniciar_prueba_pro()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid uuid := auth.uid();
    v_negocio uuid;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    return public.iniciar_prueba_pro_interno(v_negocio, 'manual');
end;
$fn$;

comment on function public.iniciar_prueba_pro() is
    'Fase 114: inicia la prueba Pro de 15 días (una vez por negocio).';

create or replace function public.terminar_prueba_pro()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid uuid := auth.uid();
    v_negocio uuid;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    if not public.es_prueba_pro_activa(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'sin_prueba');
    end if;

    update public.suscripciones s
       set pro_trial_hasta = timezone('utc'::text, now())
     where s.negocio_id = v_negocio
       and s.pro_trial_hasta > timezone('utc'::text, now());

    -- OJO: pro_cerrar_prueba_pro usa pro_trial_terminado_en como marca de
    -- idempotencia; hay que dejarlo en null hasta que él cierre la prueba.
    perform public.pro_cerrar_prueba_pro(v_negocio);

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        v_uid,
        (select email from auth.users where id = v_uid),
        'pro_trial_terminado',
        'suscripcion',
        v_negocio::text,
        jsonb_build_object('origen', 'manual')
    );

    return jsonb_build_object(
        'ok', true,
        'pro_trial_hasta', timezone('utc'::text, now())
    );
end;
$fn$;

comment on function public.terminar_prueba_pro() is
    'Fase 114: termina la prueba antes de tiempo y vuelve a Freemium.';

-- ----------------------------------------------------------------------------
-- 4. Panel y mi_suscripcion con plan efectivo
-- ----------------------------------------------------------------------------
create or replace function public.f4_panel_suscripcion_json(p_negocio_id uuid)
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
    -- el equipo sigue en 1/1 y el catálogo sube solo a 50.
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
        when v_es_prueba then 50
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
    elsif v_efectivo = 'activo' and v_susc.saldo_disponible <= 0 then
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

create or replace function public.mi_suscripcion()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid      uuid := auth.uid();
    v_negocio  uuid;
    v_nombre   text;
    v_panel    jsonb;
    v_visible  timestamptz;
    v_dias_visibles integer;
    v_en_gracia boolean;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select n.nombre_negocio into v_nombre
      from public.negocios n
     where n.id = v_negocio;

    v_panel := public.f4_panel_suscripcion_json(v_negocio);

    v_visible := coalesce(
        nullif(v_panel->'suscripcion'->>'fecha_visible_hasta', '')::timestamptz,
        nullif(v_panel->'suscripcion'->>'fecha_vencimiento', '')::timestamptz
    );
    v_dias_visibles := case
        when v_visible is null then 0
        else greatest(0, (v_visible::date - current_date))
    end;
    v_en_gracia := v_visible is not null
        and v_visible < timezone('utc'::text, now())
        and coalesce((v_panel->>'vencida')::boolean, false) is false;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'nombre_negocio', v_nombre,
        'plan', v_panel->'plan',
        'suscripcion', jsonb_set(
            v_panel->'suscripcion',
            '{fecha_visible_hasta}',
            coalesce(to_jsonb(v_visible), 'null'::jsonb)
        ),
        'estado_efectivo', v_panel->'estado_efectivo',
        'dias_restantes', v_panel->'dias_restantes',
        'fecha_visible_hasta', v_visible,
        'dias_visibles_restantes', v_dias_visibles,
        'en_gracia', v_en_gracia,
        'vencida', v_panel->'vencida',
        'bloqueada', v_panel->'bloqueada',
        'motivo', v_panel->'motivo',
        'es_gratis', v_panel->'es_gratis',
        'es_lifetime', v_panel->'es_lifetime',
        'es_prueba_pro', v_panel->'es_prueba_pro',
        'pro_trial_hasta', v_panel->'pro_trial_hasta',
        'pro_trial_usado', v_panel->'pro_trial_usado',
        'pro_trial_terminado_en', v_panel->'pro_trial_terminado_en',
        'uso', v_panel->'uso',
        'limites', v_panel->'limites',
        'sin_suscripcion', v_panel->'sin_suscripcion'
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 5. Límites: productos y equipo usan el plan efectivo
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
    v_es_prueba boolean;
begin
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

    select coalesce(s.es_lifetime, false), p.limite_productos
      into v_es_lifetime, v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = new.negocio_id
     limit 1;

    if coalesce(v_es_lifetime, false) then
        return new;
    end if;

    v_limite := case
        when v_es_prueba then 50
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

drop trigger if exists trg_f98_limite_productos on public.productos;
create trigger trg_f98_limite_productos
    before insert or update of activo on public.productos
    for each row
    execute function public.f98_limite_productos_plan();

create or replace function public.f6_cupo(
    p_negocio_id uuid,
    p_rol text,
    p_excluir_usuario uuid default null,
    p_excluir_email text default null,
    p_contar_pendientes boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc   public.suscripciones%rowtype;
    v_limite integer;
    v_usados integer;
    v_pend   integer := 0;
begin
    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);

    -- Founder/Lifetime: sin tope de equipo. La prueba Pro NO amplía el equipo:
    -- mantiene los límites Freemium (1 empleada / 1 revendedora).
    if coalesce(v_susc.es_lifetime, false) then
        return 2147483647;
    end if;

    select case when p_rol = 'empleado'
                then coalesce(p.limite_empleados, 0)
                else coalesce(p.limite_revendedores, 0)
           end
      into v_limite
      from public.planes p
     where p.id = v_susc.plan_id;

    select count(*)
      into v_usados
      from public.miembros_negocio m
     where m.negocio_id = p_negocio_id
       and m.activo
       and m.rol = p_rol::public.rol_negocio
       and (p_excluir_usuario is null or m.usuario_id <> p_excluir_usuario);

    if p_contar_pendientes then
        select count(*)
          into v_pend
          from public.invitaciones_pendientes i
         where i.negocio_id = p_negocio_id
           and not i.usado
           and i.rol = p_rol::public.rol_negocio
           and (p_excluir_email is null
                or lower(i.email) <> lower(p_excluir_email));
    end if;

    return v_limite - v_usados - v_pend;
end;
$fn$;

revoke all on function public.f6_cupo(uuid, text, uuid, text, boolean)
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. Paywall: la prueba Pro habilita landing y consistencia de plan
-- ----------------------------------------------------------------------------
create or replace function public.proteger_plan_negocio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_permitido_pro boolean := false;
    v_codigo        text := 'freemium';
    v_vigente       boolean := false;
    v_es_prueba     boolean := false;
begin
    if new.plan_pro is not distinct from old.plan_pro
       and new.plan_codigo is not distinct from old.plan_codigo
       and new.landing_publicada is not distinct from old.landing_publicada then
        return new;
    end if;

    if auth.uid() is null or public.es_superadmin() then
        return new;
    end if;

    v_es_prueba := public.es_prueba_pro_activa(new.id);

    select coalesce(s.es_lifetime, false) or coalesce(p.libera_landing, false) or v_es_prueba,
           case when v_es_prueba then 'pro' else coalesce(p.codigo, 'freemium') end,
           (s.fecha_vencimiento is null
            or s.fecha_vencimiento >= timezone('utc'::text, now())
            or v_es_prueba)
      into v_permitido_pro, v_codigo, v_vigente
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = new.id
     limit 1;

    if new.plan_pro and not coalesce(v_permitido_pro, false) then
        raise exception 'plan_pro_sin_suscripcion'
            using errcode = '42501',
                  hint = 'El plan se activa solo desde Superadmin o con un pago confirmado.';
    end if;

    if coalesce(new.plan_codigo, 'freemium') in ('pro', 'premium')
       and new.plan_codigo is distinct from v_codigo then
        raise exception 'plan_codigo_sin_suscripcion'
            using errcode = '42501',
                  hint = 'El plan del negocio debe coincidir con la suscripción.';
    end if;

    if new.landing_publicada
       and not (coalesce(v_permitido_pro, false) and coalesce(v_vigente, false)) then
        raise exception 'landing_sin_plan_vigente'
            using errcode = '42501',
                  hint = 'Solo un plan con landing vigente puede publicar la página.';
    end if;

    return new;
end;
$fn$;

revoke all on function public.proteger_plan_negocio() from public;

-- ----------------------------------------------------------------------------
-- 7. Landing: plan efectivo, publicación y despublicación al vencer
-- ----------------------------------------------------------------------------
create or replace function public.guardar_mi_landing(p_config jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid uuid := auth.uid();
    v_negocio uuid;
    v_plan public.planes%rowtype;
    v_plan_pro public.planes%rowtype;
    v_publicar boolean;
    v_tema text;
    v_tema_variante integer;
    v_diseno text;
    v_url_turnos text;
    v_destacados jsonb;
    v_comentarios jsonb;
    v_galeria jsonb;
    v_tipos jsonb;
    v_faqs jsonb;
    v_publicada boolean;
    v_es_lifetime boolean;
    v_es_prueba boolean;
    v_libera boolean;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    if p_config is null or jsonb_typeof(p_config) <> 'object' then
        return jsonb_build_object('ok', false, 'motivo', 'config_invalida');
    end if;

    perform public.f4_asegurar_suscripcion(v_negocio);

    v_es_prueba := public.es_prueba_pro_activa(v_negocio);

    select coalesce(s.es_lifetime, false)
      into v_es_lifetime
      from public.suscripciones s
     where s.negocio_id = v_negocio
     limit 1;

    select p.* into v_plan
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    -- Durante la prueba se usan los temas/diseños de Pro sin cambiar el plan.
    if v_es_prueba then
        select p.* into v_plan_pro
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
        if v_plan_pro.id is not null then
            v_plan := v_plan_pro;
        end if;
    end if;

    v_libera := v_es_lifetime
                or v_es_prueba
                or coalesce(v_plan.libera_landing, false);

    v_publicar := coalesce((p_config->>'publicar')::boolean, false);
    if v_publicar and not v_libera then
        return jsonb_build_object('ok', false, 'motivo', 'plan_requerido');
    end if;

    v_tema := coalesce(nullif(btrim(p_config->>'tema'), ''), 'libreta');
    v_tema_variante := greatest(
        0,
        least(
            2,
            coalesce(nullif(btrim(p_config->>'tema_variante'), '')::integer, 0)
        )
    );
    v_diseno := coalesce(nullif(btrim(p_config->>'diseno'), ''), 'clasico');

    -- Fase 109: link de reservas de GADU Turnos (sólo https).
    v_url_turnos := nullif(
        left(btrim(coalesce(p_config->>'url_turnos', '')), 500),
        ''
    );
    if v_url_turnos is not null
       and v_url_turnos !~* '^https://[^[:space:]<>"]+$' then
        return jsonb_build_object('ok', false, 'motivo', 'url_invalida');
    end if;

    if not v_es_lifetime
       and v_publicar
       and jsonb_typeof(v_plan.temas_landing) = 'array'
       and not (v_plan.temas_landing ? v_tema) then
        return jsonb_build_object('ok', false, 'motivo', 'tema_no_permitido');
    end if;

    if not v_es_lifetime
       and v_publicar
       and jsonb_typeof(v_plan.disenos_landing) = 'array'
       and not (v_plan.disenos_landing ? v_diseno) then
        return jsonb_build_object('ok', false, 'motivo', 'diseno_no_permitido');
    end if;

    v_destacados := coalesce(p_config->'destacados', '[]'::jsonb);
    if jsonb_typeof(v_destacados) <> 'array' then
        v_destacados := '[]'::jsonb;
    end if;
    v_destacados := (
        select coalesce(jsonb_agg(id), '[]'::jsonb)
          from (
              select distinct value #>> '{}' as id
                from jsonb_array_elements(v_destacados)
               where value #>> '{}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               limit 6
          ) seleccion
    );

    v_comentarios := case
        when jsonb_typeof(p_config->'comentarios') = 'array' then (
            select coalesce(jsonb_agg(value), '[]'::jsonb)
              from (
                  select value
                    from jsonb_array_elements(p_config->'comentarios')
                   limit 3
              ) comentarios
        )
        else '[]'::jsonb
    end;

    v_galeria := case
        when jsonb_typeof(p_config->'galeria') = 'array' then (
            select coalesce(jsonb_agg(value), '[]'::jsonb)
              from (
                  select value
                    from jsonb_array_elements(p_config->'galeria')
                   limit 6
              ) galeria
        )
        else '[]'::jsonb
    end;

    v_tipos := case
        when jsonb_typeof(p_config->'tipos_consulta') = 'array' then (
            select coalesce(jsonb_agg(value), '[]'::jsonb)
              from (
                  select value
                    from jsonb_array_elements(p_config->'tipos_consulta')
                   limit 8
              ) tipos
        )
        else '[]'::jsonb
    end;

    v_faqs := case
        when jsonb_typeof(p_config->'preguntas_frecuentes') = 'array' then (
            select coalesce(
                       jsonb_agg(
                           jsonb_build_object(
                               'pregunta', left(btrim(coalesce(value->>'pregunta', '')), 160),
                               'respuesta', left(btrim(coalesce(value->>'respuesta', '')), 600)
                           )
                       ),
                       '[]'::jsonb
                   )
              from (
                  select value
                    from jsonb_array_elements(p_config->'preguntas_frecuentes')
                   where btrim(coalesce(value->>'pregunta', '')) <> ''
                     and btrim(coalesce(value->>'respuesta', '')) <> ''
                   limit 6
              ) preguntas
        )
        else '[]'::jsonb
    end;

    update public.negocios n
       set landing_tema = v_tema,
           landing_tema_variante = v_tema_variante,
           landing_modo = case
                              when p_config->>'modo' in ('dia', 'noche') then p_config->>'modo'
                              else n.landing_modo
                          end,
           landing_diseno = v_diseno,
           landing_url_turnos = v_url_turnos,
           landing_portada_url = nullif(left(btrim(coalesce(p_config->>'portada_url', '')), 1200000), ''),
           landing_portada_movil_url = nullif(left(btrim(coalesce(p_config->>'portada_movil_url', '')), 1200000), ''),
           landing_descripcion = nullif(left(btrim(coalesce(p_config->>'descripcion', '')), 600), ''),
           landing_horarios = nullif(left(btrim(coalesce(p_config->>'horarios', '')), 300), ''),
           landing_direccion = nullif(left(btrim(coalesce(p_config->>'direccion', '')), 300), ''),
           landing_mapa_url = nullif(left(btrim(coalesce(p_config->>'mapa_url', '')), 1000), ''),
           landing_formas_pago = nullif(left(btrim(coalesce(p_config->>'formas_pago', '')), 200), ''),
           landing_envios = nullif(left(btrim(coalesce(p_config->>'envios', '')), 200), ''),
           landing_whatsapp = nullif(left(btrim(coalesce(p_config->>'whatsapp', '')), 40), ''),
           landing_instagram = nullif(left(btrim(coalesce(p_config->>'instagram', '')), 200), ''),
           landing_facebook = nullif(left(btrim(coalesce(p_config->>'facebook', '')), 200), ''),
           landing_tiktok = nullif(left(btrim(coalesce(p_config->>'tiktok', '')), 200), ''),
           landing_video_url = nullif(left(btrim(coalesce(p_config->>'video_url', '')), 1000), ''),
           landing_destacados = v_destacados,
           landing_mostrar_resenas = coalesce((p_config->>'mostrar_resenas')::boolean, false),
           landing_google_resenas_url = nullif(left(btrim(coalesce(p_config->>'google_resenas_url', '')), 1000), ''),
           landing_comentarios = v_comentarios,
           landing_mostrar_galeria = coalesce((p_config->>'mostrar_galeria')::boolean, false),
           landing_galeria = v_galeria,
           landing_mostrar_consulta = coalesce((p_config->>'mostrar_consulta')::boolean, false),
           landing_tipos_consulta = v_tipos,
           landing_preguntas_frecuentes = v_faqs,
           landing_publicada_previa = case
                                          when v_publicar and v_libera
                                              then true
                                          else coalesce(n.landing_publicada_previa, false)
                                      end,
           landing_publicada = case
                                   when v_publicar and v_libera then true
                                   when not v_libera then false
                                   else n.landing_publicada
                               end,
           actualizado_en = timezone('utc'::text, now())
     where n.id = v_negocio
     returning n.landing_publicada into v_publicada;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'plan_pro', v_libera,
        'es_lifetime', v_es_lifetime,
        'es_prueba_pro', v_es_prueba,
        'landing_publicada', coalesce(v_publicada, false)
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

create or replace function public.mi_landing_propia()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid uuid := auth.uid();
    v_negocio uuid;
    v_fila public.negocios%rowtype;
    v_plan public.planes%rowtype;
    v_plan_pro public.planes%rowtype;
    v_es_lifetime boolean;
    v_es_prueba boolean;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select * into v_fila from public.negocios n where n.id = v_negocio;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    perform public.f4_asegurar_suscripcion(v_negocio);

    v_es_prueba := public.es_prueba_pro_activa(v_negocio);

    select coalesce(s.es_lifetime, false)
      into v_es_lifetime
      from public.suscripciones s
     where s.negocio_id = v_negocio
     limit 1;

    select p.* into v_plan
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    if v_es_prueba then
        select p.* into v_plan_pro
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    end if;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_fila.id,
        'nombre_negocio', v_fila.nombre_negocio,
        'slug', v_fila.slug,
        'telefono', v_fila.telefono,
        'logo_url', v_fila.logo_url,
        'plan_codigo', case
                           when v_es_lifetime then 'premium'
                           when v_es_prueba then 'pro'
                           else coalesce(v_plan.codigo, v_fila.plan_codigo, 'freemium')
                       end,
        'plan_nombre', case
                           when v_es_lifetime then 'Founder'
                           when v_es_prueba then 'Pro (prueba)'
                           else coalesce(v_plan.nombre, 'Freemium')
                       end,
        'plan_pro', (v_es_lifetime or v_es_prueba or coalesce(v_plan.libera_landing, false)),
        'libera_landing', (v_es_lifetime or v_es_prueba or coalesce(v_plan.libera_landing, false)),
        'es_prueba_pro', v_es_prueba,
        'temas_landing', case
                             when v_es_lifetime then
                                 '["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb
                             when v_es_prueba then
                                 coalesce(v_plan_pro.temas_landing, v_plan.temas_landing, '["libreta"]'::jsonb)
                             else coalesce(v_plan.temas_landing, '["libreta"]'::jsonb)
                         end,
        'disenos_landing', case
                               when v_es_lifetime then
                                   '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb
                               when v_es_prueba then
                                   coalesce(v_plan_pro.disenos_landing, v_plan.disenos_landing, '["clasico"]'::jsonb)
                               else coalesce(v_plan.disenos_landing, '["clasico"]'::jsonb)
                           end,
        'es_lifetime', v_es_lifetime,
        'landing_publicada', (v_es_lifetime or coalesce(v_fila.landing_publicada, false)),
        'landing', jsonb_build_object(
            'tema', coalesce(v_fila.landing_tema, 'libreta'),
            'tema_variante', coalesce(v_fila.landing_tema_variante, 0),
            'modo', coalesce(v_fila.landing_modo, v_fila.modo_catalogo, 'dia'),
            'diseno', coalesce(v_fila.landing_diseno, 'clasico'),
            'portada_url', v_fila.landing_portada_url,
            'portada_movil_url', v_fila.landing_portada_movil_url,
            'descripcion', v_fila.landing_descripcion,
            'horarios', v_fila.landing_horarios,
            'url_turnos', v_fila.landing_url_turnos,
            'direccion', v_fila.landing_direccion,
            'mapa_url', v_fila.landing_mapa_url,
            'formas_pago', v_fila.landing_formas_pago,
            'envios', v_fila.landing_envios,
            'whatsapp', v_fila.landing_whatsapp,
            'instagram', v_fila.landing_instagram,
            'facebook', v_fila.landing_facebook,
            'tiktok', v_fila.landing_tiktok,
            'video_url', v_fila.landing_video_url,
            'destacados', (
                select coalesce(jsonb_agg(value), '[]'::jsonb)
                  from (
                      select value
                        from jsonb_array_elements(
                            coalesce(v_fila.landing_destacados, '[]'::jsonb)
                        )
                       limit 6
                  ) destacados
            ),
            'mostrar_resenas', coalesce(v_fila.landing_mostrar_resenas, false),
            'google_resenas_url', v_fila.landing_google_resenas_url,
            'comentarios', coalesce(v_fila.landing_comentarios, '[]'::jsonb),
            'mostrar_galeria', coalesce(v_fila.landing_mostrar_galeria, false),
            'galeria', coalesce(v_fila.landing_galeria, '[]'::jsonb),
            'mostrar_consulta', coalesce(v_fila.landing_mostrar_consulta, false),
            'tipos_consulta', coalesce(v_fila.landing_tipos_consulta, '[]'::jsonb),
            'preguntas_frecuentes', coalesce(v_fila.landing_preguntas_frecuentes, '[]'::jsonb)
        )
    );
end;
$fn$;

create or replace function public.landing_publica(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_fila public.negocios%rowtype;
    v_libera boolean;
    v_es_lifetime boolean;
    v_es_prueba boolean;
    v_productos jsonb;
begin
    if p_slug is null or length(btrim(p_slug)) = 0 then
        return jsonb_build_object('ok', false, 'motivo', 'slug_invalido');
    end if;

    select * into v_fila
      from public.negocios n
     where n.slug = lower(btrim(p_slug))
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    v_es_prueba := public.es_prueba_pro_activa(v_fila.id);

    select coalesce(s.es_lifetime, false), coalesce(p.libera_landing, false)
      into v_es_lifetime, v_libera
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_fila.id
     limit 1;

    if not coalesce(v_es_lifetime, false)
       and not (
           coalesce(v_fila.landing_publicada, false)
           and (coalesce(v_libera, false) or v_es_prueba)
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_publicada');
    end if;

    select coalesce(jsonb_agg(to_jsonb(prod) order by prod.orden), '[]'::jsonb)
      into v_productos
      from (
          select p.id,
                 p.nombre,
                 p.slug,
                 p.categoria,
                 p.descripcion,
                 p.precio_venta,
                 p.precio_oferta,
                 p.precio_cuotas,
                 p.cantidad_cuotas,
                 p.imagen_url,
                 (pos.ord) as orden
            from jsonb_array_elements_text(coalesce(v_fila.landing_destacados, '[]'::jsonb)) with ordinality as pos(id, ord)
            join public.productos p on p.id = pos.id::uuid
           where p.negocio_id = v_fila.id
             and p.stock_actual > 0
             and coalesce(p.activo, true)
             and coalesce(p.oculto, false) = false
             and coalesce(p.pausado_por_plan, false) = false
           order by pos.ord
           limit 6
      ) prod;

    return jsonb_build_object(
        'ok', true,
        'landing', jsonb_build_object(
            'negocio_id', v_fila.id,
            'nombre_negocio', v_fila.nombre_negocio,
            'slug', v_fila.slug,
            'telefono', v_fila.telefono,
            'logo_url', v_fila.logo_url,
            'instagram_url', v_fila.instagram_url,
            'tema', coalesce(v_fila.landing_tema, 'libreta'),
            'tema_variante', coalesce(v_fila.landing_tema_variante, 0),
            'diseno', coalesce(v_fila.landing_diseno, 'clasico'),
            'descripcion', v_fila.landing_descripcion,
            'horarios', v_fila.landing_horarios,
            'url_turnos', v_fila.landing_url_turnos,
            'direccion', v_fila.landing_direccion,
            'mapa_url', v_fila.landing_mapa_url,
            'formas_pago', v_fila.landing_formas_pago,
            'envios', v_fila.landing_envios,
            'whatsapp', v_fila.landing_whatsapp,
            'instagram', v_fila.landing_instagram,
            'facebook', v_fila.landing_facebook,
            'tiktok', v_fila.landing_tiktok,
            'video_url', v_fila.landing_video_url,
            'portada_url', v_fila.landing_portada_url,
            'portada_movil_url', v_fila.landing_portada_movil_url,
            'catalogo_url', '/catalogo/' || v_fila.slug,
            'modo', coalesce(v_fila.landing_modo, v_fila.modo_catalogo, 'dia'),
            'mostrar_resenas', coalesce(v_fila.landing_mostrar_resenas, false),
            'google_resenas_url', v_fila.landing_google_resenas_url,
            'comentarios', coalesce(v_fila.landing_comentarios, '[]'::jsonb),
            'mostrar_galeria', coalesce(v_fila.landing_mostrar_galeria, false),
            'galeria', coalesce(v_fila.landing_galeria, '[]'::jsonb),
            'mostrar_consulta', coalesce(v_fila.landing_mostrar_consulta, false),
            'tipos_consulta', coalesce(v_fila.landing_tipos_consulta, '[]'::jsonb),
            'preguntas_frecuentes', coalesce(v_fila.landing_preguntas_frecuentes, '[]'::jsonb),
            'productos', v_productos
        )
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 8. Resumen SuperAdmin con marca de prueba
-- ----------------------------------------------------------------------------
create or replace function public.admin_suscripciones_resumen()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocios jsonb;
    v_bloques  jsonb;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'negocio_id', n.id,
                       'nombre_negocio', n.nombre_negocio,
                       'slug', n.slug,
                       'dueno_email', u.email,
                       'plan_codigo', coalesce(pl.codigo, n.plan_codigo),
                       'es_lifetime', coalesce(s.es_lifetime, false),
                       'cupo_numero', c.numero,
                       'tramo', c.tramo,
                       'precio_pactado_ars', s.precio_pactado_ars,
                       'fecha_visible_hasta', s.fecha_visible_hasta,
                       'fecha_vencimiento', s.fecha_vencimiento,
                       'dias_restantes', case
                           when s.fecha_visible_hasta is null then null
                           else (s.fecha_visible_hasta::date - current_date)
                       end,
                       'en_gracia', (
                           s.fecha_visible_hasta is not null
                           and s.fecha_visible_hasta < timezone('utc'::text, now())
                           and s.fecha_vencimiento >= timezone('utc'::text, now())
                       ),
                       'estado_efectivo', pan.panel->>'estado_efectivo',
                       'bloqueada', coalesce((pan.panel->>'bloqueada')::boolean, false),
                       'motivo', pan.panel->>'motivo',
                       'garantia_hasta', s.garantia_hasta,
                       'garantia_estado', s.garantia_estado,
                       'estado_cobro', coalesce(
                           public.pro_estado_cobro(n.id),
                           'sin_suscripcion'
                       ),
                       'es_prueba_pro', public.es_prueba_pro_activa(n.id),
                       'pro_trial_hasta', s.pro_trial_hasta,
                       'pro_trial_usado', coalesce(s.pro_trial_usado, false),
                       'ultimo_pago', ult.pago
                   )
                   order by n.creado_en, n.id
               ),
               '[]'::jsonb
           )
      into v_negocios
      from public.negocios n
      left join auth.users u on u.id = n.dueno_id
      left join public.suscripciones s on s.negocio_id = n.id
      left join public.planes pl on pl.id = s.plan_id
      left join public.pro_cupos c on c.negocio_id = n.id
      cross join lateral (
          select public.f4_panel_suscripcion_json(n.id) as panel
      ) pan
      left join lateral (
          select jsonb_build_object(
                     'fecha', p.creado_en,
                     'monto_ars', p.monto_ars,
                     'periodo_dias', p.periodo_dias,
                     'alias_usado', p.alias_usado,
                     'metodo', p.metodo,
                     'comprobante_url', p.comprobante_url
                 ) as pago
            from public.suscripcion_pagos p
           where p.negocio_id = n.id
           order by p.creado_en desc
           limit 1
      ) ult on true;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'tramo', t.tramo,
                       'desde_cupo', t.desde_cupo,
                       'hasta_cupo', t.hasta_cupo,
                       'precio_ars', t.precio_ars,
                       'etiqueta', t.etiqueta,
                       'cupos_asignados', coalesce(agg.cupos, 0),
                       'cupos_activos', coalesce(agg.activos, 0),
                       'mrr_ars', coalesce(agg.mrr, 0)
                   )
                   order by t.tramo
               ),
               '[]'::jsonb
           )
      into v_bloques
      from public.pro_tramos t
      left join (
          select c.tramo,
                 count(*) filter (where c.numero is not null) as cupos,
                 count(*) filter (where c.estado = 'activo') as activos,
                 coalesce(sum(c.precio_ars) filter (where c.estado = 'activo'), 0) as mrr
            from public.pro_cupos c
           group by c.tramo
      ) agg on agg.tramo = t.tramo;

    return jsonb_build_object(
        'ok', true,
        'bloques', v_bloques,
        'negocios', v_negocios
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 9. Conversión: al pagar se cierra la prueba y se asigna cupo/precio/garantía
-- ----------------------------------------------------------------------------
do $mig$
begin
    if to_regprocedure('public.contratar_plan_pro_base(uuid,integer,numeric,text,text,text)') is null then
        alter function public.contratar_plan_pro(uuid, integer, numeric, text, text, text)
            rename to contratar_plan_pro_base;
    end if;
end
$mig$;

create or replace function public.contratar_plan_pro(
    p_negocio_id uuid,
    p_dias integer default 30,
    p_monto numeric default null,
    p_alias text default null,
    p_comprobante_url text default null,
    p_referencia text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_res jsonb;
begin
    v_res := public.contratar_plan_pro_base(
        p_negocio_id, p_dias, p_monto, p_alias, p_comprobante_url, p_referencia
    );

    if coalesce((v_res->>'ok')::boolean, false) then
        update public.suscripciones s
           set pro_trial_hasta = null,
               pro_trial_terminado_en = coalesce(
                   s.pro_trial_terminado_en,
                   timezone('utc'::text, now())
               ),
               pro_trial_convertido_en = coalesce(
                   s.pro_trial_convertido_en,
                   timezone('utc'::text, now())
               )
         where s.negocio_id = p_negocio_id
           and (s.pro_trial_hasta is not null or s.pro_trial_usado);

        perform public.limpiar_excedentes_productos(p_negocio_id);

        -- Republicación automática: si la landing estuvo publicada alguna vez,
        -- vuelve a estar online al confirmarse el pago Pro.
        update public.negocios n
           set landing_publicada = true,
               actualizado_en = timezone('utc'::text, now())
         where n.id = p_negocio_id
           and coalesce(n.landing_publicada_previa, false);
    end if;

    return v_res;
end;
$fn$;

revoke all on function public.contratar_plan_pro_base(uuid, integer, numeric, text, text, text)
    from public, anon, authenticated;
revoke all on function public.contratar_plan_pro(uuid, integer, numeric, text, text, text)
    from public, anon;
grant execute on function public.contratar_plan_pro(uuid, integer, numeric, text, text, text)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 10. Cambio manual de plan: cierra la prueba y ajusta el marcado de productos
-- ----------------------------------------------------------------------------
do $mig$
begin
    if to_regprocedure('public.admin_marcar_plan_base(uuid,text)') is null then
        alter function public.admin_marcar_plan(uuid, text)
            rename to admin_marcar_plan_base;
    end if;
end
$mig$;

create or replace function public.admin_marcar_plan(
    p_negocio_id uuid,
    p_plan_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_res jsonb;
    v_codigo text := lower(btrim(coalesce(p_plan_codigo, '')));
    v_landing_antes boolean := false;
begin
    select coalesce(n.landing_publicada, false)
      into v_landing_antes
      from public.negocios n
     where n.id = p_negocio_id;

    v_res := public.admin_marcar_plan_base(p_negocio_id, p_plan_codigo);

    if coalesce((v_res->>'ok')::boolean, false) then
        update public.suscripciones s
           set pro_trial_hasta = null,
               pro_trial_terminado_en = coalesce(
                   s.pro_trial_terminado_en,
                   timezone('utc'::text, now())
               )
         where s.negocio_id = p_negocio_id
           and s.pro_trial_hasta is not null;

        -- Si la landing estaba online antes del cambio, queda recordada para
        -- poder republicarla automáticamente cuando vuelva a un plan pago.
        if v_landing_antes then
            update public.negocios n
               set landing_publicada_previa = true
             where n.id = p_negocio_id;
        end if;

        if v_codigo in ('pro', 'premium', 'founder') then
            perform public.limpiar_excedentes_productos(p_negocio_id);

            update public.negocios n
               set landing_publicada = true,
                   actualizado_en = timezone('utc'::text, now())
             where n.id = p_negocio_id
               and coalesce(n.landing_publicada_previa, false);
        elsif v_codigo = 'freemium' then
            perform public.marcar_excedentes_productos(p_negocio_id, 30);
        end if;
    end if;

    return v_res;
end;
$fn$;

revoke all on function public.admin_marcar_plan_base(uuid, text)
    from public, anon, authenticated;
revoke all on function public.admin_marcar_plan(uuid, text)
    from public, anon;
grant execute on function public.admin_marcar_plan(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 11. Productos pausados: consulta y reactivación/intercambio
-- ----------------------------------------------------------------------------
create or replace function public.mis_productos_pausados()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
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

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    select case
               when coalesce(s.es_lifetime, false) then 2147483647
               when public.es_prueba_pro_activa(v_negocio) then 50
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
$fn$;

comment on function public.mis_productos_pausados() is
    'Fase 115: productos pausados por el límite del plan y activos para intercambiar.';

-- Reactiva un producto pausado. Si el plan está lleno, exige p_pausar (otro
-- producto activo que pasa a pausado) para mantener el tope.
create or replace function public.reactivar_producto_pausado(
    p_producto_id uuid,
    p_pausar uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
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

    v_negocio := public.f4_negocio_del_usuario();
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
               when public.es_prueba_pro_activa(v_negocio) then 50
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
$fn$;

comment on function public.reactivar_producto_pausado(uuid, uuid) is
    'Fase 115: reactiva un pausado, opcionalmente pausando otro para respetar el tope.';

revoke all on function public.mis_productos_pausados() from public, anon;
grant execute on function public.mis_productos_pausados() to authenticated;

revoke all on function public.reactivar_producto_pausado(uuid, uuid) from public, anon;
grant execute on function public.reactivar_producto_pausado(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. Cierre de la prueba al cambiar de plan (conversión, baja o cupón)
-- ----------------------------------------------------------------------------
-- Solo limpia los campos de la prueba. La pausa/reactivación de productos la
-- hacen los wrappers DESPUÉS de que el plan nuevo quedó aplicado (si se hiciera
-- acá, el trigger f98 todavía vería el plan viejo y podría bloquear la
-- reactivación de los excedentes).
create or replace function public.pro_limpiar_prueba_al_cambiar_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_codigo text;
begin
    if new.plan_id is not distinct from old.plan_id
       and coalesce(new.es_lifetime, false) is not distinct from coalesce(old.es_lifetime, false) then
        return new;
    end if;

    select pl.codigo into v_codigo
      from public.planes pl
     where pl.id = new.plan_id;

    if new.pro_trial_hasta is not null
       or coalesce(new.pro_trial_usado, false) then
        new.pro_trial_hasta := null;
        new.pro_trial_terminado_en := coalesce(
            new.pro_trial_terminado_en,
            timezone('utc'::text, now())
        );
        if v_codigo in ('pro', 'premium')
           or coalesce(new.es_lifetime, false) then
            new.pro_trial_convertido_en := coalesce(
                new.pro_trial_convertido_en,
                timezone('utc'::text, now())
            );
        end if;
    end if;

    return new;
end;
$fn$;

revoke all on function public.pro_limpiar_prueba_al_cambiar_plan() from public;

drop trigger if exists trg_pro_limpiar_prueba on public.suscripciones;
create trigger trg_pro_limpiar_prueba
    before update on public.suscripciones
    for each row
    execute function public.pro_limpiar_prueba_al_cambiar_plan();

-- ----------------------------------------------------------------------------
-- 13. Permisos
-- ----------------------------------------------------------------------------
revoke all on function public.iniciar_prueba_pro() from public, anon;
grant execute on function public.iniciar_prueba_pro() to authenticated;

revoke all on function public.terminar_prueba_pro() from public, anon;
grant execute on function public.terminar_prueba_pro() to authenticated;

revoke all on function public.marcar_excedentes_productos(uuid, integer)
    from public, anon, authenticated;
revoke all on function public.limpiar_excedentes_productos(uuid)
    from public, anon, authenticated;
revoke all on function public.pro_cerrar_prueba_pro(uuid)
    from public, anon, authenticated;

revoke all on function public.es_prueba_pro_activa(uuid) from public;
revoke all on function public.plan_efectivo_negocio(uuid) from public;

revoke all on function public.admin_suscripciones_resumen() from public, anon;
grant execute on function public.admin_suscripciones_resumen() to authenticated;

notify pgrst, 'reload schema';

commit;

