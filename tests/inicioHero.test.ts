import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");

test("hero Cierre de Caja con tema Bullion, promesa y CTA principal", () => {
  assert.match(inicio, /import \{ displayFont, sansFont \} from "@\/lib\/fonts";/);
  assert.match(
    inicio,
    /<section className="relative overflow-hidden bg-\[#0b1311\] text-\[#f7f6f2\]/,
  );
  assert.match(inicio, /id="hero-titulo"/);
  assert.match(inicio, /Cerrá la caja\./);
  assert.match(inicio, /Dormí tranquilo\./);
  assert.match(inicio, /text-\[#c9a45c\]/);
  assert.match(
    inicio,
    /Ventas, cuotas y cobros en una sola\s+libreta\./,
  );
  assert.match(inicio, /Gratis para empezar/);
  assert.match(inicio, /0% comisión por venta/);
  assert.match(inicio, /Cobro directo entre vos y tu cliente/);
  assert.match(inicio, /Sin tarjeta/);
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);
  assert.match(inicio, /<Boton href=\{registroHref\} tono="lima">/);
  assert.match(inicio, /Crear mi cuenta gratis/);
  assert.match(inicio, /href=\{demoHref\}/);
  assert.match(inicio, /Probar la demo/);
  assert.doesNotMatch(inicio, /<iframe/i);
});

test("el hero muestra el ticket de cierre con los datos reales de la demo", () => {
  assert.match(inicio, /aria-label="Ticket de cierre de caja de ejemplo"/);
  assert.match(inicio, /Cierre de caja/);
  assert.match(inicio, /En curso/);
  assert.match(inicio, /Datos de ejemplo/);
  assert.match(inicio, /Sin adivinar\./);
  assert.match(inicio, /DEMO_CAJA\.saldo/);
  assert.match(inicio, /formatMoney\(DEMO_CAJA\.saldo\)/);
  assert.match(inicio, /DEMO_CAJA\.ventasDelDia/);
  assert.match(inicio, /DEMO_CAJA\.gastos/);
  assert.match(inicio, /DEMO_CAJA\.efectivo/);
  assert.match(inicio, /DEMO_CAJA\.transferencias/);
  assert.match(inicio, /formatMoney\(DEMO_CAJA\.efectivo\)/);
  assert.match(inicio, /formatMoney\(DEMO_CAJA\.transferencias\)/);
  const ticket = inicio.slice(
    inicio.indexOf('aria-label="Ticket de cierre de caja de ejemplo"'),
    inicio.indexOf("Sin adivinar.", inicio.indexOf('aria-label="Ticket de cierre de caja de ejemplo"')),
  );
  assert.doesNotMatch(ticket, /Diferencia/);
});

test("topbar sticky oscuro, menú mobile y acceso a sesión están montados", () => {
  assert.match(inicio, /<header className="sticky top-0 z-40/);
  assert.match(inicio, /<nav\s+aria-label="Navegación principal"/);
  assert.match(inicio, /<InicioAcceso[\s\S]*loginHref=\{loginHref\}/);
  assert.match(inicio, /<MenuMovilInicio loginHref=\{loginHref\} \/>/);
  assert.match(inicio, /<LogoGadu alt="" variant="noche"/);
});
