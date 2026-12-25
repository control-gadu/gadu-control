import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");

test("hero oscuro con H1 nuevo, prueba rápida y CTA principal", () => {
  assert.match(inicio, /Manrope/);
  assert.match(inicio, /DM_Sans/);
  assert.match(inicio, /bg-\[#10251e\][\s\S]*id="hero-titulo"/);
  assert.match(inicio, /id="hero-titulo"/);
  assert.match(inicio, /Vendé más tranquilo\./);
  assert.match(inicio, /Controlá todo\./);
  assert.match(inicio, /text-\[#d8f36a\]/);
  assert.match(inicio, /Gratis para empezar/);
  assert.match(inicio, /0% comisión por venta/);
  assert.match(inicio, /Sin tarjeta/);
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);
  assert.match(inicio, /<Boton href=\{registroHref\}>/);
  assert.match(inicio, /Crear cuenta gratis/);
  assert.match(inicio, /<Boton href=\{demoHref\} tono="borde">/);
  assert.match(inicio, /Explorar demo/);
  assert.doesNotMatch(inicio, /<iframe/i);
});

test("el hero muestra un mockup ilustrativo rotulado con datos de demo", () => {
  assert.match(inicio, /VISTA ILUSTRATIVA · DATOS DE EJEMPLO/);
  assert.match(inicio, /aria-label="Vista ilustrativa del panel de GADU Control"/);
  assert.match(inicio, /DEMO_CAJA\.ventasDelDia/);
  assert.match(inicio, /DEMO_VENTAS\.slice\(0, 3\)/);
  assert.match(inicio, /DEMO_VENTAS\.length/);
  assert.match(inicio, /DEMO_PRODUCTOS\.length/);
  assert.match(inicio, /rounded-\[32px\][\s\S]*bg-\[#f9fbf7\]/);
});

test("topbar sticky, menú mobile y acceso a sesión están montados", () => {
  assert.match(inicio, /<header className="sticky top-0 z-40/);
  assert.match(inicio, /<nav aria-label="Navegación principal"/);
  assert.match(inicio, /<InicioAcceso[\s\S]*loginHref=\{loginHref\}/);
  assert.match(inicio, /<MenuMovilInicio loginHref=\{loginHref\} \/>/);
});
