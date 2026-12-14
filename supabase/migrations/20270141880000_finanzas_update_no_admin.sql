-- ============================================================================
-- F-05 · PROTECCIÓN DE CAMPOS FINANCIEROS PARA NO-ADMIN
-- ============================================================================
-- Las políticas RLS de empleada/revendedora permiten UPDATE sobre pagos,
-- ventas y cuotas para que puedan registrar cobros y transiciones de pago.
-- Esa autorización de fila no distingue columnas: un PATCH directo podía
-- cambiar montos, métodos, fechas, totales o estados fuera de la UI.
--
-- Este trigger:
--   * deja intactos los permisos de dueña/admin y service_role;
--   * permite las transiciones de pago que usa la app:
--       - pagos: sólo anulado_en/anulado_por (con actor = auth.uid());
--       - ventas: sólo activa <-> completada;
--       - cuotas: sólo reprogramación (fecha, nota, historial), nunca
--         monto_pagado/estado/fecha_pago por UPDATE directo;
--   * deja pasar las escrituras hechas desde RPC SECURITY DEFINER auditadas
--     (la consulta de nivel superior es SELECT/WITH) y los triggers internos
--     de integridad (pg_trigger_depth() > 1), como f15_pagos_after;
--   * NO toca gastos, caja, balance, syncEngine ni catálogo.
--
-- No modifica policies ni borra datos. Idempotente.
-- ============================================================================

begin;

create or replace function public.proteger_cambios_financieros()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid     uuid := auth.uid();
    v_jwt     jsonb := auth.jwt();
    v_es_rpc  boolean := lower(coalesce(current_query(), '')) ~ '^(select|with)\y';
begin
    -- Backend, migraciones o dueña del negocio: sin cambios de contrato.
    if v_uid is null
       or coalesce(v_jwt ->> 'role', '') = 'service_role'
       or public.es_admin_negocio(coalesce(old.negocio_id, new.negocio_id))
       or pg_trigger_depth() > 1
       or v_es_rpc then
        return new;
    end if;

    if tg_table_name = 'pagos' then
        if new.id is distinct from old.id
           or new.monto is distinct from old.monto
           or new.fecha_pago is distinct from old.fecha_pago
           or new.metodo_pago is distinct from old.metodo_pago
           or new.cuota_id is distinct from old.cuota_id
           or new.venta_id is distinct from old.venta_id
           or new.negocio_id is distinct from old.negocio_id
           or new.user_id is distinct from old.user_id
           or new.created_at is distinct from old.created_at then
            raise exception 'No autorizado para cambiar datos financieros del pago'
                using errcode = '42501';
        end if;

        if new.anulado_en is distinct from old.anulado_en
           or new.anulado_por is distinct from old.anulado_por then
            if old.anulado_en is not null
               or new.anulado_en is null
               or new.anulado_por is distinct from v_uid then
                raise exception 'Anulación de pago inválida o no autorizada'
                    using errcode = '42501';
            end if;
        end if;

        return new;
    end if;

    if tg_table_name = 'ventas' then
        if new.id is distinct from old.id
           or new.total is distinct from old.total
           or new.cliente_id is distinct from old.cliente_id
           or new.fecha is distinct from old.fecha
           or new.tipo_pago is distinct from old.tipo_pago
           or new.frecuencia_cuotas is distinct from old.frecuencia_cuotas
           or new.cantidad_cuotas is distinct from old.cantidad_cuotas
           or new.negocio_id is distinct from old.negocio_id
           or new.user_id is distinct from old.user_id
           or new.creado_por is distinct from old.creado_por
           or new.origen_ref is distinct from old.origen_ref
           or new.atendio_id is distinct from old.atendio_id
           or new.devuelta_en is distinct from old.devuelta_en
           or new.devuelta_por is distinct from old.devuelta_por
           or new.devolucion_total is distinct from old.devolucion_total
           or new.devuelto_total is distinct from old.devuelto_total
           or new.devolucion_items is distinct from old.devolucion_items then
            raise exception 'No autorizado para cambiar datos financieros de la venta'
                using errcode = '42501';
        end if;

        if new.estado is distinct from old.estado
           and not (
               (old.estado = 'activa' and new.estado = 'completada')
               or (old.estado = 'completada' and new.estado = 'activa')
           ) then
            raise exception 'Transición de estado de venta no autorizada'
                using errcode = '42501';
        end if;

        return new;
    end if;

    if tg_table_name = 'cuotas' then
        -- El cobro lo recalcula el trigger f15_pagos_after desde pagos; una
        -- empleada/revendedora no puede marcar montos o estados a mano.
        if new.id is distinct from old.id
           or new.monto is distinct from old.monto
           or new.monto_pagado is distinct from old.monto_pagado
           or new.fecha_pago is distinct from old.fecha_pago
           or new.numero_cuota is distinct from old.numero_cuota
           or new.venta_id is distinct from old.venta_id
           or new.negocio_id is distinct from old.negocio_id
           or new.user_id is distinct from old.user_id
           or new.created_at is distinct from old.created_at then
            raise exception 'No autorizado para cambiar datos financieros de la cuota'
                using errcode = '42501';
        end if;

        -- Reprogramación: la app cambia fecha/nota/historial conservando el
        -- estado pendiente. Cualquier otra transición de estado se rechaza.
        if new.estado is distinct from old.estado and new.estado <> 'pendiente' then
            raise exception 'Transición de estado de cuota no autorizada'
                using errcode = '42501';
        end if;

        return new;
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_proteger_cambios_financieros on public.pagos;
create trigger trg_proteger_cambios_financieros
    before update on public.pagos
    for each row execute function public.proteger_cambios_financieros();

drop trigger if exists trg_proteger_cambios_financieros on public.ventas;
create trigger trg_proteger_cambios_financieros
    before update on public.ventas
    for each row execute function public.proteger_cambios_financieros();

drop trigger if exists trg_proteger_cambios_financieros on public.cuotas;
create trigger trg_proteger_cambios_financieros
    before update on public.cuotas
    for each row execute function public.proteger_cambios_financieros();

revoke all on function public.proteger_cambios_financieros() from public;
revoke execute on function public.proteger_cambios_financieros() from anon, authenticated;

notify pgrst, 'reload schema';

commit;
