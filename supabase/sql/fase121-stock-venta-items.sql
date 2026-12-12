-- ============================================================================
-- P0.2 · STOCK AL VENDER: DESCUENTO EN LA NUBE DESDE `venta_items`
-- ============================================================================
-- Contexto:
--   `crearVentaACreditoLocal()` ya descuenta stock en IndexedDB, pero no encola
--   `productos`. El stock de la nube quedaba viejo y una revendedora no puede
--   actualizar `productos` por RLS.
--
-- Solución:
--   Trigger `after insert` sobre `venta_items` que descuenta
--   `productos.stock_actual` del MISMO negocio, con `security definer`.
--   Así funciona para dueña, empleada y revendedora, sin tocar el motor de
--   sync ni agregar un `productos UPDATE` a la cola.
--
-- Reglas:
--   * Sólo items con `producto_id` no nulo.
--   * Verifica stock suficiente antes de descontar.
--   * Si el producto no existe, es de otro negocio o no alcanza el stock,
--     lanza `stock_insuficiente` y la transacción del item falla.
--   * Es idempotente: `after insert` no se repite en un upsert que actualiza
--     una fila existente.
--   * Las devoluciones siguen reponiendo stock por su trigger existente.
--   * No toca gastos, caja, balance, syncEngine ni catálogo.
-- ============================================================================

begin;

create or replace function public.fn_descontar_stock_venta_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    if new.producto_id is null then
        return new;
    end if;

    if new.cantidad is null or new.cantidad <= 0 then
        raise exception 'cantidad_invalida'
            using errcode = '23514';
    end if;

    update public.productos p
       set stock_actual = p.stock_actual - new.cantidad,
           updated_at = timezone('utc'::text, now())
     where p.id = new.producto_id
       and p.negocio_id = new.negocio_id
       and p.stock_actual >= new.cantidad;

    if not found then
        raise exception 'stock_insuficiente'
            using errcode = '23514';
    end if;

    return new;
end;
$fn$;

comment on function public.fn_descontar_stock_venta_item() is
    'P0.2: descuenta productos.stock_actual al insertar un venta_item; funciona para todos los roles sin encolar productos.';

drop trigger if exists trg_descontar_stock_venta_item on public.venta_items;
create trigger trg_descontar_stock_venta_item
    after insert on public.venta_items
    for each row execute function public.fn_descontar_stock_venta_item();

notify pgrst, 'reload schema';

commit;
