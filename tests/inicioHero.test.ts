import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const inicio = readFileSync(
  new URL("../src/app/inicio/page.tsx", import.meta.url),
  "utf8",
);

test("el hero usa la foto local sin marca ropa-1.jpg como protagonista", () => {
  assert.match(inicio, /function HeroCatalogoImagen\(\)/);
  assert.match(inicio, /<HeroCatalogoImagen \/>/);
  const bloqueHero = inicio.slice(
    inicio.indexOf("function HeroCatalogoImagen()"),
    inicio.indexOf("/* -------------------------------------------------------------------------- */", inicio.indexOf("function HeroCatalogoImagen()")),
  );
  assert.match(bloqueHero, /src="\/catalogo\/ropa-1\.jpg"/);
  assert.match(bloqueHero, /alt="Remera de algodón blanca en el catálogo de ejemplo de GADU Control"/);
  assert.match(bloqueHero, /width=\{800\}/);
  assert.match(bloqueHero, /height=\{1000\}/);
  assert.match(bloqueHero, /aspect-\[4\/5\]/);
  assert.match(bloqueHero, /max-w-\[23rem\]/);
  const imagenes = bloqueHero.match(/\/catalogo\/[a-z0-9-]+\.jpg/gi) ?? [];
  assert.deepEqual(imagenes, ["/catalogo/ropa-1.jpg"]);
});

test("hero sin brillos IA, con límite de ancho y sin tiras extra debajo de la foto", () => {
  const inicioHero = inicio.indexOf("{/* HERO");
  const finHero = inicio.indexOf("<SelectorRubro");
  assert.ok(inicioHero >= 0 && finHero > inicioHero);
  const hero = inicio.slice(inicioHero, finHero);
  assert.doesNotMatch(hero, /blur|gradient|glow|backdrop/i);
  assert.doesNotMatch(hero, /PilaDelMostrador/);
  assert.doesNotMatch(hero, /aria-label="Prueba real verificable"/);
  assert.match(hero, /30 productos gratis \+ vista previa de tu web sin tarjeta/);
  assert.match(hero, /lg:grid-cols-\[minmax\(0,55fr\)_minmax\(0,45fr\)\]/);
  assert.match(hero, /text-display/);
  assert.match(hero, /<BotonPrincipal href=\{registroHref\}>\s+Crear mi cuenta gratis\s+<\/BotonPrincipal>/);
  assert.match(hero, /Ver demostración/);
  assert.match(hero, /Ver precios/);
  assert.match(hero, /href="#precios"/);
  assert.doesNotMatch(hero, /0% comisión|comisión por venta/);
});
