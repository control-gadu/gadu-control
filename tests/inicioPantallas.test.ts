import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const inicio = readFileSync(
  new URL("../src/app/inicio/page.tsx", import.meta.url),
  "utf8",
);

test("la landing muestra capturas reales de la app", () => {
  assert.match(inicio, /import Image from "next\/image";/);
  assert.match(inicio, /id="pantallas"/);
  assert.match(inicio, /aria-labelledby="pantallas-titulo"/);
  for (const captura of [
    "/inicio/capturas/demo-catalogo-390x520.png",
    "/inicio/capturas/demo-ventas-390x520.png",
    "/inicio/capturas/demo-caja-390x520.png",
  ]) {
    assert.ok(inicio.includes(captura), captura);
  }
  assert.match(inicio, /width=\{390\}/);
  assert.match(inicio, /height=\{520\}/);
  assert.match(inicio, /loading="eager"/);
  assert.match(inicio, /alt=\{pantalla\.alt\}/);
  assert.match(inicio, /Catálogo vivo/);
  assert.match(inicio, /Ventas del día/);
  assert.match(inicio, /Cierre de caja/);
});

test("las pantallas se muestran después de funciones y antes de la demo de pago", () => {
  const funciones = inicio.indexOf('id="funciones"');
  const pantallas = inicio.indexOf('id="pantallas"');
  const demo = inicio.indexOf("<DemoPagoInicio");
  assert.ok(funciones >= 0 && pantallas > funciones && demo > pantallas);
});

test("la FAQ sigue cerrada por defecto y se abre con click", () => {
  assert.match(inicio, /<details[^>]*data-faq-plegable="true"/);
  assert.doesNotMatch(inicio, /data-faq-plegable="true"[^>]*\sopen/);
  assert.match(inicio, /<summary[\s\S]{0,260}\{item\.pregunta\}/);
  assert.match(inicio, /Tocá una pregunta para abrir la respuesta\./);
});
