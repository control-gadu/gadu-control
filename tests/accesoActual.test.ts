import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ACCESO_SETTINGS_KEY,
  ETIQUETA_ROL,
  deserializarAcceso,
  esAdmin,
  esEmpleado,
  esRevendedor,
  esSuperadmin,
  limpiarAccesoActual,
  normalizarRolEfectivo,
  normalizarRolNegocio,
  puedeCobrar,
  puedeCrearClientes,
  puedeEditarProductos,
  puedeGestionarCombos,
  puedeVerBalance,
  puedeVerContabilidad,
  serializarAcceso,
  setAccesoActual,
  soloClientesPropios,
  subscribeAcceso,
  tieneAcceso,
  type Acceso,
} from "../src/lib/accesoActual.ts";
import { getAccesoActual } from "../src/lib/accesoActual.ts";

/**
 * Tests de la base del multi-tenant: roles, permisos y cache del acceso.
 *
 * Son puros a propósito (no tocan Dexie ni Supabase): así corren en Node sin
 * navegador y bloquean una regresión de permisos antes de llegar a producción.
 */

function accesoDe(rol: Acceso["rol"], extras: Partial<Acceso> = {}): Acceso {
  return {
    userId: "11111111-1111-1111-1111-111111111111",
    email: "paula@test.local",
    nombre: "Paula",
    rol,
    negocioId: "99999999-9999-9999-9999-999999999999",
    nombreNegocio: "Paula M control",
    activo: true,
    fuente: "nube",
    consultadoEn: "2026-11-14T00:00:00.000Z",
    ...extras,
  };
}

test("normaliza roles de membresía: desconocido nunca es admin", () => {
  assert.equal(normalizarRolNegocio("admin"), "admin");
  assert.equal(normalizarRolNegocio("empleado"), "empleado");
  assert.equal(normalizarRolNegocio("revendedor"), "revendedor");
  assert.equal(normalizarRolNegocio("superadmin"), null);
  assert.equal(normalizarRolNegocio("owner"), null);
  assert.equal(normalizarRolNegocio(null), null);
  assert.equal(normalizarRolNegocio(42), null);
});

test("normaliza rol efectivo (incluye superadmin)", () => {
  assert.equal(normalizarRolEfectivo("superadmin"), "superadmin");
  assert.equal(normalizarRolEfectivo("empleado"), "empleado");
  assert.equal(normalizarRolEfectivo("otro"), null);
});

test("sólo la dueña ve el balance y la contabilidad", () => {
  assert.equal(puedeVerBalance("admin"), true);
  assert.equal(puedeVerContabilidad("admin"), true);

  for (const rol of ["empleado", "revendedor", "superadmin"] as const) {
    assert.equal(puedeVerBalance(rol), false, `balance para ${rol}`);
    assert.equal(puedeVerContabilidad(rol), false, `contabilidad para ${rol}`);
  }

  assert.equal(puedeVerBalance(null), false);
  assert.equal(puedeVerBalance(undefined), false);
});

test("catálogo: la revendedora sólo lee, la empleada edita", () => {
  assert.equal(puedeEditarProductos("admin"), true);
  assert.equal(puedeEditarProductos("empleado"), true);
  assert.equal(puedeEditarProductos("revendedor"), false);
  assert.equal(puedeEditarProductos("superadmin"), false);
});

test("clientes: todos cargan, pero la revendedora sólo ve los suyos", () => {
  assert.equal(puedeCrearClientes("admin"), true);
  assert.equal(puedeCrearClientes("empleado"), true);
  assert.equal(puedeCrearClientes("revendedor"), true);
  // El superadmin no administra clientes de ningún negocio.
  assert.equal(puedeCrearClientes("superadmin"), false);

  assert.equal(soloClientesPropios("revendedor"), true);
  assert.equal(soloClientesPropios("empleado"), false);
  assert.equal(soloClientesPropios("admin"), false);
  assert.equal(soloClientesPropios(null), false);
});

test("cobrar: los tres roles del negocio, nunca el superadmin", () => {
  assert.equal(puedeCobrar("admin"), true);
  assert.equal(puedeCobrar("empleado"), true);
  assert.equal(puedeCobrar("revendedor"), true);
  assert.equal(puedeCobrar("superadmin"), false);
  assert.equal(puedeCobrar(null), false);
});

test("los atajos de rol no se pisan entre sí", () => {
  assert.equal(esAdmin("admin"), true);
  assert.equal(esEmpleado("admin"), false);
  assert.equal(esRevendedor("revendedor"), true);
  assert.equal(esSuperadmin("superadmin"), true);
  assert.equal(esSuperadmin("admin"), false);
});

test("tieneAcceso exige rol válido y membresía activa", () => {
  assert.equal(tieneAcceso(accesoDe("admin")), true);
  assert.equal(tieneAcceso(null), false);
  assert.equal(tieneAcceso(accesoDe("empleado", { activo: false })), false);
});

test("serializa y reconstruye el acceso cacheado", () => {
  const original = accesoDe("revendedor", {
    nombre: "Ana",
    email: null,
    planPro: true,
    planCodigo: "premium",
  });
  const reconstruido = deserializarAcceso(serializarAcceso(original));

  assert.ok(reconstruido);
  assert.equal(reconstruido?.userId, original.userId);
  assert.equal(reconstruido?.rol, "revendedor");
  assert.equal(reconstruido?.negocioId, original.negocioId);
  assert.equal(reconstruido?.nombreNegocio, original.nombreNegocio);
  assert.equal(reconstruido?.activo, true);
  assert.equal(reconstruido?.planCodigo, "premium");
  // Lo cacheado siempre se marca como cache: sirve para el diagnóstico.
  assert.equal(reconstruido?.fuente, "cache");
});

test("la identidad del negocio viaja en el cache (nombre, teléfono y logo)", () => {
  const original = accesoDe("empleado", {
    nombreNegocio: "Paula M Control",
    telefono: "11 5555-9999",
    logoUrl: "data:image/png;base64,LOGO",
  });
  const reconstruido = deserializarAcceso(serializarAcceso(original));

  assert.ok(reconstruido);
  assert.equal(reconstruido?.nombreNegocio, "Paula M Control");
  assert.equal(reconstruido?.telefono, "11 5555-9999");
  assert.equal(reconstruido?.logoUrl, "data:image/png;base64,LOGO");

  // Un cache sin logo (Fase 3) sigue siendo válido: logoUrl queda null.
  const sinLogo = deserializarAcceso(serializarAcceso(accesoDe("admin")));
  assert.ok(sinLogo);
  assert.equal(sinLogo?.logoUrl, null);

  // Un logo que no es string no se inventa.
  const roto = deserializarAcceso(
    JSON.stringify({
      userId: "11111111-1111-1111-1111-111111111111",
      rol: "admin",
      negocioId: "99999999-9999-9999-9999-999999999999",
      logoUrl: 42,
    }),
  );
  assert.ok(roto);
  assert.equal(roto?.logoUrl, null);
});

test("un cache roto o con rol inválido no inventa permisos", () => {
  assert.equal(deserializarAcceso(null), null);
  assert.equal(deserializarAcceso(""), null);
  assert.equal(deserializarAcceso("{no-json"), null);
  assert.equal(deserializarAcceso(JSON.stringify({ rol: "admin" })), null);
  assert.equal(
    deserializarAcceso(
      JSON.stringify({ userId: "x", rol: "dueno-inventado" }),
    ),
    null,
  );
});

test("el acceso en memoria notifica a los suscriptores y se limpia", () => {
  limpiarAccesoActual();
  assert.equal(getAccesoActual(), null);

  let avisos = 0;
  const desuscribir = subscribeAcceso(() => {
    avisos += 1;
  });

  const acceso = accesoDe("empleado");
  setAccesoActual(acceso);
  assert.equal(getAccesoActual()?.rol, "empleado");
  assert.equal(avisos, 1);

  // El mismo acceso no vuelve a notificar (evita re-renders).
  setAccesoActual({ ...acceso });
  assert.equal(avisos, 1);

  setAccesoActual(accesoDe("admin"));
  assert.equal(avisos, 2);

  desuscribir();
  // Ya no escucha: limpiar no debe notificarle.
  limpiarAccesoActual();
  assert.equal(getAccesoActual(), null);
  assert.equal(avisos, 2);

  // Un suscriptor nuevo sí recibe los cambios.
  let avisosNuevos = 0;
  const desuscribirNuevo = subscribeAcceso(() => {
    avisosNuevos += 1;
  });
  setAccesoActual(accesoDe("admin"));
  assert.equal(avisosNuevos, 1);
  desuscribirNuevo();
  limpiarAccesoActual();
  assert.equal(avisosNuevos, 1);
  assert.equal(getAccesoActual(), null);
});

test("la clave de settings del acceso es estable", () => {
  // Si cambia, se pierde el acceso offline cacheado de todos los equipos.
  assert.equal(ACCESO_SETTINGS_KEY, "app.acceso.negocio");
});

test("hay etiqueta legible para cada rol efectivo", () => {
  for (const rol of ["admin", "empleado", "revendedor", "superadmin"] as const) {
    assert.ok(ETIQUETA_ROL[rol]?.length > 0, `falta etiqueta de ${rol}`);
  }
});

/* -------------------------------------------------------------------------- */
/* Tests para puedeGestionarCombos                                              */
/* -------------------------------------------------------------------------- */

test("dueña y empleada gestionan combos con plan Pro", () => {
  assert.equal(puedeGestionarCombos("admin", "pro", true), true);
  assert.equal(puedeGestionarCombos("empleado", "pro", true), true);
});

test("dueña y empleada gestionan combos con plan Premium", () => {
  assert.equal(puedeGestionarCombos("admin", "premium", false), true);
  assert.equal(puedeGestionarCombos("empleado", "premium", false), true);
});

test("dueña y empleada gestionan combos con plan Founder", () => {
  assert.equal(puedeGestionarCombos("admin", "founder", false), true);
  assert.equal(puedeGestionarCombos("empleado", "founder", false), true);
});

test("dueña y empleada gestionan combos con planPro=true (trial o Pro real)", () => {
  assert.equal(puedeGestionarCombos("admin", "freemium", true), true);
  assert.equal(puedeGestionarCombos("empleado", "freemium", true), true);
});

test("Freemium sin planPro bloquea a dueña y empleada", () => {
  assert.equal(puedeGestionarCombos("admin", "freemium", false), false);
  assert.equal(puedeGestionarCombos("empleado", "freemium", false), false);
});

test("Freemium con planCodigo null y planPro false bloquea", () => {
  assert.equal(puedeGestionarCombos("admin", null, false), false);
  assert.equal(puedeGestionarCombos("empleado", undefined, false), false);
});

test("Revendedora nunca gestiona combos (ni con Pro)", () => {
  assert.equal(puedeGestionarCombos("revendedor", "pro", true), false);
  assert.equal(puedeGestionarCombos("revendedor", "premium", false), false);
  assert.equal(puedeGestionarCombos("revendedor", "founder", false), false);
});

test("Superadmin nunca gestiona combos (no pertenece a negocio)", () => {
  assert.equal(puedeGestionarCombos("superadmin", "pro", true), false);
  assert.equal(puedeGestionarCombos("superadmin", "founder", false), false);
});

test("Rol null/undefined nunca gestiona combos", () => {
  assert.equal(puedeGestionarCombos(null, "pro", true), false);
  assert.equal(puedeGestionarCombos(undefined, "founder", false), false);
});

test("Case-insensitive en planCodigo", () => {
  assert.equal(puedeGestionarCombos("admin", "Pro", false), true);
  assert.equal(puedeGestionarCombos("empleado", "PREMIUM", false), true);
  assert.equal(puedeGestionarCombos("admin", "Founder", false), true);
  assert.equal(puedeGestionarCombos("empleado", "FOUNDER", false), true);
});
