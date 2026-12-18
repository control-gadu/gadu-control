import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

import {
  ACCIONES_AUDITORIA,
  etiquetaAccion,
  tonoAccion,
} from "../src/lib/auditoriaAcciones.ts";

/**
 * Catálogo de acciones de auditoría (Fase 88).
 *
 * La UI y los filtros dependen de que cada acción tenga etiqueta y tono.
 */

test("las acciones nuevas de la Fase 88 están en el catálogo", () => {
  const valores = new Set(ACCIONES_AUDITORIA.map((accion) => accion.value));

  for (const accion of [
    "usuario_alta",
    "negocio_alta",
    "negocio_moneda",
    "negocio_renombrado",
    "miembro_alta",
    "miembro_rol",
    "miembro_baja",
    "miembro_reactivado",
    "lead_alta",
    "lead_estado",
    "lead_convertido",
  ]) {
    assert.ok(valores.has(accion), `falta ${accion}`);
  }

  // "Todas" es la opción vacía y no se repite.
  assert.equal(ACCIONES_AUDITORIA[0]?.value, "");
  assert.equal(valores.size, ACCIONES_AUDITORIA.length);
});

test("cada acción tiene etiqueta legible y las desconocidas se muestran crudas", () => {
  for (const accion of ACCIONES_AUDITORIA) {
    if (!accion.value) continue;
    assert.ok(accion.label.trim().length > 0, `sin etiqueta: ${accion.value}`);
    assert.notEqual(etiquetaAccion(accion.value), accion.value);
  }

  assert.equal(etiquetaAccion("accion_inventada"), "accion_inventada");
});

test("los tonos distinguen bajas, roles, soporte y altas", () => {
  assert.equal(tonoAccion("miembro_baja"), "danger");
  assert.equal(tonoAccion("app_pausada"), "danger");
  assert.equal(tonoAccion("miembro_rol"), "amber");
  assert.equal(tonoAccion("negocio_moneda"), "amber");
  assert.equal(tonoAccion("soporte_ver_cuenta"), "accent");
  assert.equal(tonoAccion("lead_convertido"), "accent");
  assert.equal(tonoAccion("usuario_alta"), "neutral");
  assert.equal(tonoAccion("lead_alta"), "neutral");
});

/**
 * C - Test de fuente para mi_registro_accesos (Fase 23).
 * Verifica que el RPC filtre por entidad_email del usuario autenticado
 * y solo devuelva las 3 acciones de soporte/impersonación.
 */
test("mi_registro_accesos filtra por entidad_email y solo 3 acciones", () => {
  const leer = (ruta: string) =>
    readFileSync(new URL("../" + ruta, import.meta.url), "utf8");
  const privacidad = leer("src/lib/privacidadNube.ts");
  // El RPC se llama con p_limit
  assert.match(privacidad, /rpc\(["']mi_registro_accesos["']/);
  assert.match(privacidad, /p_limit/);

  // El SQL de la Fase 23 filtra por entidad_email del usuario logueado
  const sqlFase23 = leer("supabase/sql/fase23-registro-accesos.sql");
  assert.match(sqlFase23, /create or replace function public\.mi_registro_accesos/);
  assert.match(sqlFase23, /entidad_email is not null/);
  assert.match(sqlFase23, /lower\(btrim\(a\.entidad_email\)\) = v_email/);
  // Solo estas 3 acciones
  assert.match(sqlFase23, /impersonacion_inicio/);
  assert.match(sqlFase23, /impersonacion_fin/);
  assert.match(sqlFase23, /soporte_ver_cuenta/);
  // No expone otras acciones (no SELECT *)
  assert.doesNotMatch(sqlFase23, /select \*/);
});
