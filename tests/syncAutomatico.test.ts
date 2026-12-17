import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  INTERVALO_MINIMO_SYNC_MS,
  RETARDO_SYNC_AUTOMATICO_MS,
  esperaParaSyncAutomatico,
} from "../src/lib/syncAutomatico.ts";

/**
 * Tramo T5 — latencia de `intentarSincronizarEnSegundoPlano()`.
 *
 * Probamos la decisión pura (debounce corto + cooldown anti-ráfaga) y que el
 * motor la use sin tocar la lógica de cola, reintentos ni backoff.
 */

test("el retardo baja de 300 ms a 60 ms y el cooldown sigue en 300 ms", () => {
  assert.equal(RETARDO_SYNC_AUTOMATICO_MS, 60);
  assert.equal(INTERVALO_MINIMO_SYNC_MS, 300);
  assert.ok(RETARDO_SYNC_AUTOMATICO_MS < INTERVALO_MINIMO_SYNC_MS);
  assert.ok(RETARDO_SYNC_AUTOMATICO_MS < 300);
});

test("sin disparo previo espera el retardo corto", () => {
  assert.equal(esperaParaSyncAutomatico(1000, null), 60);
});

test("pasado el intervalo mínimo vuelve al retardo corto", () => {
  assert.equal(esperaParaSyncAutomatico(1000, 700), 60); // 300 ms justos
  assert.equal(esperaParaSyncAutomatico(5000, 700), 60); // mucho después
});

test("dentro del cooldown espera lo que falta, sin bajar del retardo corto", () => {
  // recién disparado → 300 ms
  assert.equal(esperaParaSyncAutomatico(1000, 1000), 300);
  // 100 ms después → faltan 200 ms de cooldown
  assert.equal(esperaParaSyncAutomatico(1100, 1000), 200);
  // 240 ms después → faltan 60 ms (empata con el retardo corto)
  assert.equal(esperaParaSyncAutomatico(1240, 1000), 60);
  // 280 ms después → el cooldown pediría 20 ms pero el debounce corto manda
  assert.equal(esperaParaSyncAutomatico(1280, 1000), 60);
});

test("un reloj movido hacia atrás no produce esperas negativas ni locas", () => {
  // ultimoDisparo "en el futuro": se trata como recién disparado.
  assert.equal(esperaParaSyncAutomatico(1000, 5000), 300);
});

test("el retardo nunca queda por debajo del debounce ni por encima del intervalo", () => {
  for (const transcurrido of [0, 1, 50, 100, 200, 240, 259, 260, 280, 299, 300, 301, 600]) {
    const ahora = 10_000;
    const espera = esperaParaSyncAutomatico(ahora, ahora - transcurrido);
    assert.ok(espera >= RETARDO_SYNC_AUTOMATICO_MS, `transcurrido=${transcurrido}`);
    assert.ok(espera <= INTERVALO_MINIMO_SYNC_MS, `transcurrido=${transcurrido}`);
  }
});

test("acepta retardo e intervalo personalizados", () => {
  const opciones = { retardoMs: 50, intervaloMinimoMs: 200 };
  assert.equal(esperaParaSyncAutomatico(1000, null, opciones), 50);
  assert.equal(esperaParaSyncAutomatico(1000, 1000, opciones), 200);
  assert.equal(esperaParaSyncAutomatico(1100, 1000, opciones), 100);
  assert.equal(esperaParaSyncAutomatico(1230, 1000, opciones), 50);
  assert.equal(esperaParaSyncAutomatico(1300, 1000, opciones), 50);
});

test("simulación: el primer guardado arranca a los 60 ms y la ráfaga no supera 1 disparo cada 300 ms", () => {
  // Mini-scheduler con la misma decisión del motor: cada llamada cancela el
  // temporizador anterior y reprograma con `esperaParaSyncAutomatico`.
  let ultimoDisparo: number | null = null;
  let programadoEn: number | null = null;
  const disparos: number[] = [];

  const pedirSync = (ahora: number) => {
    // Si ya había un temporizador, se cancela (debounce) y se reprograma.
    programadoEn =
      ahora +
      esperaParaSyncAutomatico(ahora, ultimoDisparo);
  };
  const correrHasta = (hasta: number) => {
    while (programadoEn !== null && programadoEn <= hasta) {
      const momento = programadoEn;
      programadoEn = null;
      ultimoDisparo = momento;
      disparos.push(momento);
    }
  };

  // Guardar un producto: varias llamadas de la misma transacción.
  pedirSync(0);
  pedirSync(0);
  pedirSync(10);
  correrHasta(1000);
  assert.deepEqual(disparos, [70]);

  // Ráfaga de guardados seguidos: no debe disparar más de 1 cada 300 ms.
  pedirSync(100);
  pedirSync(150);
  correrHasta(1000);
  assert.deepEqual(disparos, [70, 370]);

  // Otro guardado cerca del disparo anterior → respeta el cooldown.
  pedirSync(500);
  correrHasta(1000);
  assert.deepEqual(disparos, [70, 370, 670]);

  // Pasado el intervalo, vuelve el retardo corto.
  pedirSync(1000);
  correrHasta(2000);
  assert.deepEqual(disparos, [70, 370, 670, 1060]);
});

/* -------------------------------------------------------------------------- */
/* Integración estática en syncEngine                                          */
/* -------------------------------------------------------------------------- */

const sync = readFileSync(
  new URL("../src/db/syncEngine.ts", import.meta.url),
  "utf8",
);

function bloqueIntentarSync(): string {
  const inicio = sync.indexOf("export function intentarSincronizarEnSegundoPlano");
  const fin = sync.indexOf("/* -------------------------------------------------------------------------- */", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró intentarSincronizarEnSegundoPlano");
  return sync.slice(inicio, fin);
}

test("syncEngine usa el helper puro y ya no tiene el setTimeout fijo de 300 ms", () => {
  const bloque = bloqueIntentarSync();

  assert.match(sync, /import \{ esperaParaSyncAutomatico \} from "@\/lib\/syncAutomatico"/);
  assert.match(bloque, /esperaParaSyncAutomatico\(/);
  assert.match(bloque, /ultimoDisparoSyncAutomatico/);
  // El retardo del timer es la espera calculada, no el literal viejo.
  assert.match(bloque, /setTimeout\(\(\) => \{[\s\S]*\}, espera\);/);
  assert.doesNotMatch(bloque, /\}, 300\);/);
  // Sigue siendo debounce: cancela el temporizador previo.
  assert.match(bloque, /if \(temporizadorSyncAutomatico\) clearTimeout\(temporizadorSyncAutomatico\)/);
});

test("el disparo conserva sus guardas y el estado visual", () => {
  const bloque = bloqueIntentarSync();

  // Sin red o sin Supabase no se programa nada.
  assert.match(bloque, /if \(!esOnline\(\) \|\| !isSupabaseConfigured\(\)\) return;/);
  assert.match(bloque, /void registrarBackgroundSync\(\)/);
  // El cooldown se marca recién cuando el timer realmente dispara.
  assert.match(bloque, /ultimoDisparoSyncAutomatico = Date\.now\(\);/);
  assert.match(bloque, /emitirEstadoSyncAutomatico\("subiendo"\)/);
  assert.match(bloque, /void syncPendingQueue\(\)/);
  assert.match(bloque, /\.catch\(\(\) => \{/);
});

test("no se tocó la lógica de cola: single-flight, reintentos y backoff siguen", () => {
  assert.match(sync, /if \(sincronizacionEnCurso\) return sincronizacionEnCurso;/);
  assert.match(sync, /export const MAX_REINTENTOS_SYNC = 5;/);
  assert.match(sync, /const BACKOFF_BASE_MS = 5_000;/);
  assert.match(sync, /const BACKOFF_MAX_MS = 5 \* 60_000;/);
  // El hook que dispara al crear una operación en la cola sigue igual.
  assert.match(
    sync,
    /db\.sync_queue\.hook\("creating", \(\) => \{\s*setTimeout\(\(\) => intentarSincronizarEnSegundoPlano\(\), 0\);\s*\}\);/,
  );
});
