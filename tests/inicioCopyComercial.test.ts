import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const modal = leer("src/components/landing/solicitud-catalogo-modal.tsx");
const planes = leer("src/components/landing/planes-landing.tsx");

test("hero con H1 nuevo y prueba rápida (gratis, 0% comisión, sin tarjeta)", () => {
  assert.match(inicio, /Vendé más tranquilo\./);
  assert.match(inicio, /Controlá todo\./);
  assert.match(inicio, /Gratis para empezar/);
  assert.match(inicio, /0% comisión por venta/);
  assert.match(inicio, /Sin tarjeta/);
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);
  assert.match(inicio, /Tu negocio creció\. Tus anotaciones ya no alcanzan\./);
  assert.doesNotMatch(inicio, /acompañamiento personalizado/i);
  assert.doesNotMatch(inicio, /garant[ií]a de 20/i);
  assert.doesNotMatch(inicio, /\bboutiques?\b/i);
  assert.doesNotMatch(inicio, /\bclientas?\b/i);
});

test("hero y dolores aterrizan el resultado concreto en criollo", () => {
  assert.match(
    inicio,
    /Dejá atrás el cuaderno de cuotas, el catálogo perdido en\s+WhatsApp, el stock repartido y la caja que no cuadra\./,
  );
  assert.match(inicio, /Cobro directo entre vos y tu cliente/);
  assert.match(inicio, /0% comisión por venta/);

  assert.match(
    inicio,
    /Cuaderno de cuotas, hojas sueltas y mensajes que no encontrás cuando los necesitás\./,
  );
  assert.match(
    inicio,
    /El catálogo perdido en WhatsApp y el stock repartido entre el local, el depósito y quienes revenden\./,
  );
  assert.match(
    inicio,
    /Ventas, pagos, gastos y comisiones en cuentas separadas: el cierre no cuadra\./,
  );
  assert.match(
    inicio,
    /sabés quién debe, qué stock queda y cuánto cerró la caja/,
  );
});

test("la prueba real verificable vive dentro de Seguridad, en la nueva sección", () => {
  const seguridad = inicio.slice(
    inicio.indexOf('id="seguridad"'),
    inicio.indexOf('id="precios"'),
  );
  assert.match(seguridad, /aria-label="Prueba real verificable"/);
  assert.match(seguridad, /Bóveda/);
  assert.match(seguridad, /Soporte auditado/);
  assert.match(seguridad, /15 minutos/);
  assert.match(seguridad, /solo en escritura/i);
  assert.match(seguridad, /Registro de\s+Accesos/);
  assert.match(seguridad, /IndexedDB no está cifrada/i);
  assert.match(seguridad, /segundo factor/i);
  assert.match(seguridad, /Cada negocio ve solo lo suyo/);
  assert.match(seguridad, /Cada negocio, por separado/);
});

test("web oficial configurable vs. desarrollo a medida, y carga a cotizar", () => {
  assert.match(
    inicio,
    /Tu web oficial es una base configurable\. La web a medida se\s+cotiza\s+aparte\./,
  );
  assert.match(inicio, /No\s+es\s+una web diseñada desde cero/);
  assert.match(inicio, /con la agencia y no está incluida en el plan/);
  assert.match(
    inicio,
    /se hacen de forma remota o con visita al local, según el volumen de productos y la ubicación/,
  );
  assert.match(inicio, /ni tiene un precio fijo en la app/);
  assert.doesNotMatch(inicio, /horas gratis/i);
  assert.doesNotMatch(modal, /horas gratis/i);
  assert.match(modal, /remota o con visita al\s+local/);
});

test("la web base sigue plegada; la carga de catálogo conserva modal y CTA", () => {
  const etiqueta =
    inicio.match(/<details\s+data-web-base="true"[^>]*>/)?.[0] ?? "";
  assert.ok(etiqueta.length > 0, "data-web-base");
  assert.doesNotMatch(etiqueta, /\sopen[\s=>]/);

  assert.match(inicio, /id="carga-catalogo"/);
  assert.match(inicio, /¿Preferís que lo carguemos nosotros\?/);
  assert.match(inicio, /SolicitudCatalogoModal/);
  assert.match(inicio, /data-faq-plegable="true"/);
  assert.equal((inicio.match(/pregunta:\s*(?:"|\n)/g) ?? []).length, 16);
});

test("el cierre es verde suave, con CTA a registro y sin CTA de demo", () => {
  const ini = inicio.indexOf('id="cierre"');
  const fin = inicio.indexOf("</section>", ini);
  const cierre = inicio.slice(ini, fin);
  assert.match(cierre, /bg-\[#edf4e9\]/);
  assert.doesNotMatch(cierre, /bg-\[#d8f36a\]/);
  assert.match(cierre, /Crear mi cuenta gratis/);
  assert.match(cierre, /<Boton href=\{registroHref\}/);
  assert.equal((cierre.match(/<Boton\b/g) ?? []).length, 1);
  assert.doesNotMatch(cierre, /demoHref|Explorar demo|Ver demo/);
  assert.doesNotMatch(cierre, /acompañamiento personalizado/i);
  assert.equal((inicio.match(/href=\{registroHref\}/g) ?? []).length, 3);
});

test("precios aclara el cupo y la activación manual sin repetir el CTA de Freemium", () => {
  assert.match(
    planes,
    /En Pro, el precio mensual corresponde al cupo vigente\./,
  );
  assert.match(
    planes,
    /El pago\s+se coordina por transferencia o saldo prepago y la activación es manual/,
  );
  assert.match(planes, /recibís un código para activar el plan\./);
  assert.doesNotMatch(planes, /Empezar con Freemium/);
});
