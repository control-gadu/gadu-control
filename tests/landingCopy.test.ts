import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * L1: coherencia de la landing, demo, planes, preview/publicación y legales.
 */

test("/inicio explica seguridad, soporte y límites reales", () => {
  const inicio = leer("src/app/inicio/page.tsx");

  assert.match(inicio, /id="seguridad"/);
  assert.match(inicio, /segundo factor/i);
  assert.match(inicio, /15 minutos/);
  assert.match(inicio, /solo en escritura/i);
  assert.match(inicio, /Registro de\s+Accesos/);
  assert.match(inicio, /IndexedDB no está cifrada/i);
  assert.match(inicio, /Bóveda/);
  assert.match(inicio, /prueba Pro/i);
  assert.match(inicio, /Founder/i);
});

test("la oferta de prueba Pro depende del flag global y muestra la entrada gratuita base", () => {
  const inicio = leer("src/app/inicio/page.tsx");

  assert.match(inicio, /cargarPruebaProHabilitada/);
  assert.match(inicio, /preguntasComerciales\(planes, pruebaProHabilitada\)/);
  assert.match(inicio, /\{pruebaProHabilitada \? \(/);
  assert.match(inicio, /La prueba Pro de 15 días no está disponible por ahora/);
  assert.doesNotMatch(
    inicio,
    /¿Querés probar Pro\? La prueba opt-in de 15 días no cambia tu plan/,
  );
  assert.match(inicio, /catálogo gratuito base de hasta 30 productos/);
  assert.match(inicio, /vista previa privada/);
  assert.match(inicio, /activá\s+directo el Plan Pro/);
});

test("la landing distingue vista previa de landing publicada y catálogo", () => {
  const inicio = leer("src/app/inicio/page.tsx");
  const miPagina = leer("src/app/mi-pagina/page.tsx");

  assert.match(inicio, /vista previa/i);
  assert.match(inicio, /landing publicada|publicar/i);
  assert.match(miPagina, /La vista previa es privada/);
  assert.match(miPagina, /catálogo de\s+productos es otra vista pública/i);
  assert.match(miPagina, /Pro o Premium/);
});

test("/demo carga los planes vigentes sin hardcodear el tarifario", () => {
  const demo = leer("src/app/demo/page.tsx");

  assert.match(demo, /cargarPlanesLanding/);
  assert.match(demo, /combinarPlanes/);
  assert.doesNotMatch(demo, /PLANES_COMERCIALES/);
  assert.match(demo, /datos (?:de ejemplo|ficticios)/i);
  assert.match(demo, /Términos/);
  assert.match(demo, /Privacidad/);
  assert.match(demo, /Cookies/);
  assert.match(demo, /Aviso legal/);
});

test("landing pública y catálogo exponen los cuatro legales", () => {
  const landing = leer("src/components/landing/landing-publica-view.tsx");
  const catalogo = leer("src/app/catalogo/[slug]/page.tsx");

  for (const href of ["/terminos", "/privacidad", "/cookies", "/aviso-legal"]) {
    assert.match(landing, new RegExp(`href="${href}"`), `landing ${href}`);
    assert.match(catalogo, new RegExp(`href="${href}"`), `catálogo ${href}`);
  }
});

test("las ayudas de edición no confunden la landing global con la del comercio", () => {
  const contenido = leer("src/components/superadmin/contenido-landing-card.tsx");
  assert.match(contenido, /landing principal de GADU Control/);
  assert.match(contenido, /No\s+modifican la landing de cada comercio/i);
  assert.match(contenido, /Mi\s+Página/);
});
