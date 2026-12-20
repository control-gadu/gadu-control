import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Copy comercial y legal alineado con el producto real.
 * No reemplaza la revisión legal profesional.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const demo = leer("src/app/demo/page.tsx");
const landingView = leer("src/components/landing/landing-publica-view.tsx");
const catalogo = leer("src/app/catalogo/[slug]/page.tsx");
const terminos = leer("src/app/terminos/page.tsx");
const privacidad = leer("src/app/privacidad/page.tsx");
const cookies = leer("src/app/cookies/page.tsx");
const aviso = leer("src/app/aviso-legal/page.tsx");

test("la landing muestra seguridad, soporte y prueba Pro sin métricas inventadas", () => {
  assert.match(inicio, /id="seguridad"/);
  assert.match(inicio, /segundo factor/i);
  assert.match(inicio, /soporte auditado/i);
  assert.match(inicio, /prueba opt-in de 15 días/);
  assert.match(inicio, /landing se ve en vista previa/);
  assert.doesNotMatch(inicio, /testimonio|clientas felices|\+\s*\d+\s*negocios/i);
});

test("la landing explica las reglas reales de la prueba Pro y su disponibilidad", () => {
  assert.match(inicio, /hasta 100 productos/);
  assert.match(inicio, /una sola vez por negocio/);
  assert.match(inicio, /no aplica a cuentas Founder ni a beneficios anuales/);
  assert.match(inicio, /según disponibilidad/);
  assert.match(inicio, /Al vencer volvés a Freemium/);
  assert.match(inicio, /landing se despublica conservando tus datos/);
  assert.match(inicio, /quedan pausados sin borrarse/);
});

test("la demo lee planes vigentes y tiene salida legal", () => {
  assert.match(demo, /cargarPlanesLanding/);
  assert.match(demo, /combinarPlanes/);
  assert.match(demo, /\/terminos/);
  assert.match(demo, /\/privacidad/);
  assert.match(demo, /\/cookies/);
  assert.match(demo, /\/aviso-legal/);
});

test("landing del comercio y catálogo enlazan los cuatro legales", () => {
  for (const fuente of [landingView, catalogo]) {
    for (const ruta of ["/terminos", "/privacidad", "/cookies", "/aviso-legal"]) {
      assert.match(fuente, new RegExp(ruta.replace("/", "\\/")));
    }
  }
});

test("Términos refleja soporte sólo escritura, AAL2 y datos locales", () => {
  assert.match(terminos, /únicamente en modo escritura|solo en modo escritura/);
  assert.match(terminos, /segundo factor/);
  assert.match(terminos, /15 minutos/);
  assert.match(terminos, /7 días/);
  assert.match(terminos, /IndexedDB/);
  assert.match(terminos, /autenticarse de nuevo|reautenticarse/);
  assert.doesNotMatch(terminos, /lectura o de escritura/);
});

test("Privacidad y Aviso legal describen el soporte real", () => {
  for (const fuente of [privacidad, aviso]) {
    assert.match(fuente, /segundo factor/);
    assert.match(fuente, /solo de escritura|solo en modo escritura/);
    assert.match(fuente, /autenticarse de nuevo|reautentic/);
  }
  assert.match(privacidad, /7 días/);
  assert.match(privacidad, /pm\.soporte|tokens de retorno/);
});

test("Cookies no promete retorno de superadmin ni tokens en el navegador", () => {
  assert.match(cookies, /pm\.soporte\.sesion/);
  assert.match(cookies, /no guarda[\s\S]{0,80}access\/refresh tokens/i);
  assert.match(cookies, /7 días/);
  assert.match(cookies, /youtube-nocookie/);
  assert.doesNotMatch(cookies, /Volver de una impersonación/);
});
