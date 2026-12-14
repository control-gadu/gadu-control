import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LEGAL_ACTUALIZADO,
  PROVEEDORES,
  TERMINOS_VERSION,
} from "../src/lib/legal.ts";
import { opcionesSentry } from "../src/lib/sentryOpciones.ts";

/**
 * Sentry en los textos legales.
 *
 * La configuración real es `sendDefaultPii: false` + `beforeSend`/
 * `beforeBreadcrumb` con sanitización de claves sensibles.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const privacidad = leer("src/app/privacidad/page.tsx").replace(/\s+/g, " ");
const cookies = leer("src/app/cookies/page.tsx").replace(/\s+/g, " ");
const terminos = leer("src/app/terminos/page.tsx").replace(/\s+/g, " ");
const aviso = leer("src/app/aviso-legal/page.tsx").replace(/\s+/g, " ");

test("el proveedor y la versión legal incluyen a Sentry", () => {
  assert.equal(PROVEEDORES.sentry, "Sentry (Functional Software, Inc.)");
  assert.equal(TERMINOS_VERSION, "2026-12-14");
  assert.equal(LEGAL_ACTUALIZADO, "14 de diciembre de 2026");
});

test("Privacidad detalla finalidad, minimización y sanitización de Sentry", () => {
  assert.match(privacidad, /Sentry \(Functional Software, Inc\.\)/);
  assert.match(privacidad, /sendDefaultPii: false/);
  assert.match(privacidad, /tokens, credenciales, cookies/);
  assert.match(privacidad, /cabeceras de autorización/);
  assert.match(privacidad, /datos de formularios/);
  assert.match(privacidad, /parámetros sensibles/);
  assert.match(privacidad, /beforeSend/);
  assert.match(privacidad, /beforeBreadcrumb/);
  assert.match(privacidad, /tipo y mensaje de error/);
  assert.match(privacidad, /breadcrumbs técnicos/);
  assert.match(privacidad, /navegador y sistema operativo/);
  assert.match(privacidad, /URL limpia/);
  assert.match(privacidad, /IP de origen/);
  assert.match(privacidad, /No se usan para publicidad, perfilado comercial/);
});

test("Cookies aclara que el monitoreo técnico no es publicidad ni perfilado", () => {
  assert.match(cookies, /Sentry/);
  assert.match(cookies, /no crea perfiles de seguimiento comercial/);
  assert.match(cookies, /no crea cookies de seguimiento comercial/);
  assert.match(cookies, /sendDefaultPii: false/);
  assert.match(cookies, /No usamos Sentry para medir audiencia/);
});

test("Términos y Aviso legal lo integran al mantenimiento y la continuidad", () => {
  for (const fuente of [terminos, aviso]) {
    assert.match(fuente, /Sentry|PROVEEDORES\.sentry/);
    assert.match(fuente, /mantenimiento/i);
    assert.match(fuente, /seguridad|continuidad/i);
    assert.match(fuente, /sendDefaultPii: false/);
    assert.match(fuente, /IP/);
  }
});

test("la configuración real sigue siendo coherente con lo publicado", () => {
  const opciones = opcionesSentry("server", {
    SENTRY_DSN: "https://public@sentry.example/1",
  });
  assert.ok(opciones);
  assert.equal(opciones.sendDefaultPii, false);
  assert.equal(typeof opciones.beforeSend, "function");
  assert.equal(typeof opciones.beforeBreadcrumb, "function");
  assert.equal(opciones.tracesSampleRate, 0);
});
