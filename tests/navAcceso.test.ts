import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DESTINOS_NAV,
  RUTAS_CON_GUARD_PROPIO,
  ROLES_LIBRETA,
  RUTA_SUPERADMIN,
  destinosNavPara,
  esRutaSuperadmin,
  esRutaUniversal,
  itemsNavPara,
  navPermitida,
  rutaInicioPara,
  rutaPermitida,
  rutaBloqueadaParaRol,
} from "../src/lib/navAcceso.ts";

/**
 * Tests puros de la navegación por rol.
 *
 * No tocan React ni Nexte: son la misma fuente de verdad que usan el riel, la
 * barra inferior y los guards. Si un rol empieza a ver de más, esto falla antes
 * de que la pantalla llegue a producción.
 */

test("ROLES_LIBRETA son los tres roles del negocio, sin superadmin", () => {
  assert.deepEqual([...ROLES_LIBRETA], ["admin", "empleado", "revendedor"]);
  assert.equal(
    (ROLES_LIBRETA as readonly string[]).includes("superadmin"),
    false,
  );
});

test("la dueña ve los seis destinos, incluidos Mi Página Web y Balance", () => {
  assert.deepEqual(navPermitida("admin"), [
    "/",
    "/clientes",
    "/ventas",
    "/productos",
    "/mi-pagina",
    "/admin",
  ]);
});

test("empleada y revendedora ven la libreta pero nunca Balance", () => {
  for (const rol of ["empleado", "revendedor"] as const) {
    const hrefs = navPermitida(rol);

    const esperado =
      rol === "revendedor"
        ? ["/", "/clientes", "/ventas", "/productos", "/rendimiento"]
        : ["/", "/clientes", "/ventas", "/productos"];
    assert.deepEqual(hrefs, esperado, `navegación de ${rol}`);
    assert.equal(hrefs.includes("/admin"), false, `${rol} no ve Balance`);
    assert.equal(
      hrefs.includes("/mi-pagina"),
      false,
      `${rol} no ve Mi Página Web`,
    );
    assert.equal(
      hrefs.includes(RUTA_SUPERADMIN),
      false,
      `${rol} no ve el panel de soporte`,
    );
  }
});

test("el superadmin solo ve el panel global, sin datos de negocio", () => {
  assert.deepEqual(navPermitida("superadmin"), [RUTA_SUPERADMIN]);
});

test("sin rol no se muestra ningún destino (jamás Balance por defecto)", () => {
  assert.deepEqual(navPermitida(null), []);
  assert.deepEqual(itemsNavPara(null), []);
  assert.deepEqual(destinosNavPara(null), []);
  assert.equal(rutaPermitida(null, "/"), false);
  assert.equal(rutaPermitida(null, "/admin"), false);
  assert.equal(rutaPermitida(null, RUTA_SUPERADMIN), false);
});

test("itemsNavPara es el alias de hrefs y destinosNavPara trae el detalle", () => {
  assert.deepEqual(itemsNavPara("empleado"), navPermitida("empleado"));
  assert.deepEqual(
    destinosNavPara("empleado").map((destino) => destino.href),
    navPermitida("empleado"),
  );

  const admin = destinosNavPara("admin");
  assert.equal(admin.at(-1)?.href, "/admin");
  assert.equal(admin.at(-1)?.etiqueta, "Balance");

  // Todos los destinos tienen al menos un rol; el panel es solo del soporte.
  for (const destino of DESTINOS_NAV) {
    assert.ok(destino.roles.length > 0, `${destino.href} sin roles`);
  }
  assert.deepEqual(
    DESTINOS_NAV.find((destino) => destino.href === RUTA_SUPERADMIN)?.roles,
    ["superadmin"],
  );
});

test("rutaPermitida acepta las subrutas del rol", () => {
  assert.equal(rutaPermitida("admin", "/clientes/abc-123"), true);
  assert.equal(rutaPermitida("admin", "/clientes/abc-123/editar"), true);
  assert.equal(rutaPermitida("admin", "/ventas/nueva"), true);
  assert.equal(rutaPermitida("empleado", "/ventas/nueva"), true);
  assert.equal(rutaPermitida("empleado", "/productos/42"), true);
  assert.equal(rutaPermitida("revendedor", "/clientes/mi-cliente"), true);
  assert.equal(rutaPermitida("revendedor", "/productos"), true);

  // Empleada y revendedora no entran al balance ni al panel global.
  assert.equal(rutaPermitida("empleado", "/admin"), false);
  assert.equal(rutaPermitida("empleado", "/admin/reportes"), false);
  assert.equal(rutaPermitida("revendedor", "/admin"), false);
  assert.equal(rutaPermitida("admin", RUTA_SUPERADMIN), false);
});

test("el superadmin solo entra a su panel; el resto no entra al panel", () => {
  assert.equal(rutaPermitida("superadmin", RUTA_SUPERADMIN), true);
  assert.equal(rutaPermitida("superadmin", "/superadmin/negocios"), true);
  assert.equal(rutaPermitida("superadmin", "/clientes"), false);
  assert.equal(rutaPermitida("superadmin", "/ventas/nueva"), false);
  assert.equal(rutaPermitida("superadmin", "/admin"), false);
  assert.equal(rutaPermitida("superadmin", "/soporte"), false);

  for (const rol of ["admin", "empleado", "revendedor"] as const) {
    assert.equal(rutaPermitida(rol, RUTA_SUPERADMIN), false, rol);
    assert.equal(rutaPermitida(rol, `${RUTA_SUPERADMIN}/x`), false, rol);
  }
});

test("/soporte es sólo para dueña/admin", () => {
  assert.equal(rutaPermitida("admin", "/soporte"), true);
  assert.equal(rutaPermitida("empleado", "/soporte"), false);
  assert.equal(rutaPermitida("revendedor", "/soporte"), false);
  assert.equal(rutaPermitida(null, "/soporte"), false);
});

test("/combos está permitida para dueña y empleada sin agregarse a la nav", () => {
  assert.equal(rutaPermitida("admin", "/combos"), true);
  assert.equal(rutaPermitida("empleado", "/combos"), true);
  assert.equal(rutaPermitida("revendedor", "/combos"), false);
  assert.equal(rutaPermitida("superadmin", "/combos"), false);
  assert.equal(rutaPermitida(null, "/combos"), false);
  assert.equal(rutaBloqueadaParaRol("admin", "/combos"), false);
  assert.equal(rutaBloqueadaParaRol("empleado", "/combos"), false);
  assert.equal(rutaBloqueadaParaRol("revendedor", "/combos"), true);
  // Subruta hipotética del mismo guard: se normaliza igual que el resto.
  assert.equal(rutaPermitida("admin", "/combos/?editar=1"), true);

  // No se agrega a los destinos visibles de la barra/riel.
  for (const rol of ["admin", "empleado", "revendedor"] as const) {
    assert.equal(navPermitida(rol).includes("/combos"), false, rol);
  }
  assert.deepEqual(RUTAS_CON_GUARD_PROPIO["/combos"], ["admin", "empleado"]);
  // El guard de la página sigue siendo el que evalúa el plan.
  const combosPage = readFileSync(
    new URL("../src/app/combos/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(combosPage, /puedeGestionarCombos\(rol, planCodigo, planPro\)/);
});

test("perfil y legales están siempre permitidos", () => {
  for (const rol of ["admin", "empleado", "revendedor", "superadmin"] as const) {
    for (const ruta of ["/perfil", "/cuenta", "/suscripcion", "/terminos", "/aviso-legal", "/privacidad", "/cookies"]) {
      assert.equal(rutaPermitida(rol, ruta), true, `${rol} en ${ruta}`);
    }
  }

  // Aun sin rol resuelto, perfil y legales no dependen de la membresía.
  for (const ruta of ["/perfil", "/cuenta", "/suscripcion", "/terminos", "/aviso-legal", "/privacidad", "/cookies"]) {
    assert.equal(rutaPermitida(null, ruta), true, `sin rol en ${ruta}`);
  }

  assert.equal(rutaPermitida("admin", "/admin"), true);
  assert.equal(rutaPermitida("admin", "/mi-pagina"), true);
  assert.equal(rutaPermitida("empleado", "/mi-pagina"), false);
  assert.equal(rutaPermitida("revendedor", "/mi-pagina"), false);
  assert.equal(rutaPermitida(null, "/mi-pagina"), false);
  assert.equal(esRutaUniversal("/mi-pagina"), false);
  assert.equal(esRutaUniversal("/perfil"), true);  assert.equal(esRutaUniversal("/perfil/editar"), true);
  assert.equal(esRutaUniversal("/clientes"), false);
});

test("rutaBloqueadaParaRol deja pasar al dueño y bloquea roles ajenos", () => {
  assert.equal(rutaBloqueadaParaRol("admin", "/mi-pagina"), false);
  assert.equal(rutaBloqueadaParaRol("empleado", "/mi-pagina"), true);
  assert.equal(rutaBloqueadaParaRol("revendedor", "/admin"), true);
  assert.equal(rutaBloqueadaParaRol("empleado", "/clientes/abc"), false);
  // El superadmin tiene su propio redirect, no el SinPermiso de negocio.
  assert.equal(rutaBloqueadaParaRol("superadmin", "/clientes"), false);
  assert.equal(rutaBloqueadaParaRol(null, "/admin"), false);
});

test("rutaPermitida normaliza query, hash y barra final", () => {  assert.equal(rutaPermitida("empleado", "/clientes/?filtro=deuda"), true);
  assert.equal(rutaPermitida("empleado", "/clientes#lista"), true);
  assert.equal(rutaPermitida("empleado", "/clientes/"), true);
  assert.equal(rutaPermitida("admin", "/admin/?seccion=caja"), true);
  assert.equal(rutaPermitida("empleado", "/clientes-truchos"), false);
  // Una ruta vacía se normaliza a la raíz.
  assert.equal(rutaPermitida("empleado", ""), true);
});

test("esRutaSuperadmin reconoce el panel y sus subrutas", () => {
  assert.equal(esRutaSuperadmin(RUTA_SUPERADMIN), true);
  assert.equal(esRutaSuperadmin("/superadmin/"), true);
  assert.equal(esRutaSuperadmin("/superadmin/usuarios/1"), true);
  assert.equal(esRutaSuperadmin("/superadmin-trucho"), false);
  assert.equal(esRutaSuperadmin("/"), false);
});

test("cada rol arranca en su inicio natural", () => {
  for (const rol of ["admin", "empleado", "revendedor"] as const) {
    assert.equal(rutaInicioPara(rol), "/", rol);
  }
  assert.equal(rutaInicioPara("superadmin"), RUTA_SUPERADMIN);
  // Sin rol no hay panel: el inicio seguro es la raíz.
  assert.equal(rutaInicioPara(null), "/");
});

test("/manual es una ruta universal pero no se agrega a los menús", () => {
  for (const rol of ["admin", "empleado", "revendedor", "superadmin"] as const) {
    assert.equal(rutaPermitida(rol, "/manual"), true, `ruta /manual para ${rol}`);
    assert.equal(
      navPermitida(rol).includes("/manual"),
      false,
      `/manual no debe estar en el menú de ${rol}`,
    );
  }
});
