import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LEGAL_ACTUALIZADO,
  TERMINOS_VERSION,
} from "../src/lib/legal.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * L2: los textos legales deben coincidir con el soporte y el almacenamiento
 * reales, sin prometer lectura ni cifrado inexistente.
 */

test("la versión legal corresponde a esta publicación", () => {
  assert.equal(TERMINOS_VERSION, "2026-12-14");
  assert.equal(LEGAL_ACTUALIZADO, "14 de diciembre de 2026");
});

test("Términos: soporte solo escritura, sin tokens y con reautenticación", () => {
  const terminos = leer("src/app/terminos/page.tsx");
  const plano = terminos.replace(/\s+/g, " ");

  assert.match(plano, /solicitud aprobada por la dueña/i);
  assert.match(plano, /código de un solo uso/i);
  assert.match(plano, /15 minutos/i);
  assert.match(plano, /únicamente en modo escritura/i);
  assert.match(plano, /modo de solo lectura todavía no está habilitado/i);
  assert.match(plano, /no se conservan tokens de retorno/i);
  assert.match(plano, /debe autenticarse de nuevo/i);
});

test("Términos: tarifario sin precios hardcodeados, trial y Founder", () => {
  const terminos = leer("src/app/terminos/page.tsx");
  const plano = terminos.replace(/\s+/g, " ");

  assert.doesNotMatch(plano, /35\.000|70\.000/);
  assert.doesNotMatch(plano, /\$0\/mes|\$35|\$70/);
  assert.match(plano, /prueba Pro opt-in de 15 días/i);
  assert.match(plano, /una sola vez por negocio/i);
  assert.match(plano, /Founder\/lifetime/i);
  assert.match(plano, /no se duplican en este documento/i);
  assert.match(plano, /cuando la plataforma lo habilita/i);
  assert.match(plano, /se habilita por etapas según disponibilidad/i);
  assert.match(plano, /beneficios anuales vigentes/i);
  assert.match(plano, /se despublica la landing conservando los datos/i);
  assert.match(plano, /se pausan los productos que excedan el tope vigente/i);
});

test("Privacidad: AAL2, IndexedDB no cifrada, 7 días y soporte solo escritura", () => {
  const privacidad = leer("src/app/privacidad/page.tsx");
  const plano = privacidad.replace(/\s+/g, " ");

  assert.match(plano, /segundo factor para el superadmin/i);
  assert.match(plano, /IndexedDB no está cifrada/i);
  assert.match(plano, /hasta 7 días/i);
  assert.match(plano, /solo de escritura/i);
  assert.match(plano, /no guardamos tokens de retorno/i);
  assert.match(plano, /cifrado de extremo a extremo/i);
});

test("Cookies: metadata de soporte, IndexedDB y cache de 7 días", () => {
  const cookies = leer("src/app/cookies/page.tsx");
  const plano = cookies.replace(/\s+/g, " ");

  assert.match(plano, /pm\.soporte\.sesion/);
  assert.match(plano, /Solo metadata: no guarda access\/refresh tokens/i);
  assert.match(plano, /IndexedDB/);
  assert.match(plano, /Hasta 7 días/);
  assert.match(plano, /Service Worker/);
  assert.match(plano, /terceros/i);
});

test("Aviso legal: solo escritura y sesión target cerrada", () => {
  const aviso = leer("src/app/aviso-legal/page.tsx");
  const plano = aviso.replace(/\s+/g, " ");

  assert.match(plano, /solo de escritura/i);
  assert.match(plano, /modo de solo lectura todavía no está habilitado/i);
  assert.match(plano, /sesión asistida se cierra/i);
  assert.match(plano, /debe autenticarse de nuevo/i);
  assert.match(plano, /no se conservan tokens de retorno/i);
});
