import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { DEMO_PRODUCTOS } from "../src/lib/demoData.ts";

/**
 * Tramo 0 — contratos básicos de las migraciones.
 *
 * No ejecuta SQL: protege los arreglos de sintaxis y evita que aparezcan
 * timestamps duplicados nuevos. Los cuatro pares históricos están documentados
 * en supabase/migrations/README.md y no se renombran para no romper el
 * historial de migraciones ya aplicadas en remoto.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const MIGRACION_DEMO =
  "supabase/migrations/20270118000000_demo_catalogo.sql";
const SEED_DEMO = "supabase/sql/demo_catalogo_seed.sql";
const MIGRACION_FOUNDER =
  "supabase/migrations/20270142000000_fix_mi_suscripcion_founder.sql";
const ESPEJO_FOUNDER = "supabase/sql/fase159-fix-mi-suscripcion-founder.sql";

test("demo_catalogo y su seed no conservan escapes de shell", () => {
  for (const ruta of [MIGRACION_DEMO, SEED_DEMO]) {
    const texto = leer(ruta);
    assert.equal(
      texto.includes("'\\''"),
      false,
      `${ruta} conserva el escape de shell '\\''`,
    );
    assert.equal(
      texto.includes("\\'"),
      false,
      `${ruta} conserva una comilla escapada con barra invertida`,
    );
  }

  const migracion = leer(MIGRACION_DEMO);
  assert.ok(migracion.includes("negocio jsonb not null default '{}'"));
  assert.ok(migracion.includes("'version', version"));

  const seed = leer(SEED_DEMO);
  assert.ok(seed.includes("'id', '99999999-9999-4999-8999-999999999999'"));
  assert.ok(seed.includes("'nombre_negocio', 'Couture Boutique'"));
});

test("el espejo manual de Founder es idéntico a su migración", () => {
  assert.equal(leer(ESPEJO_FOUNDER), leer(MIGRACION_FOUNDER));
});

test("el seed demo cierra el CTE, alinea columnas y no cruza la FK de auth.users", () => {
  const seed = leer(SEED_DEMO);

  // actualizada_por es opcional: un UUID aleatorio no existe en auth.users y
  // haría fallar la FK pública.
  assert.ok(seed.includes("null::uuid as actualizada_por"));
  assert.doesNotMatch(seed, /gen_random_uuid\(\)\s+as\s+actualizada_por/);

  // Las claves deben ser las que consume DemoCatalogo (snake_case), no las
  // variantes camelCase que había dejado el seed roto.
  assert.ok(
    seed.includes("precio_venta, stock_actual, imagen_url, etiquetas,"),
  );
  assert.ok(seed.includes("precio_oferta, precio_cuotas, cantidad_cuotas"));
  assert.doesNotMatch(seed, /precioOferta|precioCuotas|cantidadCuotas/);

  // Las 20 filas canónicas de DEMO_PRODUCTOS, cada una en una sola línea.
  const filas = seed
    .split(/\r?\n/)
    .filter((linea) => linea.trim().startsWith("('11111111-"));
  assert.equal(filas.length, DEMO_PRODUCTOS.length);
  for (const producto of DEMO_PRODUCTOS) {
    assert.ok(
      seed.includes(`'${producto.slug}'`),
      `falta el producto ${producto.slug} en el seed`,
    );
  }

  // Spot-check de la alineación de las tres columnas opcionales.
  assert.match(seed, /'trench-azul'[^\n]*null, 139000, 3\)/);
  assert.match(seed, /'remera-algodon-blanca'[^\n]*24900, null, null\)/);
  assert.match(seed, /'cartera-roja-cuero'[^\n]*112000, 146000, 3\)/);

  // El INSERT es único y condicional: repetir el seed no duplica la v1.
  assert.match(
    seed,
    /where not exists \(\s*select 1 from public\.demo_catalogo where version = 1 and publicada = true\s*\);/,
  );
});

const CARPETA_MIGRACIONES = new URL("../supabase/migrations/", import.meta.url);
const archivos = readdirSync(CARPETA_MIGRACIONES)
  .filter((nombre) => nombre.endsWith(".sql"))
  .sort();

/** Pares legados con el mismo prefijo de 14 dígitos. */
const DUPLICADOS_HISTORICOS: Record<string, string[]> = {
  "20270118000000": [
    "20270118000000_demo_catalogo.sql",
    "20270118000000_precios_planes.sql",
  ],
  "20270119000000": [
    "20270119000000_eventos_promocionales.sql",
    "20270119000000_prueba_15_dias.sql",
  ],
  "20270141080000": [
    "20270141080000_configuracion_cobro.sql",
    "20270141080000_fase108_analitica_catalogo.sql",
  ],
  "20270141990000": [
    "20270141990000_catalogo_publico_solo_verde.sql",
    "20270141990000_etiquetas_comerciales.sql",
  ],
};

test("todas las migraciones tienen nombre con timestamp de 14 dígitos", () => {
  assert.ok(archivos.length > 0, "no hay migraciones");
  for (const archivo of archivos) {
    assert.match(
      archivo,
      /^\d{14}_[a-z0-9_]+\.sql$/,
      `nombre de migración inesperado: ${archivo}`,
    );
  }
});

test("los timestamps duplicados quedan limitados a los pares históricos", () => {
  const porTimestamp = new Map<string, string[]>();
  for (const archivo of archivos) {
    const timestamp = archivo.slice(0, 14);
    const lista = porTimestamp.get(timestamp) ?? [];
    lista.push(archivo);
    porTimestamp.set(timestamp, lista);
  }

  const duplicados = [...porTimestamp.entries()]
    .filter(([, lista]) => lista.length > 1)
    .map(([timestamp]) => timestamp)
    .sort();
  assert.deepEqual(
    duplicados,
    Object.keys(DUPLICADOS_HISTORICOS).sort(),
    "apareció un timestamp duplicado nuevo: usá 14 dígitos únicos y mayores al máximo actual",
  );

  for (const [timestamp, esperados] of Object.entries(DUPLICADOS_HISTORICOS)) {
    assert.deepEqual(
      porTimestamp.get(timestamp),
      esperados.slice().sort(),
      `cambió el par histórico de ${timestamp}`,
    );
  }
});
