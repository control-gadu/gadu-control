-- ============================================================================
-- PAULA M CONTROL — FASE 15 (H-01): INTEGRIDAD FINANCIERA EN LA BASE
-- ============================================================================
-- Archivo: supabase/sql/fase15-integridad-financiera.sql
-- Copia formal (idéntica): supabase/migrations/20261204000000_integridad_financiera.sql
--
-- QUÉ HACE (aditivo puro; no borra datos):
--   1. CHECK constraints con NOT VALID (no rompen filas históricas, pero
--      bloquean los writes nuevos):
--        productos:   precio_costo >= 0, precio_venta >= 0, stock_actual >= 0
--        pagos:       monto > 0
--        ventas:      total >= 0, cantidad_cuotas >= 1
--        venta_items: cantidad > 0, precio_unitario >= 0, subtotal >= 0
--        cuotas:      monto > 0, monto_pagado >= 0, numero_cuota >= 1
--   2. Trigger BEFORE INSERT/UPDATE en venta_items: valida cantidad/precio y
--      recalcula subtotal = round(cantidad * precio_unitario, 2).
--   3. Trigger AFTER INSERT/UPDATE/DELETE en venta_items: recalcula
--      ventas.total = sum(subtotal) de la venta (no confía en el cliente).
--   4. Trigger BEFORE INSERT/UPDATE en ventas: ignora el total del cliente.
--      En INSERT queda 0 (la app inserta los ítems después); en UPDATE
--      recalcula con los ítems existentes.
--   5. Trigger BEFORE INSERT/UPDATE en pagos: valida monto > 0, que cuota y
--      venta existan y sean coherentes (misma venta/negocio) y bloquea el
--      sobrepago: monto <= saldo pendiente + 0.01, con saldo =
--      cuota.monto - sum(otros pagos de la cuota).
--   6. Trigger AFTER INSERT/UPDATE/DELETE en pagos: recalcula
--      cuotas.monto_pagado = sum(pagos.monto), estado pagada/pendiente y
--      fecha_pago = max(fecha_pago). Sólo toca la(s) cuota(s) afectada(s).
--
-- SEGURIDAD: triggers SECURITY DEFINER + search_path fijo para poder
-- sincronizar totales aun con RLS. Funciones internas revocadas de PUBLIC.
-- IDEMPOTENTE: DO + pg_constraint para constraints; DROP TRIGGER IF EXISTS +
-- CREATE; CREATE OR REPLACE. No usa DELETE/TRUNCATE/DROP TABLE.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. CHECK CONSTRAINTS (NOT VALID)
-- ----------------------------------------------------------------------------
do $f15$
declare
    v_item record;
begin
    for v_item in
        select *
          from (values
              ('productos',   'f15_productos_precio_costo',  'precio_costo >= 0'),
              ('productos',   'f15_productos_precio_venta',  'precio_venta >= 0'),
              ('productos',   'f15_productos_stock_actual',  'stock_actual >= 0'),
              ('pagos',       'f15_pagos_monto',             'monto > 0'),
              ('ventas',      'f15_ventas_total',            'total >= 0'),
              ('ventas',      'f15_ventas_cantidad_cuotas',  'cantidad_cuotas >= 1'),
              ('venta_items', 'f15_items_cantidad',          'cantidad > 0'),
              ('venta_items', 'f15_items_precio_unitario',   'precio_unitario >= 0'),
              ('venta_items', 'f15_items_subtotal',          'subtotal >= 0'),
              ('cuotas',      'f15_cuotas_monto',            'monto > 0'),
              ('cuotas',      'f15_cuotas_monto_pagado',     'monto_pagado >= 0'),
              ('cuotas',      'f15_cuotas_numero',           'numero_cuota >= 1')
          ) as t(tabla, conname, expr)
    loop
        if not exists (
            select 1
              from pg_constraint c
              join pg_class r on r.oid = c.conrelid
              join pg_namespace n on n.oid = r.relnamespace
             where n.nspname = 'public'
               and r.relname = v_item.tabla
               and c.conname = v_item.conname
               and c.contype = 'c'
        ) then
            execute format(
                'alter table public.%I add constraint %I check (%s) not valid',
                v_item.tabla, v_item.conname, v_item.expr
            );
        end if;
    end loop;
end
$f15$;

-- ----------------------------------------------------------------------------
-- 2. VENTA_ITEMS: validación + subtotal (BEFORE)
-- ----------------------------------------------------------------------------
create or replace function public.f15_venta_items_before()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    if new.cantidad is null or new.cantidad <= 0 then
        raise exception 'La cantidad del ítem debe ser mayor a 0'
            using errcode = '23514';
    end if;

    if new.precio_unitario is null or new.precio_unitario < 0 then
        raise exception 'El precio unitario del ítem no puede ser negativo'
            using errcode = '23514';
    end if;

    -- El subtotal SIEMPRE se calcula en la base; no se confía en el cliente.
    new.subtotal := round(new.cantidad * new.precio_unitario, 2);
    return new;
end;
$fn$;

drop trigger if exists trg_f15_venta_items_before on public.venta_items;
create trigger trg_f15_venta_items_before
    before insert or update on public.venta_items
    for each row execute function public.f15_venta_items_before();

-- ----------------------------------------------------------------------------
-- 3. VENTA_ITEMS: recalcular ventas.total (AFTER)
-- ----------------------------------------------------------------------------
create or replace function public.f15_venta_items_after()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_venta_nueva uuid;
    v_venta_vieja uuid;
begin
    if tg_op = 'DELETE' then
        v_venta_nueva := null;
        v_venta_vieja := old.venta_id;
    else
        v_venta_nueva := new.venta_id;
        v_venta_vieja := case when tg_op = 'UPDATE' then old.venta_id else null end;
    end if;

    if v_venta_nueva is not null then
        update public.ventas v
           set total = greatest(
                   coalesce((select total from public.ventas where id = v_venta_nueva), 0),
                   coalesce((select sum(i.subtotal)
                              from public.venta_items i
                             where i.venta_id = v_venta_nueva), 0))
          where v.id = v_venta_nueva;
    end if;

    -- Si un UPDATE movió el ítem de venta, también recalcula la vieja.
    if v_venta_vieja is not null and v_venta_vieja is distinct from v_venta_nueva then
        update public.ventas v
           set total = greatest(
                   coalesce((select total from public.ventas where id = v_venta_vieja), 0),
                   coalesce((select sum(i.subtotal)
                              from public.venta_items i
                             where i.venta_id = v_venta_vieja), 0))
          where v.id = v_venta_vieja;
    end if;

    return null;
end;
$fn$;

drop trigger if exists trg_f15_venta_items_after on public.venta_items;
create trigger trg_f15_venta_items_after
    after insert or update or delete on public.venta_items
    for each row execute function public.f15_venta_items_after();

-- ----------------------------------------------------------------------------
-- 4. VENTAS: el total no lo manda el cliente (BEFORE)
-- ----------------------------------------------------------------------------
create or replace function public.f15_ventas_before()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    if tg_op = 'INSERT' then
        -- La app inserta la venta ANTES de los ítems: arranca en 0.
        new.total := 0;
    else
        -- En UPDATE se recalcula desde los ítems existentes.
        new.total := coalesce(
            (select sum(i.subtotal)
               from public.venta_items i
              where i.venta_id = new.id), 0);
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_f15_ventas_before on public.ventas;
create trigger trg_f15_ventas_before
    before insert or update on public.ventas
    for each row execute function public.f15_ventas_before();

-- ----------------------------------------------------------------------------
-- 5. PAGOS: validación de monto, coherencia y sobrepago (BEFORE)
-- ----------------------------------------------------------------------------
create or replace function public.f15_pagos_before()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_cuota_monto       numeric(12,2);
    v_cuota_venta       uuid;
    v_cuota_negocio     uuid;
    v_venta_negocio     uuid;
    v_pagado_otros      numeric(12,2);
    v_saldo             numeric(12,2);
    v_devuelto_total    numeric(12,2);
    v_numero_cuota_target integer;
    v_pendiente_devuelto numeric(12,2);
    v_cuota_older       record;
    v_saldo_cuota_older numeric(12,2);
    v_aplicado_older    numeric(12,2);
begin
    if new.monto is null or new.monto <= 0 then
        raise exception 'El monto del pago debe ser mayor a 0'
            using errcode = '23514';
    end if;

    -- Cuota y venta deben existir y ser coherentes.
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

    -- Si el trigger de Fase 1 todavía no completó negocio_id, no lo exigimos;
    -- si vino, debe coincidir.
    if new.negocio_id is not null and new.negocio_id is distinct from v_cuota_negocio then
        raise exception 'El pago debe pertenecer al mismo negocio que la cuota'
            using errcode = '23514';
    end if;

    -- Sobrepago: no puede superar el saldo pendiente (tolerancia 0.01).
    select coalesce(sum(p.monto), 0)
      into v_pagado_otros
      from public.pagos p
     where p.cuota_id = new.cuota_id
       and (new.id is null or p.id <> new.id);

    v_saldo := v_cuota_monto - v_pagado_otros;

    -- P2: También considerar el devuelto_total de la venta.
    -- La devolución se asigna a cuotas de la más antigua a la más nueva;
    -- por tanto, restamos de v_saldo el monto de devuelto que ya fue asignado
    -- a esta cuota y a las más antiguas.
    select coalesce(devuelto_total, 0) into v_devuelto_total from public.ventas where id = new.venta_id;

    if v_devuelto_total > 0 then
        -- Obtener el número de cuota objetivo
        select numero_cuota into v_numero_cuota_target from public.cuotas where id = new.cuota_id;

        -- Procesar cuotas más antiguas que la objetivo, en orden,
        -- para determinar cuánto del devuelto ya fue asignado a ellas.
        v_pendiente_devuelto := v_devuelto_total;
        FOR v_cuota_older IN
            SELECT id, monto, monto_pagado FROM public.cuotas
            WHERE venta_id = new.venta_id AND numero_cuota < v_numero_cuota_target
            ORDER BY numero_cuota
        LOOP
            v_saldo_cuota_older := v_cuota_older.monto - v_cuota_older.monto_pagado;
            v_aplicado_older := least(v_pendiente_devuelto, v_saldo_cuota_older);
            v_pendiente_devuelto := v_pendiente_devuelto - v_aplicado_older;
        END LOOP;

        -- Ahora v_pendiente_devuelto es lo que quedó del devuelto después de asignar a las cuotas más antiguas.
        -- El saldo disponible neto para esta cuota es:
        v_saldo := v_saldo - (v_devuelto_total - v_pendiente_devuelto);
    end if;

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
-- 6. PAGOS: recalcular cuota (AFTER)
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
         where p.cuota_id = v_id;

        update public.cuotas c
           set monto_pagado = v_pagado,
               estado = case when v_pagado >= c.monto then 'pagada' else 'pendiente' end,
               fecha_pago = (select max(p.fecha_pago)
                               from public.pagos p
                              where p.cuota_id = c.id),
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

-- ----------------------------------------------------------------------------
-- 7. PERMISOS DE LOS HELPERS INTERNOS
-- ----------------------------------------------------------------------------
revoke all on function public.f15_venta_items_before() from public;
revoke all on function public.f15_venta_items_after() from public;
revoke all on function public.f15_ventas_before() from public;
revoke all on function public.f15_pagos_before() from public;
revoke all on function public.f15_pagos_after() from public;

-- ----------------------------------------------------------------------------
-- 8. CIERRE
-- ----------------------------------------------------------------------------
notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- DIAGNÓSTICO (solo lectura)
-- ============================================================================
select 'FASE 15 — INTEGRIDAD FINANCIERA COMPLETA' as resultado;

select r.relname as tabla, c.conname, c.convalidated as validada
  from pg_constraint c
  join pg_class r on r.oid = c.conrelid
  join pg_namespace n on n.oid = r.relnamespace
 where n.nspname = 'public'
   and r.relname in ('productos', 'pagos', 'ventas', 'venta_items', 'cuotas')
   and c.conname like 'f15_%'
 order by r.relname, c.conname;

select t.tgname as trigger_name,
       r.relname as tabla,
       pg_get_triggerdef(t.oid) as definicion
  from pg_trigger t
  join pg_class r on r.oid = t.tgrelid
  join pg_namespace n on n.oid = r.relnamespace
 where n.nspname = 'public'
   and r.relname in ('ventas', 'venta_items', 'pagos')
   and t.tgname like 'trg_f15_%'
 order by r.relname, t.tgname;

select p.proname,
       p.prosecdef as security_definer,
       array_to_string(p.proconfig, ', ') as config
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('f15_venta_items_before', 'f15_venta_items_after',
                     'f15_ventas_before', 'f15_pagos_before', 'f15_pagos_after')
 order by p.proname;
