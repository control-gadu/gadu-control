-- ============================================================================
-- P1.11-G0 · PROTECCIÓN DE TITULARIDAD DE NEGOCIO
-- ============================================================================
-- Objetivo:
--   * Ningún UPDATE directo de public.negocios.dueno_id puede ejecutarse desde
--     PostgREST/RLS, ni siquiera por un admin no dueño.
--   * Solo una RPC autorizada puede abrir la marca transaction-local
--     gadu.transferencia_titularidad=1 y cambiar el dueño.
--   * service_role y superadmin AAL2 conservan una vía explícita.
--   * Todo cambio real de dueno_id queda en audit_log, sin secretos ni PINs.
--
-- No toca tablas, RLS, gastos, caja, balance, syncEngine ni frontend.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Guard BEFORE UPDATE OF dueno_id
-- ----------------------------------------------------------------------------
create or replace function public.mt_proteger_dueno_negocio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    -- No-op: el UPDATE tocó otras columnas o repite el mismo dueño.
    if new.dueno_id is not distinct from old.dueno_id then
        return new;
    end if;

    if new.dueno_id is null then
        raise exception 'dueno_id no puede quedar vacío'
            using errcode = '42501',
                  detail = 'La titularidad debe transferirse a una cuenta válida.';
    end if;

    -- Backfill/mantenimiento interno.
    if auth.role() = 'service_role' then
        return new;
    end if;

    -- Solo una RPC autorizada puede activar esta marca en su transacción.
    if coalesce(current_setting('gadu.transferencia_titularidad', true), '')
       is distinct from '1' then
        raise exception 'titularidad_protegida'
            using errcode = '42501',
                  detail = 'El cambio de dueño requiere la RPC de transferencia.';
    end if;

    -- La marca no alcanza: el actor debe ser el dueño actual o superadmin AAL2.
    if old.dueno_id is distinct from auth.uid()
       and not public.es_superadmin_aal2() then
        raise exception 'solo_dueno_puede_transferir'
            using errcode = '42501',
                  detail = 'Solo el dueño actual o un superadmin AAL2 puede transferir.';
    end if;

    return new;
end;
$fn$;

comment on function public.mt_proteger_dueno_negocio() is
    'G0: bloquea UPDATE directo de negocios.dueno_id; exige RPC con marca transaccional.';

drop trigger if exists trg_mt_proteger_dueno_negocio on public.negocios;
create trigger trg_mt_proteger_dueno_negocio
before update of dueno_id on public.negocios
for each row execute function public.mt_proteger_dueno_negocio();

-- ----------------------------------------------------------------------------
-- 2. Auditoría AFTER UPDATE OF dueno_id
-- ----------------------------------------------------------------------------
create or replace function public.mt_auditar_dueno_negocio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_actor_email text;
    v_anterior_email text;
    v_nuevo_email text;
begin
    if new.dueno_id is not distinct from old.dueno_id then
        return new;
    end if;

    select nullif(btrim(u.email), '') into v_actor_email
      from auth.users u where u.id = auth.uid();

    select nullif(btrim(u.email), '') into v_anterior_email
      from auth.users u where u.id = old.dueno_id;

    select nullif(btrim(u.email), '') into v_nuevo_email
      from auth.users u where u.id = new.dueno_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id,
        entidad_email, detalle
    ) values (
        auth.uid(),
        v_actor_email,
        'negocio_titularidad',
        'negocios',
        new.id::text,
        v_nuevo_email,
        jsonb_build_object(
            'dueno_anterior', old.dueno_id,
            'dueno_nuevo', new.dueno_id,
            'dueno_anterior_email', v_anterior_email,
            'dueno_nuevo_email', v_nuevo_email
        )
    );

    return new;
end;
$fn$;

comment on function public.mt_auditar_dueno_negocio() is
    'G0: registra el cambio de titularidad sin secretos, tokens ni PINs.';

drop trigger if exists trg_mt_auditar_dueno_negocio on public.negocios;
create trigger trg_mt_auditar_dueno_negocio
after update of dueno_id on public.negocios
for each row execute function public.mt_auditar_dueno_negocio();

notify pgrst, 'reload schema';

commit;
