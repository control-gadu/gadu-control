-- ============================================================================
-- P1.11-G6 · LECTURA DE OFERTAS PARA EL COMPRADOR
-- ============================================================================
-- Devuelve SOLO las ofertas pendientes cuyo comprador_email coincide con el
-- email del JWT. Incluye el nombre del negocio para la UI de aceptación.
-- No cambia dueno_id ni expone datos de pago, PIN o secretos.
-- ============================================================================

begin;

create or replace function public.transferencia_pendiente_comprador()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    with ofertas as (
        select
            t.id,
            t.negocio_id,
            n.nombre_negocio,
            t.plan_codigo,
            t.plan_nombre,
            t.plan_vence_en,
            t.opciones,
            t.consentimiento_clientes,
            t.corte_en,
            t.expira_en,
            t.creado_en
          from public.negocio_transferencias t
          join public.negocios n on n.id = t.negocio_id
         where t.estado = 'pendiente'
           and t.expira_en > timezone('utc'::text, now())
           and lower(btrim(t.comprador_email)) =
               lower(btrim(coalesce(auth.jwt() ->> 'email', '')))
         order by t.creado_en asc
    )
    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', o.id,
                'negocio_id', o.negocio_id,
                'negocio_nombre', o.nombre_negocio,
                'estado', 'pendiente',
                'plan_codigo', o.plan_codigo,
                'plan_nombre', o.plan_nombre,
                'plan_vence_en', o.plan_vence_en,
                'opciones', o.opciones,
                'consentimiento_clientes', o.consentimiento_clientes,
                'corte_en', o.corte_en,
                'expira_en', o.expira_en,
                'creado_en', o.creado_en
            )
            order by o.creado_en
        ),
        '[]'::jsonb
    )
    from ofertas o;
$fn$;

comment on function public.transferencia_pendiente_comprador() is
    'G6: ofertas pendientes del email autenticado, con nombre de negocio; solo lectura.';

revoke all on function public.transferencia_pendiente_comprador()
    from public, anon;
grant execute on function public.transferencia_pendiente_comprador()
    to authenticated;

notify pgrst, 'reload schema';

commit;
