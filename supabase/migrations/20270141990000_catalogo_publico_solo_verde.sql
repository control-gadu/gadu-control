-- ============================================================================
-- FASE 158 — CATÁLOGO PÚBLICO SOLO PRODUCTOS EN VERDE
-- ============================================================================
-- El semáforo de fotos (rojo/amarillo/verde) ahora filtra el catálogo público:
--   * verde manual o verde automático (foto subida/actualizada) → se muestra
--   * amarillo manual o foto previa sin timestamp → NO se muestra
--   * rojo manual o sin foto → NO se muestra
--
-- No toca la lógica de `oculto` / `oculto_hasta` (productos ocultos por dueño);
-- el filtro verde es adicional y ortogonal.
--
-- Se reemplazan las tres RPC públicas por versiones que incluyen el filtro
-- verde en la consulta de productos. Se conserva la lógica de `oculto` /
-- `oculto_hasta` y el límite de 200 productos.
--
-- Es idempotente: renombra la implementación vigente una sola vez y recrea el
-- guard con create or replace.
-- Espejo: supabase/sql/fase158-catalogo-publico-verde.sql
-- ============================================================================

begin;

-- 1. Renombrar la implementación vigente a _base_verde (una sola vez)
do $rename_verde$
begin
    if to_regprocedure('public.catalogo_publico_base_verde(text)') is null
       and to_regprocedure('public.catalogo_publico(text)') is not null then
        alter function public.catalogo_publico(text)
            rename to catalogo_publico_base_verde;
    end if;
end
$rename_verde$;

-- 2. Guard con filtro verde
create or replace function public.catalogo_publico(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_productos  jsonb;
begin
    select n.id
      into v_negocio_id
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is null then
        return null;
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id',           pr.id,
                       'nombre',       pr.nombre,
                       'categoria',    pr.categoria,
                       'descripcion',  pr.descripcion,
                       'precio_venta', pr.precio_venta,
                       'precio_oferta', pr.precio_oferta,
                       'precio_cuotas', pr.precio_cuotas,
                       'cantidad_cuotas', pr.cantidad_cuotas,
                       'stock_actual', pr.stock_actual,
                       'imagen_url',   pr.imagen_url,
                       'codigo',       pr.codigo,
                       'slug',         pr.slug,
                       'variantes',    pr.variantes,
                       'etiquetas',    coalesce(pr.etiquetas, '[]'::jsonb),
                       'guia_talles',  pr.guia_talles
                   )
                   order by pr.categoria asc, pr.nombre asc
               ),
               '[]'::jsonb
           )
      into v_productos
      from (
          select p.id, p.nombre, p.categoria, p.descripcion,
                 p.precio_venta, p.precio_oferta, p.precio_cuotas,
                 p.cantidad_cuotas, p.stock_actual, p.imagen_url, p.codigo,
                 p.slug, p.variantes, p.etiquetas, p.guia_talles
            from public.productos p
           where p.negocio_id = v_negocio_id
             and p.activo = true
             and p.stock_actual > 0
             and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date))
             -- FILTRO VERDE: solo productos con foto confirmada en verde
             and (
                 p.foto_estado = 'verde'
                 or (
                     p.foto_estado is null
                     and p.foto_actualizada_en is not null
                     and p.imagen_url is not null
                 )
             )
           order by p.categoria asc, p.nombre asc
           limit 200
      ) pr;

    return jsonb_build_object(
        'negocio',   public.catalogo_negocio_json(v_negocio_id),
        'productos', v_productos
    );
end;
$fn$;

-- 3. Ficha por UUID con filtro verde
do $rename_ficha$
begin
    if to_regprocedure('public.catalogo_producto_publico_base_verde(text,uuid)') is null
       and to_regprocedure('public.catalogo_producto_publico(text,uuid)') is not null then
        alter function public.catalogo_producto_publico(text,uuid)
            rename to catalogo_producto_publico_base_verde;
    end if;
end
$rename_ficha$;

create or replace function public.catalogo_producto_publico(
    p_slug text,
    p_producto_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_producto   jsonb;
begin
    select n.id
      into v_negocio_id
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is null then
        return null;
    end if;

    select jsonb_build_object(
               'id',           p.id,
               'nombre',       p.nombre,
               'categoria',    p.categoria,
               'descripcion',  p.descripcion,
               'precio_venta', p.precio_venta,
               'precio_oferta', p.precio_oferta,
               'precio_cuotas', p.precio_cuotas,
               'cantidad_cuotas', p.cantidad_cuotas,
               'stock_actual', p.stock_actual,
               'imagen_url',   p.imagen_url,
               'codigo',       p.codigo,
               'slug',         p.slug,
               'variantes',    p.variantes,
               'etiquetas',    coalesce(p.etiquetas, '[]'::jsonb),
               'guia_talles',  p.guia_talles
           )
      into v_producto
      from public.productos p
     where p.id = p_producto_id
       and p.negocio_id = v_negocio_id
       and p.activo = true
       and p.stock_actual > 0
       and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date))
       -- FILTRO VERDE
       and (
           p.foto_estado = 'verde'
           or (
               p.foto_estado is null
               and p.foto_actualizada_en is not null
               and p.imagen_url is not null
           )
       );

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- 4. Ficha por slug con filtro verde
do $rename_ficha_slug$
begin
    if to_regprocedure('public.catalogo_producto_publico_por_slug_base_verde(text,text)') is null
       and to_regprocedure('public.catalogo_producto_publico_por_slug(text,text)') is not null then
        alter function public.catalogo_producto_publico_por_slug(text,text)
            rename to catalogo_producto_publico_por_slug_base_verde;
    end if;
end
$rename_ficha_slug$;

create or replace function public.catalogo_producto_publico_por_slug(
    p_slug text,
    p_producto_slug text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_producto   jsonb;
begin
    select n.id
      into v_negocio_id
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is null then
        return null;
    end if

    if p_producto_slug is null or btrim(p_producto_slug) = '' then
        return null;
    end if;

    select jsonb_build_object(
               'id',           p.id,
               'nombre',       p.nombre,
               'categoria',    p.categoria,
               'descripcion',  p.descripcion,
               'precio_venta', p.precio_venta,
               'precio_oferta', p.precio_oferta,
               'precio_cuotas', p.precio_cuotas,
               'cantidad_cuotas', p.cantidad_cuotas,
               'stock_actual', p.stock_actual,
               'imagen_url',   p.imagen_url,
               'codigo',       p.codigo,
               'slug',         p.slug,
               'variantes',    p.variantes,
               'etiquetas',    coalesce(p.etiquetas, '[]'::jsonb),
               'guia_talles',  p.guia_talles
           )
      into v_producto
      from public.productos p
     where p.negocio_id = v_negocio_id
       and p.activo = true
       and p.stock_actual > 0
       and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date))
       and p.slug is not null
       and lower(btrim(p.slug)) = lower(btrim(p_producto_slug))
       -- FILTRO VERDE
       and (
           p.foto_estado = 'verde'
           or (
               p.foto_estado is null
               and p.foto_actualizada_en is not null
               and p.imagen_url is not null
           )
       );

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

revoke all on function public.catalogo_publico(text) from public;
revoke all on function public.catalogo_producto_publico(text, uuid) from public;
revoke all on function public.catalogo_producto_publico_por_slug(text, text) from public;

grant execute on function public.catalogo_publico(text) to anon, authenticated;
grant execute on function public.catalogo_producto_publico(text, uuid) to anon, authenticated;
grant execute on function public.catalogo_producto_publico_por_slug(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;