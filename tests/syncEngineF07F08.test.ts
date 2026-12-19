import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * F-07/F-08 — sync sin falso éxito y convergencia de filas protegidas.
 *
 * La excepción de esta pasada autoriza a tocar el motor de sync únicamente
 * para estos dos alcances. Estos tests fijan el contrato estático del cambio.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sync = leer("src/db/syncEngine.ts");

test("F-07: cualquier error de productos_equipo deja productosLecturaOk=false", () => {
  assert.match(
    sync,
    /if \(tabla === "productos"\) \{\s*productosLecturaOk = false;\s*datos\.set\(tabla, \[\]\);\s*continue;/,
  );
  // Sólo la ausencia real de una tabla opcional se tolera; un error de red/RLS
  // no puede convertirse en "sin filas" con pullOk=true.
  assert.match(
    sync,
    /if \(TABLAS_OPCIONALES\.has\(tabla\) && esRelacionInexistente\(resultado\.error\)\)/,
  );
  assert.match(sync, /if \(!productosLecturaOk\) return false/);
});

test("F-07: sincronizarAhora convierte excepciones del pull en pullOk=false", () => {
  assert.match(sync, /let pullOk = false;/);
  assert.match(
    sync,
    /pullOk = await pullDataFromSupabase\(\);\s*\} catch \(fallo\) \{[\s\S]{0,220}pullOk = false;[\s\S]{0,160}errorPull = mensajeDeError\(fallo\);/,
  );
  assert.match(sync, /return \{\s*\.\.\.push,\s*pullOk,/);
  assert.match(sync, /lastError: mensajeDeError\(fallo\)/);
});

test("F-07: los consumidores directos muestran incompleta si !pullOk", () => {
  for (const ruta of [
    "src/app/cuenta/page.tsx",
    "src/app/admin/page.tsx",
    "src/app/login/page.tsx",
  ]) {
    const fuente = leer(ruta);
    assert.match(fuente, /sincronizarUnaVez\(\{ force: true \}\)/);
    assert.match(fuente, /const conError = resultado\.failedCount > 0 \|\| !resultado\.pullOk;/);
    assert.match(fuente, /title: conError \? "Sincronización incompleta" : "Sincronización terminada"/);
    assert.match(fuente, /tone: conError \? "error" : "success"/);
    assert.doesNotMatch(fuente, /tone: resultado\.failedCount > 0 \? "error" : "success"/);
  }
});

test("F-08: pending/syncing quedan protegidos; failed no bloquea el remoto", () => {
  assert.match(
    sync,
    /const protegidos = new Set\(\s*enCola\s*\.filter\(\(item\) => item\.status === "pending" \|\| item\.status === "syncing"\)\s*\.map\(\(item\) => item\.recordId\),\s*\);/,
  );
  assert.match(sync, /const fallidos = new Set\(/);
  assert.match(
    sync,
    /if \(fallidos\.has\(remota\.id\)\) \{[\s\S]{0,400}\.filter\(\(item\) => item\.table === nombre && item\.status === "failed"\)[\s\S]{0,80}\.delete\(\);/,
  );
});

test("F-08: reloj adelantado no reencola si no hubo edición durante el pull", () => {
  assert.match(
    sync,
    /if \(local && versionLocal > versionDe\(remota, campo\) && versionLocal >= desdeISO\) \{/,
  );
  assert.match(sync, /const versionLocal = local \? versionDe\(local, campo\) : "";/);
  // Una fila local-only failed no se borra por propagación.
  assert.match(sync, /if \(fallidos\.has\(local\.id\)\) continue;/);
});
