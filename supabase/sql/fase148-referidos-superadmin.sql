-- ============================================================================
-- GADU Control — Fase 148 · Referidos en SuperAdmin
-- ============================================================================
-- Expone un dashboard seguro de referidos para SuperAdmin AAL2:
--   * métricas agregadas;
--   * filas de atribución con nombres de negocios, sin emails ni teléfonos;
--   * beneficios y créditos activos.
--
-- No toca pagos, cupos, precios ni MRR.
-- ============================================================================

begin;

create or replace function public.admin_referidos_dashboard(
    p_limit integer default 200
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit integer := greatest(1, least(coalesce(p_limit, 200), 500));
    v_resumen jsonb;
    v_referidos jsonb;
    v_beneficios jsonb;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select jsonb_build_object(
               'total', count(*),
               'pendientes', count(*) filter (where r.estado = 'pendiente'),
               'en_garantia', count(*) filter (where r.estado = 'pro_pago'),
               'consolidados', count(*) filter (where r.estado = 'consolidado'),
               'revertidos', count(*) filter (where r.estado = 'revertido'),
               'beneficios_acreditados', (
                   select count(*)
                     from public.referidos_beneficios b
                    where b.estado = 'acreditado'
               ),
               'beneficios_no_aplicables', (
                   select count(*)
                     from public.referidos_beneficios b
                    where b.estado = 'no_aplicable'
               ),
               'creditos_activos', (
                   select count(*)
                     from public.suscripciones s
                    where s.pro_credito_hasta is not null
                      and s.pro_credito_hasta > timezone('utc'::text, now())
               )
           )
      into v_resumen
      from public.negocios_referidos r;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', x.id,
                       'referente_negocio_id', x.referente_negocio_id,
                       'referente_nombre', x.referente_nombre,
                       'referente_codigo', x.referente_codigo,
                       'referido_negocio_id', x.referido_negocio_id,
                       'referido_nombre', x.referido_nombre,
                       'estado', x.estado,
                       'creado_en', x.creado_en,
                       'pro_pago_en', x.pro_pago_en,
                       'garantia_hasta', x.garantia_hasta,
                       'consolidado_en', x.consolidado_en,
                       'revertido_en', x.revertido_en,
                       'motivo', x.motivo,
                       'pro_credito_hasta', x.pro_credito_hasta
                   )
                   order by x.creado_en desc
               ),
               '[]'::jsonb
           )
      into v_referidos
      from (
          select r.id,
                 r.referente_negocio_id,
                 ref.nombre_negocio as referente_nombre,
                 ref.codigo_referido as referente_codigo,
                 r.referido_negocio_id,
                 red.nombre_negocio as referido_nombre,
                 r.estado,
                 r.creado_en,
                 r.pro_pago_en,
                 r.garantia_hasta,
                 r.consolidado_en,
                 r.revertido_en,
                 r.motivo,
                 s.pro_credito_hasta
            from public.negocios_referidos r
            join public.negocios ref on ref.id = r.referente_negocio_id
            join public.negocios red on red.id = r.referido_negocio_id
            left join public.suscripciones s on s.negocio_id = r.referente_negocio_id
           order by r.creado_en desc
           limit v_limit
      ) x;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', b.id,
                       'referente_negocio_id', b.referente_negocio_id,
                       'referente_nombre', n.nombre_negocio,
                       'bloque', b.bloque,
                       'tipo', b.tipo,
                       'estado', b.estado,
                       'desde', b.desde,
                       'hasta', b.hasta,
                       'creado_en', b.creado_en
                   )
                   order by b.creado_en desc
               ),
               '[]'::jsonb
           )
      into v_beneficios
      from public.referidos_beneficios b
      join public.negocios n on n.id = b.referente_negocio_id;

    return jsonb_build_object(
        'ok', true,
        'resumen', v_resumen,
        'referidos', v_referidos,
        'beneficios', v_beneficios
    );
end;
$fn$;

comment on function public.admin_referidos_dashboard(integer) is
    'Fase 148: dashboard de referidos para SuperAdmin AAL2, sin PII de terceros ni datos de MRR.';

revoke all on function public.admin_referidos_dashboard(integer)
    from public, anon;
grant execute on function public.admin_referidos_dashboard(integer)
    to authenticated;

commit;

notify pgrst, 'reload schema';
