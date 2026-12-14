-- ============================================================================
-- GADU Control — Fase 150 · Productos con costo protegido
-- ============================================================================
-- Problema: las políticas RLS de `productos` permiten SELECT de toda la fila
-- a empleadas y revendedoras. La UI oculta `precio_costo`, pero PostgREST y el
-- pull de sync lo devolvían igual.
--
-- Solución:
--   * Vista `productos_equipo` con `precio_costo` visible sólo para admin/dueña.
--   * La vista filtra por membresía activa/dueño del negocio.
--   * Se revoca SELECT directo de `precio_costo` a authenticated y se dejan
--     SELECT de las demás columnas para no romper consultas existentes.
--   * Las escrituras siguen en la tabla `productos`, con sus RLS actuales.
--
-- No toca gastos, caja, balance, /productos, NuevoProductoModal ni syncEngine.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Vista de lectura segura
-- ----------------------------------------------------------------------------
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

comment on view public.productos_equipo is
    'Fase 150: lectura de productos con precio_costo sólo para admin/dueña; empleada/revendedora recibe null.';

revoke all on public.productos_equipo from public, anon;
grant select on public.productos_equipo to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Cerrar SELECT directo de precio_costo
-- ----------------------------------------------------------------------------
-- Se revoca el SELECT de la tabla y se vuelve a otorgar por columna, excluyendo
-- precio_costo. `SELECT *` sobre la tabla falla; las consultas explícitas de
-- columnas permitidas siguen funcionando. La lectura con costo va por la vista.
revoke select on public.productos from authenticated;

do $cols$
declare
    v_columnas text;
begin
    select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position)
      into v_columnas
      from information_schema.columns c
     where c.table_schema = 'public'
       and c.table_name = 'productos'
       and c.column_name <> 'precio_costo';

    if v_columnas is null then
        raise exception 'No se pudieron leer las columnas de productos';
    end if;

    execute format(
        'grant select (%s) on public.productos to authenticated',
        v_columnas
    );
end
$cols$;

comment on column public.productos.precio_costo is
    'Fase 150: SELECT directo revocado a authenticated; usar productos_equipo para admin/dueña.';

notify pgrst, 'reload schema';

commit;
