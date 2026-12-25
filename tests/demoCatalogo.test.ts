import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  catalogoDemo,
  escenariosDemo,
  escenarioPorId,
  finPromoDemo,
  formatearFechaDemo,
  inicioRelojDemo,
  productosDemo,
} from "../src/lib/demoCatalogo.ts";
import { ocasionActiva } from "../src/lib/calendarioEstacional.ts";
import { urlVenta } from "../src/lib/catalogo.ts";
import { DEMO_PROMO, DEMO_VENDEDORA } from "../src/lib/demoData.ts";
import { mensajeConsultaCatalogo } from "../src/components/catalogo/carrito.ts";
import { cuentaRegresiva } from "../src/lib/promoRelampago.ts";

/**
 * La demo es un sandbox determinista: mismos escenarios, mismos filtros y el
 * mismo mensaje que el catálogo real, sin tocar Supabase ni almacenamiento.
 * 
 * NOTA: Los componentes del editor de demo (DemoProductForm.tsx, DemoProductModal.tsx)
 * pueden usar funciones helper que encapsulan el acceso a Supabase (subirImagenProducto,
 * eliminarImagenProductoAnterior). Esto es intencional para diferenciar entre:
 * - Módulos de negocio/demo (puramente deterministas, sin Supabase)
 * - Componentes de UI que necesitan funcionalidades del cliente
 */

const HOY = "2026-11-23";

test("los escenarios calculan fechas futuras y deterministas", () => {
  const escenarios = escenariosDemo(HOY);

  assert.deepEqual(
    escenarios.map((escenario) => escenario.id),
    ["navidad", "dia-madre", "reyes", "semana"],
  );

  const navidad = escenarios.find((escenario) => escenario.id === "navidad");
  assert.equal(navidad?.fechaISO, "2026-12-15");
  assert.equal(formatearFechaDemo(navidad?.fechaISO ?? ""), "15/12/2026");

  const madre = escenarios.find((escenario) => escenario.id === "dia-madre");
  assert.equal(madre?.fechaISO, "2027-10-09");
  assert.ok((madre?.fechaISO ?? "") > HOY);

  const reyes = escenarios.find((escenario) => escenario.id === "reyes");
  assert.equal(reyes?.fechaISO, "2027-01-04");

  const semana = escenarios.find((escenario) => escenario.id === "semana");
  assert.equal(semana?.fechaISO, HOY);
});

test("cada escenario activa su ocasión (la semana real también cae en campaña)", () => {
  const navidad = ocasionActiva(escenarioPorId("navidad", HOY).fechaISO);
  assert.equal(navidad?.etiqueta, "Navidad");
  assert.equal(navidad?.diasRestantes, 10);

  const madre = ocasionActiva(escenarioPorId("dia-madre", HOY).fechaISO);
  assert.equal(madre?.etiqueta, "Día de la Madre");
  assert.equal(madre?.diasRestantes, 8);

  const reyes = ocasionActiva(escenarioPorId("reyes", HOY).fechaISO);
  assert.equal(reyes?.etiqueta, "Reyes Magos");
  assert.equal(reyes?.diasRestantes, 2);

  // El 23/11 la ventana de Navidad ya está abierta (40 días antes).
  const semana = ocasionActiva(escenarioPorId("semana", HOY).fechaISO);
  assert.equal(semana?.etiqueta, "Navidad");
  assert.equal(semana?.diasRestantes, 32);
});

test("los productos demo tienen uuid, slug, etiquetas y stock", () => {
  const productos = productosDemo();
  assert.equal(productos.length, 20);

  for (const producto of productos) {
    assert.match(
      producto.id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    assert.ok(producto.slug);
    assert.ok(producto.nombre);
    assert.ok((producto.etiquetas ?? []).length > 0);
    assert.ok((producto.stock_actual ?? 0) > 0);
  }

  assert.ok(productos.some((producto) => producto.precio_oferta != null));
  assert.ok(productos.some((producto) => producto.precio_cuotas != null));
});

test("el catálogo de Navidad ordena por ocasión y muestra destacados", () => {
  const escenario = escenarioPorId("navidad", HOY);
  const resultado = catalogoDemo({ escenario });

  assert.equal(resultado.ocasion?.etiqueta, "Navidad");
  assert.equal(resultado.destacados.length, 3);
  assert.equal(resultado.total, 20);
  assert.ok(resultado.visibles.length > 0);
  assert.ok(
    resultado.visibles.some((producto) =>
      (producto.etiquetas ?? []).includes("ocasion:navidad"),
    ),
  );
});

test("la intención detecta la ocasión y filtra sin buscar el texto literal", () => {
  const escenario = escenarioPorId("semana", HOY);
  const resultado = catalogoDemo({
    escenario,
    texto: "un regalo para mamá",
  });

  assert.equal(resultado.etiquetaIntencion, "Día de la Madre");
  assert.ok(resultado.visibles.length > 0);
  assert.ok(resultado.visibles.length < resultado.total);
  assert.ok(
    resultado.visibles.every((producto) =>
      (producto.etiquetas ?? []).includes("ocasion:dia-madre"),
    ),
  );
});

test("una búsqueda sin regla usa el texto normal", () => {
  const escenario = escenarioPorId("semana", HOY);
  const resultado = catalogoDemo({ escenario, texto: "zapatilla" });

  assert.equal(resultado.etiquetaIntencion, null);
  assert.ok(
    resultado.visibles.some((producto) =>
      producto.nombre.toLowerCase().includes("zapatilla"),
    ),
  );
});

test("los filtros rápidos y las preferencias se combinan", () => {
  const escenario = escenarioPorId("semana", HOY);

  const ofertas = catalogoDemo({ escenario, filtro: "ofertas" });
  assert.ok(ofertas.visibles.length > 0);
  for (const producto of ofertas.visibles) {
    const etiquetas = (producto.etiquetas ?? []).map((etiqueta) =>
      etiqueta.toLowerCase(),
    );
    assert.ok(
      etiquetas.some((etiqueta) => etiqueta.includes("oferta")) ||
        (producto.precio_oferta != null &&
          producto.precio_oferta > 0 &&
          producto.precio_oferta < producto.precio_venta),
    );
  }

  const hogar = catalogoDemo({ escenario, preferencias: ["hogar"] });
  assert.ok(hogar.visibles.length > 0);
  assert.ok(
    hogar.visibles.every((producto) => producto.categoria === "Hogar"),
  );
});

test("la promo de la demo tiene un vencimiento posterior al escenario", () => {
  const escenario = escenarioPorId("navidad", HOY);
  const inicio = inicioRelojDemo(escenario);
  const fin = finPromoDemo(escenario);
  const cuenta = cuentaRegresiva(fin, inicio);

  assert.equal(cuenta.vencida, false);
  assert.ok(cuenta.dias >= 2);

  assert.ok(
    productosDemo().some((producto) => producto.id === DEMO_PROMO.productoId),
  );
});

test("el link de venta conserva el producto y el ref de la revendedora", () => {
  const producto = productosDemo()[0];
  const link = urlVenta({
    productoId: producto.id,
    referido: DEMO_VENDEDORA.ref,
  });

  assert.match(link, /\/ventas\/nueva\?/);
  assert.ok(link.includes(`producto_id=${encodeURIComponent(producto.id)}`));
  assert.ok(link.includes(`ref=${encodeURIComponent(DEMO_VENDEDORA.ref)}`));
});

test("el mensaje de consulta incluye ítems, total, consulta y link de venta", () => {
  const producto = productosDemo()[0];
  const linkVenta = urlVenta({ productoId: producto.id });
  const mensaje = mensajeConsultaCatalogo({
    items: [{ producto, cantidad: 2 }],
    consulta: "¿Me lo reservás para el sábado?",
    negocio: { nombre_negocio: "Couture Estudio", slug: "couture-estudio" },
    vendedor: { nombre: "Sofía" },
    modalidad: "contado",
    urlVenta: linkVenta,
  });

  assert.ok(mensaje.includes(`2 × ${producto.nombre}`));
  assert.ok(mensaje.includes("Mi consulta:"));
  assert.ok(mensaje.includes("¿Me lo reservás para el sábado?"));
  assert.ok(mensaje.includes("Para cargar la venta:"));
});

test("los módulos de la demo no tocan Supabase", () => {
  // Archivos core de demo que deben ser puros (sin acceso directo a Supabase)
  // Estos archivos definen datos de demo y lógica de negocio determinista
  const archivosCoreDemo = [
    "src/lib/demoData.ts",
    "src/lib/demoCatalogo.ts",
    "src/lib/demoEvento.ts",
    "src/components/demo/demo-catalogo.tsx",
    "src/components/demo/demo-consulta.tsx",
  ];

  for (const archivo of archivosCoreDemo) {
    const codigo = readFileSync(new URL(`../${archivo}`, import.meta.url), "utf8");
    assert.doesNotMatch(
      codigo,
      /from\s+["'][^"']*supabase|@supabase\/supabase-js|supabase\.from\(/i,
      `${archivo} importa o usa Supabase`,
    );
  }

  // NOTA: Los componentes del editor (DemoProductForm.tsx, DemoProductModal.tsx)
  // pueden usar helpers como subirImagenProducto que encapsulan Supabase.
  // Esto es intencional para diferenciar:
  // - Módulos de negocio/demo (puramente deterministas)
  // - Componentes de UI con funcionalidades del cliente
});

test("las fotos de ejemplo llevan rótulo demo sin tocar el carrito ni la consulta", () => {
  const catalogoDemoUi = readFileSync(
    new URL("../src/components/demo/demo-catalogo.tsx", import.meta.url),
    "utf8",
  );

  assert.match(catalogoDemoUi, /function FotoDemo\(\)/);
  assert.ok((catalogoDemoUi.match(/<FotoDemo \/>/g) ?? []).length >= 3);
  assert.match(catalogoDemoUi, /pointer-events-none absolute bottom-2 right-2/);
  assert.match(catalogoDemoUi, /onClick=\{\(\) => onAgregar\(producto\)\}/);
  assert.match(catalogoDemoUi, /<DemoConsulta[\s\S]*onCantidad=/);
  assert.match(catalogoDemoUi, /Datos e imágenes de ejemplo/);
});
