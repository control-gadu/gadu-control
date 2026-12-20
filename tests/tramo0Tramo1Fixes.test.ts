import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

/**
 * F-01, F-02, F-03, F-11, F-13 y F-14 — fixes de los tramos 0 y 1.
 *
 * Lee la cadena completa de migraciones y verifica la ÚLTIMA definición de
 * cada función (no una versión vieja que después fue pisada).
 */

const carpeta = new URL("../supabase/migrations/", import.meta.url);
const archivos = readdirSync(carpeta)
  .filter((nombre) => nombre.endsWith(".sql"))
  .sort();

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

function ultimaDefinicion(nombre: string): { archivo: string; cuerpo: string } {
  let ultima: { archivo: string; desde: number; sql: string } | null = null;
  for (const archivo of archivos) {
    const sql = readFileSync(new URL(archivo, carpeta), "utf8");
    const re = new RegExp(
      `create\\s+or\\s+replace\\s+function\\s+public\\.${nombre}\\s*\\(`,
      "gi",
    );
    let match: RegExpExecArray | null;
    while ((match = re.exec(sql))) {
      ultima = { archivo, desde: match.index, sql };
    }
  }
  assert.ok(ultima, `no se encontró definición de ${nombre}`);
  const resto = ultima.sql.slice(ultima.desde);
  const siguiente = resto
    .toLowerCase()
    .indexOf("create or replace function public.", 10);
  return {
    archivo: ultima.archivo,
    cuerpo: siguiente < 0 ? resto : resto.slice(0, siguiente),
  };
}

test("F-01: las definiciones finales de planes/cobros exigen AAL2 antes de operar", () => {
  const guard =
    /begin\s+if not public\.es_superadmin_aal2\(\) then\s+return jsonb_build_object\('ok', false, 'motivo', 'no_superadmin'\);\s+end if;/i;
  const contrato = ultimaDefinicion("contratar_plan_pro");
  const marcar = ultimaDefinicion("admin_marcar_plan");
  const atajo = ultimaDefinicion("admin_marcar_plan_pro");

  for (const [nombre, definicion] of [
    ["contratar_plan_pro", contrato],
    ["admin_marcar_plan", marcar],
    ["admin_marcar_plan_pro", atajo],
  ] as const) {
    // A-4: admin_marcar_plan ahora viene de 20270142140000 (auditoría)
    const archivoEsperado =
      nombre === "admin_marcar_plan"
        ? "20270142140000_admin_marcar_plan_audit_log.sql"
        : "20270142060000_tramo0_aal2_planes.sql";
    assert.equal(
      definicion.archivo,
      archivoEsperado,
      `${nombre} debe venir de la migración adecuada`,
    );
    assert.match(definicion.cuerpo, guard, `${nombre} sin guard AAL2 al inicio`);
  }

  const iGuardContrato = contrato.cuerpo.indexOf("es_superadmin_aal2()");
  const iBaseContrato = contrato.cuerpo.indexOf("contratar_plan_pro_base(");
  assert.ok(iGuardContrato > 0 && iGuardContrato < iBaseContrato);

  const iGuardMarcar = marcar.cuerpo.indexOf("es_superadmin_aal2()");
  const iBaseMarcar = marcar.cuerpo.indexOf("admin_marcar_plan_base(");
  assert.ok(iGuardMarcar > 0 && iGuardMarcar < iBaseMarcar);

  const iGuardAtajo = atajo.cuerpo.indexOf("es_superadmin_aal2()");
  const iDelegacion = atajo.cuerpo.indexOf("return public.admin_marcar_plan(");
  assert.ok(iGuardAtajo > 0 && iGuardAtajo < iDelegacion);
});

test("F-02: f98 y F19 resuelven el negocio efectivo antes de validar", () => {
  // No se fija el archivo: `ultimaDefinicion` ya toma la última redefinición
  // (F-05 y la Fase 170 volvieron a definir f98). El fix debe sobrevivir a
  // cualquier migración posterior que redefina la función.
  for (const nombre of ["f98_limite_productos_plan", "f19_proteger_costo_producto"]) {
    const definicion = ultimaDefinicion(nombre);
    assert.ok(definicion.archivo.endsWith(".sql"));
    assert.match(
      definicion.cuerpo,
      /if new\.negocio_id is null then\s+new\.negocio_id := public\.negocio_actual\(\);\s+end if;/,
      `${nombre} no resuelve el tenant`,
    );
    const iResolucion = definicion.cuerpo.indexOf("public.negocio_actual()");
    const iPrimerReturn = definicion.cuerpo.indexOf("return new;");
    assert.ok(
      iResolucion > 0 && iResolucion < iPrimerReturn,
      `${nombre} debe resolverlo antes del return temprano`,
    );
  }
});

test("F-03: no-admin no puede cambiar activo ni pausado_por_plan", () => {
  const migracion = leer(
    "supabase/migrations/20270142070000_tramo1_productos_tenant_estado.sql",
  );
  assert.match(migracion, /new\.activo is distinct from old\.activo/);
  assert.match(migracion, /new\.pausado_por_plan is distinct from old\.pausado_por_plan/);
  assert.match(migracion, /solo_admin_puede_cambiar_estado_producto/);
  assert.match(migracion, /public\.es_admin_negocio\(v_negocio\) or public\.es_superadmin\(\)/);
  assert.match(migracion, /create trigger trg_f166_proteger_estado_producto/);
});

test("F-11: reactivar miembro valida cupo y excluye al target", () => {
  const definicion = ultimaDefinicion("cambiar_estado_miembro");
  assert.equal(definicion.archivo, "20270142080000_tramo1_equipo_credito_pausados.sql");
  assert.match(definicion.cuerpo, /if p_activo and v_rol_actual in \('empleado', 'revendedor'\) then/);
  assert.match(definicion.cuerpo, /and m\.usuario_id <> p_usuario_id/);
  assert.match(definicion.cuerpo, /if v_usados >= v_limite then/);
});

test("F-13: los tres caminos de pausados delegan en el resolvedor (crédito Pro incluido)", () => {
  const mis = ultimaDefinicion("mis_productos_pausados");
  const reactivar = ultimaDefinicion("reactivar_producto_pausado");
  const limpiar = ultimaDefinicion("limpiar_excedentes_productos");
  const helper = ultimaDefinicion("f4_limite_productos_negocio");
  // Fase 170: los tres caminos usan el resolvedor único; el crédito Pro 300
  // (fallback) y la prueba 100 viven en el helper.
  assert.match(mis.cuerpo, /f4_limite_productos_negocio\(v_negocio\)/);
  assert.match(reactivar.cuerpo, /f4_limite_productos_negocio\(v_negocio\)/);
  assert.match(limpiar.cuerpo, /f4_limite_productos_negocio\(p_negocio_id\)/);
  assert.match(helper.cuerpo, /f4_credito_pro_activo\(p_negocio_id\)/);
  assert.match(helper.cuerpo, /, 300\)/);
  assert.match(helper.cuerpo, /es_prueba_pro_activa\(p_negocio_id\) then 100/);
});

test("F-14: el switch global valida el motivo en servidor antes de cambiar", () => {
  const definicion = ultimaDefinicion("admin_guardar_prueba_pro_global");
  assert.equal(definicion.archivo, "20270142090000_prueba_pro_global_motivo.sql");
  assert.match(
    definicion.cuerpo,
    /if v_motivo is null or char_length\(v_motivo\) < 3 or char_length\(v_motivo\) > 200 then\s+return jsonb_build_object\('ok', false, 'motivo', 'motivo_invalido'\);\s+end if;/,
  );
  assert.ok(
    definicion.cuerpo.indexOf("motivo_invalido") <
      definicion.cuerpo.indexOf("prueba_pro_habilitada = excluded"),
  );
});

test("los cuatro espejos SQL nuevos son idénticos a su migración", () => {
  const pares: ReadonlyArray<[string, string]> = [
    [
      "supabase/migrations/20270142060000_tramo0_aal2_planes.sql",
      "supabase/sql/fase165-tramo0-aal2-planes.sql",
    ],
    [
      "supabase/migrations/20270142070000_tramo1_productos_tenant_estado.sql",
      "supabase/sql/fase166-productos-tenant-estado.sql",
    ],
    [
      "supabase/migrations/20270142080000_tramo1_equipo_credito_pausados.sql",
      "supabase/sql/fase167-equipo-credito-pausados.sql",
    ],
    [
      "supabase/migrations/20270142090000_prueba_pro_global_motivo.sql",
      "supabase/sql/fase168-prueba-pro-global-motivo.sql",
    ],
    [
      "supabase/migrations/20270142140000_admin_marcar_plan_audit_log.sql",
      "supabase/sql/fase166-admin-marcar-plan-audit-log.sql",
    ],
  ];
  for (const [migracion, espejo] of pares) {
    assert.equal(leer(migracion), leer(espejo), espejo);
  }
});
