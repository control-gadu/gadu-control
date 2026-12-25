import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const modal = leer("src/components/landing/solicitud-catalogo-modal.tsx");
const planes = leer("src/components/landing/planes-landing.tsx");

test("hero con H1 nuevo, promesa de orden y prueba rápida", () => {
  assert.match(inicio, /Vendé más\./);
  assert.match(inicio, /Perseguí menos\./);
  assert.match(inicio, /Dejá de perseguir\./);
  assert.match(inicio, /Empezá a vender\./);
  assert.match(inicio, /Cuadernos, chats y planillas te comen tiempo\./);
  assert.match(inicio, /Gratis para empezar/);
  assert.match(inicio, /0% comisión por venta/);
  assert.match(inicio, /Cobro directo entre vos y tu cliente/);
  assert.match(inicio, /Sin tarjeta/);
  assert.match(inicio, /No reemplaza WhatsApp: lo ordena\./);
  assert.doesNotMatch(inicio, /acompañamiento personalizado/i);
  assert.doesNotMatch(inicio, /garant[ií]a de 20/i);
  assert.doesNotMatch(inicio, /\bboutiques?\b/i);
  assert.doesNotMatch(inicio, /\bclientas?\b/i);
});

test("el antes/después y el método aterrizan resultados concretos en criollo", () => {
  for (const frase of [
    "Buscás la cuota entre cuadernos y mensajes.",
    "La ficha del cliente te dice cuánto debe y qué venció.",
    "Tu catálogo está perdido entre chats.",
    "Un solo link con productos, ofertas y combos.",
    "El stock está repartido y nadie sabe cuánto hay.",
    "Cada unidad tiene dueño, ubicación y movimiento.",
    "La caja no cuadra y no sabés por qué.",
    "Cierre diario, gastos y comisiones con historial.",
  ]) {
    assert.ok(inicio.includes(frase), frase);
  }
  assert.match(inicio, /Dejá de perseguir\./);
  assert.match(inicio, /Tu día,\s*\n\s*<span className="block text-\[#f6e9ce\]">paso a paso\.<\/span>/);
  assert.match(inicio, /No necesitás cambiar cómo vendés\./);
});

test("la prueba real verificable vive dentro de Seguridad", () => {
  const seguridad = inicio.slice(
    inicio.indexOf('id="seguridad"'),
    inicio.indexOf('id="preguntas"'),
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

test("el cierre es azul de marca, con CTA a registro y sin CTA de demo", () => {
  const ini = inicio.indexOf('id="cierre"');
  const fin = inicio.indexOf("</section>", ini);
  const cierre = inicio.slice(ini, fin);
  assert.match(cierre, /bg-\[#233fb1\]/);
  assert.doesNotMatch(cierre, /bg-\[#edf4e9\]/);
  assert.match(cierre, /Crear mi cuenta gratis/);
  assert.match(cierre, /<Boton href=\{registroHref\} tono="claro"/);
  assert.equal((cierre.match(/<Boton\b/g) ?? []).length, 1);
  assert.doesNotMatch(cierre, /demoHref|Explorar demo|Ver demo/);
  assert.doesNotMatch(cierre, /acompañamiento personalizado/i);
  assert.equal((inicio.match(/href=\{registroHref\}/g) ?? []).length, 4);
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
