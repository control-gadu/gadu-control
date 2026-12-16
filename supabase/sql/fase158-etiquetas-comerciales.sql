-- ============================================================================
-- Fase 158 · Etiquetas comerciales compartidas entre negocios
-- ============================================================================
-- Crea el catálogo global de etiquetas comerciales libres que usan los
-- productos de todos los negocios, sin guardar datos de negocio por fila:
--   * normaliza igual que normalizarEtiquetaComercial() de la app;
--   * hace backfill desde public.productos.etiquetas;
--   * un trigger alimenta el catálogo al crear/actualizar un producto, sin
--     modificar new.etiquetas ni el producto;
--   * expone public.etiquetas_comerciales_listar() para las sugerencias.
--
-- Ignora las etiquetas base (nuevo, oferta, temporada, mas_vendido) y las
-- internas ocasion:*. La escritura ocurre sólo por trigger/RPC security definer.
-- No toca datos de negocio ni otras tablas. Es idempotente y transaccional.
-- Espejo: supabase/sql/fase158-etiquetas-comerciales.sql
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Normalización equivalente a normalizarEtiquetaComercial() de la app.
--    Mismo orden: quita HTML, controles -> espacio, colapsa espacios, trim,
--    minúsculas, largo 2..32, "nueva temporada" -> "temporada" y cualquier
--    etiqueta con "vendido" -> "mas_vendido".
-- ----------------------------------------------------------------------------
create or replace function public.normalizar_etiqueta_comercial(p_valor text)
returns text
language plpgsql
immutable
set search_path = public, pg_temp
as $fn$
declare
    v_limpia text;
begin
    v_limpia := coalesce(p_valor, '');
    v_limpia := regexp_replace(v_limpia, '<[^>]*>', '', 'g');
    v_limpia := regexp_replace(v_limpia, '[[:cntrl:]]', ' ', 'g');
    v_limpia := regexp_replace(v_limpia, '\s+', ' ', 'g');
    v_limpia := lower(btrim(v_limpia));

    if char_length(v_limpia) < 2 or char_length(v_limpia) > 32 then
        return null;
    end if;

    if v_limpia = 'nueva temporada' then
        return 'temporada';
    end if;

    if v_limpia like '%vendido%' then
        return 'mas_vendido';
    end if;

    return v_limpia;
end;
$fn$;

comment on function public.normalizar_etiqueta_comercial(text) is
    'Fase 158: normaliza etiquetas libres igual que normalizarEtiquetaComercial() de la app.';

-- ----------------------------------------------------------------------------
-- 2. Catálogo compartido. Sólo el nombre normalizado y el estado de actividad;
--    ninguna columna de negocio ni de producto.
-- ----------------------------------------------------------------------------
create table if not exists public.etiquetas_comerciales (
    nombre text primary key,
    activa boolean not null default true,
    creado_en timestamptz not null default now(),
    actualizado_en timestamptz not null default now(),
    constraint etiquetas_comerciales_nombre_largo_chk
        check (char_length(nombre) between 2 and 32),
    constraint etiquetas_comerciales_nombre_normalizado_chk
        check (
            nombre = lower(btrim(nombre))
            and nombre = regexp_replace(nombre, '\s+', ' ', 'g')
            and nombre !~ '[[:cntrl:]]'
            and nombre !~ '<[^>]*>'
        )
);

-- ----------------------------------------------------------------------------
-- 3. Backfill desde todos los productos. Ignora base e internas y deduplica.
--    Repetible: on conflict do nothing.
-- ----------------------------------------------------------------------------
insert into public.etiquetas_comerciales (nombre)
select distinct normalizadas.etiqueta
  from (
      select public.normalizar_etiqueta_comercial(elementos.valor #>> '{}') as etiqueta
        from public.productos p
        cross join lateral jsonb_array_elements(
            case
                when jsonb_typeof(p.etiquetas) = 'array' then p.etiquetas
                else '[]'::jsonb
            end
        ) as elementos(valor)
       where jsonb_typeof(elementos.valor) = 'string'
  ) as normalizadas
 where normalizadas.etiqueta is not null
   and normalizadas.etiqueta not in ('nuevo', 'oferta', 'temporada', 'mas_vendido')
   and normalizadas.etiqueta not like 'ocasion:%'
on conflict (nombre) do nothing;

-- ----------------------------------------------------------------------------
-- 4. Trigger: registra etiquetas libres nuevas o actualizadas.
--    Es SECURITY DEFINER y corre como el dueño de la migración (dueño de la
--    tabla), por lo que puede insertar aunque el usuario que escribe el
--    producto sólo tenga select o no tenga permisos directos sobre el catálogo.
--    No se usa FORCE ROW LEVEL SECURITY: el dueño sigue exento de RLS.
--    No modifica new.etiquetas ni el producto; sólo hace inserts con
--    on conflict (nombre) do nothing.
-- ----------------------------------------------------------------------------
create or replace function public.registrar_etiquetas_comerciales_producto()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_elemento jsonb;
    v_etiqueta text;
begin
    if new.etiquetas is null or jsonb_typeof(new.etiquetas) <> 'array' then
        return new;
    end if;

    for v_elemento in
        select elementos.elem
          from jsonb_array_elements(new.etiquetas) as elementos(elem)
    loop
        if jsonb_typeof(v_elemento) <> 'string' then
            continue;
        end if;

        v_etiqueta := public.normalizar_etiqueta_comercial(v_elemento #>> '{}');

        if v_etiqueta is null then
            continue;
        end if;
        if v_etiqueta in ('nuevo', 'oferta', 'temporada', 'mas_vendido') then
            continue;
        end if;
        if v_etiqueta like 'ocasion:%' then
            continue;
        end if;

        insert into public.etiquetas_comerciales (nombre)
        values (v_etiqueta)
        on conflict (nombre) do nothing;
    end loop;

    return new;
end;
$fn$;

drop trigger if exists productos_registrar_etiquetas_comerciales on public.productos;

create trigger productos_registrar_etiquetas_comerciales
    after insert or update of etiquetas on public.productos
    for each row
    execute function public.registrar_etiquetas_comerciales_producto();

-- ----------------------------------------------------------------------------
-- 5. RLS y permisos de la tabla: lectura de activas sólo para authenticated;
--    sin políticas ni privilegios de escritura directa. El trigger y la RPC
--    son SECURITY DEFINER y pueden leer/escribir como dueño de la tabla.
-- ----------------------------------------------------------------------------
alter table public.etiquetas_comerciales enable row level security;

drop policy if exists etiquetas_comerciales_select_authenticated on public.etiquetas_comerciales;

create policy etiquetas_comerciales_select_authenticated
    on public.etiquetas_comerciales
    for select
    to authenticated
    using (activa);

revoke all on table public.etiquetas_comerciales from public, anon, authenticated;
grant select on table public.etiquetas_comerciales to authenticated;

-- ----------------------------------------------------------------------------
-- 6. RPC de lectura para las sugerencias del editor: sólo activas, A-Z.
-- ----------------------------------------------------------------------------
create or replace function public.etiquetas_comerciales_listar()
returns setof text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select e.nombre
      from public.etiquetas_comerciales e
     where e.activa
     order by e.nombre asc;
$fn$;

comment on function public.etiquetas_comerciales_listar() is
    'Fase 158: etiquetas comerciales activas ordenadas alfabéticamente.';

revoke all on function public.etiquetas_comerciales_listar() from public, anon;
grant execute on function public.etiquetas_comerciales_listar() to authenticated;

comment on table public.etiquetas_comerciales is
    'Fase 158: catálogo compartido de etiquetas comerciales libres, sin datos de negocio.';

notify pgrst, 'reload schema';

commit;
