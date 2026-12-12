-- ============================================================================
-- P1.11-D1 · CONTEXTO DE NEGOCIO EXPLÍCITO
-- ============================================================================
-- Agrega un helper que resuelve el negocio activo con retrocompatibilidad:
--
--   * p_negocio_id = NULL  → mismo fallback histórico: el negocio más antiguo
--     donde auth.uid() es dueño o miembro activo.
--   * p_negocio_id != NULL → sólo si auth.uid() es dueño o miembro activo de
--     ese negocio. Si no, lanza 42501. Nunca cae en silencio al más antiguo.
--
-- `f4_negocio_del_usuario(uuid default null)` delega en este helper. Se elimina
-- la firma vieja sin argumentos para evitar sobrecargas ambiguas en PostgREST.
--
-- No toca tablas, RLS de negocio, gastos, caja, balance ni syncEngine.
-- ============================================================================

begin;

-- 1. Helper de contexto -------------------------------------------------------
create or replace function public.negocio_contexto(
    p_negocio_id uuid default null
)
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid uuid := auth.uid();
    v_fallback uuid;
begin
    if p_negocio_id is null then
        select s.id
          into v_fallback
          from (
                select n.id, n.creado_en
                  from public.negocios n
                 where n.dueno_id = v_uid
                union all
                select n.id, m.creado_en
                  from public.miembros_negocio m
                  join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = v_uid
                   and m.activo
          ) s
         order by s.creado_en, s.id
         limit 1;

        return v_fallback;
    end if;

    if v_uid is null then
        raise exception 'negocio_no_autorizado'
            using errcode = '42501',
                  detail = 'No hay una sesión activa.';
    end if;

    if not exists (
        select 1
          from public.negocios n
         where n.id = p_negocio_id
           and n.dueno_id = v_uid
    )
    and not exists (
        select 1
          from public.miembros_negocio m
         where m.negocio_id = p_negocio_id
           and m.usuario_id = v_uid
           and m.activo
    ) then
        raise exception 'negocio_no_autorizado'
            using errcode = '42501',
                  detail = 'El negocio no pertenece a tu cuenta o tu membresía no está activa.';
    end if;

    return p_negocio_id;
end;
$fn$;

comment on function public.negocio_contexto(uuid) is
    'P1.11-D1: negocio explícito validado por dueño/membresía; NULL conserva el fallback al más antiguo.';

revoke all on function public.negocio_contexto(uuid) from public, anon;
grant execute on function public.negocio_contexto(uuid) to authenticated, service_role;

-- 2. f4_negocio_del_usuario con contexto opcional -----------------------------
-- La firma vieja se elimina para que PostgREST no tenga dos candidatos.
drop function if exists public.f4_negocio_del_usuario();

create or replace function public.f4_negocio_del_usuario(
    p_negocio_id uuid default null
)
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select public.negocio_contexto(p_negocio_id);
$fn$;

comment on function public.f4_negocio_del_usuario(uuid) is
    'P1.11-D1: negocio explícito o fallback histórico; delega en negocio_contexto.';

revoke all on function public.f4_negocio_del_usuario(uuid) from public, anon;
grant execute on function public.f4_negocio_del_usuario(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
