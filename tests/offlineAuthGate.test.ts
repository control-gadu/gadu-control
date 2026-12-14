import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * P0.2 — arranque offline controlado.
 * La lógica de decisión pura se cubre en offline.test.ts.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const gate = leer("src/components/auth/AuthGate.tsx");
const middleware = leer("src/middleware.ts");
const client = leer("src/lib/supabase/client.ts");

test("AuthGate cae a sesión + acceso cacheados sólo con fallo de red", () => {
  assert.match(gate, /getSupabaseUserConEstado/);
  assert.match(gate, /getSupabaseSessionConTiempo/);
  assert.match(gate, /leerAccesoCache/);
  assert.match(gate, /cache\?\.userId === sesion\?\.user\?\.id/);
  assert.match(gate, /sesionOfflineVigente/);
  assert.match(gate, /decidirArranqueOffline/);
  assert.match(gate, /esRutaOfflineBloqueada/);
});

test("AuthGate muestra estado offline y revalida al reconectar", () => {
  assert.match(gate, /Sin conexión · estás viendo datos locales/);
  assert.match(gate, /addEventListener\("online"/);
  assert.match(gate, /addEventListener\("offline"/);
  assert.match(gate, /revalidar/);
  assert.match(gate, /setOffline\(false\)/);
});

test("middleware distingue fallo de red de sesión inválida", () => {
  assert.match(middleware, /falloRed/);
  assert.match(middleware, /AuthRetryableFetchError/);
  assert.match(middleware, /esRutaOfflinePermitida/);
  assert.match(middleware, /expiracionSesion\(request\)/);
  assert.match(middleware, /esRutaOfflinePermitida\(pathname\)/);
});

test("el helper de sesión distingue red, timeout y sin sesión", () => {
  assert.match(client, /getSupabaseUserConEstado/);
  assert.match(client, /AuthRetryableFetchError/);
  assert.match(client, /timeout/);
  assert.match(client, /getSupabaseUserConTiempo/);
});
