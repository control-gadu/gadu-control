import { test } from "node:test";
import assert from "node:assert/strict";

import {
  LEGAL_ACTUALIZADO,
  NOTA_LEGAL,
  PROVEEDORES,
  TERMINOS_VERSION,
  TITULAR,
} from "../src/lib/legal.ts";
import { esRutaPublica } from "../src/lib/authRoutes.ts";

test("los datos del responsable están completos y no quedan placeholders", () => {
  assert.equal(TITULAR.nombre, "Franco S. Maldonado (Jacinto Cards)");
  assert.equal(TITULAR.cuil, "23-30772306-9");
  assert.equal(TITULAR.domicilio, "Lima 766, Alta Gracia, Córdoba, Argentina");
  assert.equal(TITULAR.email, "jacintocards@gmail.com");
  assert.equal(TITULAR.instagram, "@jacinto.cards");
  assert.equal(TITULAR.producto, "GADU Control");
  assert.equal(PROVEEDORES.supabase, "Supabase");
  assert.equal(PROVEEDORES.vercel, "Vercel");
  assert.equal(PROVEEDORES.sentry, "Sentry (Functional Software, Inc.)");
  assert.doesNotMatch(
    `${TITULAR.domicilio} ${TITULAR.cuil} ${TITULAR.email}`,
    /completar|placeholder/i,
  );
});

test("la versión legal y la fecha son las de esta publicación", () => {
  assert.equal(TERMINOS_VERSION, "2026-12-14");
  assert.equal(LEGAL_ACTUALIZADO, "14 de diciembre de 2026");
  assert.match(NOTA_LEGAL, /no reemplaza asesoramiento legal profesional/i);
});

test("los cuatro documentos legales se pueden abrir sin sesión", () => {
  for (const ruta of ["/terminos", "/aviso-legal", "/privacidad", "/cookies"]) {
    assert.equal(esRutaPublica(ruta), true, `esperaba pública: ${ruta}`);
  }
});
