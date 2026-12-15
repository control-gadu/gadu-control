import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Landing del negocio: carruseles con autoplay seguro, visor de galería,
 * CTA de catálogo y footer sin duplicados ni solapamiento con WhatsApp.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const carrusel = leer("src/components/landing/carrusel-landing.tsx");
const galeria = leer("src/components/landing/galeria-fotos-landing.tsx");
const view = leer("src/components/landing/landing-publica-view.tsx");

function bloqueFooter(): string {
  const inicio = view.indexOf("function FooterLanding");
  const fin = view.indexOf("/* -------------------------------------------------------------------------- */\n/* Vista principal", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró FooterLanding");
  return view.slice(inicio, fin);
}

test("el carrusel tiene autoplay pausable y respeta reduced motion", () => {
  assert.match(carrusel, /autoPlay = true/);
  assert.match(carrusel, /prefers-reduced-motion: reduce/);
  assert.match(carrusel, /document\.visibilityState === "hidden"/);
  assert.match(carrusel, /setInterval\(/);
  assert.match(carrusel, /clearInterval\(/);
  assert.match(carrusel, /onMouseEnter/);
  assert.match(carrusel, /onMouseLeave/);
  assert.match(carrusel, /onFocusCapture/);
  assert.match(carrusel, /onPointerDown/);
  assert.match(carrusel, /paused \|\| hover \|\| focoDentro \|\| pointerDown \|\| reducido/);
  assert.match(carrusel, /el\.scrollTo\(\{ left: 0, behavior: "smooth" \}\)/);
});

test("la galería abre un visor completo con cierre y navegación", () => {
  assert.match(galeria, /"use client"/);
  assert.match(galeria, /role="dialog"/);
  assert.match(galeria, /aria-modal="true"/);
  assert.match(galeria, /object-contain/);
  assert.match(galeria, /evento\.key === "Escape"/);
  assert.match(galeria, /evento\.key === "ArrowLeft"/);
  assert.match(galeria, /evento\.key === "ArrowRight"/);
  assert.match(galeria, /onClick=\{\(evento\) => \{\s*if \(evento\.target === evento\.currentTarget\) setAbierta\(null\)/);
  assert.match(galeria, /aria-label="Cerrar visor de fotos"/);
  assert.match(galeria, /aria-label="Foto anterior"/);
  assert.match(galeria, /aria-label="Foto siguiente"/);
  assert.match(galeria, /paused=\{abierto\}/);
});

test("el carrusel de productos mantiene el CTA completo", () => {
  assert.match(view, /Ver todo el catálogo/);
  assert.match(view, /<CarruselLanding label=\{titulo\}/);
  assert.match(view, /<GaleriaLanding landing=\{landing\}/);
  assert.match(view, /<GaleriaFotosLanding items=\{landing\.galeria\}/);
  assert.match(view, /GaleriaFotosLanding/);
});

test("el footer conserva una sola vez los legales y reserva espacio al botón flotante", () => {
  const footer = bloqueFooter();

  for (const href of ["/terminos", "/privacidad", "/cookies", "/aviso-legal", "/inicio"]) {
    assert.equal(
      (footer.match(new RegExp(`href="${href}"`, "g")) ?? []).length,
      1,
      `${href} debe aparecer una sola vez en el footer`,
    );
  }
  assert.match(footer, /creado por Jacinto Cards/);
  assert.match(footer, /GADU Turnos/);
  assert.match(footer, /Creá el tuyo/);
  assert.match(footer, /pb-24/);
  assert.match(footer, /sm:pb-20/);
  assert.match(footer, /flex-wrap/);
  assert.match(footer, /min-w-0/);
  assert.doesNotMatch(footer, /text-ink-3\/70/);
});
