import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const modal = leer("src/components/landing/solicitud-catalogo-modal.tsx");

test("hero con el por qué comercial y sin boutique/clienta como único rubro", () => {
  assert.match(inicio, /Tu negocio, del catálogo al cierre de caja\./);
  assert.match(inicio, /0% comisión por venta/);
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

test("franja compacta de prueba real verificable", () => {
  assert.match(inicio, /"Bóveda con PIN"/);
  assert.match(inicio, /"Roles por negocio"/);
  assert.match(inicio, /"Soporte auditado de 15 min"/);
  assert.match(inicio, /aria-label="Prueba real verificable"/);
});

test("web oficial configurable vs. desarrollo a medida, y carga a cotizar", () => {
  assert.match(
    inicio,
    /Tu web oficial es una base configurable\. La web a medida se cotiza\s+aparte\./,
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
