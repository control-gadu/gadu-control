import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * F-05 / Fase 169 — Prueba Pro 100, compuerta de cupo 60 y contraste con
 * Pro pago 300. Los topes reales viven en SQL; acá se protege el contrato
 * estático de la migración, los wrappers y el copy.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const MIGRACION =
  "supabase/migrations/20270142100000_prueba_pro_cupo60_100.sql";
const ESPEJO = "supabase/sql/fase169-prueba-pro-cupo60-100.sql";

const sql = leer(MIGRACION);
const espejo = leer(ESPEJO);
const planPro = leer("src/lib/planPro.ts");
const inicio = leer("src/app/inicio/page.tsx");
const terminos = leer("src/app/terminos/page.tsx");
const trial = leer("src/components/suscripcion/TrialProCard.tsx");
const comercial = leer("src/lib/planesComerciales.ts");
const servidor = leer("src/lib/pruebaProGlobalServidor.ts");
const pruebaNube = leer("src/lib/pruebaProNube.ts");
const adminNube = leer("src/lib/pruebaProAdminNube.ts");
const tarjetaAdmin = leer(
  "src/components/superadmin/pro/prueba-pro-global-card.tsx",
);

test("F-05: la migración y su espejo son idénticos", () => {
  assert.equal(sql, espejo);
});

test("F-05: la compuerta cuenta Pro pago activo y excluye Founder, prueba y crédito", () => {
  assert.match(
    sql,
    /create or replace function public\.f4_contar_pro_pagos_activos\(\)/i,
  );
  assert.match(sql, /'cupo_60_pendiente'/);
  assert.match(sql, /'cupos_pro_pagos'/);
  assert.match(sql, /'cupos_pro_requeridos', 60/);
  assert.match(sql, /'compuerta_abierta'/);
  assert.match(sql, /v_cupos_pro < 60/);
  assert.match(sql, /coalesce\(s\.es_lifetime, false\) is false/);
  assert.match(sql, /not public\.es_prueba_pro_activa\(s\.negocio_id\)/);
  assert.match(sql, /not public\.f4_credito_pro_activo\(s\.negocio_id\)/);
  // Override manual de SuperAdmin documentado y con la misma puerta que el flag.
  assert.match(sql, /btrim\(coalesce\(p_origen, ''\)\) <> 'superadmin'/);
});

test("F-05: la prueba Pro queda en 100 en la migración (sin restos de 50)", () => {
  const ocurrencias = sql.match(/then 100\b/g) ?? [];
  assert.ok(
    ocurrencias.length >= 6,
    `esperaba al menos 6 ramas de prueba en 100, encontré ${ocurrencias.length}`,
  );
  assert.doesNotMatch(sql, /then 50\b/);
});

test("F-05: el flag global exige también la compuerta abierta (fail-closed)", () => {
  assert.match(
    servidor,
    /cuerpo\.ok === true && cuerpo\.habilitada === true && cuerpo\.compuerta_abierta === true/,
  );
  assert.match(
    pruebaNube,
    /cuerpo\.habilitada === true && cuerpo\.compuerta_abierta === true/,
  );
  assert.match(pruebaNube, /\| "cupo_60_pendiente"/);
  assert.match(pruebaNube, /case "cupo_60_pendiente":/);
  assert.match(pruebaNube, /60 cupos Pro pagos/);
});

test("F-05: SuperAdmin lee y muestra el estado de la compuerta", () => {
  assert.match(adminNube, /estado\.cupos_pro_pagos/);
  assert.match(adminNube, /estado\.cupos_pro_requeridos/);
  assert.match(adminNube, /estado\.compuerta_abierta === true/);
  assert.match(tarjetaAdmin, /estado\.compuerta/);
  assert.match(tarjetaAdmin, /Compuerta de cupo 60/);
  assert.match(tarjetaAdmin, /Prueba Pro = 100 productos/);
});

test("F-05: el copy comercial contrasta prueba 100, Pro pago 300 y retorno a 30", () => {
  assert.match(planPro, /if \(esPruebaPro === true\) return 100;/);
  assert.match(planPro, /if \(planPro \|\| planCodigo === "pro"\) return 100;/);
  assert.match(planPro, /Prueba Pro/);
  assert.match(planPro, /60 cupos Pro pagos/);
  assert.match(comercial, /hasta 100 productos/);
  assert.match(comercial, /60 cupos Pro pagos/);
  assert.match(comercial, /Pro pago mantiene 300/);
  assert.match(trial, /hasta 100 productos/);
  assert.match(trial, /Pro pago tiene 300 productos/);
  assert.match(trial, /vuelve\s+a Freemium permanente con 30|volvés a Freemium con 30/);
  assert.match(inicio, /hasta 100 productos/);
  assert.match(inicio, /60 cupos Pro pagos/);
  assert.match(inicio, /Plan Pro pago tiene 300/);
  assert.match(terminos, /60 cupos Pro pagos/);
  assert.match(terminos, /hasta 100 productos/);
  assert.match(terminos, /Plan Pro pago admite 300/);
  // Ya no queda la promesa vieja de 50 productos en el copy de la prueba.
  for (const fuente of [inicio, terminos, trial, comercial]) {
    assert.doesNotMatch(fuente, /50 productos/);
  }
});

test("F-05: el test SQL local de la compuerta existe y cubre los bordes pedidos", () => {
  const test66 = leer("supabase/tests/local/666_prueba_pro_cupo_60.sql");
  assert.match(test66, /cupo_60_pendiente/);
  assert.match(test66, /for v_i in 1\.\.59 loop/);
  assert.match(test66, /f666_insertar\(v_negocio, 1, 100\)/);
  assert.match(test66, /f666_insertar\(v_negocio, 101, 101\)/);
  assert.match(test66, /override manual de SuperAdmin|SuperAdmin/);
});
