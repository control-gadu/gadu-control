import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");

test("hero editorial con H1 nuevo, promesa y CTA principal", () => {
  assert.match(inicio, /import \{ displayFont, sansFont \} from "@\/lib\/fonts";/);
  assert.match(inicio, /<section className="relative overflow-hidden bg-\[#f4efe4\]/);
  assert.match(inicio, /id="hero-titulo"/);
  assert.match(inicio, /Vendé más\./);
  assert.match(inicio, /Perseguí menos\./);
  assert.match(inicio, /text-\[#d94726\]/);
  assert.match(
    inicio,
    /GADU Control junta catálogo, cuotas, stock y caja en una sola\s+libreta digital/,
  );
  assert.match(inicio, /sabé\s+qué vendiste, quién debe y cuánto te queda/);
  assert.match(inicio, /Gratis para empezar/);
  assert.match(inicio, /0% comisión por venta/);
  assert.match(inicio, /Cobro directo entre vos y tu cliente/);
  assert.match(inicio, /Sin tarjeta/);
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);
  assert.match(inicio, /<Boton href=\{registroHref\} tono="tinta">/);
  assert.match(inicio, /Crear mi cuenta gratis/);
  assert.match(inicio, /href=\{demoHref\}/);
  assert.match(inicio, /Ver la demo por dentro/);
  assert.doesNotMatch(inicio, /<iframe/i);
});

test("el cierre del día es un visual con datos de demo, no cifras inventadas", () => {
  assert.match(inicio, /aria-label="Ejemplo de cierre de caja con datos de demo"/);
  assert.match(inicio, /Datos de ejemplo/);
  assert.match(inicio, /DEMO_CAJA\.saldo/);
  assert.match(inicio, /DEMO_CAJA\.ventasDelDia/);
  assert.match(inicio, /DEMO_CAJA\.efectivo/);
  assert.match(inicio, /DEMO_CAJA\.transferencias/);
  assert.match(inicio, /DEMO_CAJA\.gastos/);
  assert.match(inicio, /DEMO_CAJA\.cierre/);
  assert.match(inicio, /DEMO_VENTAS\.slice\(0, 1\)/);
  assert.match(inicio, /DEMO_PRODUCTOS\.find/);
  assert.match(inicio, /productoEjemplo\.nombre/);
  assert.match(inicio, /valorCuotaEjemplo/);
  assert.match(inicio, /Datos de ejemplo/);
  assert.ok(inicio.includes("Cierre de caja"));
  assert.match(inicio, /shadow-\[10px_10px_0_#14251f\]/);
  assert.match(inicio, /bg-\[#d8f36a\][\s\S]*Cobro de ejemplo/);
});

test("topbar sticky, menú mobile y acceso a sesión están montados", () => {
  assert.match(inicio, /<header className="sticky top-0 z-40/);
  assert.match(inicio, /<nav\s+aria-label="Navegación principal"/);
  assert.match(inicio, /<InicioAcceso[\s\S]*loginHref=\{loginHref\}/);
  assert.match(inicio, /<MenuMovilInicio loginHref=\{loginHref\} \/>/);
});
