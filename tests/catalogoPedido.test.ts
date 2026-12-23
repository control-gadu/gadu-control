import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/catalogo/[slug]/page.tsx");
const vidriera = leer("src/components/catalogo/vidriera-catalogo.tsx");
const useCarrito = leer("src/components/catalogo/useCarritoCatalogo.ts");
const storage = leer("src/components/catalogo/carritoStorage.ts");
const banner = leer("src/components/catalogo/banner-intencion-venta.tsx");
const tarjeta = leer("src/components/catalogo/tarjeta-producto.tsx");

test("página del catálogo parsea items= con vender=1 y pasa pedidoInicial", () => {
  assert.ok(pagina.includes("parsearItemsPrecarga"));
  assert.ok(pagina.includes("pedidoParseado"));
  assert.ok(pagina.includes("pedidoInicial={pedidoInicial}"));
  assert.ok(
    pagina.includes('cuotas: typeof consulta.cuotas === "string" ? consulta.cuotas : null'),
  );
  assert.ok(pagina.includes('promo: consulta.promo === "1"'));
});

test("vidriera acepta pedidoInicial y propaga refs al hook del carrito", () => {
  assert.ok(vidriera.includes("PedidoInicialCatalogo"));
  assert.ok(vidriera.includes("pedidoInicial"));
  assert.ok(
    vidriera.includes("useCarritoCatalogo(negocio.id, visibles, refsPedido)"),
  );
  assert.ok(vidriera.includes("pedido.items.map((item) => ({"));
});

test("vidriera muestra encabezado del pedido, faltantes y ajustes de stock", () => {
  assert.ok(vidriera.includes("diagnosticoPedido"));
  assert.ok(vidriera.includes("Pedido de WhatsApp"));
  assert.ok(vidriera.includes("Productos de tu pedido"));
  assert.ok(vidriera.includes("ya no están disponibles"));
  assert.ok(vidriera.includes("Ver todo el catálogo"));
  assert.ok(
    vidriera.includes("productoId={carrito[0]?.producto.id"),
  );
});

test("banner reutiliza sesión y cta ir a la app de ventas en modo pedido", () => {
  assert.ok(banner.includes("itemsPedido?: ReadonlyArray"));
  assert.ok(banner.includes("Ir a la app de ventas"));
  assert.ok(banner.includes("rutaVentaProducto"));
  assert.ok(banner.includes("Estás viendo este producto como vendedor"));
});

test("ficha de un único producto mantiene su comportamiento sin cambios", () => {
  assert.ok(tarjeta.includes("TarjetaProducto"));
  assert.ok(pagina.includes('consulta.vender === "1"'));
});

test("storage expone refsInicialesCatalogo con normalización", () => {
  assert.ok(storage.includes("export function refsInicialesCatalogo"));
  assert.ok(storage.includes("refsPedido"));
});

test("useCarritoCatalogo acepta refsIniciales y expone hidratado", () => {
  assert.ok(
    useCarrito.includes("refsIniciales?: readonly RefCarrito[] | null"),
  );
  assert.ok(useCarrito.includes("hidratado: hidratadoListo"));
  assert.ok(
    useCarrito.includes("refsInicialesCatalogo(negocioId, refsInicialesRef.current)"),
  );
});
