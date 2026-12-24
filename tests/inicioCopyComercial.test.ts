import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const modal = leer("src/components/landing/solicitud-catalogo-modal.tsx");
const planes = leer("src/components/landing/planes-landing.tsx");

test("hero con el por qué comercial y sin boutique/clienta como único rubro", () => {
  assert.match(inicio, /Tu negocio, del catálogo al cierre de caja\./);
  assert.match(
    inicio,
    /Dejá de buscar cuotas en el cuaderno, stock en WhatsApp y ventas\s+en la planilla\./,
  );
  assert.doesNotMatch(
    inicio,
    /0% comisión|comisión por venta|acompañamiento personalizado/i,
  );
  assert.match(inicio, /Cobro directo entre vos y tu cliente/);
  assert.match(
    inicio,
    /30 productos gratis \+ vista previa de tu web sin tarjeta/,
  );
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);
  assert.match(inicio, /El costo diario de no ordenar/);
  assert.doesNotMatch(inicio, /\bboutiques?\b/i);
  assert.doesNotMatch(inicio, /\bclientas?\b/i);
});

test("prueba real verificable queda compacta dentro de Seguridad, no en el hero", () => {
  assert.match(inicio, /"Bóveda con PIN"/);
  assert.match(inicio, /"Roles por negocio"/);
  assert.match(inicio, /"Soporte auditado de 15 min"/);
  assert.match(inicio, /aria-label="Prueba real verificable"/);
  const seguridad = inicio.indexOf('id="seguridad"');
  const prueba = inicio.indexOf('aria-label="Prueba real verificable"');
  const mercaderia = inicio.indexOf("{/* MERCADERÍA");
  assert.ok(seguridad >= 0 && prueba > seguridad && mercaderia > prueba);
});

test("web oficial configurable vs. desarrollo a medida, y carga a cotizar", () => {
  assert.match(
    inicio,
    /Tu web oficial es una base configurable\. La web a medida se\s+cotiza\s+aparte\./,
  );
  assert.match(inicio, /No\s+es\s+una web diseñada desde cero/);
  assert.match(
    inicio,
    /con la agencia y no está incluida en el plan/,
  );
  assert.match(
    inicio,
    /se hacen de forma remota o con visita al local, según el volumen de productos y la ubicación/,
  );
  assert.match(inicio, /ni tiene un precio fijo en la app/);
  assert.doesNotMatch(inicio, /horas gratis/i);
  assert.doesNotMatch(modal, /horas gratis/i);
  assert.match(modal, /remota o con visita al\s+local/);
});

test("web base y carga a cotizar quedan en filas compactas cerradas por defecto", () => {
  for (const atributo of ['data-web-base="true"', 'data-carga-plegable="true"']) {
    const etiqueta =
      inicio.match(new RegExp(`<details\\s+${atributo}[^>]*>`))?.[0] ?? "";
    assert.ok(etiqueta.length > 0, atributo);
    assert.doesNotMatch(etiqueta, /\sopen[\s=>]/);
  }
  assert.match(inicio, /data-faq-plegable="true"/);
});

test("/inicio redujo el espaciado de secciones en móvil y escritorio", () => {
  assert.doesNotMatch(inicio, /lg:mt-24 lg:pt-14/);
  assert.match(
    inicio,
    /mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10/,
  );
});

test("el cierre tiene un único CTA sólido a registro y ningún CTA de demo", () => {
  assert.match(
    inicio,
    /<BotonPrincipal href=\{registroHref\}>\s+Crear mi cuenta gratis\s+<\/BotonPrincipal>/,
  );
  assert.equal((inicio.match(/href=\{registroHref\}/g) ?? []).length, 2);

  const cierre = inicio.slice(
    inicio.indexOf("{/* CIERRE"),
    inicio.indexOf("{/* FOOTER"),
  );
  assert.match(cierre, /id="cierre"/);
  assert.match(cierre, /Crear mi cuenta gratis/);
  assert.match(cierre, /BotonPrincipal href=\{registroHref\}/);
  assert.doesNotMatch(cierre, /href=\{demoHref\}|Ver demo|Ver demostración/);
  assert.doesNotMatch(
    cierre,
    /0% comisión|comisión por venta|acompañamiento personalizado/i,
  );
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
  assert.doesNotMatch(planes, /0% comisión|comisión por venta/);
});
