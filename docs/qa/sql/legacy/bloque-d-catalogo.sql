-- ============================================================================
-- GADU CONTROL · BLOQUE D — CATÁLOGO / PRODUCTOS
-- ============================================================================
-- Contenido: Fases 34, 41, 42, 54, 55, 56, 58, 60, 61, 62, 63, 64, 69, 72, 83 y 93.
-- Orden estricto de ejecución (cada parte asume las anteriores).
-- Pegar COMPLETO en el SQL Editor de Supabase y ejecutar una sola vez.
--
-- Qué habilita:
--   * Etiquetas, ofertas y precio en cuotas en el catálogo público.
--   * Galería de hasta 10 fotos por producto y semáforo interno de fotos.
--   * Productos ocultos con vencimiento (y filtro en las RPC públicas).
--   * Combos, propuestas de combo y sondeos de demanda.
--   * Favoritos anónimos del público y radar de demanda.
--   * Atribución de ventas por link (?ref=) y rol del vendedor.
--   * Testeo orgánico de productos, tráfico del catálogo y paletas.
--
-- Idempotente: CREATE TABLE/INDEX IF NOT EXISTS, ADD COLUMN IF NOT EXISTS,
-- CREATE OR REPLACE FUNCTION, DROP POLICY IF EXISTS.
--
-- Zonas protegidas: NO toca gastos, cash_closures (caja), balance,
-- src/db/syncEngine.ts, la ruta /productos ni NuevoProductoModal.tsx.
-- ============================================================================

-- ============================================================================
-- PARTE 1 — Catálogo autovendible (F34): etiquetas, precio_oferta, instagram_url y RPCs públicas
-- Archivo origen: supabase/migrations/20261216000000_catalogo_autovendible.sql
-- ============================================================================
-- ============================================================================
-- FASE 34 — CATÁLOGO AUTOVENDIBLE (OFERTAS, ETIQUETAS Y CONFIANZA)
-- ============================================================================
-- Aditivo. Agrega etiquetas, precio de oferta, guía de talles e Instagram.
-- ============================================================================

begin;

alter table public.productos
    add column if not exists etiquetas jsonb not null default '[]'::jsonb,
    add column if not exists precio_oferta numeric(12, 2),
    add column if not exists guia_talles text;

alter table public.negocios
    add column if not exists instagram_url text;

comment on column public.productos.etiquetas is
    'Etiquetas comerciales: nuevo, oferta, temporada, mas_vendido.';
comment on column public.productos.precio_oferta is
    'Precio promocional opcional. NULL = sin oferta.';
comment on column public.productos.guia_talles is
    'Guía de talles libre para la ficha pública.';
comment on column public.negocios.instagram_url is
    'Perfil de Instagram que se muestra en el catálogo público.';

-- Negocio público con Instagram.
create or replace function public.catalogo_negocio_json(p_negocio_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio      public.negocios%rowtype;
    v_tel_perfil   text;
    v_logo_url     text;
    v_tel_usuarios text;
begin
    select * into v_negocio
      from public.negocios n
     where n.id = p_negocio_id;

    if not found then
        return null;
    end if;

    select p.telefono, p.foto_url
      into v_tel_perfil, v_logo_url
      from public.profiles p
     where p.id = v_negocio.dueno_id;

    select u.telefono
      into v_tel_usuarios
      from public.usuarios u
     where u.user_id = v_negocio.dueno_id
     order by u.creado_en, u.id
     limit 1;

    return jsonb_build_object(
        'id',             v_negocio.id,
        'nombre_negocio', v_negocio.nombre_negocio,
        'slug',           v_negocio.slug,
        'telefono',       coalesce(v_negocio.telefono, v_tel_perfil, v_tel_usuarios),
        'logo_url',       coalesce(v_negocio.logo_url, v_logo_url),
        'tema_catalogo',  coalesce(v_negocio.tema_catalogo, 'libreta'),
        'instagram_url',  v_negocio.instagram_url
    );
end;
$fn$;

-- Catálogo público.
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
                 p.precio_venta, p.precio_oferta, p.stock_actual,
                 p.imagen_url, p.codigo, p.slug, p.variantes,
                 p.etiquetas, p.guia_talles
            from public.productos p
           where p.negocio_id = v_negocio_id
             and p.activo = true
             and p.stock_actual > 0
           order by p.categoria asc, p.nombre asc
           limit 200
      ) pr;

    return jsonb_build_object(
        'negocio',   public.catalogo_negocio_json(v_negocio_id),
        'productos', v_productos
    );
end;
$fn$;

-- Ficha por UUID.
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
       and p.stock_actual > 0;

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- Ficha por slug legible.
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
    end if;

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
       and p.slug is not null
       and lower(btrim(p.slug)) = lower(btrim(p_producto_slug));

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


-- ============================================================================
-- PARTE 2 — Precio en cuotas (F41): productos.precio_cuotas
-- Archivo origen: supabase/migrations/20261222000000_precio_cuotas.sql
-- ============================================================================
-- ============================================================================
-- FASE 41 — PRECIO EN CUOTAS (SEGUNDO PRECIO DE VENTA)
-- ============================================================================
-- Archivo: supabase/sql/fase41-precio-cuotas.sql
-- Copia formal (idéntica): supabase/migrations/20261222000000_precio_cuotas.sql
--
-- QUÉ HACE (aditivo puro; NO borra datos y NO toca el costo):
--   1. `productos.precio_cuotas numeric(12,2)` — total del plan en cuotas.
--      NULL = el producto sólo se vende al contado.
--      `precio_venta` pasa a leerse como "precio de contado" (mismo dato, mismo
--      nombre: no se migran filas ni cambia ningún contrato existente).
--   2. Las 3 RPC públicas del catálogo suman la clave `precio_cuotas`
--      (13 → 14 claves por producto). Siguen SIN exponer `precio_costo`.
--
-- SEMÁNTICA
--   * `precio_cuotas` es el TOTAL que paga el cliente al financiar, no el monto
--     por cuota. El monto por cuota se deriva: precio_cuotas / cantidad.
--   * No se agrega un CHECK cruzado contra `precio_venta`: con ofertas, el
--     precio en cuotas puede quedar legítimamente entre la oferta y el contado.
--     La regla de negocio (cuotas >= contado) se valida en la UI del editor.
--   * La columna hereda la RLS de `productos` (multi-tenant): no hay políticas
--     nuevas. El trigger F19 sigue protegiendo sólo `precio_costo`.
--
-- SEGURIDAD
--   * Las RPC del catálogo siguen SECURITY DEFINER + search_path fijo, revocadas
--     de PUBLIC y otorgadas a anon/authenticated (el catálogo es público).
--   * El costo NO se agrega al contrato público.
--
-- IDEMPOTENTE: `add column if not exists`, constraint dentro de un bloque
-- protegido, `create or replace` de las funciones. Sin DROP/TRUNCATE/DELETE.
--
-- REQUISITOS: Fases 2.1, 10, 13, 17, 18 y 34 (columnas del catálogo).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. COLUMNA
-- ----------------------------------------------------------------------------
alter table public.productos
    add column if not exists precio_cuotas numeric(12, 2);

comment on column public.productos.precio_cuotas is
    'Precio total del plan en cuotas (no el monto por cuota). NULL = sin precio en cuotas (sólo contado).';

-- Sólo se exige "no negativo". No hay CHECK cruzado con precio_venta a
-- propósito: con una oferta, el precio en cuotas puede quedar entre la oferta
-- y el contado, y un CHECK cruzado bloquearía ediciones válidas de precio.
do $f41$
begin
    if not exists (
        select 1
          from pg_constraint
         where conrelid = 'public.productos'::regclass
           and conname  = 'productos_precio_cuotas_no_negativo'
    ) then
        alter table public.productos
            add constraint productos_precio_cuotas_no_negativo
            check (precio_cuotas is null or precio_cuotas >= 0);
    end if;
end
$f41$;

-- ----------------------------------------------------------------------------
-- 2. CATÁLOGO PÚBLICO: suma `precio_cuotas`
-- ----------------------------------------------------------------------------
-- Listado del catálogo.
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
                 p.stock_actual, p.imagen_url, p.codigo, p.slug, p.variantes,
                 p.etiquetas, p.guia_talles
            from public.productos p
           where p.negocio_id = v_negocio_id
             and p.activo = true
             and p.stock_actual > 0
           order by p.categoria asc, p.nombre asc
           limit 200
      ) pr;

    return jsonb_build_object(
        'negocio',   public.catalogo_negocio_json(v_negocio_id),
        'productos', v_productos
    );
end;
$fn$;

-- Ficha por UUID.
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
       and p.stock_actual > 0;

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- Ficha por slug legible.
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
    end if;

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
       and p.slug is not null
       and lower(btrim(p.slug)) = lower(btrim(p_producto_slug));

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 3. PERMISOS (el catálogo es público; las funciones ya estaban revocadas)
-- ----------------------------------------------------------------------------
revoke all on function public.catalogo_publico(text) from public;
revoke all on function public.catalogo_producto_publico(text, uuid) from public;
revoke all on function public.catalogo_producto_publico_por_slug(text, text) from public;

grant execute on function public.catalogo_publico(text) to anon, authenticated;
grant execute on function public.catalogo_producto_publico(text, uuid) to anon, authenticated;
grant execute on function public.catalogo_producto_publico_por_slug(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- DIAGNÓSTICO (solo lectura)
-- ============================================================================
select 'FASE 41 — PRECIO EN CUOTAS COMPLETA' as resultado;

select column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'productos'
   and column_name in ('precio_venta', 'precio_cuotas', 'precio_costo', 'precio_oferta')
 order by column_name;

select p.proname,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       p.prosecdef as security_definer
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('catalogo_publico', 'catalogo_producto_publico',
                     'catalogo_producto_publico_por_slug')
 order by p.proname;

select count(*) filter (where precio_cuotas is not null) as productos_con_cuotas,
       count(*) as productos_total
  from public.productos;


-- ============================================================================
-- PARTE 3 — Cantidad de cuotas por producto (F42): productos.cantidad_cuotas
-- Archivo origen: supabase/migrations/20261223000000_cantidad_cuotas.sql
-- ============================================================================
-- ============================================================================
-- FASE 42 — CANTIDAD DE CUOTAS POR PRODUCTO (N x $M)
-- ============================================================================
-- Archivo: supabase/sql/fase42-cantidad-cuotas.sql
-- Copia formal (idéntica): supabase/migrations/20261223000000_cantidad_cuotas.sql
--
-- QUÉ HACE (aditivo puro; NO borra datos y NO toca el costo):
--   1. `productos.cantidad_cuotas integer` — cantidad de cuotas del plan (N).
--      El total financiado sigue en `productos.precio_cuotas`; el valor de cada
--      cuota (M) se deriva: M = precio_cuotas / cantidad_cuotas.
--      NULL en ambas columnas = el producto sólo se vende al contado.
--   2. Las 3 RPC públicas del catálogo suman la clave `cantidad_cuotas`
--      (14 → 15 claves por producto). Siguen SIN exponer `precio_costo`.
--
-- SEMÁNTICA
--   * El plan se configura como **N x $M** en el editor: se guarda
--     `cantidad_cuotas = N` y `precio_cuotas = N * M` (invariante de la app).
--   * `cantidad_cuotas` NULL con `precio_cuotas` cargado = fila legada (Fase 41,
--     cuando el plan era 6 fijo). El catálogo cae al total sin inventar N.
--   * No hay CHECK cruzado entre `cantidad_cuotas` y `precio_cuotas`: el editor
--     y el importador garantizan la coherencia y un constraint cruzado
--     rechazaría ajustes parciales válidos (mismo criterio que la Fase 41 con
--     `precio_cuotas >= precio_venta`).
--   * La columna NO es sensible: hereda la RLS de `productos` y se publica en el
--     catálogo. `precio_costo` sigue protegido por el trigger de la Fase 19.
--
-- SEGURIDAD
--   * RPC SECURITY DEFINER + search_path fijo, revocadas de PUBLIC y otorgadas
--     a anon/authenticated (el catálogo es público).
--
-- IDEMPOTENTE: `add column if not exists`, constraint en bloque protegido,
-- `create or replace` de las funciones. Sin DROP/TRUNCATE/DELETE.
--
-- REQUISITOS: Fase 41 (columna `precio_cuotas` y RPC con 14 claves).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. COLUMNA
-- ----------------------------------------------------------------------------
alter table public.productos
    add column if not exists cantidad_cuotas integer;

comment on column public.productos.cantidad_cuotas is
    'Cantidad de cuotas del plan del producto (N). El total está en precio_cuotas; el valor por cuota es precio_cuotas / cantidad_cuotas. NULL = sin plan.';

do $f42$
begin
    if not exists (
        select 1
          from pg_constraint
         where conrelid = 'public.productos'::regclass
           and conname  = 'productos_cantidad_cuotas_positiva'
    ) then
        alter table public.productos
            add constraint productos_cantidad_cuotas_positiva
            check (cantidad_cuotas is null or cantidad_cuotas > 0);
    end if;
end
$f42$;

-- ----------------------------------------------------------------------------
-- 2. CATÁLOGO PÚBLICO: suma `cantidad_cuotas`
-- ----------------------------------------------------------------------------
-- Listado del catálogo.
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
           order by p.categoria asc, p.nombre asc
           limit 200
      ) pr;

    return jsonb_build_object(
        'negocio',   public.catalogo_negocio_json(v_negocio_id),
        'productos', v_productos
    );
end;
$fn$;

-- Ficha por UUID.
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
       and p.stock_actual > 0;

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- Ficha por slug legible.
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
    end if;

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
       and p.slug is not null
       and lower(btrim(p.slug)) = lower(btrim(p_producto_slug));

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 3. PERMISOS
-- ----------------------------------------------------------------------------
revoke all on function public.catalogo_publico(text) from public;
revoke all on function public.catalogo_producto_publico(text, uuid) from public;
revoke all on function public.catalogo_producto_publico_por_slug(text, text) from public;

grant execute on function public.catalogo_publico(text) to anon, authenticated;
grant execute on function public.catalogo_producto_publico(text, uuid) to anon, authenticated;
grant execute on function public.catalogo_producto_publico_por_slug(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- DIAGNÓSTICO (solo lectura)
-- ============================================================================
select 'FASE 42 — CANTIDAD DE CUOTAS COMPLETA' as resultado;

select column_name, data_type, is_nullable
  from information_schema.columns
 where table_schema = 'public'
   and table_name = 'productos'
   and column_name in ('precio_venta', 'precio_cuotas', 'cantidad_cuotas', 'precio_costo')
 order by column_name;

select count(*) filter (where cantidad_cuotas is not null) as productos_con_cantidad,
       count(*) filter (where precio_cuotas is not null) as productos_con_total,
       count(*) as productos_total
  from public.productos;


-- ============================================================================
-- PARTE 4 — Rol del vendedor del link ?ref= (F54)
-- Archivo origen: supabase/migrations/20261226000000_vendedor_rol.sql
-- ============================================================================
-- ============================================================================
-- FASE 54 — ROL DEL VENDEDOR DE UN LINK (?ref=)
-- ============================================================================
-- Hasta ahora el catálogo resolvía nombre y teléfono de cualquier miembro
-- activo, sin distinguir rol. Así, el link de una EMPLEADA se mostraba como
-- "Recomendado por <empleada>" y la consulta iba a SU WhatsApp.
--
-- Regla de negocio:
--   * revendedor → nombre y teléfono públicos (atiende y cobra comisión).
--   * empleado    → NO se muestra públicamente; el WhatsApp va al negocio y la
--                   atribución queda como referencia interna.
--
-- Esta RPC devuelve `{ nombre, telefono, rol }` para que el front decida.
-- Sigue exigiendo que el `p_ref` sea miembro ACTIVO del negocio del slug.
--
-- IDEMPOTENTE: create or replace + revoke/grant. No toca datos ni RLS.
-- ============================================================================

begin;

create or replace function public.catalogo_vendedor_json(
    p_slug text,
    p_ref uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select jsonb_build_object(
        'nombre',   coalesce(
            nullif(btrim(p.nombre), ''),
            nullif(btrim(u.nombre), ''),
            nullif(split_part(coalesce(u.email, ''), '@', 1), '')
        ),
        'telefono', coalesce(p.telefono, u.telefono),
        'rol',      m.rol::text
    )
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = p_ref
       and m.activo = true
      left join public.profiles p
        on p.id = p_ref
      left join lateral (
          select u.telefono, u.nombre, u.email
            from public.usuarios u
           where u.user_id = p_ref
           order by u.creado_en, u.id
           limit 1
      ) u on true
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
       and p_ref is not null
     limit 1
$fn$;

comment on function public.catalogo_vendedor_json(text, uuid) is
    'Vendedor público de un link ?ref=: nombre, teléfono y rol (miembro activo del negocio del slug).';

revoke all on function public.catalogo_vendedor_json(text, uuid) from public;
grant execute on function public.catalogo_vendedor_json(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 5 — Atribución interna de ventas por link (F55)
-- Archivo origen: supabase/migrations/20261227000000_ventas_origen_ref.sql
-- ============================================================================
-- ============================================================================
-- FASE 55 — ATRIBUCIÓN INTERNA DE VENTAS POR LINK (?ref=)
-- ============================================================================
-- Cuando una EMPLEADA comparte un link, la consulta va al negocio (Fase 54).
-- Para que la dueña pueda medir el rendimiento de esos links sin pagar
-- comisiones, la venta guarda `origen_ref` (el uuid del miembro que compartió).
--
-- Reglas:
--   * `ventas.origen_ref` uuid nullable (NULL = venta sin link).
--   * Trigger: si viene, tiene que ser un miembro ACTIVO del MISMO negocio.
--   * Índice `(negocio_id, origen_ref)` para el reporte interno.
--   * NO genera comisiones: `calcular_rendimiento_revendedora` sigue filtrando
--     `rol = 'revendedor'` (una empleada nunca liquida).
--
-- IDEMPOTENTE: add column if not exists, index if not exists, drop/create
-- trigger + create or replace function. No borra datos.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Columna e índice
-- ----------------------------------------------------------------------------
alter table public.ventas
    add column if not exists origen_ref uuid;

create index if not exists idx_ventas_negocio_origen_ref
    on public.ventas (negocio_id, origen_ref)
    where origen_ref is not null;

comment on column public.ventas.origen_ref is
    'Miembro que compartió el link (?ref=) que originó la venta. Atribución interna, sin comisiones.';

-- ----------------------------------------------------------------------------
-- 2. Validación: el ref tiene que ser miembro activo del mismo negocio
-- ----------------------------------------------------------------------------
create or replace function public.ventas_validar_origen_ref()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    if new.origen_ref is null then
        return new;
    end if;

    if not exists (
        select 1
          from public.miembros_negocio m
         where m.negocio_id = new.negocio_id
           and m.usuario_id = new.origen_ref
           and m.activo = true
    ) then
        raise exception
            'El link de origen debe pertenecer a un miembro activo del negocio'
            using errcode = '23514';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_ventas_origen_ref on public.ventas;
create trigger trg_ventas_origen_ref
    before insert or update of origen_ref, negocio_id on public.ventas
    for each row execute function public.ventas_validar_origen_ref();

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 6 — Productos ocultos con vencimiento (F56): oculto, oculto_hasta
-- Archivo origen: supabase/migrations/20261228000000_productos_ocultos.sql
-- ============================================================================
-- ============================================================================
-- FASE 56 — PRODUCTOS OCULTOS CON VENCIMIENTO
-- ============================================================================
-- La dueña (o una empleada) puede ocultar un producto del catálogo público sin
-- borrarlo ni tocar stock/ventas:
--
--   * `oculto = true` + `oculto_hasta = NULL`  → oculto indefinidamente.
--   * `oculto = true` + `oculto_hasta = fecha` → oculto hasta esa fecha
--     (vuelve solo al día siguiente).
--   * `oculto = false`                          → visible (se ignora la fecha).
--
-- El filtro se aplica en las 3 RPC públicas. No cambia stock, ventas, gastos
-- ni el motor de sync. RLS intacta: admin/empleada ya pueden editar productos.
--
-- IDEMPOTENTE: add column if not exists, index if not exists y
-- create or replace de las 3 funciones.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Columnas e índice
-- ----------------------------------------------------------------------------
alter table public.productos
    add column if not exists oculto boolean not null default false;

alter table public.productos
    add column if not exists oculto_hasta date;

create index if not exists idx_productos_oculto
    on public.productos (negocio_id)
    where oculto;

comment on column public.productos.oculto is
    'Si es true, el producto no aparece en el catálogo público.';
comment on column public.productos.oculto_hasta is
    'Fecha hasta la que el producto queda oculto (NULL = indefinido).';

-- ----------------------------------------------------------------------------
-- 2. Catálogo público: filtra ocultos vigentes
-- ----------------------------------------------------------------------------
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
           order by p.categoria asc, p.nombre asc
           limit 200
      ) pr;

    return jsonb_build_object(
        'negocio',   public.catalogo_negocio_json(v_negocio_id),
        'productos', v_productos
    );
end;
$fn$;

-- Ficha por UUID.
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
       and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date));

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- Ficha por slug legible.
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
    end if;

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
       and p.slug is not null
       and lower(btrim(p.slug)) = lower(btrim(p_producto_slug))
       and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date));

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 3. Permisos (idénticos a la Fase 42)
-- ----------------------------------------------------------------------------
revoke all on function public.catalogo_publico(text) from public;
revoke all on function public.catalogo_producto_publico(text, uuid) from public;
revoke all on function public.catalogo_producto_publico_por_slug(text, text) from public;

grant execute on function public.catalogo_publico(text) to anon, authenticated;
grant execute on function public.catalogo_producto_publico(text, uuid) to anon, authenticated;
grant execute on function public.catalogo_producto_publico_por_slug(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 7 — Combos del catálogo (F58)
-- Archivo origen: supabase/migrations/20261230000000_combos_catalogo.sql
-- ============================================================================
-- ============================================================================
-- FASE 58 — COMBOS DEL CATÁLOGO
-- ============================================================================
-- Un combo es una oferta **descriptiva**: agrupa productos con cantidades y un
-- descuento manual. NO crea ventas, NO toca stock, contabilidad ni sync: la
-- clienta ajusta el combo y envía una consulta por WhatsApp.
--
--   * `combos` (negocio, slug, nombre, descripción, imagen, etiqueta,
--     descuento 0..50, activo).
--   * `combo_items` (producto + cantidad + orden).
--   * RLS: admin/empleado crean y editan; revendedor lee; público sólo activos.
--   * RPC `catalogo_combos(slug)` / `catalogo_combo(slug, combo)`: filtran
--     productos inactivos, sin stock u ocultos (Fase 56) y **ocultan el combo
--     si quedan menos de 2 ítems disponibles**.
--
-- IDEMPOTENTE: if not exists, create or replace, drop policy if exists.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Tablas
-- ----------------------------------------------------------------------------
create table if not exists public.combos (
    id             uuid primary key default gen_random_uuid(),
    negocio_id     uuid not null references public.negocios(id) on delete cascade,
    slug           text,
    nombre         text not null,
    descripcion    text,
    imagen_url     text,
    etiqueta       text,
    descuento_pct  numeric(5,2) not null default 0,
    activo         boolean not null default true,
    creado_por     uuid,
    creado_en      timestamptz not null default now(),
    actualizado_en timestamptz not null default now(),
    constraint combos_nombre_valido
        check (char_length(btrim(nombre)) between 1 and 120),
    constraint combos_descuento_valido
        check (descuento_pct >= 0 and descuento_pct <= 50)
);

create table if not exists public.combo_items (
    id          uuid primary key default gen_random_uuid(),
    combo_id    uuid not null references public.combos(id) on delete cascade,
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    producto_id uuid not null references public.productos(id) on delete cascade,
    cantidad    integer not null default 1,
    orden       integer not null default 0,
    constraint combo_items_cantidad_valida
        check (cantidad between 1 and 99),
    constraint combo_items_producto_unico unique (combo_id, producto_id)
);

create index if not exists idx_combos_negocio
    on public.combos (negocio_id) where activo;
create index if not exists idx_combo_items_combo
    on public.combo_items (combo_id);

-- ----------------------------------------------------------------------------
-- 2. Trigger de slug + updated_at
-- ----------------------------------------------------------------------------
create or replace function public.f58_combo_slug()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_base      text;
    v_candidato text;
    v_numero    integer := 1;
begin
    v_base := public.slugify(coalesce(nullif(btrim(new.slug), ''), new.nombre));
    if v_base = '' then
        v_base := 'combo';
    end if;

    v_candidato := v_base;
    while exists (
        select 1
          from public.combos c
         where c.negocio_id = new.negocio_id
           and lower(c.slug) = lower(v_candidato)
           and (new.id is null or c.id <> new.id)
    ) loop
        v_numero := v_numero + 1;
        v_candidato := v_base || '-' || v_numero;
    end loop;

    new.slug := v_candidato;
    new.actualizado_en := now();
    return new;
end;
$fn$;

drop trigger if exists trg_combos_slug on public.combos;
create trigger trg_combos_slug
    before insert or update on public.combos
    for each row execute function public.f58_combo_slug();

comment on table public.combos is
    'Fase 58: combos descriptivos del catálogo (sin stock propio ni ventas).';
comment on column public.combos.descuento_pct is
    'Descuento manual 0..50 aplicado sólo a los ítems base del combo.';

-- ----------------------------------------------------------------------------
-- 3. RLS
-- ----------------------------------------------------------------------------
alter table public.combos enable row level security;
alter table public.combo_items enable row level security;

drop policy if exists combos_select_publico on public.combos;
create policy combos_select_publico on public.combos
    for select using (activo = true);

drop policy if exists combos_select_staff on public.combos;
create policy combos_select_staff on public.combos
    for select using (public.rol_en_negocio(negocio_id) is not null);

drop policy if exists combos_insert_staff on public.combos;
create policy combos_insert_staff on public.combos
    for insert with check (
        public.es_admin_negocio(negocio_id)
        or public.rol_en_negocio(negocio_id) = 'empleado'
    );

drop policy if exists combos_update_staff on public.combos;
create policy combos_update_staff on public.combos
    for update using (
        public.es_admin_negocio(negocio_id)
        or public.rol_en_negocio(negocio_id) = 'empleado'
    )
    with check (
        public.es_admin_negocio(negocio_id)
        or public.rol_en_negocio(negocio_id) = 'empleado'
    );

drop policy if exists combos_delete_admin on public.combos;
create policy combos_delete_admin on public.combos
    for delete using (public.es_admin_negocio(negocio_id));

drop policy if exists combo_items_select on public.combo_items;
create policy combo_items_select on public.combo_items
    for select using (
        public.rol_en_negocio(negocio_id) is not null
        or exists (
            select 1 from public.combos c
             where c.id = combo_items.combo_id and c.activo = true
        )
    );

drop policy if exists combo_items_write_staff on public.combo_items;
create policy combo_items_write_staff on public.combo_items
    for all using (
        public.es_admin_negocio(negocio_id)
        or public.rol_en_negocio(negocio_id) = 'empleado'
    )
    with check (
        public.es_admin_negocio(negocio_id)
        or public.rol_en_negocio(negocio_id) = 'empleado'
    );

-- ----------------------------------------------------------------------------
-- 4. RPC públicas
-- ----------------------------------------------------------------------------
create or replace function public.catalogo_combos(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_combos     jsonb;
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

    select coalesce(jsonb_agg(x.combo order by x.nombre asc), '[]'::jsonb)
      into v_combos
      from (
          select c.nombre,
                 jsonb_build_object(
                     'id',            c.id,
                     'slug',          c.slug,
                     'nombre',        c.nombre,
                     'descripcion',   c.descripcion,
                     'imagen_url',    c.imagen_url,
                     'etiqueta',      c.etiqueta,
                     'descuento_pct', c.descuento_pct,
                     'items',         it.items_json
                 ) as combo
            from public.combos c
            cross join lateral (
                select coalesce(
                           jsonb_agg(
                               jsonb_build_object(
                                   'producto_id',      p.id,
                                   'nombre',           p.nombre,
                                   'categoria',        p.categoria,
                                   'precio_venta',     p.precio_venta,
                                   'precio_oferta',    p.precio_oferta,
                                   'precio_cuotas',    p.precio_cuotas,
                                   'cantidad_cuotas',  p.cantidad_cuotas,
                                   'imagen_url',       p.imagen_url,
                                   'codigo',           p.codigo,
                                   'slug',             p.slug,
                                   'stock_actual',     p.stock_actual,
                                   'cantidad',         ci.cantidad
                               )
                               order by ci.orden asc, p.nombre asc
                           ),
                           '[]'::jsonb
                       ) as items_json
                  from public.combo_items ci
                  join public.productos p on p.id = ci.producto_id
                 where ci.combo_id = c.id
                   and p.activo = true
                   and p.stock_actual > 0
                   and not (
                       p.oculto
                       and (p.oculto_hasta is null or p.oculto_hasta > current_date)
                   )
            ) it
           where c.negocio_id = v_negocio_id
             and c.activo = true
      ) x
     where jsonb_array_length(x.combo->'items') >= 2;

    return jsonb_build_object(
        'negocio', public.catalogo_negocio_json(v_negocio_id),
        'combos',  v_combos
    );
end;
$fn$;

create or replace function public.catalogo_combo(
    p_slug       text,
    p_combo_slug text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_combo      jsonb;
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

    if p_combo_slug is null or btrim(p_combo_slug) = '' then
        return null;
    end if;

    select x.combo
      into v_combo
      from (
          select jsonb_build_object(
                     'id',            c.id,
                     'slug',          c.slug,
                     'nombre',        c.nombre,
                     'descripcion',   c.descripcion,
                     'imagen_url',    c.imagen_url,
                     'etiqueta',      c.etiqueta,
                     'descuento_pct', c.descuento_pct,
                     'items',         it.items_json
                 ) as combo
            from public.combos c
            cross join lateral (
                select coalesce(
                           jsonb_agg(
                               jsonb_build_object(
                                   'producto_id',      p.id,
                                   'nombre',           p.nombre,
                                   'categoria',        p.categoria,
                                   'precio_venta',     p.precio_venta,
                                   'precio_oferta',    p.precio_oferta,
                                   'precio_cuotas',    p.precio_cuotas,
                                   'cantidad_cuotas',  p.cantidad_cuotas,
                                   'imagen_url',       p.imagen_url,
                                   'codigo',           p.codigo,
                                   'slug',             p.slug,
                                   'stock_actual',     p.stock_actual,
                                   'cantidad',         ci.cantidad
                               )
                               order by ci.orden asc, p.nombre asc
                           ),
                           '[]'::jsonb
                       ) as items_json
                  from public.combo_items ci
                  join public.productos p on p.id = ci.producto_id
                 where ci.combo_id = c.id
                   and p.activo = true
                   and p.stock_actual > 0
                   and not (
                       p.oculto
                       and (p.oculto_hasta is null or p.oculto_hasta > current_date)
                   )
            ) it
           where c.negocio_id = v_negocio_id
             and c.activo = true
             and (
                 lower(btrim(c.slug)) = lower(btrim(p_combo_slug))
                 or c.id::text = btrim(p_combo_slug)
             )
      ) x
     where jsonb_array_length(x.combo->'items') >= 2
     limit 1;

    if v_combo is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio', public.catalogo_negocio_json(v_negocio_id),
        'combo',   v_combo
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 5. Permisos
-- ----------------------------------------------------------------------------
revoke all on function public.catalogo_combos(text) from public;
revoke all on function public.catalogo_combo(text, text) from public;
grant execute on function public.catalogo_combos(text) to anon, authenticated;
grant execute on function public.catalogo_combo(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 8 — Favoritos del público (F60)
-- Archivo origen: supabase/migrations/20270101000000_favoritos_publicos.sql
-- ============================================================================
-- ============================================================================
-- FASE 60 — FAVORITOS DEL PÚBLICO (AGREGADOS Y ANÓNIMOS)
-- ============================================================================
-- Cuenta los "corazoncitos" del catálogo de forma **anónima y agregada**:
--   * No guarda IP, cookies, user-agent, user id ni ningún dato personal.
--   * Una fila por producto con el total.
--   * Freno anti-spam: como máximo un incremento por producto cada 3 segundos
--     (freno global, sin identificar visitantes). El cliente además deduplica
--     por producto en `localStorage`.
--
-- RPCs:
--   * `registrar_favorito_publico(slug, producto)` → anon/authenticated.
--   * `catalogo_favoritos_top(slug, límite, umbral)` → tira pública.
--   * `favoritos_ranking(límite)` → sólo admin, para /admin.
--
-- No toca stock, ventas, contabilidad ni sync. IDEMPOTENTE.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Tabla agregada
-- ----------------------------------------------------------------------------
create table if not exists public.favoritos_producto (
    producto_id       uuid primary key references public.productos(id) on delete cascade,
    negocio_id        uuid not null references public.negocios(id) on delete cascade,
    total             integer not null default 0,
    actualizado_en    timestamptz not null default now(),
    ultimo_incremento timestamptz
);

create index if not exists idx_favoritos_negocio_total
    on public.favoritos_producto (negocio_id, total desc);

alter table public.favoritos_producto enable row level security;

comment on table public.favoritos_producto is
    'Fase 60: contador agregado y anónimo de favoritos por producto.';

-- ----------------------------------------------------------------------------
-- 2. Registrar un favorito (público, con freno)
-- ----------------------------------------------------------------------------
create or replace function public.registrar_favorito_publico(
    p_slug        text,
    p_producto_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid;
    v_total   integer;
begin
    select n.id
      into v_negocio
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    -- Sólo productos publicados (activo, con stock y no ocultos).
    if not exists (
        select 1
          from public.productos p
         where p.id = p_producto_id
           and p.negocio_id = v_negocio
           and p.activo = true
           and p.stock_actual > 0
           and not (
               p.oculto
               and (p.oculto_hasta is null or p.oculto_hasta > current_date)
           )
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_publico');
    end if;

    insert into public.favoritos_producto
        (producto_id, negocio_id, total, actualizado_en, ultimo_incremento)
    values
        (p_producto_id, v_negocio, 1, now(), now())
    on conflict (producto_id) do update
        set total             = public.favoritos_producto.total + 1,
            actualizado_en    = now(),
            ultimo_incremento = now()
        where public.favoritos_producto.ultimo_incremento is null
           or public.favoritos_producto.ultimo_incremento < now() - interval '3 seconds';

    select f.total
      into v_total
      from public.favoritos_producto f
     where f.producto_id = p_producto_id;

    return jsonb_build_object(
        'ok', true,
        'total', coalesce(v_total, 0)
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 3. Tira pública "más guardados"
-- ----------------------------------------------------------------------------
create or replace function public.catalogo_favoritos_top(
    p_slug    text,
    p_limite  integer default 8,
    p_umbral  integer default 3
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid;
    v_limite  integer := greatest(1, least(coalesce(p_limite, 8), 20));
    v_umbral  integer := greatest(1, coalesce(p_umbral, 3));
    v_items   jsonb;
begin
    select n.id
      into v_negocio
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return null;
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id',              p.id,
                       'nombre',          p.nombre,
                       'categoria',       p.categoria,
                       'descripcion',     p.descripcion,
                       'precio_venta',    p.precio_venta,
                       'precio_oferta',   p.precio_oferta,
                       'precio_cuotas',   p.precio_cuotas,
                       'cantidad_cuotas', p.cantidad_cuotas,
                       'stock_actual',    p.stock_actual,
                       'imagen_url',      p.imagen_url,
                       'codigo',          p.codigo,
                       'slug',            p.slug,
                       'variantes',       p.variantes,
                       'etiquetas',       coalesce(p.etiquetas, '[]'::jsonb),
                       'guia_talles',     p.guia_talles,
                       'favoritos',       f.total
                   )
                   order by f.total desc, p.nombre asc
               ),
               '[]'::jsonb
           )
      into v_items
      from public.favoritos_producto f
      join public.productos p on p.id = f.producto_id
     where f.negocio_id = v_negocio
       and f.total >= v_umbral
       and p.activo = true
       and p.stock_actual > 0
       and not (
           p.oculto
           and (p.oculto_hasta is null or p.oculto_hasta > current_date)
       )
     limit v_limite;

    return jsonb_build_object(
        'negocio',   public.catalogo_negocio_json(v_negocio),
        'productos', v_items
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 4. Ranking para /admin (sólo la dueña)
-- ----------------------------------------------------------------------------
create or replace function public.favoritos_ranking(
    p_limite integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_negocio uuid;
    v_limite  integer := greatest(1, least(coalesce(p_limite, 20), 100));
    v_items   jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id
      into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'producto_id',   p.id,
                       'nombre',        p.nombre,
                       'categoria',     p.categoria,
                       'imagen_url',    p.imagen_url,
                       'precio_venta',  p.precio_venta,
                       'stock_actual',  p.stock_actual,
                       'activo',        p.activo,
                       'oculto',        p.oculto,
                       'favoritos',     f.total
                   )
                   order by f.total desc, p.nombre asc
               ),
               '[]'::jsonb
           )
      into v_items
      from public.favoritos_producto f
      join public.productos p on p.id = f.producto_id
     where f.negocio_id = v_negocio
     limit v_limite;

    return jsonb_build_object(
        'ok',      true,
        'negocio_id', v_negocio,
        'productos',  v_items
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 5. Permisos
-- ----------------------------------------------------------------------------
revoke all on function public.registrar_favorito_publico(text, uuid) from public;
revoke all on function public.catalogo_favoritos_top(text, integer, integer) from public;
revoke all on function public.favoritos_ranking(integer) from public;

grant execute on function public.registrar_favorito_publico(text, uuid) to anon, authenticated;
grant execute on function public.catalogo_favoritos_top(text, integer, integer) to anon, authenticated;
grant execute on function public.favoritos_ranking(integer) to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 9 — Radar de demanda (F61): búsquedas sin resultado y stock quieto
-- Archivo origen: supabase/migrations/20270102000000_radar_demanda.sql
-- ============================================================================
-- ============================================================================
-- FASE 61 — RADAR DE DEMANDA (BÚSQUEDAS SIN RESULTADO + STOCK QUIETO)
-- ============================================================================
-- Señales comerciales para la dueña, sin datos personales del visitante:
--
--   * `demanda_busquedas`: términos que el público buscó y **no** dieron
--     resultados (0). Se guardan el texto saneado, cuántas veces y la última
--     vez. Sin IP, cookies, user-agent ni user id.
--   * Freno anti-spam: un término suma como máximo 1 vez cada 10 minutos.
--   * `radar_busquedas(límite)` y `radar_stock_quieto(días)` son **sólo admin**.
--   * Stock quieto: productos activos, no ocultos, con stock > 0 y sin ventas
--     en los últimos N días (default 45). Solo lectura: no toca contabilidad
--     ni el motor de sync.
--
-- IDEMPOTENTE.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Tabla agregada
-- ----------------------------------------------------------------------------
create table if not exists public.demanda_busquedas (
    id          uuid primary key default gen_random_uuid(),
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    texto       text not null,
    texto_norm  text not null,
    resultados  integer not null default 0,
    veces       integer not null default 1,
    ultima_vez  timestamptz not null default now(),
    creado_en   timestamptz not null default now(),
    unique (negocio_id, texto_norm)
);

create index if not exists idx_demanda_busquedas_negocio
    on public.demanda_busquedas (negocio_id, veces desc, ultima_vez desc);

alter table public.demanda_busquedas enable row level security;

comment on table public.demanda_busquedas is
    'Fase 61: búsquedas sin resultado, agregadas y anónimas (sin datos del visitante).';

-- ----------------------------------------------------------------------------
-- 2. Registrar una búsqueda sin resultado (público, con freno de 10 min)
-- ----------------------------------------------------------------------------
create or replace function public.registrar_busqueda_publica(
    p_slug       text,
    p_texto      text,
    p_resultados integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio    uuid;
    v_texto      text;
    v_norm       text;
    v_veces      integer;
    v_insertado  boolean := false;
begin
    -- R1: sólo se registran búsquedas SIN resultados.
    if coalesce(p_resultados, 0) > 0 then
        return jsonb_build_object('ok', true, 'registrada', false, 'motivo', 'con_resultados');
    end if;

    -- Saneo: sin control ni HTML, espacios colapsados, tope 80.
    v_texto := btrim(
        regexp_replace(
            regexp_replace(coalesce(p_texto, ''), '[[:cntrl:]<>]', ' ', 'g'),
            '\s+', ' ', 'g'
        )
    );

    if v_texto = '' or char_length(v_texto) < 2 then
        return jsonb_build_object('ok', false, 'motivo', 'texto_invalido');
    end if;

    v_texto := left(v_texto, 80);
    v_norm := lower(
        translate(
            v_texto,
            'áéíóúüñÁÉÍÓÚÜÑ',
            'aeiouunAEIOUUN'
        )
    );

    select n.id
      into v_negocio
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    insert into public.demanda_busquedas
        (negocio_id, texto, texto_norm, resultados, veces, ultima_vez)
    values
        (v_negocio, v_texto, v_norm, 0, 1, now())
    on conflict (negocio_id, texto_norm) do nothing;

    if found then
        v_insertado := true;
        v_veces := 1;
    else
        update public.demanda_busquedas d
           set veces      = d.veces + 1,
               texto      = v_texto,
               resultados = 0,
               ultima_vez = now()
         where d.negocio_id = v_negocio
           and d.texto_norm = v_norm
           and d.ultima_vez < now() - interval '10 minutes'
        returning d.veces into v_veces;

        if v_veces is not null then
            v_insertado := true;
        else
            select d.veces into v_veces
              from public.demanda_busquedas d
             where d.negocio_id = v_negocio
               and d.texto_norm = v_norm;
        end if;
    end if;

    return jsonb_build_object(
        'ok', true,
        'registrada', v_insertado,
        'veces', coalesce(v_veces, 0)
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 3. Radar de búsquedas (sólo dueña)
-- ----------------------------------------------------------------------------
create or replace function public.radar_busquedas(
    p_limite integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_negocio uuid;
    v_limite  integer := greatest(1, least(coalesce(p_limite, 20), 50));
    v_items   jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id
      into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'texto',      d.texto,
                       'veces',      d.veces,
                       'ultima_vez', d.ultima_vez
                   )
                   order by d.veces desc, d.ultima_vez desc
               ),
               '[]'::jsonb
           )
      into v_items
      from (
          select d.texto, d.veces, d.ultima_vez
            from public.demanda_busquedas d
           where d.negocio_id = v_negocio
           order by d.veces desc, d.ultima_vez desc
           limit v_limite
      ) d;

    return jsonb_build_object('ok', true, 'busquedas', v_items);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 4. Stock quieto (sólo dueña): sin ventas en N días
-- ----------------------------------------------------------------------------
create or replace function public.radar_stock_quieto(
    p_dias   integer default 45,
    p_limite integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_negocio uuid;
    v_dias    integer := greatest(1, least(coalesce(p_dias, 45), 365));
    v_limite  integer := greatest(1, least(coalesce(p_limite, 50), 200));
    v_items   jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id
      into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'producto_id',   p.id,
                       'nombre',        p.nombre,
                       'categoria',     p.categoria,
                       'imagen_url',    p.imagen_url,
                       'precio_venta',  p.precio_venta,
                       'stock_actual',  p.stock_actual,
                       'creado_en',     p.created_at
                   )
                   order by p.stock_actual desc, p.nombre asc
               ),
               '[]'::jsonb
           )
      into v_items
      from (
          select p.id, p.nombre, p.categoria, p.imagen_url, p.precio_venta,
                 p.stock_actual, p.created_at
            from public.productos p
           where p.negocio_id = v_negocio
             and p.activo = true
             and p.stock_actual > 0
             and not (
                 p.oculto
                 and (p.oculto_hasta is null or p.oculto_hasta > current_date)
             )
             and not exists (
                 select 1
                   from public.venta_items vi
                   join public.ventas v on v.id = vi.venta_id
                  where vi.producto_id = p.id
                    and v.negocio_id = v_negocio
                    and coalesce(v.estado, 'activa') <> 'cancelada'
                    and v.fecha >= now() - make_interval(days => v_dias)
             )
           order by p.stock_actual desc, p.nombre asc
           limit v_limite
      ) p;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'productos', v_items
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 5. Permisos
-- ----------------------------------------------------------------------------
revoke all on function public.registrar_busqueda_publica(text, text, integer) from public;
revoke all on function public.radar_busquedas(integer) from public;
revoke all on function public.radar_stock_quieto(integer, integer) from public;

grant execute on function public.registrar_busqueda_publica(text, text, integer) to anon, authenticated;
grant execute on function public.radar_busquedas(integer) to authenticated;
grant execute on function public.radar_stock_quieto(integer, integer) to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 10 — Galería de hasta 10 fotos por producto (F62): productos.imagenes
-- Archivo origen: supabase/migrations/20270103000000_galeria_productos.sql
-- ============================================================================
-- ============================================================================
-- FASE 62 — GALERÍA DE HASTA 10 FOTOS POR PRODUCTO
-- ============================================================================
-- Agrega `productos.imagenes` (JSONB array de URLs) manteniendo
-- `imagen_url` como foto principal. Las 3 RPC públicas devuelven también
-- `imagenes`; los productos viejos se backfillean con su foto principal.
--
-- Reglas:
--   * `imagenes` es un array de strings (máximo 10).
--   * `imagen_url` sigue siendo la principal; el cliente la mantiene en la
--     primera posición de `imagenes`.
--   * Sin SQL de contabilidad ni cambios en ventas/sync.
--
-- IDEMPOTENTE.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Columna + backfill + tope
-- ----------------------------------------------------------------------------
alter table public.productos
    add column if not exists imagenes jsonb not null default '[]'::jsonb;

comment on column public.productos.imagenes is
    'Galería del producto (array de URLs, máximo 10). La principal sigue en imagen_url.';

-- Backfill: la foto principal pasa a ser la primera de la galería.
update public.productos
   set imagenes = jsonb_build_array(imagen_url)
 where jsonb_array_length(imagenes) = 0
   and imagen_url is not null
   and btrim(imagen_url) <> '';

alter table public.productos
    drop constraint if exists productos_imagenes_tope;
alter table public.productos
    add constraint productos_imagenes_tope
    check (
        jsonb_typeof(imagenes) = 'array'
        and jsonb_array_length(imagenes) <= 10
    );

-- ----------------------------------------------------------------------------
-- 2. Catálogo público: incluye la galería
-- ----------------------------------------------------------------------------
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
                       'imagenes',     coalesce(pr.imagenes, '[]'::jsonb),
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
                 p.cantidad_cuotas, p.stock_actual, p.imagen_url, p.imagenes,
                 p.codigo, p.slug, p.variantes, p.etiquetas, p.guia_talles
            from public.productos p
           where p.negocio_id = v_negocio_id
             and p.activo = true
             and p.stock_actual > 0
             and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date))
           order by p.categoria asc, p.nombre asc
           limit 200
      ) pr;

    return jsonb_build_object(
        'negocio',   public.catalogo_negocio_json(v_negocio_id),
        'productos', v_productos
    );
end;
$fn$;

-- Ficha por UUID.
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
               'imagenes',     coalesce(p.imagenes, '[]'::jsonb),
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
       and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date));

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- Ficha por slug legible.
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
    end if;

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
               'imagenes',     coalesce(p.imagenes, '[]'::jsonb),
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
       and p.slug is not null
       and lower(btrim(p.slug)) = lower(btrim(p_producto_slug))
       and not (p.oculto and (p.oculto_hasta is null or p.oculto_hasta > current_date));

    if v_producto is null then
        return null;
    end if;

    return jsonb_build_object(
        'negocio',  public.catalogo_negocio_json(v_negocio_id),
        'producto', v_producto
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 3. Permisos
-- ----------------------------------------------------------------------------
revoke all on function public.catalogo_publico(text) from public;
revoke all on function public.catalogo_producto_publico(text, uuid) from public;
revoke all on function public.catalogo_producto_publico_por_slug(text, text) from public;

grant execute on function public.catalogo_publico(text) to anon, authenticated;
grant execute on function public.catalogo_producto_publico(text, uuid) to anon, authenticated;
grant execute on function public.catalogo_producto_publico_por_slug(text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 11 — Semáforo interno de fotos (F63)
-- Archivo origen: supabase/migrations/20270104000000_semaforo_fotos.sql
-- ============================================================================
-- ============================================================================
-- FASE 63 — SEMÁFORO INTERNO DE FOTOS
-- ============================================================================
-- Estado manual de revisión de fotos por producto (sólo editor interno):
--   * `foto_estado`: NULL = automático, o 'rojo' | 'amarillo' | 'verde'.
--   * `foto_actualizada_en`: cuándo se subió/cambió la foto desde la app.
--
-- Reglas automáticas en el cliente:
--   * sin foto                     → rojo
--   * foto previa sin timestamp    → amarillo
--   * foto subida/cambiada         → verde
--   * manual rojo/amarillo/verde   → gana sobre lo automático
--
-- Las RPC públicas NO exponen estas columnas (siguen con su lista explícita
-- de campos). No toca contabilidad ni el motor de sync.
--
-- IDEMPOTENTE.
-- ============================================================================

begin;

alter table public.productos
    add column if not exists foto_estado text;

alter table public.productos
    add column if not exists foto_actualizada_en timestamptz;

alter table public.productos
    drop constraint if exists productos_foto_estado_valido;
alter table public.productos
    add constraint productos_foto_estado_valido
    check (
        foto_estado is null
        or foto_estado in ('rojo', 'amarillo', 'verde')
    );

comment on column public.productos.foto_estado is
    'Semáforo interno de fotos: NULL automático, o rojo/amarillo/verde manual.';
comment on column public.productos.foto_actualizada_en is
    'Fecha en que se subió/cambió la foto desde la app (para el verde automático).';

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 12 — Guardado atómico de combos + sondeos de demanda (F64)
-- Archivo origen: supabase/migrations/20270105000000_guardar_combo_sondeos.sql
-- ============================================================================
-- ============================================================================
-- FASE 64 — GUARDADO ATÓMICO DE COMBOS + SONDEOS DE DEMANDA (F3b)
-- ============================================================================
-- 1) `guardar_combo`: crea/edita el combo y reemplaza sus ítems en UNA sola
--    transacción (sin estados parciales). Valida permiso, negocio e ítems.
-- 2) Sondeos de demanda: pregunta + 2..6 opciones activas por negocio, votos
--    agregados y anónimos (sin IP, cookies ni user id del visitante).
--
-- No toca contabilidad ni el motor de sync.
-- IDEMPOTENTE.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Guardado atómico de combos
-- ----------------------------------------------------------------------------
create or replace function public.guardar_combo(
    p_id            uuid,
    p_negocio_id    uuid,
    p_nombre        text,
    p_descripcion   text,
    p_imagen_url    text,
    p_etiqueta      text,
    p_descuento_pct numeric,
    p_activo        boolean,
    p_items         jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self   uuid := auth.uid();
    v_id     uuid;
    v_nombre text := btrim(coalesce(p_nombre, ''));
    v_desc   text := nullif(btrim(coalesce(p_descripcion, '')), '');
    v_img    text := nullif(btrim(coalesce(p_imagen_url, '')), '');
    v_eti    text := nullif(btrim(coalesce(p_etiqueta, '')), '');
    v_desc_pct numeric := greatest(0, least(50, coalesce(p_descuento_pct, 0)));
begin
    if v_self is null then
        raise exception 'Iniciá sesión para guardar combos.' using errcode = '42501';
    end if;
    if p_negocio_id is null then
        raise exception 'Falta el negocio del combo.' using errcode = '22023';
    end if;
    if not (
        public.es_admin_negocio(p_negocio_id)
        or public.rol_en_negocio(p_negocio_id) = 'empleado'
    ) then
        raise exception 'No tenés permiso para guardar este combo.' using errcode = '42501';
    end if;
    if v_nombre = '' or char_length(v_nombre) > 120 then
        raise exception 'El nombre del combo es obligatorio (máx. 120).' using errcode = '22023';
    end if;
    if v_desc is not null and char_length(v_desc) > 500 then
        raise exception 'La descripción es demasiado larga.' using errcode = '22023';
    end if;
    if p_items is null or jsonb_typeof(p_items) <> 'array' then
        raise exception 'El combo necesita una lista de productos.' using errcode = '22023';
    end if;
    if jsonb_array_length(p_items) < 2 or jsonb_array_length(p_items) > 20 then
        raise exception 'El combo necesita entre 2 y 20 productos.' using errcode = '22023';
    end if;
    if exists (
        select 1
          from jsonb_array_elements(p_items) e
         where jsonb_typeof(e) <> 'object'
            or not (e ? 'producto_id')
            or not (e ? 'cantidad')
            or (e->>'producto_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
            or coalesce((e->>'cantidad')::int, 0) not between 1 and 99
    ) then
        raise exception 'Hay un producto o cantidad inválida en el combo.' using errcode = '22023';
    end if;
    if (
        select count(distinct e->>'producto_id')
          from jsonb_array_elements(p_items) e
    ) <> jsonb_array_length(p_items) then
        raise exception 'No se puede repetir un producto en el combo.' using errcode = '22023';
    end if;
    if exists (
        select 1
          from jsonb_array_elements(p_items) e
          left join public.productos p on p.id::text = e->>'producto_id'
         where p.id is null or p.negocio_id <> p_negocio_id
    ) then
        raise exception 'Todos los productos del combo deben ser de tu negocio.' using errcode = '22023';
    end if;

    if p_id is null then
        insert into public.combos (
            negocio_id, nombre, descripcion, imagen_url, etiqueta,
            descuento_pct, activo, creado_por, actualizado_en
        ) values (
            p_negocio_id, v_nombre, v_desc, v_img, v_eti,
            v_desc_pct, coalesce(p_activo, true), v_self, now()
        )
        returning id into v_id;
    else
        update public.combos
           set nombre = v_nombre,
               descripcion = v_desc,
               imagen_url = v_img,
               etiqueta = v_eti,
               descuento_pct = v_desc_pct,
               activo = coalesce(p_activo, true),
               actualizado_en = now()
         where id = p_id
           and negocio_id = p_negocio_id
        returning id into v_id;

        if v_id is null then
            raise exception 'No tenés permiso para editar este combo.' using errcode = '42501';
        end if;

        delete from public.combo_items where combo_id = v_id;
    end if;

    insert into public.combo_items (
        combo_id, negocio_id, producto_id, cantidad, orden
    )
    select
        v_id,
        p_negocio_id,
        (e->>'producto_id')::uuid,
        greatest(1, least(99, coalesce((e->>'cantidad')::int, 1))),
        (ord - 1)::int
      from jsonb_array_elements(p_items) with ordinality as t(e, ord);

    return jsonb_build_object('ok', true, 'id', v_id);
exception
    when unique_violation then
        raise exception 'No se pudo guardar el combo: producto repetido.' using errcode = '22023';
end;
$fn$;

revoke all on function public.guardar_combo(uuid, uuid, text, text, text, text, numeric, boolean, jsonb) from public;
grant execute on function public.guardar_combo(uuid, uuid, text, text, text, text, numeric, boolean, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Sondeos de demanda
-- ----------------------------------------------------------------------------
create table if not exists public.demanda_sondeos (
    id             uuid primary key default gen_random_uuid(),
    negocio_id     uuid not null references public.negocios(id) on delete cascade,
    pregunta       text not null,
    opciones       jsonb not null,
    votos          jsonb not null,
    activo         boolean not null default true,
    creado_en      timestamptz not null default now(),
    actualizado_en timestamptz not null default now(),
    constraint demanda_sondeos_opciones_validas
        check (
            jsonb_typeof(opciones) = 'array'
            and jsonb_array_length(opciones) between 2 and 6
        ),
    constraint demanda_sondeos_votos_validos
        check (
            jsonb_typeof(votos) = 'array'
            and jsonb_array_length(votos) = jsonb_array_length(opciones)
        )
);

create unique index if not exists idx_demanda_sondeos_activo
    on public.demanda_sondeos (negocio_id)
    where activo;

alter table public.demanda_sondeos enable row level security;
revoke all on public.demanda_sondeos from anon, authenticated;

comment on table public.demanda_sondeos is
    'Fase 64: sondeos de demanda con votos agregados y anónimos.';

-- Guardar/editar/cerrar un sondeo (sólo la dueña).
create or replace function public.guardar_sondeo(
    p_id          uuid,
    p_negocio_id  uuid,
    p_pregunta    text,
    p_opciones    jsonb,
    p_activo      boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self     uuid := auth.uid();
    v_id       uuid;
    v_pregunta text := btrim(coalesce(p_pregunta, ''));
    v_opciones jsonb := p_opciones;
begin
    if v_self is null then
        raise exception 'Iniciá sesión para guardar sondeos.' using errcode = '42501';
    end if;
    if p_negocio_id is null or not public.es_admin_negocio(p_negocio_id) then
        raise exception 'Sólo la dueña puede crear sondeos.' using errcode = '42501';
    end if;

    if p_id is not null then
        if not exists (
            select 1 from public.demanda_sondeos
             where id = p_id and negocio_id = p_negocio_id
        ) then
            raise exception 'No tenés permiso para editar este sondeo.' using errcode = '42501';
        end if;

        -- Cerrar/abrir sin cambiar pregunta ni opciones.
        if v_pregunta = '' and v_opciones is null then
            update public.demanda_sondeos
               set activo = coalesce(p_activo, false),
                   actualizado_en = now()
             where id = p_id and negocio_id = p_negocio_id
            returning id into v_id;
            return jsonb_build_object('ok', true, 'id', v_id);
        end if;
    end if;

    if char_length(v_pregunta) < 5 or char_length(v_pregunta) > 200 then
        raise exception 'La pregunta debe tener entre 5 y 200 caracteres.' using errcode = '22023';
    end if;
    if v_opciones is null
       or jsonb_typeof(v_opciones) <> 'array'
       or jsonb_array_length(v_opciones) not between 2 and 6 then
        raise exception 'El sondeo necesita entre 2 y 6 opciones.' using errcode = '22023';
    end if;
    if exists (
        select 1
          from jsonb_array_elements_text(v_opciones) o
         where btrim(o) = '' or char_length(btrim(o)) > 80
    ) then
        raise exception 'Cada opción debe tener entre 1 y 80 caracteres.' using errcode = '22023';
    end if;

    if coalesce(p_activo, true) then
        update public.demanda_sondeos
           set activo = false,
               actualizado_en = now()
         where negocio_id = p_negocio_id
           and activo
           and (p_id is null or id <> p_id);
    end if;

    if p_id is null then
        insert into public.demanda_sondeos (
            negocio_id, pregunta, opciones, votos, activo
        ) values (
            p_negocio_id,
            v_pregunta,
            v_opciones,
            (select jsonb_agg(0) from jsonb_array_elements(v_opciones)),
            coalesce(p_activo, true)
        )
        returning id into v_id;
    else
        update public.demanda_sondeos
           set pregunta = v_pregunta,
               opciones = v_opciones,
               votos = (select jsonb_agg(0) from jsonb_array_elements(v_opciones)),
               activo = coalesce(p_activo, true),
               actualizado_en = now()
         where id = p_id
           and negocio_id = p_negocio_id
        returning id into v_id;
    end if;

    return jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;

revoke all on function public.guardar_sondeo(uuid, uuid, text, jsonb, boolean) from public;
grant execute on function public.guardar_sondeo(uuid, uuid, text, jsonb, boolean) to authenticated;

-- Cerrar un sondeo (sólo la dueña).
create or replace function public.cerrar_sondeo(
    p_id         uuid,
    p_negocio_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
begin
    if v_self is null then
        raise exception 'Iniciá sesión.' using errcode = '42501';
    end if;
    if p_negocio_id is null or not public.es_admin_negocio(p_negocio_id) then
        raise exception 'Sólo la dueña puede cerrar sondeos.' using errcode = '42501';
    end if;

    update public.demanda_sondeos
       set activo = false,
           actualizado_en = now()
     where id = p_id
       and negocio_id = p_negocio_id;

    if not found then
        raise exception 'No encontramos el sondeo.' using errcode = 'P0002';
    end if;
    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.cerrar_sondeo(uuid, uuid) from public;
grant execute on function public.cerrar_sondeo(uuid, uuid) to authenticated;

-- Sondeo activo para la vidriera pública.
create or replace function public.catalogo_sondeo_activo(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_sondeo     record;
    v_opciones   jsonb;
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

    select id, pregunta, opciones, votos
      into v_sondeo
      from public.demanda_sondeos
     where negocio_id = v_negocio_id
       and activo
     order by creado_en desc
     limit 1;

    if not found then
        return null;
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'texto', o.value,
                       'votos', coalesce((v_sondeo.votos->>((o.ord - 1)::text))::int, 0)
                   )
                   order by o.ord
               ),
               '[]'::jsonb
           )
      into v_opciones
      from jsonb_array_elements_text(v_sondeo.opciones) with ordinality as o(value, ord);

    return jsonb_build_object(
        'id', v_sondeo.id,
        'pregunta', v_sondeo.pregunta,
        'opciones', v_opciones,
        'total', coalesce(
            (select sum(x::int) from jsonb_array_elements_text(v_sondeo.votos) as t(x)),
            0
        )
    );
end;
$fn$;

revoke all on function public.catalogo_sondeo_activo(text) from public;
grant execute on function public.catalogo_sondeo_activo(text) to anon, authenticated;

-- Votar (público, agregado y anónimo).
create or replace function public.votar_sondeo(
    p_sondeo_id uuid,
    p_opcion    integer
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_pregunta text;
    v_opciones jsonb;
    v_votos    jsonb;
begin
    select pregunta, opciones, votos
      into v_pregunta, v_opciones, v_votos
      from public.demanda_sondeos
     where id = p_sondeo_id
       and activo
     for update;

    if not found then
        raise exception 'El sondeo no está disponible.' using errcode = 'P0002';
    end if;

    if p_opcion is null or p_opcion < 0 or p_opcion >= jsonb_array_length(v_opciones) then
        raise exception 'Opción inválida.' using errcode = '22023';
    end if;

    v_votos := jsonb_set(
        v_votos,
        array[p_opcion::text],
        to_jsonb(coalesce((v_votos->>p_opcion::text)::int, 0) + 1),
        false
    );

    update public.demanda_sondeos
       set votos = v_votos,
           actualizado_en = now()
     where id = p_sondeo_id;

    return jsonb_build_object('ok', true, 'votos', v_votos);
end;
$fn$;

revoke all on function public.votar_sondeo(uuid, integer) from public;
grant execute on function public.votar_sondeo(uuid, integer) to anon, authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 13 — Testeo orgánico de productos (F69)
-- Archivo origen: supabase/migrations/20270110000000_testeo_productos.sql
-- ============================================================================
-- ============================================================================
-- FASE 69 — TESTEO ORGÁNICO DE PRODUCTOS
-- ============================================================================
-- La dueña activa 1..5 productos con una consigna. El público reacciona con
-- corazón / fueguito / compartir y puede dejar un mensaje privado de hasta 140
-- caracteres. Todo pasa por RPC: las tablas no tienen escritura pública.
--
-- Privacidad: los mensajes sólo los lee la dueña del negocio (y service_role).
-- Métricas: conteos agregados por producto; ningún dato personal del visitante.
--
-- No toca gastos, caja, balance ni sync. IDEMPOTENTE.
-- ============================================================================

begin;

create table if not exists public.testeos (
    id          uuid primary key default gen_random_uuid(),
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    pregunta    text not null,
    activo      boolean not null default true,
    creado_en   timestamptz not null default now(),
    actualizado_en timestamptz not null default now(),
    constraint testeos_pregunta_largo check (char_length(btrim(pregunta)) between 5 and 140)
);

create unique index if not exists idx_testeos_activo
    on public.testeos (negocio_id)
    where activo;

create table if not exists public.testeo_items (
    id          uuid primary key default gen_random_uuid(),
    testeo_id   uuid not null references public.testeos(id) on delete cascade,
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    producto_id uuid not null references public.productos(id) on delete cascade,
    orden       integer not null default 0,
    constraint testeo_items_unico unique (testeo_id, producto_id)
);

create table if not exists public.testeo_reacciones (
    id          uuid primary key default gen_random_uuid(),
    testeo_id   uuid not null references public.testeos(id) on delete cascade,
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    producto_id uuid not null references public.productos(id) on delete cascade,
    tipo        text not null check (tipo in ('corazon', 'fuego', 'compartido')),
    clave_hash  text not null,
    creado_en   timestamptz not null default now(),
    constraint testeo_reacciones_unico unique (testeo_id, producto_id, tipo, clave_hash)
);

create table if not exists public.testeo_mensajes (
    id          uuid primary key default gen_random_uuid(),
    testeo_id   uuid not null references public.testeos(id) on delete cascade,
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    producto_id uuid not null references public.productos(id) on delete cascade,
    mensaje     text not null,
    clave_hash  text not null,
    creado_en   timestamptz not null default now(),
    constraint testeo_mensajes_largo check (char_length(mensaje) between 1 and 140)
);

alter table public.testeos enable row level security;
alter table public.testeo_items enable row level security;
alter table public.testeo_reacciones enable row level security;
alter table public.testeo_mensajes enable row level security;

drop policy if exists testeos_admin on public.testeos;
create policy testeos_admin on public.testeos
    for all using (public.es_admin_negocio(negocio_id) or public.es_superadmin())
    with check (public.es_admin_negocio(negocio_id) or public.es_superadmin());

drop policy if exists testeo_items_admin on public.testeo_items;
create policy testeo_items_admin on public.testeo_items
    for all using (public.es_admin_negocio(negocio_id) or public.es_superadmin())
    with check (public.es_admin_negocio(negocio_id) or public.es_superadmin());

drop policy if exists testeo_reacciones_admin on public.testeo_reacciones;
create policy testeo_reacciones_admin on public.testeo_reacciones
    for all using (public.es_admin_negocio(negocio_id) or public.es_superadmin())
    with check (public.es_admin_negocio(negocio_id) or public.es_superadmin());

drop policy if exists testeo_mensajes_admin on public.testeo_mensajes;
create policy testeo_mensajes_admin on public.testeo_mensajes
    for all using (public.es_admin_negocio(negocio_id) or public.es_superadmin())
    with check (public.es_admin_negocio(negocio_id) or public.es_superadmin());

-- Sin acceso directo: todo por RPC.
revoke all on public.testeos, public.testeo_items,
    public.testeo_reacciones, public.testeo_mensajes
    from anon, authenticated;

-- ----------------------------------------------------------------------------
-- Dueña: activar / cerrar testeo
-- ----------------------------------------------------------------------------
create or replace function public.guardar_testeo(
    p_id          uuid,
    p_negocio_id  uuid,
    p_pregunta    text,
    p_productos   uuid[],
    p_activo      boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self   uuid := auth.uid();
    v_id     uuid;
    v_pregunta text := btrim(coalesce(p_pregunta, ''));
    v_total  integer;
begin
    if v_self is null then
        raise exception 'Iniciá sesión.' using errcode = '42501';
    end if;
    if p_negocio_id is null or not public.es_admin_negocio(p_negocio_id) then
        raise exception 'Sólo la dueña puede configurar el testeo.' using errcode = '42501';
    end if;
    if char_length(v_pregunta) < 5 or char_length(v_pregunta) > 140 then
        raise exception 'La consigna debe tener entre 5 y 140 caracteres.' using errcode = '22023';
    end if;

    v_total := coalesce(array_length(p_productos, 1), 0);
    if v_total < 1 or v_total > 5 then
        raise exception 'Elegí entre 1 y 5 productos para testear.' using errcode = '22023';
    end if;
    if (select count(distinct p) from unnest(p_productos) p) <> v_total then
        raise exception 'No repitas productos en el testeo.' using errcode = '22023';
    end if;
    if exists (
        select 1 from unnest(p_productos) p
         left join public.productos prod on prod.id = p
         where prod.id is null or prod.negocio_id <> p_negocio_id
    ) then
        raise exception 'Todos los productos deben ser de tu negocio.' using errcode = '22023';
    end if;

    if coalesce(p_activo, true) then
        update public.testeos
           set activo = false, actualizado_en = now()
         where negocio_id = p_negocio_id
           and activo
           and (p_id is null or id <> p_id);
    end if;

    if p_id is null then
        insert into public.testeos (negocio_id, pregunta, activo)
        values (p_negocio_id, v_pregunta, coalesce(p_activo, true))
        returning id into v_id;
    else
        update public.testeos
           set pregunta = v_pregunta,
               activo = coalesce(p_activo, true),
               actualizado_en = now()
         where id = p_id and negocio_id = p_negocio_id
        returning id into v_id;
        if v_id is null then
            raise exception 'No encontramos el testeo.' using errcode = 'P0002';
        end if;
        delete from public.testeo_items where testeo_id = v_id;
    end if;

    insert into public.testeo_items (testeo_id, negocio_id, producto_id, orden)
    select v_id, p_negocio_id, p, (ord - 1)::int
      from unnest(p_productos) with ordinality as t(p, ord);

    return jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;

revoke all on function public.guardar_testeo(uuid, uuid, text, uuid[], boolean) from public;
grant execute on function public.guardar_testeo(uuid, uuid, text, uuid[], boolean) to authenticated;

create or replace function public.cerrar_testeo(p_id uuid, p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
begin
    if v_self is null then
        raise exception 'Iniciá sesión.' using errcode = '42501';
    end if;
    if not public.es_admin_negocio(p_negocio_id) then
        raise exception 'Sólo la dueña puede cerrar el testeo.' using errcode = '42501';
    end if;
    update public.testeos
       set activo = false, actualizado_en = now()
     where id = p_id and negocio_id = p_negocio_id;
    if not found then
        raise exception 'No encontramos el testeo.' using errcode = 'P0002';
    end if;
    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.cerrar_testeo(uuid, uuid) from public;
grant execute on function public.cerrar_testeo(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- Público: leer, reaccionar, dejar mensaje
-- ----------------------------------------------------------------------------
create or replace function public.catalogo_testeo_activo(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_testeo record;
    v_items jsonb;
begin
    select n.id into v_negocio_id
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is null then return null; end if;

    select id, pregunta
      into v_testeo
      from public.testeos
     where negocio_id = v_negocio_id and activo
     order by creado_en desc
     limit 1;

    if not found then return null; end if;

    select coalesce(jsonb_agg(item order by orden), '[]'::jsonb)
      into v_items
      from (
        select i.orden,
               jsonb_build_object(
                   'producto_id', i.producto_id,
                   'nombre', p.nombre,
                   'imagen_url', p.imagen_url,
                   'imagenes', to_jsonb(p.imagenes),
                   'etiquetas', to_jsonb(p.etiquetas),
                   'corazones', (select count(*) from public.testeo_reacciones r
                                  where r.testeo_id = v_testeo.id
                                    and r.producto_id = i.producto_id
                                    and r.tipo = 'corazon'),
                   'fuegos', (select count(*) from public.testeo_reacciones r
                               where r.testeo_id = v_testeo.id
                                 and r.producto_id = i.producto_id
                                 and r.tipo = 'fuego'),
                   'compartidos', (select count(*) from public.testeo_reacciones r
                                    where r.testeo_id = v_testeo.id
                                      and r.producto_id = i.producto_id
                                      and r.tipo = 'compartido'),
                   'mensajes', (select count(*) from public.testeo_mensajes m
                                 where m.testeo_id = v_testeo.id
                                   and m.producto_id = i.producto_id)
               ) as item
          from public.testeo_items i
          join public.productos p on p.id = i.producto_id
         where i.testeo_id = v_testeo.id
      ) filas;

    return jsonb_build_object(
        'id', v_testeo.id,
        'pregunta', v_testeo.pregunta,
        'items', v_items
    );
end;
$fn$;

revoke all on function public.catalogo_testeo_activo(text) from public;
grant execute on function public.catalogo_testeo_activo(text) to anon, authenticated;

create or replace function public.reaccionar_testeo(
    p_testeo_id  uuid,
    p_producto_id uuid,
    p_tipo       text,
    p_clave      text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_item uuid;
    v_clave text := nullif(btrim(coalesce(p_clave, '')), '');
    v_hash text;
begin
    if p_tipo not in ('corazon', 'fuego', 'compartido') then
        raise exception 'Reacción inválida.' using errcode = '22023';
    end if;
    if v_clave is null or char_length(v_clave) > 128 then
        raise exception 'Identificador de sesión inválido.' using errcode = '22023';
    end if;

    select i.producto_id into v_item
      from public.testeo_items i
      join public.testeos t on t.id = i.testeo_id
     where t.id = p_testeo_id and t.activo and i.producto_id = p_producto_id;

    if v_item is null then
        raise exception 'El testeo no está disponible.' using errcode = 'P0002';
    end if;

    v_hash := md5(v_clave);
    insert into public.testeo_reacciones
        (testeo_id, negocio_id, producto_id, tipo, clave_hash)
    select t.id, t.negocio_id, p_producto_id, p_tipo, v_hash
      from public.testeos t
     where t.id = p_testeo_id
    on conflict (testeo_id, producto_id, tipo, clave_hash) do nothing;

    return jsonb_build_object(
        'ok', true,
        'corazones', (select count(*) from public.testeo_reacciones
                       where testeo_id = p_testeo_id and producto_id = p_producto_id and tipo = 'corazon'),
        'fuegos', (select count(*) from public.testeo_reacciones
                    where testeo_id = p_testeo_id and producto_id = p_producto_id and tipo = 'fuego'),
        'compartidos', (select count(*) from public.testeo_reacciones
                         where testeo_id = p_testeo_id and producto_id = p_producto_id and tipo = 'compartido')
    );
end;
$fn$;

revoke all on function public.reaccionar_testeo(uuid, uuid, text, text) from public;
grant execute on function public.reaccionar_testeo(uuid, uuid, text, text) to anon, authenticated;

create or replace function public.enviar_mensaje_testeo(
    p_testeo_id  uuid,
    p_producto_id uuid,
    p_mensaje    text,
    p_clave      text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_texto text;
    v_clave text := nullif(btrim(coalesce(p_clave, '')), '');
    v_hash  text;
    v_count integer;
begin
    if v_clave is null or char_length(v_clave) > 128 then
        raise exception 'Identificador de sesión inválido.' using errcode = '22023';
    end if;

    v_texto := btrim(regexp_replace(coalesce(p_mensaje, ''), '<[^>]*>', '', 'g'));
    v_texto := btrim(regexp_replace(v_texto, '[[:cntrl:]]+', ' ', 'g'));
    v_texto := btrim(regexp_replace(v_texto, '\s+', ' ', 'g'));

    if v_texto = '' then
        raise exception 'Escribí un mensaje.' using errcode = '22023';
    end if;
    if char_length(v_texto) > 140 then
        raise exception 'El mensaje no puede superar 140 caracteres.' using errcode = '22023';
    end if;

    if not exists (
        select 1 from public.testeo_items i
          join public.testeos t on t.id = i.testeo_id
         where t.id = p_testeo_id and t.activo and i.producto_id = p_producto_id
    ) then
        raise exception 'El testeo no está disponible.' using errcode = 'P0002';
    end if;

    v_hash := md5(v_clave);
    select count(*) into v_count
      from public.testeo_mensajes
     where testeo_id = p_testeo_id
       and clave_hash = v_hash
       and creado_en > now() - interval '10 minutes';

    if v_count >= 3 then
        raise exception 'Ya dejaste varios mensajes. Probá más tarde.' using errcode = 'P0001';
    end if;

    insert into public.testeo_mensajes
        (testeo_id, negocio_id, producto_id, mensaje, clave_hash)
    select t.id, t.negocio_id, p_producto_id, v_texto, v_hash
      from public.testeos t
     where t.id = p_testeo_id;

    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.enviar_mensaje_testeo(uuid, uuid, text, text) from public;
grant execute on function public.enviar_mensaje_testeo(uuid, uuid, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- Dueña: métricas + mensajes privados
-- ----------------------------------------------------------------------------
create or replace function public.testeo_metricas_admin()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_json jsonb;
begin
    if v_self is null then return '[]'::jsonb; end if;

    select coalesce(jsonb_agg(t order by creado_en desc), '[]'::jsonb)
      into v_json
      from (
        select te.id,
               te.negocio_id,
               te.pregunta,
               te.activo,
               te.creado_en,
               coalesce((
                   select jsonb_agg(jsonb_build_object(
                       'producto_id', i.producto_id,
                       'nombre', p.nombre,
                       'imagen_url', p.imagen_url,
                       'corazones', (select count(*) from public.testeo_reacciones r
                                      where r.testeo_id = te.id and r.producto_id = i.producto_id and r.tipo = 'corazon'),
                       'fuegos', (select count(*) from public.testeo_reacciones r
                                   where r.testeo_id = te.id and r.producto_id = i.producto_id and r.tipo = 'fuego'),
                       'compartidos', (select count(*) from public.testeo_reacciones r
                                        where r.testeo_id = te.id and r.producto_id = i.producto_id and r.tipo = 'compartido'),
                       'mensajes', (select count(*) from public.testeo_mensajes m
                                     where m.testeo_id = te.id and m.producto_id = i.producto_id)
                   ) order by i.orden)
                     from public.testeo_items i
                     join public.productos p on p.id = i.producto_id
                    where i.testeo_id = te.id
               ), '[]'::jsonb) as items,
               coalesce((
                   select jsonb_agg(jsonb_build_object(
                       'producto_id', m.producto_id,
                       'mensaje', m.mensaje,
                       'creado_en', m.creado_en
                   ) order by m.creado_en desc)
                     from (
                       select * from public.testeo_mensajes
                        where testeo_id = te.id
                        order by creado_en desc
                        limit 50
                     ) m
               ), '[]'::jsonb) as mensajes
          from public.testeos te
         where public.es_admin_negocio(te.negocio_id) or public.es_superadmin()
      ) t;

    return v_json;
end;
$fn$;

revoke all on function public.testeo_metricas_admin() from public;
grant execute on function public.testeo_metricas_admin() to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 14 — Propuestas de combo desde la consulta (F72)
-- Archivo origen: supabase/migrations/20270113000000_propuestas_combo.sql
-- ============================================================================
-- ============================================================================
-- FASE 72 — PROPUESTAS DE COMBO DESDE LA CONSULTA
-- ============================================================================
-- El visitante puede enviar una selección de 2..8 productos como BORRADOR de
-- combo. El combo nace inactivo: nunca se publica solo. La dueña lo revisa,
-- ajusta descuento/imagen y lo publica.
--
-- * combos.origen: 'panel' | 'consulta'.
-- * combos.propuesta_clave_hash: dedupe por dispositivo/negocio.
-- * RPC pública `proponer_combo` (SECURITY DEFINER, anon).
-- * RPC `publicar_combo` sólo dueña; valida al menos 2 productos disponibles.
-- * Trigger: una propuesta de consulta no puede publicarse desde una sesión
--   de empleada, aunque llame a la tabla o a guardar_combo.
--
-- No toca gastos, caja, balance ni sync.
-- ============================================================================

begin;

alter table public.combos
    add column if not exists origen text not null default 'panel';
alter table public.combos
    add column if not exists propuesta_clave_hash text;

do $f72$
begin
    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.combos'::regclass
           and conname = 'combos_origen_valido'
    ) then
        alter table public.combos
            add constraint combos_origen_valido
            check (origen in ('panel', 'consulta'))
            not valid;
    end if;

    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.combos'::regclass
           and conname = 'combos_propuesta_clave_largo'
    ) then
        alter table public.combos
            add constraint combos_propuesta_clave_largo
            check (
                propuesta_clave_hash is null
                or char_length(propuesta_clave_hash) = 32
            )
            not valid;
    end if;
end;
$f72$;

create unique index if not exists idx_combos_propuesta_unica
    on public.combos (negocio_id, propuesta_clave_hash)
    where origen = 'consulta' and propuesta_clave_hash is not null;

comment on column public.combos.origen is
    'Origen del combo: panel (creado por el equipo) o consulta (propuesta pública).';
comment on column public.combos.propuesta_clave_hash is
    'Hash de la clave del dispositivo que propuso el combo; sólo para dedupe.';

create or replace function public.proponer_combo(
    p_slug text,
    p_nombre text,
    p_items jsonb,
    p_clave text,
    p_descuento_pct numeric default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_combo_id uuid;
    v_nombre text;
    v_hash text;
    v_total integer;
    v_item jsonb;
    v_producto_id uuid;
    v_cantidad integer;
    v_descuento numeric;
    v_orden integer := 0;
begin
    select n.id into v_negocio_id
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is null then
        raise exception 'El catálogo no está disponible.' using errcode = 'P0002';
    end if;

    v_total := coalesce(jsonb_array_length(p_items), 0);
    if v_total < 2 or v_total > 8 then
        raise exception 'Elegí entre 2 y 8 productos para el combo.' using errcode = '22023';
    end if;
    if char_length(btrim(coalesce(p_clave, ''))) < 8
       or char_length(btrim(coalesce(p_clave, ''))) > 128 then
        raise exception 'Identificador de sesión inválido.' using errcode = '22023';
    end if;

    v_hash := md5(btrim(p_clave));
    select id into v_combo_id
      from public.combos
     where negocio_id = v_negocio_id
       and origen = 'consulta'
       and propuesta_clave_hash = v_hash
     limit 1;
    if v_combo_id is not null then
        return jsonb_build_object('ok', true, 'id', v_combo_id, 'repetida', true);
    end if;

    v_nombre := left(
        btrim(regexp_replace(coalesce(p_nombre, ''), '<[^>]*>', '', 'g')),
        120
    );
    if char_length(v_nombre) < 3 then
        v_nombre := 'Combo propuesto';
    end if;
    v_descuento := least(50, greatest(0, coalesce(p_descuento_pct, 10)));

    insert into public.combos
        (negocio_id, nombre, descripcion, descuento_pct, activo, origen,
         propuesta_clave_hash, etiqueta)
    values
        (v_negocio_id, v_nombre, 'Propuesta enviada desde la consulta del catálogo.',
         v_descuento, false, 'consulta', v_hash, 'Propuesta')
    returning id into v_combo_id;

    for v_item in select value from jsonb_array_elements(p_items)
    loop
        v_producto_id := null;
        begin
            v_producto_id := (v_item->>'producto_id')::uuid;
        exception when others then
            raise exception 'Producto inválido en la propuesta.' using errcode = '22023';
        end;

        v_cantidad := greatest(
            1,
            least(99, coalesce((v_item->>'cantidad')::int, 1))
        );

        if not exists (
            select 1 from public.productos p
             where p.id = v_producto_id
               and p.negocio_id = v_negocio_id
               and p.activo = true
               and p.stock_actual > 0
        ) then
            raise exception 'Uno de los productos ya no está disponible.' using errcode = '22023';
        end if;

        if exists (
            select 1 from public.combo_items ci
             where ci.combo_id = v_combo_id and ci.producto_id = v_producto_id
        ) then
            raise exception 'No repitas productos en el combo.' using errcode = '22023';
        end if;

        insert into public.combo_items
            (combo_id, negocio_id, producto_id, cantidad, orden)
        values
            (v_combo_id, v_negocio_id, v_producto_id, v_cantidad, v_orden);
        v_orden := v_orden + 1;
    end loop;

    return jsonb_build_object('ok', true, 'id', v_combo_id, 'repetida', false);
end;
$fn$;

revoke all on function public.proponer_combo(text, text, jsonb, text, numeric) from public;
grant execute on function public.proponer_combo(text, text, jsonb, text, numeric) to anon, authenticated;

create or replace function public.publicar_combo(
    p_id uuid,
    p_negocio_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_disponibles integer;
begin
    if auth.uid() is null or not public.es_admin_negocio(p_negocio_id) then
        raise exception 'Sólo la dueña puede aprobar y publicar el combo.' using errcode = '42501';
    end if;

    select count(*) into v_disponibles
      from public.combo_items ci
      join public.productos p on p.id = ci.producto_id
     where ci.combo_id = p_id
       and ci.negocio_id = p_negocio_id
       and p.activo = true
       and p.stock_actual > 0
       and coalesce(p.oculto, false) = false
       and (p.oculto_hasta is null or p.oculto_hasta <= current_date);

    if v_disponibles < 2 then
        raise exception 'El combo necesita al menos 2 productos disponibles para publicarse.' using errcode = '22023';
    end if;

    update public.combos
       set activo = true, actualizado_en = now()
     where id = p_id and negocio_id = p_negocio_id;

    if not found then
        raise exception 'No encontramos el combo.' using errcode = 'P0002';
    end if;

    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.publicar_combo(uuid, uuid) from public;
grant execute on function public.publicar_combo(uuid, uuid) to authenticated;

create or replace function public.f72_propuesta_solo_admin()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $fn$
begin
    if new.activo
       and coalesce(old.origen, 'panel') = 'consulta'
       and not public.es_admin_negocio(new.negocio_id) then
        raise exception 'Sólo la dueña puede publicar una propuesta de consulta.'
            using errcode = '42501';
    end if;
    return new;
end;
$fn$;

drop trigger if exists trg_f72_propuesta_solo_admin on public.combos;
create trigger trg_f72_propuesta_solo_admin
    before update of activo on public.combos
    for each row execute function public.f72_propuesta_solo_admin();

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 15 — Tráfico y catálogo: visitas, vistas y clics agregados (F83)
-- Archivo origen: supabase/migrations/20270129000000_trafico_catalogo.sql
-- ============================================================================
-- ============================================================================
-- Fase 83 · Tráfico y catálogo (visitas, vistas y clics agregados)
--
-- Señales anónimas para la dueña y el Superadmin, sin datos personales:
--   * catalogo_trafico_diario : un contador por negocio y día.
--   * producto_vistas_diarias : un contador por producto y día.
--
-- No se guarda una fila por evento (eso inflaría Disk IO): la RPC pública
-- hace un único upsert sobre el contador del día. El cliente deduplica
-- visitas y vistas en sessionStorage (6 h); los clics se cuentan siempre.
--
--   registrar_evento_catalogo(slug, evento, producto?) -> anon/authenticated
--   trafico_catalogo_admin(dias)                       -> dueña (admin)
--   admin_trafico_saas(dias)                           -> superadmin
--   limpiar_trafico_antiguo(dias)                      -> superadmin (retención)
--
-- Privacidad: sin IP, cookies, user-agent ni user id. IDEMPOTENTE.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Contadores agregados
-- ----------------------------------------------------------------------------
create table if not exists public.catalogo_trafico_diario (
    negocio_id      uuid not null references public.negocios(id) on delete cascade,
    dia             date not null default current_date,
    visitas         integer not null default 0,
    vistas_producto integer not null default 0,
    clics_whatsapp  integer not null default 0,
    clics_compartir integer not null default 0,
    actualizado_en  timestamptz not null default now(),
    primary key (negocio_id, dia)
);

create index if not exists idx_trafico_diario_dia
    on public.catalogo_trafico_diario (dia desc);

create table if not exists public.producto_vistas_diarias (
    producto_id uuid not null references public.productos(id) on delete cascade,
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    dia         date not null default current_date,
    vistas      integer not null default 0,
    ultima_vez  timestamptz not null default now(),
    primary key (producto_id, dia)
);

create index if not exists idx_vistas_producto_negocio
    on public.producto_vistas_diarias (negocio_id, dia desc);

alter table public.catalogo_trafico_diario enable row level security;
alter table public.producto_vistas_diarias enable row level security;

revoke all on table public.catalogo_trafico_diario from public;
revoke all on table public.catalogo_trafico_diario from anon, authenticated;
revoke all on table public.producto_vistas_diarias from public;
revoke all on table public.producto_vistas_diarias from anon, authenticated;

comment on table public.catalogo_trafico_diario is
    'Fase 83: visitas, vistas de producto y clics del catálogo, agregados por negocio y día (sin datos del visitante).';
comment on table public.producto_vistas_diarias is
    'Fase 83: vistas por producto y día, agregadas y anónimas.';

-- ----------------------------------------------------------------------------
-- 2. Registro público (una escritura por evento, contador del día)
-- ----------------------------------------------------------------------------
create or replace function public.registrar_evento_catalogo(
    p_slug        text,
    p_evento      text,
    p_producto_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid;
    v_evento  text := lower(btrim(coalesce(p_evento, '')));
    v_visita  integer;
    v_vista   integer;
    v_whats   integer;
    v_comp    integer;
begin
    if v_evento not in ('visita', 'vista', 'click_whatsapp', 'click_compartir') then
        return jsonb_build_object('ok', false, 'motivo', 'evento_invalido');
    end if;

    select n.id
      into v_negocio
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    -- Producto: sólo si pertenece al negocio y está publicado.
    if p_producto_id is not null then
        if not exists (
            select 1
              from public.productos p
             where p.id = p_producto_id
               and p.negocio_id = v_negocio
               and p.activo = true
               and p.stock_actual > 0
               and not (
                   p.oculto
                   and (p.oculto_hasta is null or p.oculto_hasta > current_date)
               )
        ) then
            return jsonb_build_object('ok', false, 'motivo', 'no_publico');
        end if;

        if v_evento = 'vista' then
            insert into public.producto_vistas_diarias
                (producto_id, negocio_id, dia, vistas, ultima_vez)
            values
                (p_producto_id, v_negocio, current_date, 1, now())
            on conflict (producto_id, dia) do update
                set vistas     = least(public.producto_vistas_diarias.vistas + 1, 1000000),
                    ultima_vez = now();
        end if;
    elsif v_evento = 'vista' then
        -- Una vista de producto sin producto no tiene sentido.
        return jsonb_build_object('ok', false, 'motivo', 'producto_requerido');
    end if;

    v_visita := (v_evento = 'visita')::int;
    v_vista  := (v_evento = 'vista')::int;
    v_whats  := (v_evento = 'click_whatsapp')::int;
    v_comp   := (v_evento = 'click_compartir')::int;

    insert into public.catalogo_trafico_diario
        (negocio_id, dia, visitas, vistas_producto, clics_whatsapp, clics_compartir, actualizado_en)
    values
        (v_negocio, current_date, v_visita, v_vista, v_whats, v_comp, now())
    on conflict (negocio_id, dia) do update
        set visitas         = least(public.catalogo_trafico_diario.visitas + v_visita, 1000000),
            vistas_producto = least(public.catalogo_trafico_diario.vistas_producto + v_vista, 1000000),
            clics_whatsapp  = least(public.catalogo_trafico_diario.clics_whatsapp + v_whats, 1000000),
            clics_compartir = least(public.catalogo_trafico_diario.clics_compartir + v_comp, 1000000),
            actualizado_en  = now();

    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.registrar_evento_catalogo(text, text, uuid) from public;
grant execute on function public.registrar_evento_catalogo(text, text, uuid) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Lectura de la dueña (serie completa, top de productos y ventas)
-- ----------------------------------------------------------------------------
create or replace function public.trafico_catalogo_admin(
    p_dias integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_negocio uuid;
    v_dias    integer := greatest(1, least(coalesce(p_dias, 30), 365));
    v_desde   date;
    v_totales jsonb;
    v_serie   jsonb;
    v_top     jsonb;
    v_ventas  bigint;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id
      into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    v_desde := current_date - (v_dias - 1);

    select jsonb_build_object(
               'visitas',         coalesce(sum(t.visitas), 0),
               'vistas_producto', coalesce(sum(t.vistas_producto), 0),
               'clics_whatsapp',  coalesce(sum(t.clics_whatsapp), 0),
               'clics_compartir', coalesce(sum(t.clics_compartir), 0)
           )
      into v_totales
      from public.catalogo_trafico_diario t
     where t.negocio_id = v_negocio
       and t.dia >= v_desde;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'dia',             to_char(d.dia, 'YYYY-MM-DD'),
                       'visitas',         coalesce(t.visitas, 0),
                       'vistas_producto', coalesce(t.vistas_producto, 0),
                       'clics_whatsapp',  coalesce(t.clics_whatsapp, 0),
                       'clics_compartir', coalesce(t.clics_compartir, 0)
                   )
                   order by d.dia
               ),
               '[]'::jsonb
           )
      into v_serie
      from generate_series(v_desde, current_date, interval '1 day') as d(dia)
      left join public.catalogo_trafico_diario t
        on t.negocio_id = v_negocio
       and t.dia = d.dia::date;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'producto_id',  v.producto_id,
                       'nombre',       p.nombre,
                       'categoria',    p.categoria,
                       'imagen_url',   p.imagen_url,
                       'precio_venta', p.precio_venta,
                       'vistas',       v.vistas
                   )
                   order by v.vistas desc
               ),
               '[]'::jsonb
           )
      into v_top
      from (
          select pv.producto_id, sum(pv.vistas)::int as vistas
            from public.producto_vistas_diarias pv
           where pv.negocio_id = v_negocio
             and pv.dia >= v_desde
           group by pv.producto_id
           order by sum(pv.vistas) desc
           limit 5
      ) v
      left join public.productos p on p.id = v.producto_id;

    select count(*)
      into v_ventas
      from public.ventas v
     where v.negocio_id = v_negocio
       and coalesce(v.estado, 'activa') <> 'cancelada'
       and v.fecha >= v_desde;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'desde', to_char(v_desde, 'YYYY-MM-DD'),
        'totales', v_totales,
        'serie', v_serie,
        'top_productos', v_top,
        'ventas', v_ventas
    );
end;
$fn$;

revoke all on function public.trafico_catalogo_admin(integer) from public;
grant execute on function public.trafico_catalogo_admin(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Lectura global del Superadmin
-- ----------------------------------------------------------------------------
create or replace function public.admin_trafico_saas(
    p_dias integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias    integer := greatest(1, least(coalesce(p_dias, 30), 365));
    v_desde   date;
    v_totales jsonb;
    v_serie   jsonb;
    v_top     jsonb;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    v_desde := current_date - (v_dias - 1);

    select jsonb_build_object(
               'visitas',         coalesce(sum(t.visitas), 0),
               'vistas_producto', coalesce(sum(t.vistas_producto), 0),
               'clics_whatsapp',  coalesce(sum(t.clics_whatsapp), 0),
               'clics_compartir', coalesce(sum(t.clics_compartir), 0)
           )
      into v_totales
      from public.catalogo_trafico_diario t
     where t.dia >= v_desde;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'dia',             to_char(d.dia, 'YYYY-MM-DD'),
                       'visitas',         coalesce(t.visitas, 0),
                       'vistas_producto', coalesce(t.vistas_producto, 0),
                       'clics_whatsapp',  coalesce(t.clics_whatsapp, 0),
                       'clics_compartir', coalesce(t.clics_compartir, 0)
                   )
                   order by d.dia
               ),
               '[]'::jsonb
           )
      into v_serie
      from generate_series(v_desde, current_date, interval '1 day') as d(dia)
      left join (
          select dia,
                 sum(visitas)         as visitas,
                 sum(vistas_producto) as vistas_producto,
                 sum(clics_whatsapp)  as clics_whatsapp,
                 sum(clics_compartir) as clics_compartir
            from public.catalogo_trafico_diario
           where dia >= v_desde
           group by dia
      ) t on t.dia = d.dia::date;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'negocio_id', x.negocio_id,
                       'nombre',     n.nombre_negocio,
                       'visitas',    x.visitas,
                       'clics',      x.clics
                   )
                   order by x.visitas desc
               ),
               '[]'::jsonb
           )
      into v_top
      from (
          select negocio_id,
                 sum(visitas)::int as visitas,
                 sum(clics_whatsapp + clics_compartir)::int as clics
            from public.catalogo_trafico_diario
           where dia >= v_desde
           group by negocio_id
           order by sum(visitas) desc
           limit 10
      ) x
      left join public.negocios n on n.id = x.negocio_id;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'desde', to_char(v_desde, 'YYYY-MM-DD'),
        'totales', v_totales,
        'serie', v_serie,
        'top_negocios', v_top
    );
end;
$fn$;

revoke all on function public.admin_trafico_saas(integer) from public;
grant execute on function public.admin_trafico_saas(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Retención (sólo superadmin, sin depender de pg_cron)
-- ----------------------------------------------------------------------------
create or replace function public.limpiar_trafico_antiguo(
    p_dias integer default 400
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias  integer := greatest(30, least(coalesce(p_dias, 400), 3650));
    v_corte date;
    v_trafico integer;
    v_vistas  integer;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    v_corte := current_date - v_dias;

    delete from public.catalogo_trafico_diario where dia < v_corte;
    get diagnostics v_trafico = row_count;

    delete from public.producto_vistas_diarias where dia < v_corte;
    get diagnostics v_vistas = row_count;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'trafico', v_trafico,
        'vistas', v_vistas
    );
end;
$fn$;

revoke all on function public.limpiar_trafico_antiguo(integer) from public;
grant execute on function public.limpiar_trafico_antiguo(integer) to authenticated;

comment on function public.registrar_evento_catalogo(text, text, uuid) is
    'Fase 83: registra visita, vista o clic del catálogo en contadores diarios (sin datos del visitante).';
comment on function public.trafico_catalogo_admin(integer) is
    'Fase 83: tráfico del catálogo para la dueña (totales, serie diaria, top de productos y ventas del período).';
comment on function public.admin_trafico_saas(integer) is
    'Fase 83: tráfico global del catálogo para el superadmin.';
comment on function public.limpiar_trafico_antiguo(integer) is
    'Fase 83: borra contadores de tráfico más viejos que N días (retención, sólo superadmin).';

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 16 — Paletas del catálogo público (F93)
-- Archivo origen: supabase/migrations/20270138000000_catalogo_paletas.sql
-- ============================================================================
-- ============================================================================
-- FASE 93 — PALETAS DEL CATÁLOGO PÚBLICO (12, sin gradientes)
-- ============================================================================
-- Aditivo e idempotente:
--   * Amplía el CHECK de `negocios.tema_catalogo` de 5 a 12 valores.
--   * Suma las 7 paletas estructuradas, incluida `fucsia`.
--   * Deja afuera los 3 gradientes (`aurora`, `sunset`, `viola`): no se
--     ofrecen como tema de catálogo público.
--   * No toca datos existentes: los 5 valores previos son subconjunto de los
--     12 nuevos, así que ninguna fila queda inválida.
--   * No cambia RPCs: `catalogo_negocio_json` ya devuelve el texto tal cual.
--   * `not valid` evita el escaneo completo; el CHECK igual se aplica a toda
--     escritura nueva (mismo criterio que la Fase 18).
-- ============================================================================

begin;

alter table public.negocios
    drop constraint if exists negocios_tema_catalogo_valido;

alter table public.negocios
    add constraint negocios_tema_catalogo_valido
    check (
        tema_catalogo in (
            'libreta', 'noir', 'tinta', 'rose', 'bosque',
            'pizarra', 'cobalto', 'lavanda', 'violeta',
            'durazno', 'fucsia', 'turquesa'
        )
    )
    not valid;

comment on column public.negocios.tema_catalogo is
    'Tema visual del catálogo público: 12 paletas (5 base + 7 estructuradas). Los gradientes quedan fuera. No depende de la preferencia del visitante.';

notify pgrst, 'reload schema';

commit;

