import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo 3 sin syncEngine — F-04, F-09, F-10, F-12 y F-16.
 *
 * Contrato estático de las correcciones TS que no tocan zonas protegidas.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("F-04: al migrar el invitado también se reescribe creado_por del payload", () => {
  const migracion = leer("src/lib/migracionLocal.ts");
  assert.match(
    migracion,
    /if \(tabla === "sync_queue"[\s\S]*?if \("user_id" in payload\) payload\.user_id = userId;[\s\S]*?if \("creado_por" in payload && payload\.creado_por === GUEST_USER_ID\) \{\s*payload\.creado_por = userId;\s*\}/,
  );
});

test("F-09: el cambio de negocio exige red antes de guardar preferencia o purgar", () => {
  const cambio = leer("src/lib/cambioNegocio.ts");
  const iGuard = cambio.indexOf("if (!hayRed(deps.online))");
  const iGuardar = cambio.indexOf("deps.guardarPreferencia(destino.negocioId)");
  assert.ok(iGuard > 0 && iGuard < iGuardar);
  assert.match(cambio, /\| "sin-red"/);
  assert.match(cambio, /if \(!hayRed\(deps\.online\)\)[\s\S]{0,400}return \{[\s\S]*?motivo: "sin-red"/);
  assert.match(cambio, /return deps\.prepararPurga\(\)/);

  const ui = leer("src/components/auth/negocios-asociados.tsx");
  assert.match(ui, /import \{ ConfirmDialog \} from "@\/components\/ui\/confirm-dialog"/);
  assert.match(ui, /navigator\.onLine !== false/);
  assert.match(ui, /<ConfirmDialog/);
  assert.match(ui, /onConfirm=\{\(\) => void confirmarCambio\(\)\}/);
  assert.match(ui, /resultado\.motivo === "sin-red"/);
});

test("F-10: un ?ref= inválido no se copia automáticamente a atendio_id", () => {
  const page = leer("src/app/ventas/nueva/page.tsx");
  assert.doesNotMatch(page, /actual \?\? origenRef \?\? acceso\?\.userId/);
  assert.match(
    page,
    /equipo\.some\(\(miembro\) => miembro\.usuarioId === origenRef\)/,
  );
  assert.match(
    page,
    /equipo\.some\(\(miembro\) => miembro\.usuarioId === atendio\)/,
  );
  assert.match(page, /atendio === acceso\?\.userId/);
});

test("F-12: el fallback Pro sin suscripción resuelta no habilita el producto 101", () => {
  const planPro = leer("src/lib/planPro.ts");
  // F-05: la Prueba Pro sube a 100; el fallback conservador queda en 100
  // (Fase 170/171: constante compartida LIMITE_PRODUCTOS_PRUEBA_PRO).
  assert.match(planPro, /export const LIMITE_PRODUCTOS_PRUEBA_PRO = 100;/);
  assert.match(
    planPro,
    /if \(planPro \|\| planCodigo === "pro"\) return LIMITE_PRODUCTOS_PRUEBA_PRO;/,
  );
  assert.doesNotMatch(
    planPro,
    /if \(planPro \|\| planCodigo === "pro"\) return 300;/,
  );
  assert.match(
    planPro,
    /if \(esPruebaPro === true\) return LIMITE_PRODUCTOS_PRUEBA_PRO;/,
  );
});

test("F-16: la boleta inicial avisa cuántas cuotas quedaron fuera del recorte", () => {
  const receipt = leer("src/lib/receiptGenerator.ts");
  assert.match(receipt, /const cuotasVisibles = data\.cuotas\.slice\(0, 8\);/);
  assert.match(receipt, /const restantes = data\.cuotas\.length - cuotasVisibles\.length;/);
  assert.match(receipt, /if \(restantes > 0\)/);
  assert.match(receipt, /value: `\+ \$\{restantes\} cuota\$\{restantes === 1 \? "" : "s"\} más`/);
});
