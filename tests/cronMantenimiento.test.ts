import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  LIMITE_MANTENIMIENTO,
  TAREAS_MANTENIMIENTO,
  autorizacionCronValida,
  ejecutarMantenimientoDiario,
  type ClienteRpcMantenimiento,
} from "../src/lib/cronMantenimiento.ts";

/**
 * Tramo C1 — cron diario de mantenimiento.
 *
 * Las pruebas cubren el contrato de seguridad del helper (Bearer con
 * comparación en tiempo constante y fail-closed), el orden y el límite fijo de
 * las RPC, la continuidad ante error individual y que la respuesta sólo
 * devuelva conteos (sin PII ni mensajes crudos).
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const SECRETO = "c1-secreto-de-prueba-no-real-0123456789abcdef";

/* -------------------------------------------------------------------------- */
/* Autorización: Bearer + tiempo constante + fail-closed                      */
/* -------------------------------------------------------------------------- */

test("autorizacionCronValida acepta Bearer <CRON_SECRET> con esquema case-insensitive y trim", () => {
  assert.equal(autorizacionCronValida(`Bearer ${SECRETO}`, SECRETO), true);
  assert.equal(autorizacionCronValida(`bearer ${SECRETO}`, SECRETO), true);
  assert.equal(autorizacionCronValida(`BEARER ${SECRETO}`, SECRETO), true);
  assert.equal(autorizacionCronValida(`BeArEr ${SECRETO}`, SECRETO), true);
  // Trim de espacios alrededor del token
  assert.equal(autorizacionCronValida(`Bearer  ${SECRETO}`, SECRETO), true);
  assert.equal(autorizacionCronValida(`Bearer ${SECRETO} `, SECRETO), true);
  assert.equal(autorizacionCronValida(`Bearer  ${SECRETO}  `, SECRETO), true);

  const invalidos: Array<[string | null | undefined, string | null | undefined]> = [
    [null, SECRETO],
    [undefined, SECRETO],
    ["", SECRETO],
    ["Bearer ", SECRETO],
    [`Bearer  `, SECRETO],
    [`Bearer ${SECRETO}extra`, SECRETO],
    [`Bearer ${SECRETO.slice(0, -1)}`, SECRETO],
    [`Basic ${SECRETO}`, SECRETO],
    [`Bearer ${SECRETO}`, ""],
    [`Bearer ${SECRETO}`, null],
    [`Bearer ${SECRETO}`, undefined],
    [null, null],
  ];
  for (const [header, secreto] of invalidos) {
    assert.equal(
      autorizacionCronValida(header, secreto),
      false,
      `debió rechazar header=${String(header)}`,
    );
  }
});

test("la comparación del secreto es en tiempo constante y falla cerrada", () => {
  const lib = leer("src/lib/cronMantenimiento.ts");
  assert.match(lib, /timingSafeEqual\(/);
  assert.match(lib, /createHash\("sha256"\)/);
  assert.match(lib, /typeof authorization !== "string"/);
  assert.match(lib, /secreto\.length === 0/);
});

/* -------------------------------------------------------------------------- */
/* Ejecución en orden y con límite fijo                                       */
/* -------------------------------------------------------------------------- */

test("ejecuta las tres RPC en orden con p_limit 200", async () => {
  const llamadas: Array<{ nombre: string; parametros: unknown }> = [];
  const cliente: ClienteRpcMantenimiento = {
    rpc: async (nombre, parametros) => {
      llamadas.push({ nombre, parametros });
      return {
        data: { ok: true, revisados: 1, cerrados: 1, consolidados: 1 },
        error: null,
      };
    },
  };

  const resultado = await ejecutarMantenimientoDiario(cliente);

  assert.equal(LIMITE_MANTENIMIENTO, 200);
  assert.deepEqual(
    llamadas.map((llamada) => llamada.nombre),
    [...TAREAS_MANTENIMIENTO],
  );
  assert.deepEqual(
    llamadas.map((llamada) => llamada.parametros),
    [0, 1, 2].map(() => ({ p_limit: 200 })),
  );
  assert.equal(resultado.ok, true);
  assert.equal(resultado.tareas.length, 3);
  for (const tarea of resultado.tareas) {
    assert.equal(tarea.ok, true);
    assert.deepEqual(tarea.conteos, { revisados: 1, cerrados: 1, consolidados: 1 });
  }
});

test("si una RPC falla, continúa con las demás y el resultado global es false", async () => {
  const llamadas: string[] = [];
  const cliente: ClienteRpcMantenimiento = {
    rpc: async (nombre) => {
      llamadas.push(nombre);
      if (nombre === "f4_cerrar_founders_vencidos") {
        return {
          data: null,
          error: { code: "XX000", message: "fallo con dato sensible de clienta" },
        };
      }
      if (nombre === "f4_cerrar_creditos_pro_vencidos") {
        throw new Error("conexión caída con token privado");
      }
      return {
        data: { ok: true, revisados: 7, consolidados: 2, nombre: "Clienta X" },
        error: null,
      };
    },
  };

  const resultado = await ejecutarMantenimientoDiario(cliente);

  assert.deepEqual(llamadas, [...TAREAS_MANTENIMIENTO]);
  assert.equal(resultado.ok, false);
  assert.equal(resultado.tareas[0].ok, false);
  assert.equal(resultado.tareas[0].codigoError, "XX000");
  assert.equal(resultado.tareas[1].ok, false);
  assert.equal(resultado.tareas[1].codigoError, "excepcion");
  assert.equal(resultado.tareas[2].ok, true);
  assert.deepEqual(resultado.tareas[2].conteos, { revisados: 7, consolidados: 2 });

  // La respuesta no reenvía mensajes crudos ni campos arbitrarios de la RPC.
  const serializado = JSON.stringify(resultado);
  assert.doesNotMatch(serializado, /dato sensible|token privado|Clienta X/);
  assert.doesNotMatch(serializado, /"nombre"/);
});

test("un jsonb con ok:false cuenta como fallo individual", async () => {
  const cliente: ClienteRpcMantenimiento = {
    rpc: async () => ({
      data: { ok: false, revisados: 999 },
      error: null,
    }),
  };

  const resultado = await ejecutarMantenimientoDiario(cliente);

  assert.equal(resultado.ok, false);
  assert.equal(resultado.tareas.length, 3);
  for (const tarea of resultado.tareas) {
    assert.equal(tarea.ok, false);
    assert.equal(tarea.codigoError, "rpc_no_ok");
    assert.deepEqual(tarea.conteos, {});
  }
});

/* -------------------------------------------------------------------------- */
/* Route, configuración de Vercel y registro público                          */
/* -------------------------------------------------------------------------- */

const route = leer("src/app/api/cron/mantenimiento/route.ts");
const envExample = leer(".env.example");
const vercel = JSON.parse(leer("vercel.json")) as {
  crons?: Array<{ path?: string; schedule?: string }>;
};

test("el route es GET dinámico Node y falla cerrado con CRON_SECRET", () => {
  assert.match(route, /export const runtime = "nodejs";/);
  assert.match(route, /export const dynamic = "force-dynamic";/);
  assert.match(route, /export async function GET\(request: NextRequest\)/);
  assert.match(route, /const secreto = process\.env\.CRON_SECRET \?\? "";/);
  assert.match(route, /if \(secreto\.trim\(\)\.length === 0\) \{[\s\S]*?"cron_no_configurado"[\s\S]*?503/);
  assert.match(route, /autorizacionCronValida\(request\.headers\.get\("authorization"\), secreto\)/);
  assert.match(route, /"no_autorizado"[\s\S]*?401/);
  assert.match(route, /"Cache-Control": "no-store"/);
  assert.match(route, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(route, /NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(route, /ejecutarMantenimientoDiario\(/);
  assert.match(route, /resultado\.ok \? 200 : 500/);
  assert.match(route, /"error_interno"[\s\S]*?500/);
});

test("el route no acepta parámetros arbitrarios ni reenvía errores crudos", () => {
  assert.doesNotMatch(route, /searchParams|request\.json\(|request\.text\(|request\.body|\.formData\(/);
  assert.doesNotMatch(route, /NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  assert.doesNotMatch(route, /error\.message|String\(error\)/);
  // El único origen de nombres/argumentos es la lista fija del helper.
  assert.match(
    leer("src/lib/cronMantenimiento.ts"),
    /for \(const tarea of TAREAS_MANTENIMIENTO\)/,
  );
  assert.match(route, /cliente\.rpc\(nombre, parametros\)/);
});

test("vercel.json programa el cron diario a las 07:00 UTC", () => {
  assert.ok(Array.isArray(vercel.crons), "falta crons en vercel.json");
  assert.ok(
    vercel.crons?.some(
      (cron) =>
        cron.path === "/api/cron/mantenimiento" && cron.schedule === "0 7 * * *",
    ),
    "falta el cron diario hacia /api/cron/mantenimiento",
  );
});

test(".env.example documenta CRON_SECRET (sin valor real)", () => {
  assert.match(envExample, /^#?\s*CRON_SECRET=/m);
  assert.doesNotMatch(envExample, /CRON_SECRET=\S{20,}/);
});

test("PUENTE-1: el cron loguea sólo conteos saneados y error.name", () => {
  assert.match(
    route,
    /console\.info\("\[cron\] mantenimiento ok:", JSON\.stringify\(resultado\.tareas\)\)/,
  );
  assert.match(
    route,
    /console\.warn\(\s*"\[cron\] mantenimiento con fallos:",\s*JSON\.stringify\(resultado\.tareas\),?\s*\)/,
  );
  assert.match(
    route,
    /console\.warn\(\s*"\[cron\] Supabase no configurado en el entorno/,
  );
  assert.match(
    route,
    /console\.error\(\s*"\[cron\] error interno:",\s*error instanceof Error \? error\.name : "desconocido",?\s*\)/,
  );

  const logs = [...route.matchAll(/console\.\w+\(([\s\S]*?)\);/g)]
    .map((match) => match[1])
    .join("\n");
  assert.doesNotMatch(logs, /email|telefono|nombre|subject|authorization|serviceKey/i);
  // Nunca se loguea el error crudo ni el contenido de una variable sensible.
  assert.doesNotMatch(logs, /error\.message|String\(error\)|process\.env\.\w+\)/);
});
