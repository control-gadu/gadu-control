import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  CONCURRENCIA_SUBIDA_FOTOS,
  subirFotosEnParalelo,
} from "../src/lib/subidaFotos.ts";

/**
 * Tramo T3 — Subida paralela acotada de fotos.
 *
 * El helper es puro: probamos tope de concurrencia, orden original de los
 * resultados, aislamiento de errores por foto y el fallback en serie.
 */

const esperar = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

test("la concurrencia máxima del lote es 3", () => {
  assert.equal(CONCURRENCIA_SUBIDA_FOTOS, 3);
});

test("sin fotos devuelve [] y no llama a subir", async () => {
  let llamadas = 0;
  const resultados = await subirFotosEnParalelo([], async () => {
    llamadas += 1;
    return { ok: true, url: "https://cdn/x.webp" };
  });

  assert.deepEqual(resultados, []);
  assert.equal(llamadas, 0);
});

test("respeta el orden original aunque las subidas terminen desordenadas", async () => {
  const fotos = ["a", "b", "c", "d", "e", "f"];
  const demoras = [40, 5, 25, 1, 18, 2];
  const terminadas: string[] = [];

  const resultados = await subirFotosEnParalelo(
    fotos,
    async (foto, indice) => {
      await esperar(demoras[indice]);
      terminadas.push(foto);
      return { ok: true, url: `https://cdn/${foto}.webp` };
    },
  );

  // Las subidas terminaron en otro orden que el original...
  assert.notDeepEqual(terminadas, fotos);
  // ...pero el resultado conserva el orden de entrada (mismo índice).
  assert.deepEqual(
    resultados.map((resultado) => resultado.url),
    fotos.map((foto) => `https://cdn/${foto}.webp`),
  );
  assert.ok(resultados.every((resultado) => resultado.ok));
});

test("no supera 3 subidas simultáneas", async () => {
  const fotos = Array.from({ length: 9 }, (_, indice) => `foto-${indice}`);
  let activas = 0;
  let maxActivas = 0;

  await subirFotosEnParalelo(fotos, async (foto) => {
    activas += 1;
    maxActivas = Math.max(maxActivas, activas);
    await esperar(10);
    activas -= 1;
    return { ok: true, url: `https://cdn/${foto}.webp` };
  });

  assert.equal(maxActivas, 3);
  assert.equal(activas, 0);
});

test("acepta un tope de concurrencia menor", async () => {
  const fotos = ["a", "b", "c", "d", "e"];
  let activas = 0;
  let maxActivas = 0;

  const resultados = await subirFotosEnParalelo(
    fotos,
    async (foto) => {
      activas += 1;
      maxActivas = Math.max(maxActivas, activas);
      await esperar(10);
      activas -= 1;
      return { ok: true, url: `https://cdn/${foto}.webp` };
    },
    { concurrencia: 2 },
  );

  assert.equal(maxActivas, 2);
  assert.deepEqual(
    resultados.map((resultado) => resultado.url),
    fotos.map((foto) => `https://cdn/${foto}.webp`),
  );
});

test("pedir más de 3 concurrentes se acota a 3", async () => {
  const fotos = Array.from({ length: 8 }, (_, indice) => `foto-${indice}`);
  let activas = 0;
  let maxActivas = 0;

  await subirFotosEnParalelo(
    fotos,
    async (foto) => {
      activas += 1;
      maxActivas = Math.max(maxActivas, activas);
      await esperar(10);
      activas -= 1;
      return { ok: true, url: `https://cdn/${foto}.webp` };
    },
    { concurrencia: 99 },
  );

  assert.equal(maxActivas, 3);
});

test("un fallo por foto no descarta las que sí subieron", async () => {
  const fotos = ["ok-1", "error-resultado", "excepcion", "ok-2"];

  const resultados = await subirFotosEnParalelo(fotos, async (foto) => {
    if (foto === "error-resultado") {
      return { ok: false, error: "Falló el bucket." };
    }
    if (foto === "excepcion") {
      throw new Error("Se cayó la red.");
    }
    return { ok: true, url: `https://cdn/${foto}.webp` };
  });

  assert.equal(resultados.length, fotos.length);
  assert.equal(resultados[0]?.ok, true);
  assert.equal(resultados[0]?.url, "https://cdn/ok-1.webp");
  assert.equal(resultados[1]?.ok, false);
  assert.match(resultados[1]?.error ?? "", /bucket/);
  assert.equal(resultados[2]?.ok, false);
  assert.match(resultados[2]?.error ?? "", /red/);
  assert.equal(resultados[3]?.ok, true);
  assert.equal(resultados[3]?.url, "https://cdn/ok-2.webp");
});

test("una concurrencia inválida cae al fallback en serie (máximo 1 en vuelo)", async () => {
  for (const concurrencia of [Number.NaN, 0, -2, 0.5]) {
    const fotos = ["a", "b", "c", "d"];
    let activas = 0;
    let maxActivas = 0;

    const resultados = await subirFotosEnParalelo(
      fotos,
      async (foto) => {
        activas += 1;
        maxActivas = Math.max(maxActivas, activas);
        await esperar(2);
        activas -= 1;
        return { ok: true, url: `https://cdn/${foto}.webp` };
      },
      { concurrencia },
    );

    assert.equal(maxActivas, 1, `concurrencia=${String(concurrencia)}`);
    assert.deepEqual(
      resultados.map((resultado) => resultado.url),
      fotos.map((foto) => `https://cdn/${foto}.webp`),
    );
  }
});

test("concurrencia 1 (reintento) corre en serie y mantiene el orden", async () => {
  const fotos = ["a", "b", "c"];
  let activas = 0;
  let maxActivas = 0;

  const resultados = await subirFotosEnParalelo(
    fotos,
    async (foto) => {
      activas += 1;
      maxActivas = Math.max(maxActivas, activas);
      await esperar(2);
      activas -= 1;
      return { ok: true, url: `https://cdn/${foto}.webp` };
    },
    { concurrencia: 1 },
  );

  assert.equal(maxActivas, 1);
  assert.deepEqual(
    resultados.map((resultado) => resultado.url),
    fotos.map((foto) => `https://cdn/${foto}.webp`),
  );
});

/* -------------------------------------------------------------------------- */
/* Integración estática en el modal                                            */
/* -------------------------------------------------------------------------- */

const modal = readFileSync(
  new URL("../src/components/productos/NuevoProductoModal.tsx", import.meta.url),
  "utf8",
);

function bloqueConfirmarFoto(): string {
  const inicio = modal.indexOf("const confirmarFoto = async");
  const fin = modal.indexOf("const cerrarEditorFoto", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró confirmarFoto");
  return modal.slice(inicio, fin);
}

test("el modal sube el lote de recortes con el helper acotado", () => {
  assert.match(modal, /from "@\/lib\/subidaFotos"/);
  assert.match(modal, /subirFotosEnParalelo\(/);
  assert.match(modal, /CONCURRENCIA_SUBIDA_FOTOS/);
  assert.match(modal, /recortesPendientesRef/);
  assert.match(modal, /reintentoEnSerieRef/);
  assert.match(modal, /concurrencia:\s*reintentoEnSerieRef\.current\s*\?\s*1\s*:\s*CONCURRENCIA_SUBIDA_FOTOS/);
});

test("confirmarFoto acumula los recortes y recién sube al cerrar el lote", () => {
  const bloque = bloqueConfirmarFoto();

  assert.match(bloque, /recortesPendientesRef\.current\.push\(recorte\)/);
  assert.match(bloque, /await subirRecortesPendientes\(\)/);
  // El tipo guardada sigue siendo una subida individual.
  assert.match(bloque, /fotoEnEdicion\.tipo === "guardada"/);
  assert.match(bloque, /subirImagenProductoProcesada\(recorte, negocioId\)/);
  // La rama de fotos nuevas ya no sube directo al confirmar cada recorte:
  // primero acumula y llama al helper del lote.
  const nueva = bloque.slice(bloque.indexOf("Fotos nuevas"));
  assert.doesNotMatch(nueva, /subirImagenProductoProcesada/);
  assert.match(nueva, /recortesPendientesRef\.current\.push\(recorte\)/);
  assert.match(nueva, /await subirRecortesPendientes\(\)/);
});

test("el lote agrega las exitosas en orden y sin descartar las demás", () => {
  const inicio = modal.indexOf("const subirRecortesPendientes");
  const fin = modal.indexOf("const confirmarFoto", inicio);
  assert.ok(inicio >= 0 && fin > inicio);

  const bloque = modal.slice(inicio, fin);
  assert.match(bloque, /for \(const resultado of resultados\)/);
  assert.match(bloque, /if \(resultado\.ok && resultado\.url\)/);
  assert.match(bloque, /urls\.reduce\(\(acumuladas, url\) => agregarFoto\(acumuladas, url\), previas\)/);
  assert.match(bloque, /subidasLoteRef\.current \+= urls\.length/);
  // Progreso visible (loading) mientras corre el lote.
  assert.match(bloque, /setSubiendoFoto\(true\)/);
  assert.match(bloque, /setSubiendoFoto\(false\)/);
  // Error por foto reportado y reintento en serie.
  assert.match(bloque, /fallidas/);
  assert.match(bloque, /reintentoEnSerieRef\.current = true/);
});
