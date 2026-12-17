-- ============================================================================
-- GADU Control — R4-B1 · Ubicación / almacén del producto
-- ============================================================================
-- Agrega `ubicacion` (texto libre) a `public.productos`.
-- - Aditiva e idempotente: no borra ni reescribe datos.
-- - La vista `productos_equipo` se recrea para incluir la nueva columna
--   (Fase 150 usa jsonb_populate_record sobre el row type de productos).
-- - Se habilita el SELECT directo de `ubicacion` a `authenticated`, como el
--   resto de las columnas no sensibles que dejó Fase 150; `precio_costo`
--   sigue siendo el único excluido del SELECT directo.
-- - Es un dato interno: no se agrega a las RPC públicas del catálogo, que
--   listan sus columnas explícitamente y no la incluyen.
-- ============================================================================

begin;

alter table public.productos
    add column if not exists ubicacion text;

comment on column public.productos.ubicacion is
    'R4-B1: ubicación/almacén físico interno del producto. No se expone en el catálogo público.';

-- Fase 150: la vista arma la fila con el row type actual de `productos`.
-- Hay que recrearla después de agregar la columna para que `ubicacion` forme
-- parte de su salida, conservando el enmascarado de `precio_costo`.
create or replace view public.productos_equipo as
select (
    jsonb_populate_record(
        null::public.productos,
        to_jsonb(p) || jsonb_build_object(
            'precio_costo',
            case
                when public.es_admin_negocio(p.negocio_id)
                then p.precio_costo
                else null
            end
        )
    )
).*
from public.productos p
where public.es_miembro_negocio(p.negocio_id);

revoke all on public.productos_equipo from public, anon;
grant select on public.productos_equipo to authenticated;

-- Fase 150 revocó el SELECT de tabla y volvió a otorgarlo por columna. La
-- columna nueva no hereda ese GRANT por columna: se agrega explícitamente.
-- No se toca `precio_costo` ni su restricción.
grant select (ubicacion) on public.productos to authenticated;

notify pgrst, 'reload schema';

commit;
