-- ============================================================================
-- 625_stock_venta_items.sql — VERIFICACIÓN LOCAL P0.2
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141560000.
-- Usa un producto/venta existentes y hace ROLLBACK al final.
-- ============================================================================

begin;

do $qa$
declare
    v_producto record;
    v_venta    record;
    v_stock    integer;
    v_item     uuid;
begin
    select p.id, p.negocio_id, p.nombre, p.stock_actual, p.precio_venta
      into v_producto
      from public.productos p
     where p.stock_actual >= 1
       and p.negocio_id is not null
       and exists (
           select 1
             from public.ventas v
            where v.negocio_id = p.negocio_id
       )
     order by p.id
     limit 1;

    if not found then
        raise exception 'No hay producto/venta de prueba para 625';
    end if;

    select v.id, v.user_id
      into v_venta
      from public.ventas v
     where v.negocio_id = v_producto.negocio_id
     order by v.created_at
     limit 1;

    insert into public.venta_items (
        id, user_id, negocio_id, venta_id, producto_id,
        nombre_producto, cantidad, precio_unitario, subtotal, created_at
    ) values (
        gen_random_uuid(), v_venta.user_id, v_producto.negocio_id,
        v_venta.id, v_producto.id, v_producto.nombre, 1,
        v_producto.precio_venta, v_producto.precio_venta,
        timezone('utc'::text, now())
    ) returning id into v_item;

    select stock_actual into v_stock
      from public.productos
     where id = v_producto.id;

    if v_stock <> v_producto.stock_actual - 1 then
        raise exception 'Stock esperado %, obtenido %', v_producto.stock_actual - 1, v_stock;
    end if;

    -- Stock insuficiente: el INSERT debe fallar con 23514 y no dejar cambios.
    begin
        insert into public.venta_items (
            id, user_id, negocio_id, venta_id, producto_id,
            nombre_producto, cantidad, precio_unitario, subtotal, created_at
        ) values (
            gen_random_uuid(), v_venta.user_id, v_producto.negocio_id,
            v_venta.id, v_producto.id, v_producto.nombre,
            v_producto.stock_actual + 1, v_producto.precio_venta, 0,
            timezone('utc'::text, now())
        );
        raise exception 'stock_insuficiente no bloqueó el item';
    exception
        when sqlstate '23514' then
            null;
    end;

    raise notice 'TODO OK — stock descontado y stock insuficiente bloqueado';
end;
$qa$;

rollback;
