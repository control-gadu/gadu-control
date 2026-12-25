import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * C2 — propagación de `origen` en públicas y ecosistema de /inicio.
 *
 * El repo no tiene runner DOM: se protege el cableado de los enlaces. La
 * lógica pura de `rutaConOrigen` ya está cubierta en `turnosContexto.test.ts`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const planesLanding = leer("src/components/landing/planes-landing.tsx");
const landingPage = leer("src/app/[slug]/page.tsx");
const landingView = leer("src/components/landing/landing-publica-view.tsx");
const landingNav = leer("src/components/landing/landing-nav.tsx");

test("/inicio conserva origen, next y ref saneados en login y registro", () => {
  assert.match(inicio, /const nextBruto = primerValor\(consulta\.next\);/);
  assert.match(
    inicio,
    /normalizarOrigenGadu\(primerValor\(consulta\.origen\)\) \?\?\s+origenDeBusqueda\(nextBruto \?\? ""\)/,
  );
  assert.match(inicio, /destinoDeIngreso\(nextBruto\)/);
  assert.match(
    inicio,
    /normalizarCodigoReferidoNegocio\(primerValor\(consulta\.ref\)\)/,
  );
  assert.match(inicio, /contexto\.set\("origen", origen\)/);
  assert.match(inicio, /contexto\.set\("next", nextSeguro\)/);
  assert.match(inicio, /contexto\.set\("ref", ref\)/);
  assert.match(inicio, /const loginHref = hrefConContexto\("\/login"\)/);
  assert.match(inicio, /const registroHref = hrefConContexto\("\/registro"\)/);
  assert.match(inicio, /const hrefConOrigen = \(ruta: string\) =>/);
  assert.match(inicio, /rutaConOrigen\(ruta, origen\)/);
  assert.match(inicio, /<InicioAcceso[\s\S]*loginHref=\{loginHref\}/);
  assert.match(inicio, /<InicioAcceso[\s\S]*registroHref=\{registroHref\}/);
  assert.doesNotMatch(inicio, /href="\/login"/);
  assert.doesNotMatch(inicio, /href="\/registro"/);
  assert.match(inicio, /<PlanesLanding[\s\S]*contextoExtra=\{contextoExtra\.toString\(\)\}/);
  assert.match(planesLanding, /contextoExtra\?: string \| null;/);
  assert.match(planesLanding, /hrefConContexto\("\/registro"\)/);
});

test("/inicio conserva el origen en demo, suscripción y legales", () => {
  assert.match(inicio, /const demoHref = hrefConContexto\("\/demo"\)/);
  assert.match(inicio, /const suscripcionHref = hrefConOrigen\("\/suscripcion#codigo-prepago"\)/);
  assert.match(inicio, /href=\{demoHref\}/);
  assert.match(inicio, /href=\{suscripcionHref\}/);
  assert.match(inicio, /hrefConOrigen\("\/terminos"\)/);
  assert.match(inicio, /hrefConOrigen\("\/privacidad"\)/);
  assert.match(inicio, /hrefConOrigen\("\/cookies"\)/);
  assert.match(inicio, /hrefConOrigen\("\/aviso-legal"\)/);
});

test("/inicio pasa el origen al tarifario de planes", () => {
  assert.match(inicio, /<PlanesLanding[\s\S]*origen=\{origen\}/);
});

test("/inicio muestra el ecosistema solo si hay URL de Turnos", () => {
  assert.match(inicio, /id="ecosistema-titulo"/);
  assert.match(inicio, /MARCA\.turnosUrl \? \(/);
  assert.match(inicio, /Conocer GADU Turnos/);
  assert.match(inicio, /urlTurnosDesdeControl\(MARCA\.turnosUrl\)/);
});

test("la landing del comercio propaga el origen al catálogo", () => {
  assert.match(
    landingPage,
    /rutaConOrigen\(estado\.landing\.catalogoUrl, origen\)/,
  );
  assert.match(landingView, /rutaConOrigen\(landing\.catalogoUrl, origen\)/);
  assert.match(landingView, /catalogoUrl=\{catalogoUrl\}/);
  assert.match(landingNav, /href=\{hrefCatalogo\}/);
});
