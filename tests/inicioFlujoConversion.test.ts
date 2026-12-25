import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const mostrador = leer("src/components/landing/mostrador-vivo.tsx");
const planes = leer("src/components/landing/planes-landing.tsx");

function bloque(desde: string, hasta: string) {
  const ini = inicio.indexOf(desde);
  const fin = inicio.indexOf(hasta, ini + desde.length);
  assert.ok(ini >= 0 && fin > ini, `bloque ${desde} debe existir`);
  return inicio.slice(ini, fin);
}

test("/inicio sigue el orden de decisión aprobado", () => {
  const orden = [
    "{/* HERO",
    "{/* CUATRO MOMENTOS",
    "{/* CÓMO FUNCIONA: TRES ACTOS",
    "{/* PLAN FINDER + DETALLE",
    "{/* SEGURIDAD Y SOPORTE",
    "{/* OBJECIONES",
    "{/* EVIDENCIA EXTENDIDA",
    "{/* FAQ",
    "{/* ECOSISTEMA GADU",
    "{/* VIDEO",
    "{/* CIERRE",
    "{/* FOOTER",
  ];
  let anterior = -1;
  for (const marcador of orden) {
    const posicion = inicio.indexOf(marcador);
    assert.ok(posicion > anterior, `${marcador} debe ir después del bloque previo`);
    anterior = posicion;
  }
});

test("el hero abre con MostradorVivo y ya no hay banda demo final", () => {
  const hero = bloque("{/* HERO", "{/* CUATRO MOMENTOS");
  assert.match(hero, /<div id="demo"[\s\S]*<MostradorVivo demoHref=\{demoHref\} \/>/);
  assert.match(hero, /<MostradorVivo/);
  assert.match(hero, /Ver demostración/);
  assert.match(hero, /href=\{demoHref\}/);
  assert.match(hero, /No reemplaza WhatsApp: lo ordena\./);
  assert.match(mostrador, /Abrir la demo completa/);
  assert.doesNotMatch(inicio, /\{\/\* DEMO\s+-/);
  assert.doesNotMatch(inicio, /Probalo vos misma, sin\s+crear cuenta/);

  const cierre = bloque("{/* CIERRE", "{/* FOOTER");
  assert.match(cierre, /href=\{registroHref\}/);
  assert.match(cierre, /Crear mi cuenta gratis/);
  assert.doesNotMatch(cierre, /demoHref|Ver demostración|Ver demo interactiva/);
});

test("#precios usa el buscador de plan y conserva el detalle con precio dinámico", () => {
  const precios = bloque("{/* PLAN FINDER + DETALLE", "{/* SEGURIDAD Y SOPORTE");
  assert.match(precios, /<section\s+id="precios"/);
  assert.match(precios, /<BuscadorPlan[\s\S]*planes=\{planes\}/);
  assert.match(precios, /<BuscadorPlan[\s\S]*contador=\{contador\}/);
  assert.match(precios, /<BuscadorPlan[\s\S]*pruebaProHabilitada=\{pruebaProHabilitada\}/);
  assert.match(precios, /<BuscadorPlan[\s\S]*registroHref=\{registroHref\}/);
  assert.match(precios, /id="freemium"/);
  assert.match(precios, /id="freemium-titulo"/);
  assert.match(precios, /formatMoney\(precioPro \?\? planPro\.precioArs\)/);
  assert.match(precios, /Plan Freemium: empezá gratis, para siempre\./);
  assert.doesNotMatch(inicio, /\{\/\* FREEMIUM\s+-/);
  assert.ok(
    inicio.indexOf('id="precios"') < inicio.indexOf('id="seguridad"'),
    "Precios debe ir antes de Seguridad",
  );
});

test("la evidencia extendida sigue plegada y el 3er acto no interrumpe la confianza", () => {
  const evidencia = bloque(
    "{/* EVIDENCIA EXTENDIDA",
    "{/* FAQ",
  );
  const apertura = evidencia.slice(
    evidencia.indexOf("<details"),
    evidencia.indexOf(">", evidencia.indexOf("<details")) + 1,
  );
  assert.doesNotMatch(apertura, /\bopen\b/, "la evidencia debe arrancar cerrada");
  assert.match(evidencia, /Ver roles, stock y devoluciones en detalle/);
  assert.match(evidencia, /id="mercaderia"/);
  assert.match(evidencia, /id="roles"/);
  assert.ok(inicio.indexOf('id="mercaderia"') < inicio.indexOf('id="preguntas"'));
  assert.ok(inicio.indexOf('id="roles"') < inicio.indexOf('id="ecosistema-titulo"'));
});

test("los CTA de registro son dos y el del tarifario ya no es primario", () => {
  assert.match(planes, /variant: "outline",\s+size: "md",/);
  assert.doesNotMatch(planes, /variant: plan\.destacado \? "primary" : "outline"/);
  assert.match(planes, /plan\.destacado && "border-accent\/60"/);
  assert.match(planes, /Contratar y pagar/);
  assert.equal((inicio.match(/href=\{registroHref\}/g) ?? []).length, 2);
  assert.match(inicio, /<BotonPrincipal href=\{registroHref\}>\s+Crear mi cuenta gratis\s+<\/BotonPrincipal>/);
  assert.ok(
    inicio.indexOf('id="preguntas"') < inicio.indexOf('id="cierre"'),
    "FAQ debe ir antes del cierre",
  );
});
