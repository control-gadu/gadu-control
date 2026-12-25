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

test("la landing muestra seguridad y soporte sin métricas inventadas ni prueba Pro", () => {
  assert.match(inicio, /id="seguridad"/);
  assert.match(inicio, /segundo factor/i);
  assert.match(inicio, /soporte auditado/i);
  assert.match(inicio, /landing se ve en vista previa/);
  assert.doesNotMatch(inicio, /prueba Pro|prueba opt-in|15 días/i);
  assert.doesNotMatch(inicio, /testimonio|clientas felices|\+\s*\d+\s*negocios/i);
});

test("la landing responde las cuatro objeciones clave con reglas verificadas", () => {
  // Celular/offline: app abierta, sesión vigente, 7 días y límites reales.
  assert.match(inicio, /hasta 7 días/);
  assert.match(inicio, /con la app ya abierta y la sesión local vigente/);
  assert.match(inicio, /Planes, soporte, administración y catálogo público necesitan internet/);
  assert.match(inicio, /IndexedDB no está cifrada/i);

  // WhatsApp ordena la conversación; no la reemplaza ni la lee por vos.
  assert.match(inicio, /¿GADU reemplaza mi WhatsApp\?/);
  assert.match(inicio, /No\. GADU no lee tus mensajes ni responde por vos\./);
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);

  // Baja/pausa: sin prometer una pausa autogestionada ni inventar reglas.
  assert.match(inicio, /¿Qué pasa si no renuevo, bajo o pauso\?/);
  assert.match(inicio, /No hay una pausa autogestionada/);
  assert.match(inicio, /el plan vence/);
  assert.match(inicio, /la landing se despublica/);
  assert.match(inicio, /productos por encima del tope de Freemium se pausan sin borrarse/);
  assert.match(inicio, /Bajar de Premium a Pro no se hace desde el pago/);

  // Carga de catálogo: servicio opcional, a cotizar y fuera del plan.
  assert.match(inicio, /¿Pueden cargarme el catálogo\?/);
  assert.match(inicio, /se cotizan aparte/);
  assert.match(inicio, /No está incluido en el plan ni tiene un precio fijo en la app/);
  assert.match(inicio, /id="carga-catalogo"/);
  assert.match(inicio, /¿Preferís que lo carguemos nosotros\?/);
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
