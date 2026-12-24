import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { destinoDeIngreso } from "../src/lib/authRoutes.ts";
import { normalizarCodigoReferidoNegocio } from "../src/lib/referidoNegocio.ts";
import {
  normalizarOrigenGadu,
  origenDeBusqueda,
  rutaConOrigen,
} from "../src/lib/turnosContexto.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const login = leer("src/app/login/page.tsx");
const registro = leer("src/app/registro/page.tsx");
const formulario = leer("src/components/auth/SolicitudAccesoForm.tsx");

test("login arma el enlace a registro con next interno, origen y ref", () => {
  assert.match(
    login,
    /const \[registroHref, setRegistroHref\] = useState\("\/registro"\);/,
  );
  assert.match(login, /const destinoBase = destinoDeIngreso\(next, modulo\);/);
  assert.match(
    login,
    /const registroParams = new URLSearchParams\(\);/,
  );
  assert.match(
    login,
    /const origenRegistro = origen \?\? \(esTurnos \? "turnos" : null\);/,
  );
  assert.match(login, /registroParams\.set\("origen", origenRegistro\);/);
  assert.match(
    login,
    /if \(destinoBase !== "\/"\) registroParams\.set\("next", destinoBase\);/,
  );
  assert.match(
    login,
    /const ref = normalizarCodigoReferidoNegocio\(parametros\.get\("ref"\)\);/,
  );
  assert.match(login, /if \(ref\) registroParams\.set\("ref", ref\);/);
  assert.match(login, /href=\{registroHref\}/);
  assert.doesNotMatch(login, /href="\/registro"/);
});

test("registro lee searchParams, normaliza y pasa origen/next/ref al formulario", () => {
  assert.match(registro, /searchParams\?: Promise<Record</);
  assert.match(
    registro,
    /normalizarOrigenGadu\(primerValor\(consulta\.origen\)\) \?\?\s+origenDeBusqueda\(nextBruto \?\? ""\)/,
  );
  assert.match(registro, /destinoDeIngreso\(nextBruto\)/);
  assert.match(registro, /normalizarCodigoReferidoNegocio\(/);
  assert.match(
    registro,
    /<SolicitudAccesoForm\s+origen=\{origen\}\s+next=\{nextSeguro\}\s+referido=\{referido\}\s+\/>/,
  );
  assert.match(registro, /href=\{inicioHref\}/);
  assert.match(registro, /href=\{preciosHref\}/);
  assert.match(registro, /href=\{loginHref\}/);
});

test("formulario sanea next, conserva origen y lleva el destino a Google", () => {
  assert.match(formulario, /export function SolicitudAccesoForm\(\{/);
  assert.match(formulario, /origen = null,/);
  assert.match(formulario, /next = null,/);
  assert.match(formulario, /referido = null,/);
  assert.match(formulario, /const destino = destinoDeIngreso\(next\);/);
  assert.match(formulario, /const base = nextSeguro \?\? "\/";/);
  assert.match(formulario, /rutaConOrigen\(base, origen\)/);
  assert.match(formulario, /iniciarSesionConGoogle\(destinoIngreso\)/);
  assert.doesNotMatch(formulario, /iniciarSesionConGoogle\("\/"\)/);
  assert.match(formulario, /href=\{destinoIngreso\}/);
  assert.match(formulario, /href=\{loginHref\}/);
  assert.match(formulario, /if \(nextSeguro\) parametros\.set\("next", nextSeguro\);/);
  assert.match(formulario, /if \(referidoActivo\) parametros\.set\("ref", referidoActivo\);/);
});

test("formulario guarda el ref normalizado y no pierde la atribución", () => {
  assert.match(formulario, /const refUrl =/);
  assert.match(
    formulario,
    /const ref = normalizarCodigoReferidoNegocio\(referido \?\? refUrl\);/,
  );
  assert.match(formulario, /guardarCodigoReferidoNegocio\(ref\);/);
  assert.equal(normalizarCodigoReferidoNegocio("g-abc123"), "G-ABC123");
  assert.equal(normalizarCodigoReferidoNegocio("G-ABC123"), "G-ABC123");
  assert.equal(normalizarCodigoReferidoNegocio("no-es-codigo"), null);
});

test("next sólo puede ser una ruta interna; nunca abre otro dominio", () => {
  assert.equal(
    destinoDeIngreso("/suscripcion?plan=pro&dias=30"),
    "/suscripcion?plan=pro&dias=30",
  );
  for (const peligroso of [
    "https://evil.example/robar",
    "//evil.example/robar",
    "javascript:alert(1)",
    "/\\evil.example",
    "/login",
  ]) {
    assert.equal(destinoDeIngreso(peligroso), "/", peligroso);
  }
});

test("origen usa allowlist y rutaConOrigen conserva la query del plan", () => {
  assert.equal(normalizarOrigenGadu("turnos"), "turnos");
  assert.equal(normalizarOrigenGadu("control"), "control");
  assert.equal(normalizarOrigenGadu("otro"), null);
  assert.equal(origenDeBusqueda("?origen=turnos"), "turnos");
  assert.equal(origenDeBusqueda("?origen=ajeno"), null);

  for (const origen of ["turnos", "control"] as const) {
    const destino = rutaConOrigen("/suscripcion?plan=pro&dias=30", origen);
    assert.ok(destino);
    const url = new URL(destino, "https://gadu.local");
    assert.equal(url.pathname, "/suscripcion");
    assert.equal(url.searchParams.get("plan"), "pro");
    assert.equal(url.searchParams.get("dias"), "30");
    assert.equal(url.searchParams.get("origen"), origen);
  }
  assert.equal(rutaConOrigen("https://evil.example", "turnos"), null);
});
