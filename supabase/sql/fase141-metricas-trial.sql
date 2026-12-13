-- ============================================================================
-- GADU Control — Fase 141 · Métricas SaaS con trial real
-- ============================================================================
-- La prueba Pro (Fase 115) es un overlay: NO cambia `suscripciones.estado`.
-- Por eso el conteo anterior `estado = 'trial'` nunca veía los trials.
--
-- Esta fase reemplaza admin_metricas_saas():
--   * trial = es_prueba_pro_activa(negocio_id)
--   * activos = suscripciones activas NO trial y NO Founder
--   * vencidos = total - activos - trial - founders, sin negativos
--   * MRR, planes y tramos excluyen trial
--
-- No toca datos de negocios, cupos, precios ni zonas protegidas.
-- ============================================================================

begin;

create or replace function public.admin_metricas_saas()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_mrr       numeric;
    v_total     bigint;
    v_activos   bigint;
    v_trial     bigint;
    v_vencidos  bigint;
    v_ventas    bigint;
    v_clientes  bigint;
    v_productos bigint;
    v_planes    jsonb;
    v_tramos    jsonb;
    v_founders  bigint;
    v_founders_activos bigint;
begin
    if not public.es_superadmin_aal2() then
        raise exception 'Solo el superadmin puede consultar las métricas SaaS'
            using errcode = '42501';
    end if;

    if to_regclass('public.planes') is null
       or to_regclass('public.suscripciones') is null then
        raise exception 'Faltan las tablas public.planes y/o public.suscripciones'
            using errcode = '42P01';
    end if;

    if to_regclass('public.pro_cupos') is null then
        raise exception 'Falta public.pro_cupos: aplicá la Fase 111 antes de la 113'
            using errcode = '42P01';
    end if;

    -- MRR total de planes pagos (ARS). `mrr_usd` se conserva por contrato
    -- histórico, pero el valor sigue siendo ARS; el cliente lo convierte.
    select coalesce(sum(coalesce(s.precio_pactado_ars, p.precio_usd)), 0)
      into v_mrr
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.estado = 'activo'
       and (s.fecha_vencimiento is null or s.fecha_vencimiento >= current_date)
       and not s.es_lifetime
       and not public.es_prueba_pro_activa(s.negocio_id);

    select count(*) into v_total from public.negocios;

    -- Activos pagos/Freemium, sin trial ni Founder.
    select count(*)
      into v_activos
      from public.suscripciones s
     where s.estado = 'activo'
       and (s.fecha_vencimiento is null or s.fecha_vencimiento >= current_date)
       and not s.es_lifetime
       and not public.es_prueba_pro_activa(s.negocio_id);

    -- La prueba es un overlay sobre Freemium: se cuenta por fecha/flag,
    -- nunca por `estado = 'trial'`.
    select count(*)
      into v_trial
      from public.suscripciones s
     where s.estado = 'activo'
       and not s.es_lifetime
       and (s.fecha_vencimiento is null or s.fecha_vencimiento >= current_date)
       and public.es_prueba_pro_activa(s.negocio_id);

    select count(*)
      into v_founders
      from public.suscripciones s
     where s.es_lifetime;

    select count(*)
      into v_founders_activos
      from public.suscripciones s
     where s.es_lifetime
       and exists (
           select 1
             from public.miembros_negocio m
            where m.negocio_id = s.negocio_id
              and m.activo
       );

    v_vencidos := greatest(0, v_total - v_activos - v_trial - v_founders);

    select count(*) into v_ventas    from public.ventas;
    select count(*) into v_clientes  from public.clientes;
    select count(*) into v_productos from public.productos;

    -- Negocios por plan: solo activos pagos/Freemium, sin trial.
    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'nombre',     t.nombre,
                       'precio_usd', t.precio_usd,
                       'negocios',   t.negocios,
                       'mrr_usd',    t.mrr_usd
                   )
                   order by t.precio_usd desc, t.nombre
               ),
               '[]'::jsonb
           )
      into v_planes
      from (
          select p.nombre,
                 p.precio_usd,
                 count(*) as negocios,
                 coalesce(sum(coalesce(s.precio_pactado_ars, p.precio_usd)), 0) as mrr_usd
            from public.suscripciones s
            join public.planes p on p.id = s.plan_id
           where s.estado = 'activo'
             and (s.fecha_vencimiento is null or s.fecha_vencimiento >= current_date)
             and not s.es_lifetime
             and not public.es_prueba_pro_activa(s.negocio_id)
           group by p.id, p.nombre, p.precio_usd
      ) t;

    -- MRR de cupos Pro: trial no tiene cupo; se excluye igual por defensa.
    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'tramo', x.tramo,
                       'etiqueta', x.etiqueta,
                       'cupos', x.cupos,
                       'mrr_ars', x.mrr_ars
                   )
                   order by x.tramo
               ),
               '[]'::jsonb
           )
      into v_tramos
      from (
          select c.tramo,
                 t.etiqueta,
                 count(*) as cupos,
                 coalesce(sum(c.precio_ars), 0) as mrr_ars
            from public.pro_cupos c
            join public.pro_tramos t on t.tramo = c.tramo
            join public.suscripciones s on s.negocio_id = c.negocio_id
            join public.planes p on p.id = s.plan_id and p.codigo = 'pro'
           where c.estado = 'activo'
             and s.estado = 'activo'
             and (s.fecha_vencimiento is null or s.fecha_vencimiento >= current_date)
             and not s.es_lifetime
             and not public.es_prueba_pro_activa(c.negocio_id)
           group by c.tramo, t.etiqueta
      ) x;

    return jsonb_build_object(
        'mrr_usd',           coalesce(v_mrr, 0),
        'mrr_ars',           coalesce(v_mrr, 0),
        'negocios_total',    v_total,
        'negocios_activos',  v_activos,
        'negocios_trial',    v_trial,
        'negocios_vencidos', v_vencidos,
        'founders_total',    coalesce(v_founders, 0),
        'founders_activos',  coalesce(v_founders_activos, 0),
        'ventas_total',      v_ventas,
        'clientes_total',    v_clientes,
        'productos_total',   v_productos,
        'planes',            v_planes,
        'por_tramo',         v_tramos
    );
end;
$fn$;

comment on function public.admin_metricas_saas() is
    'Fase 141: métricas SaaS; trial se cuenta con es_prueba_pro_activa y se excluye de activos/MRR.';

revoke all on function public.admin_metricas_saas() from public;
revoke all on function public.admin_metricas_saas() from anon;
grant execute on function public.admin_metricas_saas() to authenticated;

commit;

notify pgrst, 'reload schema';
