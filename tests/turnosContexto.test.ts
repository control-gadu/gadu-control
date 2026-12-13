import { test } from "node:test";
import assert from "node:assert/strict";

import {
  destinoConOrigenTurnos,
  etiquetaOrigen,
  normalizarOrigenGadu,
  origenDeBusqueda,
  rutaConOrigen,
  urlConOrigen,
  urlTurnosDesdeControl,
} from "../src/lib/turnosContexto.ts";

test("sólo acepta los orígenes de la allowlist", () => {
  assert.equal(normalizarOrigenGadu("turnos"), "turnos");
  assert.equal(normalizarOrigenGadu(" CONTROL "), "control");
  assert.equal(normalizarOrigenGadu("instagram"), null);
  assert.equal(normalizarOrigenGadu("https://evil.test"), null);
  assert.equal(normalizarOrigenGadu(null), null);
  assert.equal(normalizarOrigenGadu("/superadmin"), null);
});

test("lee el origen de un query string sin aceptar texto libre", () => {
  assert.equal(origenDeBusqueda("?origen=turnos"), "turnos");
  assert.equal(origenDeBusqueda("?origen=control&ref=x"), "control");
  assert.equal(origenDeBusqueda("?origen=otro"), null);
  assert.equal(origenDeBusqueda(null), null);
});

test("agrega origen y UTM sin romper query ni hash", () => {
  const salida = urlConOrigen(
    "https://turnos.gadu.test/reservar?negocio=sur#horarios",
    "control",
  );
  assert.ok(salida);
  const url = new URL(salida ?? "");
  assert.equal(url.searchParams.get("negocio"), "sur");
  assert.equal(url.searchParams.get("origen"), "control");
  assert.equal(url.searchParams.get("utm_source"), "gadu-control");
  assert.equal(url.hash, "#horarios");

  assert.equal(
    urlTurnosDesdeControl("https://turnos.gadu.test/"),
    "https://turnos.gadu.test/?origen=control&utm_source=gadu-control&utm_medium=referral",
  );
});

test("rechaza protocolos y URLs inválidas al salir a Turnos", () => {
  assert.equal(urlConOrigen("javascript:alert(1)", "control"), null);
  assert.equal(urlConOrigen("data:text/html,x", "control"), null);
  assert.equal(urlConOrigen("", "control"), null);
  assert.equal(urlConOrigen("https://user:pass@turnos.test/", "control"), null);
  assert.equal(urlConOrigen("https://turnos.test/", "otro" as never), null);
  assert.equal(urlTurnosDesdeControl("no-es-url"), null);
});

test("rutas internas con origen sólo aceptan paths relativos", () => {
  assert.equal(rutaConOrigen("/inicio?x=1", "turnos"), "/inicio?x=1&origen=turnos");
  assert.equal(rutaConOrigen("//evil.test", "turnos"), null);
  assert.equal(rutaConOrigen("https://evil.test", "turnos"), null);
});

test("etiqueta visible del origen", () => {
  assert.equal(etiquetaOrigen("turnos"), "Llegaste desde GADU Turnos");
  assert.equal(etiquetaOrigen("control"), "Llegaste desde GADU Control");
  assert.equal(etiquetaOrigen(null), null);
});

test("el destino post-login conserva origen solo en la landing", () => {
  assert.equal(
    destinoConOrigenTurnos("/mi-pagina", "turnos"),
    "/mi-pagina?origen=turnos",
  );
  assert.equal(
    destinoConOrigenTurnos("/mi-pagina?publicar=1#qr", "turnos"),
    "/mi-pagina?publicar=1&origen=turnos#qr",
  );
  // Ya venía con el origen: no lo duplica.
  assert.equal(
    destinoConOrigenTurnos("/mi-pagina?origen=turnos", "turnos"),
    "/mi-pagina?origen=turnos",
  );
  // Fuera de la landing no ensucia la URL.
  assert.equal(destinoConOrigenTurnos("/productos", "turnos"), "/productos");
  assert.equal(destinoConOrigenTurnos("/", "turnos"), "/");
  assert.equal(
    destinoConOrigenTurnos("/superadmin", "turnos"),
    "/superadmin?origen=turnos",
  );
  assert.equal(
    destinoConOrigenTurnos("/superadmin/overview?tab=1", "turnos"),
    "/superadmin/overview?tab=1&origen=turnos",
  );
  // Sin origen, o con origen control, no agrega nada.
  assert.equal(destinoConOrigenTurnos("/mi-pagina", null), "/mi-pagina");
  assert.equal(
    destinoConOrigenTurnos("/mi-pagina", "control"),
    "/mi-pagina",
  );
  // No devuelve URLs absolutas aunque el llamador se equivoque.
  assert.equal(
    destinoConOrigenTurnos("https://evil.test/mi-pagina", "turnos"),
    "/",
  );
});
