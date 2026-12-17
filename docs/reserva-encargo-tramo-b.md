# Reserva por encargo — Tramo B (esqueleto)

Lógica pura, hook local-first, modal y endpoint de vencimiento. **Sin SQL ni
cambios en zonas protegidas/concurrentes.** La integración en el catálogo y en
la pantalla de venta queda para el tramo siguiente.

## Archivos nuevos

| Archivo | Rol |
|---------|-----|
| `src/lib/reservaEncargo.ts` | Tipos y lógica pura: `ReservaEncargo`, `estadoReserva()`, `filtrarReservasVigentes()`, `stockVisible()`, `productoDeslistado()`, `normalizarPlazoHoras()`, `calcularVencimiento()`, `normalizarReservasEncargo()`. |
| `src/hooks/useReservasEncargo.ts` | Hook local-first. Guarda las reservas en la tabla existente `settings` (clave `reservas.encargo.v1`, sin tocar `src/db/dexie.ts`). Expone `crearReserva()`, `vencerReservas()`, `convertirReserva()`, `liberarReserva()`. Vence solo al montar, cada 30 s con la pestaña visible y al volver a ella. |
| `src/components/ventas/reserva-encargo-modal.tsx` | Modal "Reservar por encargo": plazo **5h / 10h / Personalizado**, cantidad, quién reserva (opcional) y botón **Reservar**. |
| `src/app/api/reservas-encargo/vencer/route.ts` | `POST /api/reservas-encargo/vencer` stateless: recibe `{ reservas, ahora? }`, devuelve las vencidas marcadas y las vigentes. No persiste ni consulta Supabase. |
| `tests/reservaEncargo.test.ts` | Tests unitarios de la lógica pura. |

### Modelo de estado

- `estado` persistido: `vigente | vencida | convertida | liberada`.
- `estadoReserva(reserva, ahora)` calcula el estado efectivo: una reserva
  `vigente` cuyo `vence_en` ya pasó es `vencida` sin depender de que corra
  `vencerReservas()`. `convertida` y `liberada` son terminales.
- `filtrarReservasVigentes(reservas, ahora)` devuelve sólo las efectivamente
  vigentes (una lista nueva, sin mutar).
- `stockVisible(producto, reservas, ahora)` = `max(0, stock_actual - suma de
  cantidades de reservas vigentes del producto)`.

**`stock_actual` real nunca se modifica.** El descuento es sólo de cálculo: al
vencer o liberar una reserva, deja de estar vigente y el stock visible vuelve
solo.

## Integración mínima para el Tramo C

### 1. `src/lib/catalogo.ts`

Hoy `productosVisibles(productos)` (alrededor de la línea 1057) filtra
`stock_actual > 0`. La integración mínima es aceptar las reservas y aplicar
`stockVisible()` antes de decidir si el producto se lista:

```ts
import { stockVisible, type MomentoReserva, type ReservaEncargo } from "./reservaEncargo";

export function productosVisibles(
  productos: readonly ProductoCatalogo[],
  reservas: readonly ReservaEncargo[] = [],
  ahora?: MomentoReserva,
): ProductoCatalogo[] {
  return ordenarProductosCatalogo(
    productos
      .map((producto) => ({
        ...producto,
        stock_actual: stockVisible(producto, reservas, ahora),
      }))
      .filter(
        (producto) =>
          Number.isFinite(producto.stock_actual) &&
          producto.stock_actual > 0 &&
          visibleEnCatalogo(producto),
      ),
  );
}
```

Al llamar sin reservas (`productosVisibles(productos)`) el comportamiento
actual no cambia. Los call sites que hoy pasan sólo `productos`:

- `src/app/catalogo/[slug]/page.tsx` (líneas ~73 y ~136)
- `src/app/catalogo/[slug]/[producto_slug]/page.tsx` (línea ~142)
- `src/components/catalogo/vidriera-catalogo.tsx` (línea ~136)

**Límite importante (Tramo C):** las reservas del Tramo B viven en el IndexedDB
del dispositivo. El catálogo público se renderiza en servidor desde Supabase y
no puede verlas. Para "deslistar del catálogo público" de forma global hace
falta persistencia remota (tabla/RPC `reservas_encargo`) y que el servidor
pase esas reservas a `productosVisibles`. Mientras tanto, la integración local
sirve para la vista del dueño (`ventas/nueva`) y la vista previa local, y el
`POST /api/reservas-encargo/vencer` queda listo para que la RPC remota use la
misma semántica (`estadoReserva`).

### 2. `src/app/ventas/nueva/page.tsx`

Punto de partida: `useProductos()` (línea ~175) y la lista
`productosFiltrados.map(...)` (línea ~1141), que hoy usa
`producto.stock_actual` para `sinStock`, `sinMasStock`, el máximo del carrito
(línea ~1208) y `agregarProducto` (~640). `stock_actual` real no debe editarse.

Pasos mínimos:

1. Importar `useReservasEncargo` y `stockVisible`.
2. Al inicio del componente, obtener `const { reservas, vigentes, convertirReserva, liberarReserva } = useReservasEncargo();`.
3. Derivar el stock que ve la venta sin mutar los productos de Dexie:

   ```ts
   const stockVisiblePorProducto = useMemo(() => {
     const mapa = new Map<string, number>();
     for (const producto of productos) {
       mapa.set(producto.id, stockVisible(producto, reservas));
     }
     return mapa;
   }, [productos, reservas]);
   ```

   Usar `stockVisiblePorProducto.get(producto.id) ?? 0` en `sinStock`,
   `sinMasStock`, `maximo` del carrito y `agregarProducto` (en vez de
   `producto.stock_actual`).
4. Agregar un botón **"Reservar por encargo"** junto al de "Agregar" (o en la
   fila del producto). Al tocarlo guardar el producto y abrir
   `<ReservaEncargoModal open onClose producto={productoAReservar}
   negocioId={acceso?.negocioId ?? null}
   stockVisibleActual={stockVisiblePorProducto.get(productoAReservar.id) ?? 0}
   onReservada={...} />`.
   El modal ya trae el selector 5h / 10h / Personalizado y el botón Reservar.
5. Al confirmar la venta, `crearVentaACreditoLocal(...)` (línea ~731) devuelve
   `{ venta, cuotas }`: para cada reserva convertida llamar
   `convertirReserva(reservaId, venta.id)`. La venta ya descuenta
   `stock_actual`; la reserva deja de restar al pasar a `convertida` (evita
   doble conteo).
6. Si el usuario cancela la reserva antes de vender: llamar
   `liberarReserva(reserva.id)`. Si vence, el hook la marca `vencida` y
   `estadoReserva`/`stockVisible` ya dejan de contarla.
7. Cuando `stockVisiblePorProducto` llega a cero, la fila debe mostrarse "sin
   stock" y deshabilitar "Agregar": ese es el efecto de deslistado local
   documentado para `productosVisibles` en el punto 1.

### 3. Endpoint y programación

- El hook ya hace el vencimiento automático en el navegador.
- `POST /api/reservas-encargo/vencer` con `{ reservas, ahora? }` permite probar
  la regla de vencimiento sin DB; devuelve `vencidas` (ids), `vigentes` (ids),
  `liberadas` (conteo), `reservas` normalizadas y `ahora`.
- Un cron (Vercel Cron o el scheduler del hosting) podrá llamarlo cuando exista
  la persistencia remota; hoy no hay tabla `reservas_encargo` y no se agrega
  SQL en este tramo.

## Pruebas

- `tests/reservaEncargo.test.ts`: plazos, vencimiento exacto, estados
  terminales, filtro sin mutar, resta de stock por producto, no negativos,
  liberación al vencer, `productoDeslistado()` y saneamiento de JSON.
- Para validar el tramo: `npm run typecheck`, `npm test`, `git diff --check`.

## Tramo C — conexión hecha

- `src/lib/catalogo.ts`: `aplicarReservasCatalogo()` copia los productos con
  `stock_actual` visible y `reservado`; `productosVisibles(productos, reservas,
  ahora?)` filtra los que quedan en cero. Sin reservas el resultado no cambia.
- `src/components/catalogo/catalogo-con-reservas-locales.tsx`: puente cliente
  que lee `useReservasEncargo()` y pasa `reservas` a `VidrieraCatalogo`; la
  página `src/app/catalogo/[slug]/page.tsx` lo usa en lugar de la vidriera
  directa. `TarjetaProducto` muestra el badge "Reservado" si `reservado > 0`.
  `DetalleProductoPublico` también aplica las reservas locales (stock visible,
  ficha y relacionados).
- `src/app/ventas/nueva/page.tsx`: stock visible por producto, botón
  "Reservar" que abre el modal, bloque "Reservas por encargo vigentes" con
  "Usar en la venta" / "Liberar", y al confirmar la venta las reservas usadas
  pasan a `convertida` con el id de la venta (`convertirReserva`).

**Límite vigente:** las reservas siguen guardándose en IndexedDB del
dispositivo. El descuento de stock visible es local a ese navegador; para que
un visitante en otro dispositivo (o el catálogo renderizado en servidor) vea
el deslistado hace falta persistencia remota/SQL, todavía fuera de alcance.
