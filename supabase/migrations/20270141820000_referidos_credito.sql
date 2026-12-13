-- ============================================================================
-- GADU Control — Fase 147 · Referidos: bloques de 10 y crédito Pro
-- ============================================================================
-- Por cada bloque de 10 referidos consolidados:
--   * se crea UN beneficio (unique referente + bloque);
--   * se acredita 3 meses de Pro completo en pro_credito_*;
--   * no se toca pro_cupos, precio_pactado_ars, suscripcion_pagos ni MRR.
--
-- Si el referente es Founder o tiene Premium vigente, el beneficio queda
-- `no_aplicable`. Si tiene Pro pago vigente, el crédito se agenda después del
-- período pago. Si está en prueba, empieza después de la prueba.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Crédito Pro y beneficios
-- ----------------------------------------------------------------------------
alter table public.suscripciones
    add column if not exists pro_credito_desde timestamptz,
    add column if not exists pro_credito_hasta timestamptz,
    add column if not exists pro_credito_beneficio_id uuid;

create table if not exists public.referidos_beneficios (
    id                   uuid primary key default gen_random_uuid(),
    referente_negocio_id uuid not null references public.negocios(id) on delete cascade,
    bloque               integer not null check (bloque >= 1),
    tipo                 text not null default 'pro_3_meses',
    estado               text not null default 'acreditado',
    desde                timestamptz,
    hasta                timestamptz,
    creado_en            timestamptz not null default timezone('utc'::text, now()),
    constraint referidos_beneficios_estado_check
        check (estado in ('acreditado', 'no_aplicable', 'revertido')),
    constraint referidos_beneficios_bloque_key
        unique (referente_negocio_id, bloque)
);

create index if not exists idx_referidos_beneficios_referente
    on public.referidos_beneficios (referente_negocio_id, creado_en desc);

comment on table public.referidos_beneficios is
    'Fase 147: un beneficio por cada bloque de 10 referidos consolidados. No toca cupos ni pagos.';

alter table public.referidos_beneficios enable row level security;
revoke all on table public.referidos_beneficios from anon, authenticated;

do $credito_fk$
begin
    if not exists (
        select 1
          from pg_constraint c
         where c.conrelid = 'public.suscripciones'::regclass
           and c.conname = 'suscripciones_pro_credito_beneficio_fk'
    ) then
        alter table public.suscripciones
            add constraint suscripciones_pro_credito_beneficio_fk
            foreign key (pro_credito_beneficio_id)
            references public.referidos_beneficios(id)
            on delete set null;
    end if;
end
$credito_fk$;

-- ----------------------------------------------------------------------------
-- 2. Helpers
-- ----------------------------------------------------------------------------
create or replace function public.f4_credito_pro_activo(p_negocio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce((
        select s.pro_credito_desde is not null
               and s.pro_credito_hasta is not null
               and s.pro_credito_desde <= timezone('utc'::text, now())
               and s.pro_credito_hasta > timezone('utc'::text, now())
          from public.suscripciones s
         where s.negocio_id = p_negocio_id
         limit 1
    ), false)
$fn$;

comment on function public.f4_credito_pro_activo(uuid) is
    'Fase 147: true si el crédito Pro por referidos está vigente.';

revoke all on function public.f4_credito_pro_activo(uuid)
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Otorgamiento del bloque
-- ----------------------------------------------------------------------------
create or replace function public.f4_otorgar_beneficios_referidos(
    p_referente_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_ref          record;
    v_total        bigint;
    v_bloque       integer;
    v_susc         public.suscripciones%rowtype;
    v_plan         public.planes%rowtype;
    v_plan_codigo  text;
    v_desde        timestamptz;
    v_hasta        timestamptz;
    v_beneficio_id uuid;
    v_nuevos       integer := 0;
    i              integer;
begin
    for v_ref in
        select distinct r.referente_negocio_id
          from public.negocios_referidos r
         where (p_referente_negocio_id is null
                or r.referente_negocio_id = p_referente_negocio_id)
           and r.estado = 'consolidado'
    loop
        select count(*) into v_total
          from public.negocios_referidos r
         where r.referente_negocio_id = v_ref.referente_negocio_id
           and r.estado = 'consolidado';

        v_bloque := floor(v_total / 10.0)::integer;

        if v_bloque < 1 then
            continue;
        end if;

        for i in 1..v_bloque loop
            if exists (
                select 1 from public.referidos_beneficios b
                 where b.referente_negocio_id = v_ref.referente_negocio_id
                   and b.bloque = i
            ) then
                continue;
            end if;

            v_susc := public.f4_asegurar_suscripcion(v_ref.referente_negocio_id);

            select * into v_plan
              from public.planes p
             where p.codigo = 'pro'
             limit 1;

            select coalesce(p.codigo, 'freemium')
              into v_plan_codigo
              from public.planes p
             where p.id = v_susc.plan_id;

            v_plan_codigo := coalesce(v_plan_codigo, 'freemium');

            -- Founder o Premium vigente: no se pisa un plan superior.
            if public.f4_founder_vigente(v_ref.referente_negocio_id)
               or (
                   v_plan_codigo = 'premium'
                   and (v_susc.fecha_vencimiento is null
                        or v_susc.fecha_vencimiento >= timezone('utc'::text, now()))
               ) then
                insert into public.referidos_beneficios (
                    referente_negocio_id, bloque, tipo, estado
                ) values (
                    v_ref.referente_negocio_id, i, 'pro_3_meses', 'no_aplicable'
                )
                on conflict (referente_negocio_id, bloque) do nothing
                returning id into v_beneficio_id;

                if v_beneficio_id is not null then
                    v_nuevos := v_nuevos + 1;
                end if;
                continue;
            end if;

            v_desde := timezone('utc'::text, now());

            if v_plan_codigo = 'pro'
               and v_susc.fecha_vencimiento is not null
               and v_susc.fecha_vencimiento > v_desde then
                v_desde := v_susc.fecha_vencimiento;
            end if;

            if v_susc.pro_trial_hasta is not null
               and v_susc.pro_trial_hasta > v_desde then
                v_desde := v_susc.pro_trial_hasta;
            end if;

            if v_susc.pro_credito_hasta is not null
               and v_susc.pro_credito_hasta > v_desde then
                v_desde := v_susc.pro_credito_hasta;
            end if;

            v_hasta := v_desde + interval '3 months';

            insert into public.referidos_beneficios (
                referente_negocio_id, bloque, tipo, estado, desde, hasta
            ) values (
                v_ref.referente_negocio_id, i, 'pro_3_meses', 'acreditado', v_desde, v_hasta
            )
            on conflict (referente_negocio_id, bloque) do nothing
            returning id into v_beneficio_id;

            if v_beneficio_id is not null then
                update public.suscripciones s
                   set pro_credito_desde = v_desde,
                       pro_credito_hasta = v_hasta,
                       pro_credito_beneficio_id = v_beneficio_id,
                       actualizado_en = timezone('utc'::text, now())
                 where s.negocio_id = v_ref.referente_negocio_id;

                v_nuevos := v_nuevos + 1;

                insert into public.audit_log (
                    actor_user_id, actor_email, accion, entidad, entidad_id, detalle
                ) values (
                    null, null, 'referido_credito_otorgado',
                    'referidos_beneficios', v_beneficio_id::text,
                    jsonb_build_object(
                        'referente_negocio_id', v_ref.referente_negocio_id,
                        'bloque', i,
                        'desde', v_desde,
                        'hasta', v_hasta
                    )
                );
            end if;
        end loop;
    end loop;

    return jsonb_build_object('ok', true, 'nuevos', v_nuevos);
end;
$fn$;

comment on function public.f4_otorgar_beneficios_referidos(uuid) is
    'Fase 147: crea el beneficio único de cada bloque de 10 consolidados y agenda el crédito Pro.';

revoke all on function public.f4_otorgar_beneficios_referidos(uuid)
    from public, anon, authenticated;
grant execute on function public.f4_otorgar_beneficios_referidos(uuid)
    to service_role;

-- ----------------------------------------------------------------------------
-- 4. Consolidación con otorgamiento
-- ----------------------------------------------------------------------------
create or replace function public.consolidar_referidos(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit        integer := greatest(1, least(coalesce(p_limit, 100), 500));
    v_revisados    integer := 0;
    v_consolidados integer := 0;
    v_ref          record;
begin
    for v_ref in
        select r.id, r.referente_negocio_id, r.referido_negocio_id
          from public.negocios_referidos r
         where r.estado = 'pro_pago'
           and r.garantia_hasta is not null
           and r.garantia_hasta <= timezone('utc'::text, now())
         order by r.garantia_hasta, r.id
         limit v_limit
         for update skip locked
    loop
        v_revisados := v_revisados + 1;

        update public.negocios_referidos r
           set estado = 'consolidado',
               consolidado_en = timezone('utc'::text, now()),
               actualizado_en = timezone('utc'::text, now())
         where r.id = v_ref.id
           and r.estado = 'pro_pago';

        if found then
            v_consolidados := v_consolidados + 1;

            insert into public.audit_log (
                actor_user_id, actor_email, accion, entidad, entidad_id, detalle
            ) values (
                null, null, 'referido_consolidado',
                'negocio_referido', v_ref.id::text,
                jsonb_build_object(
                    'referente_negocio_id', v_ref.referente_negocio_id,
                    'referido_negocio_id', v_ref.referido_negocio_id
                )
            );

            perform public.f4_otorgar_beneficios_referidos(v_ref.referente_negocio_id);
        end if;
    end loop;

    return jsonb_build_object(
        'ok', true,
        'revisados', v_revisados,
        'consolidados', v_consolidados
    );
end;
$fn$;

comment on function public.consolidar_referidos(integer) is
    'Fase 147: consolida referidos post-garantía y otorga bloques de 10.';

revoke all on function public.consolidar_referidos(integer)
    from public, anon, authenticated;
grant execute on function public.consolidar_referidos(integer)
    to service_role;

-- ----------------------------------------------------------------------------
-- 5. Cierre del crédito Pro
-- ----------------------------------------------------------------------------
create or replace function public.f4_cerrar_credito_pro_vencido(p_negocio_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc        public.suscripciones%rowtype;
    v_plan_codigo text;
    v_tiene_plan  boolean := false;
    v_landing     boolean := false;
begin
    if p_negocio_id is null then
        return false;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     for update;

    if not found
       or v_susc.pro_credito_hasta is null
       or v_susc.pro_credito_hasta > timezone('utc'::text, now()) then
        return false;
    end if;

    select coalesce(p.codigo, 'freemium')
      into v_plan_codigo
      from public.planes p
     where p.id = v_susc.plan_id;

    v_tiene_plan := public.f4_founder_vigente(p_negocio_id)
                    or public.es_prueba_pro_activa(p_negocio_id)
                    or (
                        coalesce(v_plan_codigo, '') in ('pro', 'premium')
                        and (v_susc.fecha_vencimiento is null
                             or v_susc.fecha_vencimiento >= timezone('utc'::text, now()))
                    );

    update public.suscripciones s
       set pro_credito_desde = null,
           pro_credito_hasta = null,
           pro_credito_beneficio_id = null,
           actualizado_en = timezone('utc'::text, now())
     where s.id = v_susc.id;

    if not v_tiene_plan then
        select coalesce(n.landing_publicada, false)
          into v_landing
          from public.negocios n
         where n.id = p_negocio_id;

        update public.negocios n
           set landing_publicada_previa =
                   coalesce(n.landing_publicada_previa, false)
                   or coalesce(n.landing_publicada, false),
               landing_publicada = false,
               actualizado_en = timezone('utc'::text, now())
         where n.id = p_negocio_id;

        update public.suscripciones s
           set plan_id = (select p.id from public.planes p where p.codigo = 'freemium' limit 1),
               estado = 'activo',
               fecha_visible_hasta = null,
               fecha_vencimiento = timezone('utc'::text, now()) + interval '100 years',
               precio_pactado_ars = null,
               actualizado_en = timezone('utc'::text, now())
         where s.id = v_susc.id;

        perform public.marcar_excedentes_productos(p_negocio_id, 30);
    end if;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        null, null, 'credito_referido_vencido',
        'suscripcion', p_negocio_id::text,
        jsonb_build_object(
            'tenia_plan', v_tiene_plan,
            'landing_publicada_antes', v_landing
        )
    );

    return true;
end;
$fn$;

comment on function public.f4_cerrar_credito_pro_vencido(uuid) is
    'Fase 147: limpia el crédito Pro vencido; si no hay plan pago, vuelve a Freemium con cierre limpio.';

revoke all on function public.f4_cerrar_credito_pro_vencido(uuid)
    from public, anon, authenticated;
grant execute on function public.f4_cerrar_credito_pro_vencido(uuid)
    to service_role;

create or replace function public.f4_cerrar_creditos_pro_vencidos(
    p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit    integer := greatest(1, least(coalesce(p_limit, 100), 500));
    v_revisados integer := 0;
    v_cerrados  integer := 0;
    v_fila      record;
begin
    for v_fila in
        select s.negocio_id
          from public.suscripciones s
         where s.pro_credito_hasta is not null
           and s.pro_credito_hasta <= timezone('utc'::text, now())
         order by s.pro_credito_hasta, s.negocio_id
         limit v_limit
         for update skip locked
    loop
        v_revisados := v_revisados + 1;
        if public.f4_cerrar_credito_pro_vencido(v_fila.negocio_id) then
            v_cerrados := v_cerrados + 1;
        end if;
    end loop;

    return jsonb_build_object('ok', true, 'revisados', v_revisados, 'cerrados', v_cerrados);
end;
$fn$;

revoke all on function public.f4_cerrar_creditos_pro_vencidos(integer)
    from public, anon, authenticated;
grant execute on function public.f4_cerrar_creditos_pro_vencidos(integer)
    to service_role;

-- ----------------------------------------------------------------------------
-- 6. Reconciliación perezosa: founder + crédito
-- ----------------------------------------------------------------------------
create or replace function public.f4_asegurar_suscripcion(p_negocio_id uuid)
returns public.suscripciones
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc public.suscripciones%rowtype;
begin
    v_susc := public.f4_asegurar_suscripcion_base(p_negocio_id);

    if v_susc.id is not null then
        perform public.f4_cerrar_founder_temporal(p_negocio_id);
        perform public.f4_cerrar_credito_pro_vencido(p_negocio_id);

        select * into v_susc
          from public.suscripciones s
         where s.negocio_id = p_negocio_id;
    end if;

    return v_susc;
end;
$fn$;

comment on function public.f4_asegurar_suscripcion(uuid) is
    'Fase 4 + 143 + 147: asegura suscripción y reconcilia Founder/crédito vencidos.';

revoke all on function public.f4_asegurar_suscripcion(uuid)
    from public, anon;

-- ----------------------------------------------------------------------------
-- 7. Plan efectivo con crédito
-- ----------------------------------------------------------------------------
create or replace function public.plan_efectivo_negocio(p_negocio_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select case
        when public.f4_founder_vigente(p_negocio_id) then 'founder'
        when p.codigo = 'premium'
             and (s.fecha_vencimiento is null
                  or s.fecha_vencimiento >= timezone('utc'::text, now())) then 'premium'
        when p.codigo = 'pro'
             and (s.fecha_vencimiento is null
                  or s.fecha_vencimiento >= timezone('utc'::text, now())) then 'pro'
        when public.f4_credito_pro_activo(p_negocio_id) then 'pro'
        when public.es_prueba_pro_activa(p_negocio_id) then 'pro'
        else coalesce(p.codigo, 'freemium')
    end
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = p_negocio_id
     limit 1;
$fn$;

comment on function public.plan_efectivo_negocio(uuid) is
    'Fase 147: founder | premium/pro pagos | crédito Pro | prueba | freemium.';


-- ----------------------------------------------------------------------------
-- 8. Aplicar el crédito al JSON de suscripción/panel
-- ----------------------------------------------------------------------------
create or replace function public.f4_aplicar_credito_json(
    p_json jsonb,
    p_negocio_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc          public.suscripciones%rowtype;
    v_plan_pro      public.planes%rowtype;
    v_plan_codigo   text;
    v_estado        text;
    v_hasta         timestamptz;
    v_dias          integer;
    v_es_lifetime   boolean := false;
begin
    if p_json is null then
        return p_json;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if v_susc.id is null then
        return p_json;
    end if;

    -- Los campos de crédito se informan siempre; el overlay sólo cambia el
    -- plan cuando el crédito está vigente.
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito_desde}', to_jsonb(v_susc.pro_credito_desde), true);
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito_hasta}', to_jsonb(v_susc.pro_credito_hasta), true);
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito_beneficio_id}', to_jsonb(v_susc.pro_credito_beneficio_id), true);
    p_json := jsonb_set(p_json, '{pro_credito_hasta}', to_jsonb(v_susc.pro_credito_hasta), true);

    if not public.f4_credito_pro_activo(p_negocio_id) then
        return p_json;
    end if;

    v_hasta := v_susc.pro_credito_hasta;
    v_dias := greatest(0, (v_hasta::date - current_date));
    v_plan_codigo := p_json->'plan'->>'codigo';
    v_estado := p_json->>'estado_efectivo';
    v_es_lifetime := coalesce((p_json->'plan'->>'es_lifetime')::boolean, false);

    -- No pisar Founder, Premium ni un Pro pago que ya está activo.
    if v_es_lifetime or v_plan_codigo = 'premium' then
        return p_json;
    end if;
    if v_plan_codigo = 'pro' and v_estado = 'activo' then
        return p_json;
    end if;

    select * into v_plan_pro
      from public.planes p
     where p.codigo = 'pro'
     limit 1;

    p_json := jsonb_set(p_json, '{plan,id}', to_jsonb(v_plan_pro.id), true);
    p_json := jsonb_set(p_json, '{plan,codigo}', '"pro"', true);
    p_json := jsonb_set(p_json, '{plan,nombre}', '"Pro (referidos)"', true);
    p_json := jsonb_set(p_json, '{plan,precio_usd}', '0', true);
    p_json := jsonb_set(p_json, '{plan,limite_empleados}', '2', true);
    p_json := jsonb_set(p_json, '{plan,limite_revendedores}', '2', true);
    p_json := jsonb_set(p_json, '{plan,limite_productos}', '100', true);
    p_json := jsonb_set(p_json, '{plan,libera_landing}', 'true', true);
    p_json := jsonb_set(p_json, '{plan,temas_landing}', to_jsonb(v_plan_pro.temas_landing), true);
    p_json := jsonb_set(p_json, '{plan,disenos_landing}', to_jsonb(v_plan_pro.disenos_landing), true);
    p_json := jsonb_set(p_json, '{plan,es_gratis}', 'false', true);
    p_json := jsonb_set(p_json, '{plan,es_lifetime}', 'false', true);
    p_json := jsonb_set(p_json, '{plan,es_prueba_pro}', 'false', true);

    p_json := jsonb_set(p_json, '{suscripcion,estado}', '"activo"', true);
    p_json := jsonb_set(p_json, '{suscripcion,fecha_vencimiento}', to_jsonb(v_hasta), true);
    p_json := jsonb_set(p_json, '{suscripcion,fecha_visible_hasta}', to_jsonb(v_hasta), true);
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito}', 'true', true);

    p_json := jsonb_set(p_json, '{estado_efectivo}', '"activo"', true);
    p_json := jsonb_set(p_json, '{dias_restantes}', to_jsonb(v_dias), true);
    p_json := jsonb_set(p_json, '{vencida}', 'false', true);
    p_json := jsonb_set(p_json, '{bloqueada}', 'false', true);
    p_json := jsonb_set(p_json, '{motivo}', '"ok"', true);
    p_json := jsonb_set(p_json, '{es_gratis}', 'false', true);
    p_json := jsonb_set(p_json, '{es_lifetime}', 'false', true);
    p_json := jsonb_set(p_json, '{es_prueba_pro}', 'false', true);
    p_json := jsonb_set(p_json, '{pro_credito}', 'true', true);
    p_json := jsonb_set(p_json, '{limites,empleados}', '2', true);
    p_json := jsonb_set(p_json, '{limites,revendedores}', '2', true);
    p_json := jsonb_set(p_json, '{limites,productos}', '100', true);

    return p_json;
end;
$fn$;

comment on function public.f4_aplicar_credito_json(jsonb, uuid) is
    'Fase 147: overlay Pro para mi_suscripcion y f4_panel sin tocar cupos/precios.';

revoke all on function public.f4_aplicar_credito_json(jsonb, uuid)
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. Panel: wrapper sobre la definición vigente
-- ----------------------------------------------------------------------------
do $panel_rename$
begin
    if to_regprocedure('public.f4_panel_suscripcion_json_base(uuid)') is null then
        alter function public.f4_panel_suscripcion_json(uuid)
            rename to f4_panel_suscripcion_json_base;
    end if;
end
$panel_rename$;

create or replace function public.f4_panel_suscripcion_json(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    return public.f4_aplicar_credito_json(
        public.f4_panel_suscripcion_json_base(p_negocio_id),
        p_negocio_id
    );
end;
$fn$;

comment on function public.f4_panel_suscripcion_json(uuid) is
    'Fase 4 + 147: panel de suscripción con overlay de crédito Pro.';

revoke all on function public.f4_panel_suscripcion_json_base(uuid)
    from public, anon, authenticated;
revoke all on function public.f4_panel_suscripcion_json(uuid)
    from public, anon;

-- ----------------------------------------------------------------------------
-- ----------------------------------------------------------------------------
-- 10. Mi suscripción: wrapper compatible con firma flat o JSON
-- ----------------------------------------------------------------------------
-- La app puede llamar mi_suscripcion(p_negocio_id) o sin argumento. La
-- definición vigente puede devolver el formato plano de F130 o el JSON de
-- F115. Conservamos el formato de la base y aplicamos el overlay de crédito.
do $mi_rename$
begin
    if to_regprocedure('public.mi_suscripcion_base_json(uuid)') is null
       and to_regprocedure('public.mi_suscripcion_base_json()') is null then
        if to_regprocedure('public.mi_suscripcion_base(uuid)') is not null then
            alter function public.mi_suscripcion_base(uuid)
                rename to mi_suscripcion_base_json;
        elsif to_regprocedure('public.mi_suscripcion_base()') is not null then
            alter function public.mi_suscripcion_base()
                rename to mi_suscripcion_base_json;
        elsif to_regprocedure('public.mi_suscripcion(uuid)') is not null then
            alter function public.mi_suscripcion(uuid)
                rename to mi_suscripcion_base_json;
        elsif to_regprocedure('public.mi_suscripcion()') is not null then
            alter function public.mi_suscripcion()
                rename to mi_suscripcion_base_json;
        end if;
    end if;
end
$mi_rename$;

drop function if exists public.mi_suscripcion();

create or replace function public.f4_mi_suscripcion_base_json(
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
    if to_regprocedure('public.mi_suscripcion_base_json(uuid)') is not null then
        return public.mi_suscripcion_base_json(p_negocio_id);
    end if;

    return public.mi_suscripcion_base_json();
end;
$fn$;

revoke all on function public.f4_mi_suscripcion_base_json(uuid)
    from public, anon, authenticated;

create or replace function public.mi_suscripcion(p_negocio_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_json        jsonb;
    v_negocio     uuid;
    v_plan_codigo text;
    v_es_lifetime boolean := false;
    v_es_prueba   boolean := false;
    v_plan_pro    public.planes%rowtype;
    v_hasta       timestamptz;
begin
    v_json := public.f4_mi_suscripcion_base_json(p_negocio_id);

    v_negocio := coalesce(
        p_negocio_id,
        nullif(v_json->>'negocio_id', '')::uuid
    );
    if v_negocio is null then
        return v_json;
    end if;

    select s.pro_credito_hasta into v_hasta
      from public.suscripciones s
     where s.negocio_id = v_negocio
     limit 1;

    -- Formato JSON de F115: reutilizamos el overlay completo.
    if v_json ? 'plan' then
        return public.f4_aplicar_credito_json(v_json, v_negocio);
    end if;

    -- Formato plano de F130.
    v_json := jsonb_set(v_json, '{pro_credito_hasta}', to_jsonb(v_hasta), true);

    if not public.f4_credito_pro_activo(v_negocio) or v_hasta is null then
        return v_json;
    end if;

    v_plan_codigo := v_json->>'plan_codigo';
    v_es_lifetime := coalesce((v_json->>'es_lifetime')::boolean, false);
    v_es_prueba := coalesce((v_json->>'es_prueba_pro')::boolean, false);

    if v_es_lifetime or v_plan_codigo = 'premium' then
        return v_json;
    end if;
    if v_plan_codigo = 'pro' and not v_es_prueba then
        return v_json;
    end if;

    select * into v_plan_pro
      from public.planes p
     where p.codigo = 'pro'
     limit 1;

    v_json := jsonb_set(v_json, '{plan_codigo}', '"pro"', true);
    v_json := jsonb_set(v_json, '{plan_nombre}', '"Pro (referidos)"', true);
    v_json := jsonb_set(v_json, '{plan_pro}', 'true', true);
    v_json := jsonb_set(v_json, '{libera_landing}', 'true', true);
    v_json := jsonb_set(v_json, '{es_prueba_pro}', 'false', true);
    v_json := jsonb_set(v_json, '{es_lifetime}', 'false', true);
    v_json := jsonb_set(v_json, '{temas_landing}', to_jsonb(v_plan_pro.temas_landing), true);
    v_json := jsonb_set(v_json, '{disenos_landing}', to_jsonb(v_plan_pro.disenos_landing), true);
    v_json := jsonb_set(v_json, '{pro_credito}', 'true', true);

    return v_json;
end;
$fn$;

comment on function public.mi_suscripcion(uuid) is
    'Fase 4 + 147: plan visible con overlay de crédito Pro por referidos.';

do $mi_revoke$
begin
    if to_regprocedure('public.mi_suscripcion_base_json(uuid)') is not null then
        revoke all on function public.mi_suscripcion_base_json(uuid)
            from public, anon, authenticated;
    end if;
    if to_regprocedure('public.mi_suscripcion_base_json()') is not null then
        revoke all on function public.mi_suscripcion_base_json()
            from public, anon, authenticated;
    end if;
end
$mi_revoke$;

revoke all on function public.mi_suscripcion(uuid)
    from public, anon;
grant execute on function public.mi_suscripcion(uuid)
    to authenticated, service_role;
-- 11. Límites de productos y equipo con crédito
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
    v_credito boolean;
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

    v_limite := case
        when v_credito then 100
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
    v_credito boolean;
    v_usados integer;
    v_pend   integer := 0;
begin
    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);

    -- Founder/Lifetime: sin tope de equipo. La prueba Pro NO amplía el equipo:
    -- mantiene los límites Freemium (1 empleada / 1 revendedora).
    if coalesce(v_susc.es_lifetime, false) then
        return 2147483647;
    end if;

    if public.f4_credito_pro_activo(p_negocio_id) then
        select case when p_rol = 'empleado'
                    then coalesce(p.limite_empleados, 0)
                    else coalesce(p.limite_revendedores, 0)
               end
          into v_limite
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    else
        select case when p_rol = 'empleado'
                    then coalesce(p.limite_empleados, 0)
                    else coalesce(p.limite_revendedores, 0)
               end
          into v_limite
          from public.planes p
         where p.id = v_susc.plan_id;
    end if;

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



-- ----------------------------------------------------------------------------
-- 12. Landing con crédito
-- ----------------------------------------------------------------------------

create or replace function public.landing_publica(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_fila        public.negocios%rowtype;
    v_libera      boolean;
    v_es_lifetime boolean;
    v_founder_vigente boolean;
    v_credito boolean;
    v_vigente     boolean;
    v_es_prueba   boolean;
    v_productos   jsonb;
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

    select coalesce(s.es_lifetime, false),
           coalesce(p.libera_landing, false),
           (s.fecha_vencimiento is null
            or s.fecha_vencimiento >= timezone('utc'::text, now()))
      into v_es_lifetime, v_libera, v_vigente
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_fila.id
     limit 1;

    v_es_prueba := public.es_prueba_pro_activa(v_fila.id);
    v_founder_vigente := public.f4_founder_vigente(v_fila.id);
    v_credito := public.f4_credito_pro_activo(v_fila.id);

    -- P1.4: un plan vencido no sirve la landing, aunque el flag haya quedado
    -- en true. La prueba activa y Founder no dependen de la fecha.
    if not coalesce(v_fila.landing_publicada, false)
       or not (
           v_founder_vigente
           or v_credito
           or coalesce(v_es_prueba, false)
           or (coalesce(v_libera, false) and coalesce(v_vigente, false))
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
             and coalesce(p.oculto, false) = false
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



revoke all on function public.landing_publica(text) from public;
grant execute on function public.landing_publica(text) to anon, authenticated;

comment on function public.landing_publica(text) is
    'Fase 126 + 144 + 147: landing habilitada por Founder/prueba/crédito o plan vigente.';


-- ----------------------------------------------------------------------------
-- 13. Entitlement Turnos con crédito
-- ----------------------------------------------------------------------------
create or replace function public.f4_aplicar_credito_entitlement(
    p_json jsonb,
    p_negocio_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan   text;
    v_trial  boolean;
    v_hasta  timestamptz;
begin
    if p_json is null or p_json->>'ok' is distinct from 'true' then
        return p_json;
    end if;
    if p_negocio_id is null or not public.f4_credito_pro_activo(p_negocio_id) then
        return p_json;
    end if;

    v_plan := p_json->>'plan';
    v_trial := coalesce((p_json->>'trial')::boolean, false);

    if v_plan in ('founder', 'premium') then
        return p_json;
    end if;
    if v_plan = 'pro' and not v_trial then
        return p_json;
    end if;

    select s.pro_credito_hasta into v_hasta
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if v_hasta is null then
        return p_json;
    end if;

    p_json := jsonb_set(p_json, '{plan}', '"pro"', true);
    p_json := jsonb_set(p_json, '{pro}', 'true', true);
    p_json := jsonb_set(p_json, '{trial}', 'false', true);
    p_json := jsonb_set(p_json, '{source}', '"paid"', true);
    p_json := jsonb_set(p_json, '{valid_until}', to_jsonb(v_hasta), true);
    p_json := jsonb_set(p_json, '{trial_hasta}', 'null', true);
    p_json := jsonb_set(p_json, '{features,turnos_pro}', 'true', true);
    p_json := jsonb_set(p_json, '{credito}', 'true', true);

    return p_json;
end;
$fn$;

revoke all on function public.f4_aplicar_credito_entitlement(jsonb, uuid)
    from public, anon, authenticated;

do $ent_rename$
begin
    if to_regprocedure('public.mi_entitlement_turnos_base(uuid)') is null then
        alter function public.mi_entitlement_turnos(uuid)
            rename to mi_entitlement_turnos_base;
    end if;
    if to_regprocedure('public._entitlement_turnos_de_base(uuid, uuid)') is null then
        alter function public._entitlement_turnos_de(uuid, uuid)
            rename to _entitlement_turnos_de_base;
    end if;
end
$ent_rename$;

create or replace function public.mi_entitlement_turnos(
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_json    jsonb;
    v_negocio uuid;
begin
    v_json := public.mi_entitlement_turnos_base(p_negocio_id);

    v_negocio := p_negocio_id;
    if v_negocio is null and v_json->>'negocio_id' is not null then
        v_negocio := (v_json->>'negocio_id')::uuid;
    end if;

    return public.f4_aplicar_credito_entitlement(v_json, v_negocio);
end;
$fn$;

create or replace function public._entitlement_turnos_de(
    p_uid uuid,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_json    jsonb;
    v_negocio uuid;
begin
    v_json := public._entitlement_turnos_de_base(p_uid, p_negocio_id);

    v_negocio := p_negocio_id;
    if v_negocio is null and v_json->>'negocio_id' is not null then
        v_negocio := (v_json->>'negocio_id')::uuid;
    end if;

    return public.f4_aplicar_credito_entitlement(v_json, v_negocio);
end;
$fn$;

comment on function public.mi_entitlement_turnos(uuid) is
    'Fase 144 + 147: entitlement por negocio; incluye crédito Pro por referidos.';

comment on function public._entitlement_turnos_de(uuid, uuid) is
    'Fase 144 + 147: entitlement por uid; incluye crédito Pro por referidos.';

revoke all on function public.mi_entitlement_turnos_base(uuid)
    from public, anon, authenticated;
revoke all on function public._entitlement_turnos_de_base(uuid, uuid)
    from public, anon, authenticated;
revoke all on function public.mi_entitlement_turnos(uuid)
    from public, anon;
grant execute on function public.mi_entitlement_turnos(uuid)
    to authenticated, service_role;
revoke all on function public._entitlement_turnos_de(uuid, uuid)
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 14. Resumen con beneficios y crédito
-- ----------------------------------------------------------------------------
create or replace function public.mi_referido_resumen()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid          uuid := auth.uid();
    v_negocio      uuid;
    v_codigo       text;
    v_total        bigint;
    v_pendientes   bigint;
    v_garantia     bigint;
    v_consolidados bigint;
    v_convertidos  bigint;
    v_beneficios   bigint;
    v_credito_hasta timestamptz;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select n.id, n.codigo_referido
      into v_negocio, v_codigo
      from public.negocios n
     where n.dueno_id = v_uid
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select count(*),
           count(*) filter (where r.estado = 'pendiente'),
           count(*) filter (where r.estado = 'pro_pago'),
           count(*) filter (where r.estado = 'consolidado'),
           count(*) filter (where r.estado in ('pro_pago', 'consolidado', 'beneficio_otorgado'))
      into v_total, v_pendientes, v_garantia, v_consolidados, v_convertidos
      from public.negocios_referidos r
     where r.referente_negocio_id = v_negocio;

    select count(*) into v_beneficios
      from public.referidos_beneficios b
     where b.referente_negocio_id = v_negocio
       and b.estado = 'acreditado';

    select s.pro_credito_hasta into v_credito_hasta
      from public.suscripciones s
     where s.negocio_id = v_negocio
     limit 1;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'codigo', v_codigo,
        'link', public.f4_referido_link(v_codigo),
        'total', v_total,
        'pendientes', v_pendientes,
        'en_garantia', v_garantia,
        'consolidados', v_consolidados,
        'convertidos', v_convertidos,
        'beneficios', v_beneficios,
        'pro_credito_hasta', v_credito_hasta,
        'faltan_para_proximo_bloque',
        case when (v_convertidos % 10) = 0 then 10 else 10 - (v_convertidos % 10) end
    );
end;
$fn$;

comment on function public.mi_referido_resumen() is
    'Fase 145/146/147: código/link, progreso, beneficios y crédito Pro propio.';

revoke all on function public.mi_referido_resumen()
    from public, anon;
grant execute on function public.mi_referido_resumen()
    to authenticated;


-- ----------------------------------------------------------------------------
-- 15. Publicación de landing con crédito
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
    v_credito       boolean := false;
begin
    if new.plan_pro is not distinct from old.plan_pro
       and new.plan_codigo is not distinct from old.plan_codigo
       and new.landing_publicada is not distinct from old.landing_publicada then
        return new;
    end if;

    if auth.uid() is null or public.es_superadmin_aal2() then
        return new;
    end if;

    v_es_prueba := public.es_prueba_pro_activa(new.id);
    v_credito := public.f4_credito_pro_activo(new.id);

    select coalesce(s.es_lifetime, false) or coalesce(p.libera_landing, false) or v_es_prueba or v_credito,
           case when v_es_prueba then 'pro' else coalesce(p.codigo, 'freemium') end,
           (s.fecha_vencimiento is null
            or s.fecha_vencimiento >= timezone('utc'::text, now())
            or v_es_prueba
            or v_credito)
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
                  hint = 'El plan del negocio debe coincidir con la suscripciÃ³n.';
    end if;

    if new.landing_publicada
       and not (coalesce(v_permitido_pro, false) and coalesce(v_vigente, false)) then
        raise exception 'landing_sin_plan_vigente'
            using errcode = '42501',
                  hint = 'Solo un plan con landing vigente puede publicar la pÃ¡gina.';
    end if;

    return new;
end;
$fn$;


commit;

notify pgrst, 'reload schema';
