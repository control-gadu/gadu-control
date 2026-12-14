import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { esResultadoSyncConError } from "../src/lib/syncFeedback.ts";
import { debeSincronizarAlVolver } from "../src/lib/syncAlVolver.ts";

/**
 * Feedback de sync y auto-sync al volver a la pestaña/PWA.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const background = leer("src/lib/backgroundSync.ts");
const badge = leer("src/components/layout/sync-badge.tsx");
const boton = leer("src/components/layout/boton-sincronizar.tsx");

test("un cooldown omitido no es error; un push/pull fallido sí", () => {
  assert.equal(
    esResultadoSyncConError({ failedCount: 2, pullOk: true }),
    true,
  );
  assert.equal(
    esResultadoSyncConError({ failedCount: 0, pullOk: false }),
    true,
  );
  assert.equal(
    esResultadoSyncConError({ failedCount: 0, pullOk: true }),
    false,
  );
  assert.equal(
    esResultadoSyncConError({
      failedCount: 0,
      pullOk: false,
      skipped: true,
    }),
    false,
  );
  assert.equal(esResultadoSyncConError(null), false);
});

test("el sync al volver exige visible, sesión activa y online", () => {
  assert.equal(
    debeSincronizarAlVolver({ visible: true, sesionActiva: true, online: true }),
    true,
  );
  assert.equal(
    debeSincronizarAlVolver({ visible: false, sesionActiva: true, online: true }),
    false,
  );
  assert.equal(
    debeSincronizarAlVolver({ visible: true, sesionActiva: false, online: true }),
    false,
  );
  assert.equal(
    debeSincronizarAlVolver({ visible: true, sesionActiva: true, online: false }),
    false,
  );
});

test("el cooldown ya no devuelve pullOk: true sin haber hecho pull", () => {
  const inicio = background.indexOf("if (!opciones.force");
  const fin = background.indexOf("if (syncEnCurso)", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const bloque = background.slice(inicio, fin);

  assert.match(bloque, /pullOk: false/);
  assert.match(bloque, /skipped: true/);
  assert.doesNotMatch(bloque, /pullOk: true/);
  assert.match(background, /COOLDOWN_MS = 4_000/);
});

test("backgroundSync publica el resultado para el badge", () => {
  assert.match(background, /export const EVENTO_SYNC_RESULTADO/);
  assert.match(background, /getUltimoResultadoSync/);
  assert.match(background, /window\.dispatchEvent/);
  assert.match(background, /detail: resultado/);
});

test("el badge escucha el resultado y no dice al día si hubo error", () => {
  assert.match(badge, /EVENTO_SYNC_RESULTADO/);
  assert.match(badge, /getUltimoResultadoSync/);
  assert.match(badge, /Error al actualizar/);
  assert.match(badge, /"Al día aquí"/);
  assert.match(badge, /errorSincronizacion/);
  assert.doesNotMatch(badge, /Todo sincronizado/);
});

test("auto-sync al volver usa sesión, visibilidad, foco y cooldown sin force", () => {
  assert.match(badge, /useAcceso/);
  assert.match(badge, /acceso\?\.userId/);
  assert.match(badge, /visibilitychange/);
  assert.match(badge, /"focus"/);
  assert.match(badge, /debeSincronizarAlVolver/);
  assert.match(badge, /removeEventListener\("visibilitychange"/);
  assert.match(badge, /removeEventListener\("focus"/);
  assert.doesNotMatch(badge, /sincronizarUnaVez\(\{ force: true \}\)/);
});

test("el botón distingue error, cambios subidos y ausencia de cambios locales", () => {
  assert.match(boton, /resultado\.failedCount > 0 \|\| !resultado\.pullOk/);
  assert.match(boton, /"Cambios sincronizados"/);
  assert.match(boton, /"Sin cambios para subir"/);
  assert.match(boton, /No se modificó la nube/);
  assert.doesNotMatch(boton, /Todo estaba al día/);
  assert.doesNotMatch(boton, /Catálogo actualizado en la nube/);
});
