-- Fase 78: Catálogo Demo editable desde Superadmin
--
-- Tabla para almacenar el catálogo demo editable desde Superadmin.
-- La demo pública (/demo) lee la versión publicada.
-- Superadmin puede editar borrador y publicar incrementando versión.

create table if not exists public.demo_catalogo (
    id uuid primary key default gen_random_uuid(),
    version int not null default 1,
    publicada boolean not null default false,
    negocio jsonb not null default '{}',
    vendedora jsonb not null default '{}',
    duena jsonb not null default '{}',
    promo jsonb not null default '{}',
    productos jsonb not null default '[]',
    ventas jsonb not null default '[]',
    caja jsonb not null default '{}',
    actualizada_por uuid references auth.users(id),
    actualizada_en timestamptz default now(),
    creada_en timestamptz default now()
);

create index if not exists demo_catalogo_publicada_idx
    on public.demo_catalogo (publicada) where publicada = true;

-- RLS: solo superadmin escribe; demo pública lee solo publicada
alter table public.demo_catalogo enable row level security;

-- Políticas
drop policy if exists demo_catalogo_superadmin_write on public.demo_catalogo;
create policy demo_catalogo_superadmin_write
    on public.demo_catalogo
    for all
    to authenticated
    using (public.es_superadmin())
    with check (public.es_superadmin());

drop policy if exists demo_catalogo_public_read on public.demo_catalogo;
create policy demo_catalogo_public_read
    on public.demo_catalogo
    for select
    to anon, authenticated
    using (publicada = true);

-- RPC pública para leer catálogo demo publicado
create or replace function public.demo_catalogo_publico()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_demo jsonb;
begin
    select jsonb_build_object(
        'version', version,
        'actualizada_en', actualizada_en,
        'negocio', negocio,
        'vendedora', vendedora,
        'duena', duena,
        'promo', promo,
        'productos', productos,
        'ventas', ventas,
        'caja', caja,
        'actualizada_en', actualizada_en
    ) into v_demo
    from public.demo_catalogo
    where publicada = true
    order by version desc
    limit 1;

    return coalesce(v_demo, '{}'::jsonb);
end;
$fn$;

revoke all on function public.demo_catalogo_publico() from public;
grant execute on function public.demo_catalogo_publico() to anon, authenticated;

-- Notificación para recargar schema
notify pgrst, 'reload schema';
