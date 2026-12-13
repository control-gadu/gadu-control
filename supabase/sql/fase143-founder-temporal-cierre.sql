-- ============================================================================
-- GADU Control — Fase 143 · Founder temporal y cierre limpio
-- ============================================================================
-- Agrega duración al Founder sin romper el Founder vitalicio existente.
--
--   * es_lifetime = true  -> Founder activo (vitalicio o temporal vigente).
--   * founder_tipo        -> 'lifetime' | 'temporal'.
--   * founder_hasta       -> fecha exacta para temporales; null para vitalicio.
--
-- Al vencer un temporal:
--   1. vuelve a Freemium;
--   2. despublica la landing conservando la configuración y el estado previo;
--   3. pausa productos >30 sin borrar datos;
--   4. NO borra ni desactiva miembros del equipo.
--
-- La reconciliación es perezosa: `f4_asegurar_suscripcion` cierra el Founder
-- vencido antes de devolver la suscripción. Además, `f4_cerrar_founders_vencidos`
-- queda disponible para un cron/service_role.
--
-- No toca pro_cupos durante la vigencia ni crea pagos/cupos.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Columnas de duración
-- ----------------------------------------------------------------------------
alter table public.suscripciones
    add column if not exists founder_tipo text,
    add column if not exists founder_hasta timestamptz,
    add column if not exists founder_invitacion_id uuid;

do $constraint$
begin
    if not exists (
        select 1
          from pg_constraint c
         where c.conrelid = 'public.suscripciones'::regclass
           and c.conname = 'suscripciones_founder_tipo_check'
    ) then
        alter table public.suscripciones
            add constraint suscripciones_founder_tipo_check
            check (founder_tipo is null or founder_tipo in ('lifetime', 'temporal'));
    end if;
end
$constraint$;

comment on column public.suscripciones.founder_tipo is
    'Fase 143: lifetime | temporal. Solo aplica cuando es_lifetime=true.';
comment on column public.suscripciones.founder_hasta is
    'Fase 143: fin exacto del Founder temporal. NULL para Founder vitalicio.';
comment on column public.suscripciones.founder_invitacion_id is
    'Fase 143: invitación Founder que originó el beneficio, si aplica.';

-- Backfill: todo Founder actual es vitalicio.
update public.suscripciones s
   set founder_tipo = 'lifetime',
       founder_hasta = null,
       actualizado_en = timezone('utc'::text, now())
 where coalesce(s.es_lifetime, false)
   and s.founder_tipo is null;

create index if not exists idx_susc_founder_temporal_vencimiento
    on public.suscripciones (founder_hasta)
    where founder_tipo = 'temporal'
      and es_lifetime;

-- ----------------------------------------------------------------------------
-- 2. Cierre de un Founder temporal vencido
-- ----------------------------------------------------------------------------
create or replace function public.f4_cerrar_founder_temporal(p_negocio_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc             public.suscripciones%rowtype;
    v_plan_freemium    uuid;
    v_landing_antes    boolean := false;
    v_founder_hasta    timestamptz;
begin
    if p_negocio_id is null then
        return false;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     for update;

    if not found
       or not coalesce(v_susc.es_lifetime, false)
       or v_susc.founder_tipo is distinct from 'temporal'
       or v_susc.founder_hasta is null
       or v_susc.founder_hasta > timezone('utc'::text, now()) then
        return false;
    end if;

    select p.id into v_plan_freemium
      from public.planes p
     where p.codigo = 'freemium'
     limit 1;

    if v_plan_freemium is null then
        raise exception 'Falta el plan freemium para cerrar el Founder temporal';
    end if;

    v_founder_hasta := v_susc.founder_hasta;

    select coalesce(n.landing_publicada, false)
      into v_landing_antes
      from public.negocios n
     where n.id = p_negocio_id;

    -- Conserva el estado previo para poder republicar si vuelve a Pro/Premium.
    update public.negocios n
       set landing_publicada_previa =
               coalesce(n.landing_publicada_previa, false)
               or coalesce(n.landing_publicada, false),
           landing_publicada = false,
           actualizado_en = timezone('utc'::text, now())
     where n.id = p_negocio_id;

    update public.suscripciones s
       set plan_id = v_plan_freemium,
           es_lifetime = false,
           founder_tipo = null,
           founder_hasta = null,
           founder_invitacion_id = null,
           estado = 'activo',
           fecha_visible_hasta = null,
           -- Freemium no vence, pero la columna es NOT NULL.
           fecha_vencimiento = timezone('utc'::text, now()) + interval '100 years',
           -- Un Founder nunca debe arrastrar un precio de Pro al volver a Free.
           precio_pactado_ars = null,
           lifetime_otorgado_en = null,
           lifetime_otorgado_por = null,
           lifetime_motivo = null,
           actualizado_en = timezone('utc'::text, now())
     where s.id = v_susc.id;

    -- Pausa sin borrar stock, ventas ni clientes.
    perform public.marcar_excedentes_productos(p_negocio_id, 30);

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        null,
        null,
        'founder_vencido',
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'founder_hasta', v_founder_hasta,
            'landing_publicada_antes', v_landing_antes,
            'plan_anterior', v_susc.plan_id,
            'productos_pausados', true
        )
    );

    return true;
end;
$fn$;

comment on function public.f4_cerrar_founder_temporal(uuid) is
    'Fase 143: cierra un Founder temporal vencido y lo devuelve a Freemium. Idempotente.';

revoke all on function public.f4_cerrar_founder_temporal(uuid)
    from public, anon, authenticated;
grant execute on function public.f4_cerrar_founder_temporal(uuid)
    to service_role;

-- ----------------------------------------------------------------------------
-- 3. Barrido global para cron/service_role
-- ----------------------------------------------------------------------------
create or replace function public.f4_cerrar_founders_vencidos(
    p_limit integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit     integer := greatest(1, least(coalesce(p_limit, 100), 500));
    v_revisados integer := 0;
    v_cerrados  integer := 0;
    v_fila      record;
begin
    for v_fila in
        select s.negocio_id
          from public.suscripciones s
         where coalesce(s.es_lifetime, false)
           and s.founder_tipo = 'temporal'
           and s.founder_hasta is not null
           and s.founder_hasta <= timezone('utc'::text, now())
         order by s.founder_hasta, s.negocio_id
         limit v_limit
         for update skip locked
    loop
        v_revisados := v_revisados + 1;
        if public.f4_cerrar_founder_temporal(v_fila.negocio_id) then
            v_cerrados := v_cerrados + 1;
        end if;
    end loop;

    return jsonb_build_object(
        'ok', true,
        'revisados', v_revisados,
        'cerrados', v_cerrados
    );
end;
$fn$;

comment on function public.f4_cerrar_founders_vencidos(integer) is
    'Fase 143: barrido de Founders temporales vencidos para cron/service_role.';

revoke all on function public.f4_cerrar_founders_vencidos(integer)
    from public, anon, authenticated;
grant execute on function public.f4_cerrar_founders_vencidos(integer)
    to service_role;

-- ----------------------------------------------------------------------------
-- 4. Reconciliación perezosa en el helper central
-- ----------------------------------------------------------------------------
-- Renombramos la implementación original y dejamos un wrapper con la misma
-- firma. Así cualquier caller existente de f4_asegurar_suscripcion recibe la
-- suscripción ya normalizada, sin cambiar contratos.
do $mig$
begin
    if to_regprocedure('public.f4_asegurar_suscripcion_base(uuid)') is null then
        alter function public.f4_asegurar_suscripcion(uuid)
            rename to f4_asegurar_suscripcion_base;
    end if;
end
$mig$;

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

        select * into v_susc
          from public.suscripciones s
         where s.negocio_id = p_negocio_id;
    end if;

    return v_susc;
end;
$fn$;

comment on function public.f4_asegurar_suscripcion(uuid) is
    'Fase 4 + Fase 143: asegura la suscripción y reconcilia Founder temporal vencido.';

revoke all on function public.f4_asegurar_suscripcion_base(uuid)
    from public, anon, authenticated;
revoke all on function public.f4_asegurar_suscripcion(uuid)
    from public, anon;

commit;

notify pgrst, 'reload schema';
