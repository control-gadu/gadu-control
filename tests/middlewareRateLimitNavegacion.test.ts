import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

/**
 * Regresión del 429 en /login y /registro: las vistas, recargas, prefetch y
 * peticiones RSC no son intentos de ingreso y no pueden consumir `auth:${ip}`.
 *
 * El helper se extrae del middleware y se ejecuta con requests falsos para
 * verificar la clasificación real, no sólo el texto del archivo.
 */

const middleware = readFileSync(
  new URL("../src/middleware.ts", import.meta.url),
  "utf8",
);

function bloqueLimitarPeticion(): string {
  const inicio = middleware.indexOf("function limitarPeticion(");
  const fin = middleware.indexOf("interface ConfigSupabase", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no encontré limitarPeticion");
  return middleware.slice(inicio, fin);
}

function cargarClasificador(): (request: {
  method: string;
  headers: Headers;
}) => boolean {
  const inicio = middleware.indexOf(
    "function esVistaOmitidaDelLimiteAuth(",
  );
  const fin = middleware.indexOf("\n/** Aplica el límite", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no encontré el clasificador");

  const fuente = middleware.slice(inicio, fin);
  const js = ts.transpileModule(fuente, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.None,
    },
  }).outputText;

  const crear = new Function(`${js}\nreturn esVistaOmitidaDelLimiteAuth;`);
  const clasificador = crear();
  assert.equal(typeof clasificador, "function");
  return clasificador;
}

const clasificador = cargarClasificador();
const pedir = (method: string, headers: Record<string, string> = {}) => ({
  method,
  headers: new Headers(headers),
});

test("GET, HEAD, documento, RSC y prefetch quedan fuera del límite auth", () => {
  const vistas: Array<[string, Record<string, string>]> = [
    ["GET", {}],
    ["GET", { "sec-fetch-dest": "document" }],
    ["HEAD", {}],
    ["POST", { "sec-fetch-dest": "document" }],
    ["POST", { "sec-fetch-dest": "iframe" }],
    ["POST", { "sec-fetch-dest": "frame" }],
    ["POST", { "sec-fetch-mode": "navigate" }],
    ["POST", { accept: "text/html,application/xhtml+xml" }],
    ["POST", { RSC: "1" }],
    ["POST", { "next-router-prefetch": "1" }],
    ["POST", { "next-router-segment-prefetch": "1" }],
    ["POST", { purpose: "prefetch" }],
    ["POST", { "sec-purpose": "prefetch" }],
  ];

  for (const [method, headers] of vistas) {
    assert.equal(
      clasificador(pedir(method, headers)),
      true,
      `${method} ${JSON.stringify(headers)} no debería consumir auth`,
    );
  }
});

test("las mutaciones reales siguen sujetas al límite auth", () => {
  const mutaciones: Array<[string, Record<string, string>]> = [
    ["POST", {}],
    [
      "POST",
      {
        accept: "text/x-component",
        "next-action": "abc",
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
      },
    ],
    [
      "POST",
      { accept: "*/*", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" },
    ],
    ["PUT", {}],
    ["DELETE", {}],
  ];

  for (const [method, headers] of mutaciones) {
    assert.equal(
      clasificador(pedir(method, headers)),
      false,
      `${method} ${JSON.stringify(headers)} debería seguir limitado`,
    );
  }
});

test("limitarPeticion sale antes de consumir el cupo auth para vistas", () => {
  const bloque = bloqueLimitarPeticion();
  const filtro = bloque.indexOf(
    "if (esAuth && esVistaOmitidaDelLimiteAuth(request)) return null;",
  );
  const consumo = bloque.indexOf("limitador.consumir(clave)");

  assert.ok(filtro >= 0, "falta el filtro de vistas antes de consumir");
  assert.ok(consumo > filtro, "el filtro debe correr antes de consumir");

  // El bucket auth sigue siendo exactamente /login y /registro.
  assert.match(
    bloque,
    /const esAuth = pathname === "\/login" \|\| pathname === "\/registro";/,
  );
  // El bucket de APIs y el de máquina no cambian.
  assert.match(bloque, /const esApi = pathname\.startsWith\("\/api\/"\);/);
  assert.match(
    bloque,
    /const esMaquina = esApi && esApiMaquina\(pathname\);/,
  );
  assert.match(
    bloque,
    /const alcance = esAuth \? "auth" : esMaquina \? "maquina" : "api";/,
  );
  assert.doesNotMatch(
    bloque,
    /if \(esApi && esVistaOmitidaDelLimiteAuth\(request\)\)/,
  );
});

test("el limitador auth conserva el cupo para mutaciones: 5 cada 15 minutos", () => {
  assert.match(
    middleware,
    /const limitadorAuth = crearLimitador\(\{\s*limite: 5,\s*ventanaMs: 15 \* 60 \* 1000,?\s*\}\)/,
  );
});
