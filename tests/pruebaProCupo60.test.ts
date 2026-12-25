import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

/**
 * F-05 (Fases 169/170/171) — Prueba Pro 100, compuerta de cupo 60 y
 * contraste con Pro pago 300.
 *
 * El comportamiento real (umbral, pago confirmado, motivos, tops) vive en
 * los tests SQL 666/667 y en `pruebaProEstado.test.ts` (parser puro). Acá
 * sólo se protege el contrato de archivos: espejos idénticos, copy comercial
 * y que los tres consumidores compartan el parser.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const MIGRACIONES: ReadonlyArray<[string, string]> = [
  [
    "supabase/migrations/20270142100000_prueba_pro_cupo60_100.sql",
    "supabase/sql/fase169-prueba-pro-cupo60-100.sql",
  ],
  [
    "supabase/migrations/20270142110000_f4_limite_productos_negocio.sql",
    "supabase/sql/fase170-limite-productos-negocio.sql",
  ],
  [
    "supabase/migrations/20270142120000_prueba_pro_compuerta_contrato.sql",
    "supabase/sql/fase171-prueba-pro-compuerta-contrato.sql",
  ],
];

const inicio = leer("src/app/inicio/page.tsx");
const terminos = leer("src/app/terminos/page.tsx");
const trial = leer("src/components/suscripcion/TrialProCard.tsx");
const comercial = leer("src/lib/planesComerciales.ts");
const planPro = leer("src/lib/planPro.ts");
const servidor = leer("src/lib/pruebaProGlobalServidor.ts");
const pruebaNube = leer("src/lib/pruebaProNube.ts");
const adminNube = leer("src/lib/pruebaProAdminNube.ts");

test("F-05/170/171: cada migración tiene su espejo idéntico", () => {
  for (const [migracion, espejo] of MIGRACIONES) {
    assert.equal(leer(migracion), leer(espejo), espejo);
  }
});

test("F-170: el resolvedor único de límite conserva los topes", () => {
  const sql = leer(MIGRACIONES[1][0]);
  assert.match(
    sql,
    /create or replace function public\.f4_limite_productos_negocio\(p_negocio_id uuid\)/i,
  );
  assert.match(sql, /when public\.es_prueba_pro_activa\(p_negocio_id\) then 100/);
  assert.match(sql, /when coalesce\(s\.es_lifetime, false\) then 2147483647/);
  assert.match(sql, /when public\.f4_credito_pro_activo\(p_negocio_id\) then/);
  // Las funciones de tope delegan en el helper (no repiten el CASE).
  assert.match(
    sql,
    /v_limite := public\.f4_limite_productos_negocio\(new\.negocio_id\);/,
  );
  assert.match(sql, /v_limite := public\.f4_limite_productos_negocio\(p_negocio_id\);/);
  assert.match(sql, /v_limite := public\.f4_limite_productos_negocio\(v_negocio\);/);
  assert.ok(
    existsSync(
      new URL("../supabase/tests/local/667_limite_productos_negocio.sql", import.meta.url),
    ),
  );
});

test("F-171: la compuerta exige pago confirmado, excluye Founder vigente y expone disponible", () => {
  const sql = leer(MIGRACIONES[2][0]);
  assert.match(sql, /sp\.tipo in \('alta', 'renovacion'\)/);
  assert.match(sql, /sp\.estado = 'confirmado'/);
  assert.match(sql, /not public\.f4_founder_vigente\(s\.negocio_id\)/);
  assert.match(sql, /not public\.f4_credito_pro_activo\(s\.negocio_id\)/);
  assert.match(sql, /'cupos_pro_requeridos', 60/);
  assert.match(sql, /'compuerta_abierta', c\.cupos >= 60/);
  assert.match(sql, /'disponible'/);
  assert.match(sql, /motivo', 'cupo_60_pendiente'/);
  assert.ok(
    existsSync(
      new URL("../supabase/tests/local/666_prueba_pro_cupo_60.sql", import.meta.url),
    ),
  );
});

test("F-171: los tres consumidores comparten el parser puro de estado", () => {
  for (const fuente of [servidor, pruebaNube, adminNube]) {
    assert.match(fuente, /parseEstadoPruebaPro/);
  }
  assert.match(servidor, /parseEstadoPruebaPro\(data\)\.disponible/);
  assert.match(pruebaNube, /habilitada: estado\.disponible/);
});

test("F-05: el copy de suscripción contrasta prueba 100, Pro pago 300 y retorno a 30; /inicio no promete la prueba", () => {
  assert.match(planPro, /export const LIMITE_PRODUCTOS_PRUEBA_PRO = 100;/);
  assert.match(
    planPro,
    /if \(esPruebaPro === true\) return LIMITE_PRODUCTOS_PRUEBA_PRO;/,
  );
  assert.match(
    planPro,
    /if \(planPro \|\| planCodigo === "pro"\) return LIMITE_PRODUCTOS_PRUEBA_PRO;/,
  );
  assert.match(planPro, /CUPOS_PRO_MINIMOS_PRUEBA = 60/);
  assert.match(planPro, /Prueba Pro/);
  assert.match(planPro, /60 cupos Pro pagos/);
  assert.match(comercial, /hasta 100 productos/);
  assert.match(comercial, /60 cupos Pro pagos/);
  assert.match(comercial, /Pro pago mantiene 300/);
  assert.match(trial, /hasta 100 productos/);
  assert.match(trial, /Pro pago tiene 300 productos/);
  assert.match(trial, /vuelve\s+a Freemium permanente con 30|volvés a Freemium con 30/);
  assert.doesNotMatch(
    inicio,
    /prueba Pro|prueba opt-in|hasta 100 productos|60 cupos Pro pagos|Plan Pro pago tiene 300/i,
  );
  assert.match(terminos, /60 cupos Pro pagos/);
  assert.match(terminos, /hasta 100 productos/);
  assert.match(terminos, /Plan Pro pago admite 300/);
  // Ya no queda la promesa vieja de 50 productos en el copy de la prueba.
  for (const fuente of [inicio, terminos, trial, comercial]) {
    assert.doesNotMatch(fuente, /50 productos/);
  }
});
