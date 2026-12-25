import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const mostrador = leer("src/components/landing/mostrador-vivo.tsx");

test("el hero reemplaza la foto fija por el MostradorVivo interactivo", () => {
  assert.match(inicio, /import \{ MostradorVivo \} from "@\/components\/landing\/mostrador-vivo";/);
  assert.match(inicio, /<div id="demo"[\s\S]*<MostradorVivo demoHref=\{demoHref\} \/>/);
  assert.doesNotMatch(inicio, /<HeroCatalogoImagen \/>/);
  assert.doesNotMatch(inicio, /<iframe/);
  assert.doesNotMatch(mostrador, /<iframe/);
  assert.match(mostrador, /"use client";/);
  assert.match(mostrador, /DEMO_PRODUCTOS/);
  assert.match(mostrador, /DEMO_CAJA/);
  assert.match(mostrador, /Mostrador de ejemplo · datos ficticios/);
  assert.match(mostrador, /motion-safe:animate-rise motion-reduce:animate-none/);
  assert.match(mostrador, /aria-live="polite"/);
});

test("hero con el nuevo H1, CTA principal y apoyo de demo", () => {
  assert.match(inicio, /Vendé\. Cobrá\. Cerrá la caja\./);
  assert.match(
    inicio,
    /Tu catálogo, tus cuotas, tu stock y tu caja en una sola libreta que\s+vive en tu celular\./,
  );
  assert.match(inicio, /30 productos gratis \+ vista previa de tu web sin tarjeta/);
  assert.match(inicio, /Cobro directo entre vos y tu cliente/);
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);
  assert.match(inicio, /<BotonPrincipal href=\{registroHref\}>\s+Crear mi cuenta gratis\s+<\/BotonPrincipal>/);
  assert.match(inicio, /Ver demostración/);
  assert.match(inicio, /href=\{demoHref\}/);
  assert.match(inicio, /href="#precios"/);
  assert.match(inicio, /Ver precios/);
  assert.doesNotMatch(inicio, /0% comisión|comisión por venta|acompañamiento personalizado/i);
});

test("el hero y sus secciones no reintroducen blur, gradientes ni glassmorphism", () => {
  const hero = inicio.slice(
    inicio.indexOf("{/* HERO"),
    inicio.indexOf("{/* CUATRO MOMENTOS"),
  );
  assert.doesNotMatch(hero, /blur|gradient|glow|backdrop/i);
  assert.match(hero, /<MostradorVivo/);
});
