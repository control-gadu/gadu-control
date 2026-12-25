import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");

test("hero editorial con H1 nuevo, promesa y CTA principal", () => {
  assert.match(inicio, /import \{ displayFont, sansFont \} from "@\/lib\/fonts";/);
  assert.match(inicio, /<section className="relative overflow-hidden bg-\[#f4f1e9\]/);
  assert.match(inicio, /id="hero-titulo"/);
  assert.match(inicio, /Vendé más\./);
  assert.match(inicio, /Perseguí menos\./);
  assert.match(inicio, /text-\[#2d4fe3\]/);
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
  assert.match(inicio, /<Boton href=\{registroHref\} tono="principal">/);
  assert.match(inicio, /Crear mi cuenta gratis/);
  assert.match(inicio, /href=\{demoHref\}/);
  assert.match(inicio, /Ver la demo por dentro/);
  assert.doesNotMatch(inicio, /<iframe/i);
});

test("el hero muestra la captura real de la caja de la demo", () => {
  assert.match(inicio, /aria-label="Captura real del cierre de caja de la demo"/);
  assert.match(inicio, /Vista real de la demo/);
  assert.match(inicio, /Datos de ejemplo/);
  assert.match(inicio, /src="\/inicio\/capturas\/demo-caja-390x520\.png"/);
  assert.match(inicio, /alt="Cierre de caja de la demo/);
  assert.match(inicio, /width=\{390\}/);
  assert.match(inicio, /height=\{520\}/);
  assert.match(inicio, /DEMO_CAJA\.saldo/);
  assert.match(inicio, /formatMoney\(DEMO_CAJA\.saldo\)/);
  assert.match(inicio, /rounded-\[27px\]/);
});

test("topbar sticky, menú mobile y acceso a sesión están montados", () => {
  assert.match(inicio, /<header className="sticky top-0 z-40/);
  assert.match(inicio, /<nav\s+aria-label="Navegación principal"/);
  assert.match(inicio, /<InicioAcceso[\s\S]*loginHref=\{loginHref\}/);
  assert.match(inicio, /<MenuMovilInicio loginHref=\{loginHref\} \/>/);
});
