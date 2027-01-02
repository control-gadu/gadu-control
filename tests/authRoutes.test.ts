import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MODULOS_INGRESO,
  destinoDeIngreso,
  destinoRaizPublica,
  esRutaPublica,
  moduloDe,
  moduloDeNext,
  normalizarRuta,
  rutaDeIngreso,
  rutaSegura,
} from "../src/lib/authRoutes.ts";

test("las rutas públicas se pueden abrir sin sesión", () => {
  for (const ruta of [
    "/login",
    "/login/",
    "/registro",
    "/terminos",
    "/aviso-legal",
    "/privacidad",
    "/cookies",
    "/auth/callback",
    "/auth/impersonar",
    "/icons/icon-192x192.png",
    "/marca/gadu-control-mark.png",
    "/marca/og-gadu-control.jpg",
    "/manifest.json",
    "/favicon.ico",
    // Catálogo público (lo comparte la dueña por WhatsApp, sin login).
    "/catalogo",
    "/catalogo/paula-m-control",
    "/catalogo/paula-m-control/",
    "/catalogo/paula-m-control/0f4c2b8e-1111-4111-8111-111111111111",
    // Invitación por link: puede abrirla alguien que todavía no inició sesión.
    "/invitacion",
    "/invitacion/0f4c2b8e-1111-4111-8111-111111111111",
    "/invitacion/0f4c2b8e-1111-4111-8111-111111111111/",
    // Landing comercial y demo (Fase 12).
    "/inicio",
    "/inicio/",
    "/demo",
    "/manual",
    "/manual/",
    // APIs sin cookie: el route valida secreto/firma o es pública por diseño.
    "/api/gadu/entitlement-turnos",
    // Cron diario de mantenimiento (Tramo C1): el route exige CRON_SECRET.
    "/api/cron/mantenimiento",
    "/api/catalogo/eventos/couture-boutique",
  ]) {
    assert.equal(esRutaPublica(ruta), true, `esperaba pública: ${ruta}`);
  }
});

test("una ruta que empieza como el catálogo o la invitación pero no lo es sigue siendo privada", () => {
  for (const ruta of [
    "/catalogos",
    "/catalogo-privado",
    "/invitaciones",
    "/invitacion-privada",
    "/inicios",
    "/demos",
    "/manual-privado",
    // No abrir todo el árbol de APIs por agregar un endpoint público.
    "/api/superadmin/demo",
    "/api/gadu/otro-endpoint",
    "/api/cron/otro",
    "/api/cron/mantenimiento/otro",
    "/api/catalogo/eventos",
    "/api/catalogo/otro",
  ]) {
    assert.equal(esRutaPublica(ruta), false, `esperaba privada: ${ruta}`);
  }
});

test("las pantallas de la libreta exigen sesión", () => {
  for (const ruta of [
    "/",
    "/clientes",
    "/clientes/cebff9aa-fdcd-47eb-93b0-855b6be4220f",
    "/ventas/nueva",
    "/admin",
    "/superadmin",
    "/cuenta",
    "/cuenta/manual",
    "/soporte",
  ]) {
    assert.equal(esRutaPublica(ruta), false, `esperaba privada: ${ruta}`);
  }
});

test("normaliza barras finales y query", () => {
  assert.equal(normalizarRuta("/clientes/?x=1"), "/clientes");
  assert.equal(normalizarRuta(""), "/");
  assert.equal(normalizarRuta("clientes"), "/clientes");
});

test("rutaSegura solo acepta destinos internos", () => {
  assert.equal(rutaSegura("/clientes"), "/clientes");
  assert.equal(rutaSegura("/clientes?filtro=deuda"), "/clientes?filtro=deuda");
  assert.equal(
    rutaSegura("/invitacion/0f4c2b8e-1111-4111-8111-111111111111"),
    "/invitacion/0f4c2b8e-1111-4111-8111-111111111111",
  );
  assert.equal(rutaSegura("/invitacion/x"), "/invitacion/x");

  assert.equal(rutaSegura("https://evil.example"), "/");
  assert.equal(rutaSegura("//evil.example"), "/");
  assert.equal(rutaSegura("javascript:alert(1)"), "/");
  assert.equal(rutaSegura("clientes"), "/");
  assert.equal(rutaSegura(null), "/");
  assert.equal(rutaSegura(undefined, "/admin"), "/admin");
});

test("la raíz sin sesión va a la landing y con sesión al dashboard", () => {
  assert.equal(destinoRaizPublica("/", false), "/inicio");
  assert.equal(destinoRaizPublica("", false), "/inicio");
  assert.equal(destinoRaizPublica("/?utm=ig", false), "/inicio");

  // Con sesión, `/` sigue siendo el dashboard.
  assert.equal(destinoRaizPublica("/", true), null);

  // Otras rutas no se tocan desde esta regla.
  assert.equal(destinoRaizPublica("/clientes", false), null);
  assert.equal(destinoRaizPublica("/inicio", false), null);
});

test("rutaDeIngreso conserva pathname y búsqueda", () => {
  assert.equal(rutaDeIngreso("/clientes"), "/login?next=%2Fclientes");
  assert.equal(
    rutaDeIngreso("/clientes", "?q=ana"),
    "/login?next=%2Fclientes%3Fq%3Dana",
  );
});

/* -------------------------------------------------------------------------- */
/* Puente con GADU Turnos: `?modulo=landing|catalogo`                         */
/* -------------------------------------------------------------------------- */

test("los módulos de ingreso son una allowlist cerrada", () => {
  assert.deepEqual(MODULOS_INGRESO, {
    landing: "/mi-pagina",
    catalogo: "/productos",
  });

  assert.equal(moduloDe("landing"), "landing");
  assert.equal(moduloDe(" CATALOGO "), "catalogo");
  assert.equal(moduloDe("landing\n"), "landing");

  // Nunca una ruta libre: sólo claves conocidas.
  assert.equal(moduloDe("admin"), null);
  assert.equal(moduloDe("/mi-pagina"), null);
  assert.equal(moduloDe("//evil.example"), null);
  assert.equal(moduloDe(""), null);
  assert.equal(moduloDe(null), null);
  assert.equal(moduloDe(undefined), null);
  assert.equal(moduloDe(42), null);
});

test("el módulo decide el destino cuando no hay next", () => {
  assert.equal(destinoDeIngreso(null, "landing"), "/mi-pagina");
  assert.equal(destinoDeIngreso("", "catalogo"), "/productos");
  assert.equal(destinoDeIngreso(null, null), "/");
  assert.equal(destinoDeIngreso(null, "superadmin"), "/");
});

test("un next explícito siempre gana sobre el módulo", () => {
  assert.equal(destinoDeIngreso("/clientes", "landing"), "/clientes");
  assert.equal(
    destinoDeIngreso("/clientes?q=ana", "catalogo"),
    "/clientes?q=ana",
  );
});

test("next inseguro o que apunta al login no se usa", () => {
  // Un `next` externo se descarta y manda el módulo.
  assert.equal(destinoDeIngreso("https://evil.example", "landing"), "/mi-pagina");
  assert.equal(destinoDeIngreso("//evil.example", "landing"), "/mi-pagina");

  // Un next que vuelve al login se ignora para no hacer un bucle.
  assert.equal(destinoDeIngreso("/login", "landing"), "/mi-pagina");
  assert.equal(destinoDeIngreso("/login?salida=1", "landing"), "/mi-pagina");
  assert.equal(destinoDeIngreso("/login", null), "/");
});

test("moduloDeNext lee el módulo embebido por el middleware", () => {
  assert.equal(moduloDeNext("/mi-pagina?modulo=landing"), "landing");
  assert.equal(
    moduloDeNext("/mi-pagina?origen=turnos&modulo=catalogo"),
    "catalogo",
  );
  assert.equal(moduloDeNext("/mi-pagina?modulo=%2Fadmin"), null);
  assert.equal(moduloDeNext("/mi-pagina"), null);
  assert.equal(moduloDeNext("?modulo=landing"), "landing");
  assert.equal(moduloDeNext(null), null);
});
