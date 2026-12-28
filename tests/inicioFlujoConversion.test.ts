import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const demo = leer("src/components/landing/demo-pago-inicio.tsx");
const menu = leer("src/components/landing/menu-movil-inicio.tsx");

function pos(marcador: string) {
  const indice = inicio.indexOf(marcador);
  assert.ok(indice >= 0, `falta ${marcador}`);
  return indice;
}

test("/inicio sigue el recorrido AIDA de la nueva landing", () => {
  const orden = [
    'id="inicio"',
    'id="hero-titulo"',
    'id="como-funciona"',
    'id="funciones"',
    'id="pantallas"',
    "<DemoPagoInicio",
    'id="precios"',
    'id="seguridad"',
    'id="preguntas"',
    'id="cierre"',
    "Enlaces del sitio",
  ];
  let anterior = -1;
  for (const marcador of orden) {
    const actual = pos(marcador);
    assert.ok(actual > anterior, `${marcador} debe ir después del bloque previo`);
    anterior = actual;
  }
  const hero = inicio.slice(
    inicio.indexOf('id="hero-titulo"'),
    inicio.indexOf('id="como-funciona"'),
  );
  assert.match(hero, /Cerrá la caja\./);
  assert.match(hero, /Dormí tranquilo\./);
  assert.ok(pos('id="como-funciona"') < pos('id="funciones"'));
  assert.ok(pos('id="funciones"') < pos("<DemoPagoInicio"));
  assert.ok(pos("<DemoPagoInicio") < pos('id="precios"'));
  assert.ok(pos('id="precios"') < pos('id="seguridad"'));
  assert.ok(pos('id="seguridad"') < pos('id="preguntas"'));
});

test("la demo de contado/cuotas tiene su ancla y el demo link respeta contexto", () => {
  assert.match(demo, /<section\s+id="demo"/);
  assert.match(inicio, /<DemoPagoInicio demoHref=\{demoHref\} \/>/);
  assert.match(demo, /"use client";/);
  assert.match(demo, /import Image from "next\/image";/);
  assert.match(demo, /DEMO_PRODUCTOS/);
  assert.match(demo, /Contado/);
  assert.match(demo, /En cuotas/);
  assert.match(demo, /Ver ejemplo de consulta/);
  assert.match(demo, /aria-pressed=\{esContado\}/);
  assert.match(demo, /aria-live="polite"/);
  assert.match(demo, /<Link[\s\S]*href=\{demoHref\}/);
});

test("topbar sticky, menú mobile, barra inferior y CTAs de registro", () => {
  assert.match(inicio, /<header className="sticky top-0 z-40/);
  assert.match(inicio, /<MenuMovilInicio loginHref=\{loginHref\} \/>/);
  assert.match(menu, /"use client";/);
  assert.match(menu, /aria-expanded=\{abierto\}/);
  assert.match(menu, /aria-controls="menu-movil-inicio"/);
  assert.match(menu, /Cerrar navegación|Abrir navegación/);
  assert.match(inicio, /fixed inset-x-0 bottom-0 z-30[\s\S]*md:hidden/);
  assert.match(inicio, /Empezar gratis/);
  assert.match(inicio, /Crear mi cuenta gratis/);
  assert.equal((inicio.match(/href=\{registroHref\}/g) ?? []).length, 4);
  assert.match(inicio, /<InicioAcceso[\s\S]*registroHref=\{registroHref\}/);
  assert.match(inicio, /Probar la demo/);
});

test("precios, demo y legal usan los helpers y contexto del alta", () => {
  assert.match(inicio, /hrefConContexto\("\/registro"\)/);
  assert.match(inicio, /hrefConContexto\("\/login"\)/);
  assert.match(inicio, /hrefConContexto\("\/demo"\)/);
  assert.match(inicio, /hrefConContexto\(\s*`\/suscripcion\?plan=/);
  assert.match(inicio, /const precioPro = planPro \? precioMensualPro\(contador, planPro\) : null;/);
  assert.match(inicio, /const planes = combinarPlanes\(planesNube\);/);
  assert.match(inicio, /hrefConOrigen\("\/terminos"\)/);
  assert.match(inicio, /hrefConOrigen\("\/privacidad"\)/);
  assert.match(inicio, /hrefConOrigen\("\/cookies"\)/);
  assert.match(inicio, /hrefConOrigen\("\/aviso-legal"\)/);
  assert.match(inicio, /id="ecosistema-titulo"/);
  assert.match(inicio, /urlTurnosDesdeControl\(MARCA\.turnosUrl\)/);
});
