import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { Almacen } from "../src/lib/almacenDispositivo.ts";
import {
  olvidarUsuarioSesion,
  usuarioSesionDedupe,
} from "../src/lib/usuarioSesion.ts";
import {
  huellaPerfil,
  marcarPerfilSubido,
  olvidarPerfilSubido,
  perfilYaSubido,
} from "../src/lib/perfilHuella.ts";
import {
  TTL_ASEGURADO_MS,
  marcarAsegurado,
  olvidarAsegurado,
  yaAsegurado,
} from "../src/lib/guardasSesion.ts";

/**
 * F1 + F2 — guardas anti-ráfagas.
 *
 * F1: dedupe de `auth.getUser()` en AuthGate y atajo del middleware.
 * F2: no re-subir el perfil sin cambios y no reintentar el alta de `usuarios`
 *     en cada carga cuando RLS la rechaza.
 */

const middleware = readFileSync(
  new URL("../src/middleware.ts", import.meta.url),
  "utf8",
);
const authGate = readFileSync(
  new URL("../src/components/auth/AuthGate.tsx", import.meta.url),
  "utf8",
);
const sessionGuard = readFileSync(
  new URL("../src/components/auth/SessionGuard.tsx", import.meta.url),
  "utf8",
);
const perfilNube = readFileSync(
  new URL("../src/lib/perfilNube.ts", import.meta.url),
  "utf8",
);

/* -------------------------------------------------------------------------- */
/* Almacén falso                                                              */
/* -------------------------------------------------------------------------- */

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
/* F1 — dedupe de getUser                                                     */
/* -------------------------------------------------------------------------- */

test("dos getUser concurrentes comparten una sola llamada", async () => {
  olvidarUsuarioSesion();
  let llamadas = 0;
  const leer = async () => {
    llamadas += 1;
    await new Promise((resolver) => setTimeout(resolver, 10));
    return { id: "u-1" };
  };

  const [a, b] = await Promise.all([
    usuarioSesionDedupe(leer),
    usuarioSesionDedupe(leer),
  ]);

  assert.deepEqual(a, { id: "u-1" });
  assert.deepEqual(b, { id: "u-1" });
  assert.equal(llamadas, 1);
});

test("dentro del TTL no se vuelve a llamar; al olvidar, sí", async () => {
  olvidarUsuarioSesion();
  let llamadas = 0;
  const leer = async () => {
    llamadas += 1;
    return { id: "u-1" };
  };

  await usuarioSesionDedupe(leer, { ttlMs: 60_000 });
  await usuarioSesionDedupe(leer, { ttlMs: 60_000 });
  assert.equal(llamadas, 1);

  olvidarUsuarioSesion();
  await usuarioSesionDedupe(leer, { ttlMs: 60_000 });
  assert.equal(llamadas, 2);
});

test("el TTL se respeta con reloj inyectado", async () => {
  olvidarUsuarioSesion();
  let llamadas = 0;
  let ahora = 1_000;
  const leer = async () => {
    llamadas += 1;
    return { id: "u-1" };
  };

  await usuarioSesionDedupe(leer, { ttlMs: 1_000, ahora: () => ahora });
  ahora = 1_500;
  await usuarioSesionDedupe(leer, { ttlMs: 1_000, ahora: () => ahora });
  assert.equal(llamadas, 1);

  ahora = 2_200;
  await usuarioSesionDedupe(leer, { ttlMs: 1_000, ahora: () => ahora });
  assert.equal(llamadas, 2);
});

test("si el lector falla se cachea null y no se reintenta en bucle", async () => {
  olvidarUsuarioSesion();
  let llamadas = 0;
  const leer = async (): Promise<{ id: string }> => {
    llamadas += 1;
    throw new Error("sin red");
  };

  const primero = await usuarioSesionDedupe(leer);
  const segundo = await usuarioSesionDedupe(leer);

  assert.equal(primero, null);
  assert.equal(segundo, null);
  assert.equal(llamadas, 1);
});

/* -------------------------------------------------------------------------- */
/* F2 — huella del perfil                                                     */
/* -------------------------------------------------------------------------- */

const PERFIL = {
  nombre: "Paula",
  negocioNombre: "Paula M",
  email: "paula@ejemplo.com",
  direccion: "Casa",
  foto: "foto.jpg",
  telefonoNegocio: "111",
  telefonoPersonal: "222",
};

test("la huella es estable y cambia con el contenido", () => {
  assert.equal(huellaPerfil(PERFIL), huellaPerfil({ ...PERFIL }));
  assert.notEqual(
    huellaPerfil(PERFIL),
    huellaPerfil({ ...PERFIL, nombre: "Otra" }),
  );
  assert.notEqual(
    huellaPerfil({ ...PERFIL, foto: null }),
    huellaPerfil({ ...PERFIL, foto: "otra.jpg" }),
  );
});

test("no se re-sube el mismo perfil, pero sí cuando cambia", () => {
  const almacen = almacenFalso();
  const uid = "u-1";

  assert.equal(perfilYaSubido(uid, huellaPerfil(PERFIL), almacen), false);

  marcarPerfilSubido(uid, huellaPerfil(PERFIL), almacen);
  assert.equal(perfilYaSubido(uid, huellaPerfil(PERFIL), almacen), true);

  const cambiado = { ...PERFIL, telefonoPersonal: "999" };
  assert.equal(perfilYaSubido(uid, huellaPerfil(cambiado), almacen), false);

  // Otro usuario no comparte la marca.
  assert.equal(perfilYaSubido("u-2", huellaPerfil(PERFIL), almacen), false);

  olvidarPerfilSubido(uid, almacen);
  assert.equal(perfilYaSubido(uid, huellaPerfil(PERFIL), almacen), false);
});

test("sin almacenamiento las guardas no rompen", () => {
  assert.equal(perfilYaSubido("u-1", "x", null), false);
  assert.doesNotThrow(() => marcarPerfilSubido("u-1", "x", null));
});

/* -------------------------------------------------------------------------- */
/* F2 — guarda del alta de usuario                                            */
/* -------------------------------------------------------------------------- */

test("el alta de usuarios se recuerda y expira con TTL", () => {
  const almacen = almacenFalso();
  const uid = "u-1";

  assert.equal(yaAsegurado(uid, 1_000, almacen), false);

  marcarAsegurado(uid, 1_000, almacen);
  assert.equal(yaAsegurado(uid, 2_000, almacen), true);

  // Vence pasado el TTL (6 h por defecto).
  assert.equal(
    yaAsegurado(uid, 1_000 + TTL_ASEGURADO_MS + 1, almacen),
    false,
  );

  marcarAsegurado(uid, 5_000, almacen);
  olvidarAsegurado(uid, almacen);
  assert.equal(yaAsegurado(uid, 5_000, almacen), false);
});

test("la guarda es por cuenta", () => {
  const almacen = almacenFalso();
  marcarAsegurado("u-1", 1_000, almacen);
  assert.equal(yaAsegurado("u-1", 1_500, almacen), true);
  assert.equal(yaAsegurado("u-2", 1_500, almacen), false);
});

/* -------------------------------------------------------------------------- */
/* Cableado                                                                   */
/* -------------------------------------------------------------------------- */

test("el middleware evita getUser con margen, prefetch y RSC vigente", () => {
  assert.match(middleware, /MARGEN_SESION_MS\s*=\s*5\s*\*\s*60\s*\*\s*1000/);
  assert.match(middleware, /function sesionConMargen/);
  assert.match(middleware, /next-router-prefetch/);
  assert.match(middleware, /sec-fetch-dest/);
  // RSC se detecta por su header explícito, no sólo por sec-fetch-dest.
  assert.match(middleware, /const esRsc = request\.headers\.get\("RSC"\) === "1"/);
  assert.match(
    middleware,
    /const esDocumento =\s*!esRsc &&\s*\(request\.headers\.get\("sec-fetch-dest"\) \?\? "document"\) !== "empty"/,
  );
  // El atajo cubre prefetch y RSC aunque el navegador no mande sec-fetch-dest,
  // pero sólo con cookie vigente.
  assert.match(
    middleware,
    /if \(esPrefetch \|\| esRsc \|\| !esDocumento\) \{/,
  );
  assert.match(
    middleware,
    /const vencimiento = expiracionSesion\(request\);[\s\S]*const cookieVigente/,
  );
  assert.match(middleware, /if \(cookieVigente\) \{/);
  assert.doesNotMatch(
    middleware,
    /if \(esPrefetch \|\| esRsc \|\| !esDocumento\) \{\s*return NextResponse\.next\(\)/,
  );
  assert.match(middleware, /if \(margen\) \{/);
  // Las cookies de un proyecto Supabase anterior no cuentan como sesión.
  assert.match(middleware, /function esCookieDeSesionActual/);
  assert.match(middleware, /sb-\$\{ref\}-auth-token/);
  // El atajo nunca aplica a APIs.
  assert.match(
    middleware,
    /if \(!pathname\.startsWith\("\/api\/"\)\) \{\s*\n\s*const esPrefetch/,
  );
});

test("AuthGate deduplica getUser y limpia al salir", () => {
  assert.match(
    authGate,
    /usuarioSesionDedupe\(\s*getSupabaseUserConEstado/,
  );
  assert.match(authGate, /timeoutMs:\s*5000/);
  assert.match(authGate, /olvidarUsuarioSesion\(\)/);
});

test("SessionGuard separa sync de alta y guarda el alta por sesión", () => {
  assert.match(sessionGuard, /yaAsegurado\(uid\)/);
  assert.match(sessionGuard, /marcarAsegurado\(uid\)/);
  // El nombre del helper de sync puede variar (sincronizarAhora / sincronizarUnaVez).
  assert.match(sessionGuard, /sincronizar(?:Ahora|UnaVez)\(\)/);
});

test("perfilNube consulta y marca la huella antes y después del upsert", () => {
  assert.match(perfilNube, /perfilYaSubido\(uid, huella\)/);
  assert.match(perfilNube, /marcarPerfilSubido\(uid, huella\)/);
  assert.match(perfilNube, /huellaPerfil\(\{/);
});
