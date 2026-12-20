import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LANDING_VACIA,
  normalizarLandingConfig,
} from "../src/lib/landing.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const CAMPOS_SERVICIO = [
  "servicioTitulo",
  "servicioDescripcion",
  "servicioDuracion",
  "servicioSeña",
  "servicioNotas",
] as const;

/* -------------------------------------------------------------------------- */
/* Normalización y defaults en src/lib/landing.ts                             */
/* -------------------------------------------------------------------------- */

test("Servicios: LANDING_VACIA arranca con los cinco campos vacíos", () => {
  for (const campo of CAMPOS_SERVICIO) {
    assert.equal(LANDING_VACIA[campo], "", `${campo} debe arrancar vacío`);
  }
});

test("Servicios: normalizarLandingConfig preserva los cinco campos", () => {
  const datos = {
    servicioTitulo: "Cortes y color",
    servicioDescripcion: "Atención con turno previo en el salón.",
    servicioDuracion: "60 min",
    servicioSeña: "Seña $5.000",
    servicioNotas: "Traer referencias del color.",
  };
  const config = normalizarLandingConfig(datos);

  for (const campo of CAMPOS_SERVICIO) {
    assert.equal(config[campo], datos[campo], `${campo} se preserva`);
  }
});

test("Servicios: normalizarLandingConfig completa vacíos si no vienen", () => {
  const config = normalizarLandingConfig({});

  for (const campo of CAMPOS_SERVICIO) {
    assert.equal(config[campo], "", `${campo} queda por defecto vacío`);
  }
});

/* -------------------------------------------------------------------------- */
/* Editor /mi-pagina: los cinco campos visibles                               */
/* -------------------------------------------------------------------------- */

test("Servicios: el editor /mi-pagina muestra los cinco campos", () => {
  const page = leer("src/app/mi-pagina/page.tsx");

  const ids = [
    "servicio-titulo",
    "servicio-descripcion",
    "servicio-duracion",
    "servicio-seña",
    "servicio-notas",
  ];
  for (const id of ids) {
    assert.match(page, new RegExp(`id="${id}"`), `falta el campo ${id}`);
  }

  // Etiqueta visible de la sección en el formulario.
  assert.match(page, />Servicios</);

  // Los inputs están controlados por su estado y handler.
  assert.match(page, /value=\{servicioTitulo\}\s+onChange=\{\(e\) => cambiarServicioTitulo\(e\)\}/);
  assert.match(page, /value=\{servicioDescripcion\}\s+onChange=\{\(e\) => cambiarServicioDescripcion\(e\)\}/);
  assert.match(page, /value=\{servicioDuracion\}\s+onChange=\{\(e\) => cambiarServicioDuracion\(e\)\}/);
  assert.match(page, /value=\{servicioSeña\}\s+onChange=\{\(e\) => cambiarServicioSeña\(e\)\}/);
  assert.match(page, /value=\{servicioNotas\}\s+onChange=\{\(e\) => cambiarServicioNotas\(e\)\}/);
});

/* -------------------------------------------------------------------------- */
/* Vista pública: WebServicios montado en todos los diseños                   */
/* -------------------------------------------------------------------------- */

test("Servicios: los diseños siguen existiendo en el hero", () => {
  const view = leer("src/components/landing/landing-publica-view.tsx");

  for (const diseno of [
    "editorial",
    "vidriera",
    "tienda",
    "profesionales",
    "turnos",
    "inmobiliaria",
  ]) {
    assert.match(view, new RegExp(`diseno === "${diseno}"`), `falta el diseño ${diseno}`);
  }
  // Clásico es el fallback por defecto.
  assert.match(view, /<Clasico \{\.\.\.props\} \/>/);
});

test("Servicios: WebServicios se monta fuera del selector de diseño", () => {
  const view = leer("src/components/landing/landing-publica-view.tsx");

  // Ya no depende de un único diseño: se arma una sección reutilizable.
  assert.doesNotMatch(
    view,
    /diseno === "web" \? \(\s*<WebServicios/,
    "WebServicios no debe quedar atado al diseño web",
  );
  assert.match(view, /const serviciosSection = <WebServicios \{\.\.\.props\} \/>;/);
  // Dentro de #inicio, después del hero de cualquier diseño.
  assert.match(
    view,
    /\{hero\}\s*\{serviciosSection\}\s*<\/section>/,
    "serviciosSection debe renderizarse tras el hero de todos los diseños",
  );
});

/* -------------------------------------------------------------------------- */
/* Omisión limpia cuando no hay datos servicio*                               */
/* -------------------------------------------------------------------------- */

test("Servicios: la sección editorial se omite cuando no hay datos", () => {
  const view = leer("src/components/landing/landing-publica-view.tsx");

  // Condición de renderizado + salida nula limpia.
  assert.match(
    view,
    /\{servicios\.length > 0 \|\| servicioTitulo \|\| servicioSeña \? \(/,
  );
  assert.match(view, /\n\s*\) : null\}\s*\n\s*\{\/\* CTA inteligente/);

  // Los campos opcionales se leen con trim (vacío = no hay dato).
  assert.match(view, /const servicioTitulo = landing\.servicioTitulo\?\.trim\(\);/);
  assert.match(view, /const servicioDescripcion = landing\.servicioDescripcion\?\.trim\(\);/);
  assert.match(view, /const servicioDuracion = landing\.servicioDuracion\?\.trim\(\);/);
  assert.match(view, /const servicioSeña = landing\.servicioSeña\?\.trim\(\);/);
  assert.match(view, /const servicioNotas = landing\.servicioNotas\?\.trim\(\);/);

  // Las tarjetas de seña y notas sólo existen si tienen contenido.
  assert.match(view, /\{servicioSeña && \(/);
  assert.match(view, /\{servicioNotas && \(/);
});

/* -------------------------------------------------------------------------- */
/* CTA inteligente y modo preview                                             */
/* -------------------------------------------------------------------------- */

test("Servicios: CTA prioriza Turnos y cae a WhatsApp si no hay link", () => {
  const view = leer("src/components/landing/landing-publica-view.tsx");

  assert.match(view, /const tieneTurnos = Boolean\(landing\.urlTurnos\?\.trim\(\)\);/);
  assert.match(
    view,
    /const hrefTurnos = tieneTurnos\s*\?\s*preview\s*\?\s*undefined\s*:\s*landing\.urlTurnos\s*:\s*undefined;/,
  );
  assert.match(
    view,
    /const hrefWhatsApp = linkWhatsappLanding\(landing\.whatsapp, landing\.nombreNegocio\);/,
  );
  // El botón de Turnos usa hrefTurnos (no la URL directa) y hay fallback WhatsApp.
  assert.match(view, /href=\{hrefTurnos\}/);
  assert.match(view, /href=\{hrefWhatsApp\}/);
});

test("Servicios: en preview hrefTurnos queda undefined (no abre enlaces)", () => {
  const view = leer("src/components/landing/landing-publica-view.tsx");

  // En preview, hrefTurnos se fuerza a undefined.
  const bloque = view.slice(
    view.indexOf("const tieneTurnos = Boolean("),
    view.indexOf("const hrefWhatsApp = linkWhatsappLanding("),
  );
  assert.match(bloque, /preview\s*\?\s*undefined\s*:\s*landing\.urlTurnos/);
});
