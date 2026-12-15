import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { Almacen } from "../src/lib/almacenDispositivo.ts";
import {
  TTL_VARIANTE_MS,
  guardarVarianteAcceso,
  leerVarianteAcceso,
  olvidarVarianteAcceso,
  ordenarVariantes,
  type VarianteAcceso,
} from "../src/lib/varianteAcceso.ts";

/**
 * P0 + P1 + P2 — ráfagas restantes.
 *
 * P0: el SW no revalida assets inmutables ni cachea el catálogo.
 * P1: PwaRegistration limpia sus listeners y no tiene timer horario;
 *     EventoCompletoModal deja un solo intervalo (el contador).
 * P2: acceso recuerda la variante de select; el alta de membresía es idempotente;
 *     la migración de auditoría sale temprano sin leer auth.users.
 */

const sw = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const pwa = readFileSync(
  new URL("../src/components/common/PwaRegistration.tsx", import.meta.url),
  "utf8",
);
const evento = readFileSync(
  new URL("../src/components/catalogo/EventoCompletoModal.tsx", import.meta.url),
  "utf8",
);
const acceso = readFileSync(
  new URL("../src/lib/accesoNube.ts", import.meta.url),
  "utf8",
);

const MIGRACION =
  "../supabase/migrations/20270141060000_audit_negocios_early_return.sql";
const ESPEJO = "../supabase/sql/fase99-audit-negocios-early-return.sql";
const migracion = readFileSync(new URL(MIGRACION, import.meta.url), "utf8");
const espejo = readFileSync(new URL(ESPEJO, import.meta.url), "utf8");

function almacenFalso(inicial: Record<string, string> = {}): Almacen {
  const datos = new Map(Object.entries(inicial));
  return {
    getItem: (clave) => (datos.has(clave) ? datos.get(clave)! : null),
    setItem: (clave, valor) => {
      datos.set(clave, valor);
    },
    removeItem: (clave) => {
      datos.delete(clave);
    },
  };
}

/* -------------------------------------------------------------------------- */
/* P0 — Service Worker                                                        */
/* -------------------------------------------------------------------------- */

test("P0: el SW sube de versión para invalidar cachés viejas", () => {
  assert.match(sw, /const VERSION = "cc-v15"/);
});

test("P0: los assets inmutables se sirven de caché sin revalidar", () => {
  assert.match(sw, /function esInmutable\(url\)/);
  assert.match(sw, /pathname\.startsWith\("\/_next\/static\/"\)/);
  // El fetch de revalidación queda detrás del guard.
  assert.match(sw, /if \(!esInmutable\(url\)\) \{[\s\S]*?fetch\(request\)/);
});

test("P0: el catálogo no se guarda en caché", () => {
  assert.match(sw, /function esCatalogo\(url\)/);
  assert.match(sw, /usarCache = !esRutaSinCache && !esCatalogo\(url\)/);
  // Sólo la navegación de documento usa el fallback offline con `usarCache`.
  // Login/registro usan `false` literal y RSC no cachea ni cae a offline.html.
  assert.equal((sw.match(/networkFirst\(request, "\/offline\.html", usarCache\)/g) ?? []).length, 1);
});

test("P0: RSC no se cachea y no devuelve offline.html", () => {
  const desde = sw.indexOf("if (isRsc)");
  const hasta = sw.indexOf("if (isNavigation)");
  assert.ok(desde >= 0 && hasta > desde);
  const bloqueRsc = sw.slice(desde, hasta);
  assert.match(bloqueRsc, /networkFirst\(request, null, false\)/);
  assert.doesNotMatch(
    bloqueRsc,
    /networkFirst\(request, "\/offline\.html"/,
  );
  assert.match(sw, /TIMEOUT_RED_MS = 8000/);
  assert.match(sw, /fetchConTimeout/);
});

/* -------------------------------------------------------------------------- */
/* P1 — PWA y modal                                                           */
/* -------------------------------------------------------------------------- */

test("P1: PwaRegistration no tiene timer horario y limpia sus listeners", () => {
  assert.doesNotMatch(pwa, /setInterval/);
  assert.match(pwa, /visibilitychange/);
  assert.match(pwa, /REFRESCO_MS = 60 \* 60 \* 1000/);
  // Los tres listeners se remueven.
  assert.match(pwa, /removeEventListener\(\s*"controllerchange"/);
  assert.match(pwa, /removeEventListener\("updatefound"/);
  assert.match(pwa, /removeEventListener\("statechange"/);
});

test("P1: el SW no se activa solo y la pestaña no recarga sin confirmar", () => {
  assert.doesNotMatch(sw, /await self\.skipWaiting\(\);/);
  assert.match(sw, /event\.data\.type === "SKIP_WAITING"/);
  assert.match(pwa, /actualizandoRef/);
  assert.match(pwa, /if \(!actualizandoRef\.current \|\| refreshing\) return/);
  assert.match(pwa, /actualizandoRef\.current = true/);
});

test("P1: EventoCompletoModal deja un solo intervalo (contador)", () => {
  assert.equal((evento.match(/setInterval\(/g) ?? []).length, 1);
  assert.match(evento, /setTimeout\(\(\) => setCopiado\(null\)/);
  assert.match(evento, /clearTimeout/);
});

/* -------------------------------------------------------------------------- */
/* P2 — variante de select                                                    */
/* -------------------------------------------------------------------------- */

test("P2: la variante exitosa se recuerda y se puede olvidar", () => {
  const almacen = almacenFalso();

  assert.equal(leerVarianteAcceso(almacen), null);
  guardarVarianteAcceso("sin_modo", almacen, 1_000);
  assert.equal(leerVarianteAcceso(almacen, 2_000), "sin_modo");

  olvidarVarianteAcceso(almacen);
  assert.equal(leerVarianteAcceso(almacen), null);

  // Un valor corrupto no rompe: se ignora.
  const corrupto = almacenFalso({ "pm.acceso.variante.v1": "cualquier-cosa" });
  assert.equal(leerVarianteAcceso(corrupto), null);
});

test("P2: la memoria vence para que el esquema migrado se recupere", () => {
  const almacen = almacenFalso();
  guardarVarianteAcceso("sin_modo", almacen, 1_000);

  // Dentro del TTL se usa la recordada.
  assert.equal(
    leerVarianteAcceso(almacen, 1_000 + 60 * 60 * 1000),
    "sin_modo",
  );

  // Pasadas 24 h se olvida: la app vuelve a probar la variante completa.
  assert.equal(
    leerVarianteAcceso(almacen, 1_000 + TTL_VARIANTE_MS + 1),
    null,
  );
});

test("P2: la variante recordada se intenta primero", () => {
  const variantes: Array<{ id: VarianteAcceso; campos: string }> = [
    { id: "completo", campos: "a" },
    { id: "sin_modo", campos: "b" },
    { id: "minimo", campos: "c" },
  ];

  assert.deepEqual(
    ordenarVariantes(variantes, "minimo").map((variante) => variante.id),
    ["minimo", "completo", "sin_modo"],
  );
  assert.deepEqual(
    ordenarVariantes(variantes, null).map((variante) => variante.id),
    ["completo", "sin_modo", "minimo"],
  );
  // Si la recordada no existe, se conserva el orden.
  assert.deepEqual(
    ordenarVariantes(variantes, "sin_tema").map((variante) => variante.id),
    ["completo", "sin_modo", "minimo"],
  );
});

test("P2: accesoNube usa la memoria y corta la cadena", () => {
  assert.match(acceso, /leerVarianteAcceso\(\)/);
  assert.match(acceso, /guardarVarianteAcceso\(variante\.id\)/);
  assert.match(acceso, /ordenarVariantes\(variantes, recordada\)/);
  // Ya no hay una cadena de 9 ifs encadenados.
  assert.doesNotMatch(acceso, /resultado = await consultar\(minimo\)/);
});

test("P2: el alta de membresía es idempotente", () => {
  assert.match(acceso, /onConflict: "negocio_id,usuario_id"/);
  assert.match(acceso, /ignoreDuplicates: true/);
  assert.doesNotMatch(acceso, /\.from\("miembros_negocio"\)\.insert\(/);
});

/* -------------------------------------------------------------------------- */
/* P2 — migración de auditoría                                                */
/* -------------------------------------------------------------------------- */

test("P2: la migración sale antes de leer auth.users", () => {
  const condicion = migracion.indexOf("tg_op = 'UPDATE'");
  const primeraLectura = migracion.indexOf("select email into v_actor_email");

  assert.ok(condicion >= 0, "falta la salida temprana");
  assert.ok(primeraLectura > condicion, "la salida debe ir antes de auth.users");
  assert.match(migracion, /new\.moneda is not distinct from old\.moneda/);
  assert.match(migracion, /new\.nombre_negocio is not distinct from old\.nombre_negocio/);
});

test("P2: la migración es idempotente y no toca datos", () => {
  assert.match(migracion, /create or replace function public\.audit_negocios\(\)/);
  assert.match(migracion, /begin;/);
  assert.match(migracion, /commit;/);
  assert.doesNotMatch(migracion, /delete from|truncate|update public\./i);
});

test("P2: el espejo manual coincide con la migración", () => {
  const funcion = (texto: string) =>
    texto.slice(
      texto.indexOf("create or replace function public.audit_negocios()"),
      texto.indexOf("$fn$;") + "$fn$;".length,
    );

  assert.equal(funcion(espejo), funcion(migracion));
});
