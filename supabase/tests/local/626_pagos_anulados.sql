-- ============================================================================
-- 626_pagos_anulados.sql — VERIFICACIÓN LOCAL P0.3
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141570000.
-- Usa un pago/cuota existentes y hace ROLLBACK al final.
-- ============================================================================

begin;

do $qa$
declare
    v_pago  record;
    v_cuota record;
begin
    select p.id, p.user_id, p.venta_id, p.cuota_id, p.monto, p.negocio_id
      into v_pago
      from public.pagos p
      join public.cuotas c on c.id = p.cuota_id
     where p.anulado_en is null
       and p.monto >= c.monto
     order by p.created_at
     limit 1;

    if not found then
        raise exception 'No hay pago/cuota de prueba para 626';
    end if;

    select id, monto, monto_pagado, estado
      into v_cuota
      from public.cuotas
     where id = v_pago.cuota_id;

    update public.pagos
       set anulado_en = timezone('utc'::text, now())
     where id = v_pago.id;

    select monto_pagado, estado
      into v_cuota.monto_pagado, v_cuota.estado
      from public.cuotas
     where id = v_pago.cuota_id;

    if v_cuota.monto_pagado <> 0 or v_cuota.estado <> 'pendiente' then
        raise exception 'La cuota no volvió a pendiente al anular: % / %',
            v_cuota.monto_pagado, v_cuota.estado;
    end if;

    -- Un pago de reemplazo debe poder ocupar el saldo que dejó el anulado.
    insert into public.pagos (
        id, user_id, cuota_id, venta_id, monto, fecha_pago,
        metodo_pago, negocio_id, created_at
    ) values (
        gen_random_uuid(), v_pago.user_id, v_pago.cuota_id, v_pago.venta_id,
        v_cuota.monto, timezone('utc'::text, now()), 'efectivo',
        v_pago.negocio_id, timezone('utc'::text, now())
    );

    select monto_pagado, estado
      into v_cuota.monto_pagado, v_cuota.estado
      from public.cuotas
     where id = v_pago.cuota_id;

    if v_cuota.monto_pagado <> v_cuota.monto or v_cuota.estado <> 'pagada' then
        raise exception 'El reemplazo no completó la cuota: % / %',
            v_cuota.monto_pagado, v_cuota.estado;
    end if;

    raise notice 'TODO OK — pago anulado excluido y reemplazo permitido';
end;
$qa$;

rollback;
