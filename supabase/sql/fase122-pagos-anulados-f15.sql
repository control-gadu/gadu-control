-- ============================================================================
-- P0.3 · PAGOS ANULADOS: SOFT DELETE + TRIGGERS F15
-- ============================================================================
-- Contexto:
--   La app anula un pago con `anulado_en`, pero el esquema solo tenía ese
--   campo en un script manual y los triggers F15 seguían sumando todos los
--   pagos, incluidos los anulados.
--
-- Esta migración:
--   1. Agrega `anulado_en` y `anulado_por` de forma idempotente.
--   2. Crea el índice parcial de pagos vigentes.
--   3. Reemplaza `f15_pagos_before` para no contar anulados en el sobrepago.
--   4. Reemplaza `f15_pagos_after` para recalcular `monto_pagado`/estado/
--      fecha_pago solo con pagos vigentes.
--
-- No toca gastos, caja, balance, syncEngine ni catálogo.
-- ============================================================================

begin;

alter table public.pagos
    add column if not exists anulado_en timestamptz,
    add column if not exists anulado_por uuid references auth.users(id) on delete set null;

create index if not exists idx_pagos_vigentes_fecha
    on public.pagos (user_id, fecha_pago)
    where anulado_en is null;

comment on column public.pagos.anulado_en is
    'Soft delete: si tiene fecha, el pago no cuenta en saldos, totales ni cierre de caja.';

comment on column public.pagos.anulado_por is
    'Usuario que anuló el pago (auditoría).';

-- ----------------------------------------------------------------------------
-- 1 · PAGOS BEFORE: el sobrepago se calcula solo con pagos vigentes
-- ----------------------------------------------------------------------------
create or replace function public.f15_pagos_before()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_cuota_monto   numeric(12,2);
    v_cuota_venta   uuid;
    v_cuota_negocio uuid;
    v_venta_negocio uuid;
    v_pagado_otros  numeric(12,2);
    v_saldo         numeric(12,2);
begin
    if new.monto is null or new.monto <= 0 then
        raise exception 'El monto del pago debe ser mayor a 0'
            using errcode = '23514';
    end if;

    select q.monto, q.venta_id, q.negocio_id
      into v_cuota_monto, v_cuota_venta, v_cuota_negocio
      from public.cuotas q
     where q.id = new.cuota_id;

    if not found then
        raise exception 'El pago debe apuntar a una cuota existente'
            using errcode = '23514';
    end if;

    select v.negocio_id
      into v_venta_negocio
      from public.ventas v
     where v.id = new.venta_id;

    if not found then
        raise exception 'El pago debe apuntar a una venta existente'
            using errcode = '23514';
    end if;

    if v_cuota_venta is distinct from new.venta_id then
        raise exception 'La cuota del pago no pertenece a la venta indicada'
            using errcode = '23514';
    end if;

    if v_cuota_negocio is distinct from v_venta_negocio then
        raise exception 'La cuota y la venta del pago deben pertenecer al mismo negocio'
            using errcode = '23514';
    end if;

    if new.negocio_id is not null and new.negocio_id is distinct from v_cuota_negocio then
        raise exception 'El pago debe pertenecer al mismo negocio que la cuota'
            using errcode = '23514';
    end if;

    -- P0.3: un pago anulado no ocupa saldo de la cuota.
    select coalesce(sum(p.monto), 0)
      into v_pagado_otros
      from public.pagos p
     where p.cuota_id = new.cuota_id
       and (new.id is null or p.id <> new.id)
       and p.anulado_en is null;

    v_saldo := v_cuota_monto - v_pagado_otros;

    if new.monto > v_saldo + 0.01 then
        raise exception 'El pago (%) supera el saldo pendiente de la cuota (%)',
            new.monto, greatest(v_saldo, 0)
            using errcode = '23514';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_f15_pagos_before on public.pagos;
create trigger trg_f15_pagos_before
    before insert or update on public.pagos
    for each row execute function public.f15_pagos_before();

-- ----------------------------------------------------------------------------
-- 2 · PAGOS AFTER: la cuota se recalcula solo con pagos vigentes
-- ----------------------------------------------------------------------------
create or replace function public.f15_pagos_after()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_cuota_ids uuid[] := array[]::uuid[];
    v_id        uuid;
    v_pagado    numeric(12,2);
begin
    if tg_op = 'DELETE' then
        v_cuota_ids := array[old.cuota_id];
    elsif tg_op = 'INSERT' then
        v_cuota_ids := array[new.cuota_id];
    elsif old.cuota_id is distinct from new.cuota_id then
        v_cuota_ids := array[old.cuota_id, new.cuota_id];
    else
        v_cuota_ids := array[new.cuota_id];
    end if;

    foreach v_id in array v_cuota_ids loop
        select coalesce(sum(p.monto), 0)
          into v_pagado
          from public.pagos p
         where p.cuota_id = v_id
           and p.anulado_en is null;

        update public.cuotas c
           set monto_pagado = v_pagado,
               estado = case when v_pagado >= c.monto then 'pagada' else 'pendiente' end,
               fecha_pago = (
                   select max(p.fecha_pago)
                     from public.pagos p
                    where p.cuota_id = c.id
                      and p.anulado_en is null
               ),
               updated_at = timezone('utc'::text, now())
         where c.id = v_id;
    end loop;

    return null;
end;
$fn$;

drop trigger if exists trg_f15_pagos_after on public.pagos;
create trigger trg_f15_pagos_after
    after insert or update or delete on public.pagos
    for each row execute function public.f15_pagos_after();

notify pgrst, 'reload schema';

commit;
