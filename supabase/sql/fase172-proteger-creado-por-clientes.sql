-- ============================================================================
-- GADU CONTROL — A-6: PROTEGER clientes.creado_por (cartera de revendedoras)
-- ============================================================================
-- Hueco: `mt_clientes_update_empleado` sólo exige rol en el negocio; no mira
-- `creado_por`. `mt_proteger_tenant` sólo impide cambiar `negocio_id`. Una
-- empleada podía reasignar un cliente de una revendedora a otra con un UPDATE
-- directo (PostgREST), y crear clientes con autoría ajena.
--
-- Este trigger:
--   * deja intactos dueña/admin (`es_admin_negocio()`), service_role,
--     migraciones (`mt.migracion = 'on'`) y las sesiones sin `auth.uid()`;
--   * UPDATE: si el actor no es admin, `creado_por` no puede cambiar (42501);
--   * INSERT: si el actor no es admin, `creado_por` debe ser `auth.uid()`
--     (42501);
--   * no cambia policies RLS ni datos;
--   * idempotente (`create or replace` + `drop trigger if exists`).
--
-- NO toca gastos, caja, balance, syncEngine, /productos, NuevoProductoModal ni
-- superadmin/cuentas.
-- ============================================================================

begin;

create or replace function public.proteger_creado_por_clientes()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid uuid := auth.uid();
    v_rol text := coalesce(auth.jwt() ->> 'role', '');
begin
    -- Migraciones / cargas internas: no cambian el contrato.
    if coalesce(current_setting('mt.migracion', true), 'off') = 'on' then
        return new;
    end if;

    -- Backend (service_role) y sesiones sin usuario: sin cambios.
    if v_uid is null or v_rol = 'service_role' then
        return new;
    end if;

    if tg_op = 'INSERT' then
        -- La dueña/admin puede decidir a quién se asigna un cliente nuevo.
        if public.es_admin_negocio(
            coalesce(new.negocio_id, public.negocio_actual())
        ) then
            return new;
        end if;

        if new.creado_por is distinct from v_uid then
            raise exception 'No autorizado: la cartera del cliente debe coincidir con la cuenta que lo crea'
                using errcode = '42501';
        end if;

        return new;
    end if;

    -- Dueña/admin del negocio: puede reasignar la cartera.
    if public.es_admin_negocio(old.negocio_id) then
        return new;
    end if;

    if new.creado_por is distinct from old.creado_por then
        raise exception 'No autorizado para reasignar la cartera del cliente'
            using errcode = '42501';
    end if;

    return new;
end;
$fn$;

comment on function public.proteger_creado_por_clientes() is
    'A-6: protege clientes.creado_por; sólo dueña/admin reasigna cartera. Empleada no puede cambiar la autoría (42501).';

revoke all on function public.proteger_creado_por_clientes() from public;
revoke execute on function public.proteger_creado_por_clientes() from anon, authenticated;

drop trigger if exists trg_proteger_creado_por_clientes on public.clientes;
create trigger trg_proteger_creado_por_clientes
    before insert or update on public.clientes
    for each row execute function public.proteger_creado_por_clientes();

notify pgrst, 'reload schema';

commit;
