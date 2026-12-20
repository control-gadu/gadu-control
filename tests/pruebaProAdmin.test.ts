import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const nube = leer("src/lib/pruebaProAdminNube.ts");
const tarjeta = leer(
  "src/components/superadmin/pro/prueba-pro-global-card.tsx",
);
const panel = leer("src/components/superadmin/pro/panel-pro.tsx");
const sql = leer(
  "supabase/migrations/20270142030000_prueba_pro_flag_global.sql",
);
const sql163 = leer(
  "supabase/migrations/20270142040000_prueba_pro_admin_founder.sql",
);
const espejo163 = leer("supabase/sql/fase163-prueba-pro-admin-founder.sql");
const sheet = leer("src/components/superadmin/pro/prueba-pro-sheet.tsx");
const negocios = leer("src/components/superadmin/pro/negocios-pro.tsx");
const resumen = leer("src/lib/resumenPro.ts");

/**
 * Fase 162, Tramo 3 — switch global de la prueba Pro en SuperAdmin.
 *
 * El wrapper lee flag + contador de cupos y escribe por la RPC que exige
 * SuperAdmin AAL2; la tarjeta pide motivo y aclara que las pruebas activas no
 * se cortan. El panel integra estado, carga y refresco posterior al guardado.
 */

test("el wrapper admin lee flag + contexto de cupos y guarda con motivo", () => {
  assert.match(nube, /normalizarContador/);
  assert.match(nube, /cliente\.rpc\("prueba_pro_global_estado"\)/);
  assert.match(nube, /cliente\.rpc\("contador_pro_publico"\)/);
  assert.match(
    nube,
    /cliente\.rpc\(\s*"admin_guardar_prueba_pro_global"/,
  );
  assert.match(nube, /p_habilitada:\s*input\.habilitada === true/);
  assert.match(nube, /p_motivo:\s*motivo/);
  assert.match(nube, /contextoCupos/);
  assert.match(nube, /contextoError/);
  assert.match(nube, /no_superadmin/);
});

test("la tarjeta tiene switch, estado actual, aviso de pruebas activas y contexto de cupos", () => {
  assert.match(tarjeta, /role="switch"/);
  assert.match(tarjeta, /aria-checked=\{deseada\}/);
  assert.match(tarjeta, /Estado actual/);
  assert.match(tarjeta, /no corta las pruebas ya activas/);
  assert.match(tarjeta, /CUPOS_DESCUENTO_LANZAMIENTO\s*=\s*60/);
  assert.match(tarjeta, /contextoCupos\.cuposAsignados/);
  assert.match(tarjeta, /contextoCupos\.siguienteCupo/);
  assert.match(tarjeta, /contextoCupos\.tramoEtiqueta/);
  assert.match(tarjeta, /contextoCupos\.precioArs/);
  assert.match(tarjeta, /60 cupos con descuento|Los \$\{CUPOS_DESCUENTO_LANZAMIENTO\} cupos con descuento/);
  assert.match(tarjeta, /prueba nunca se enciende sola/i);
});

test("la tarjeta exige motivo y llama al wrapper de escritura", () => {
  assert.match(tarjeta, /Motivo del cambio/);
  assert.match(tarjeta, /motivo\.trim\(\)\.length < 3/);
  assert.match(tarjeta, /guardarPruebaProGlobalAdmin/);
  assert.match(tarjeta, /habilitada:\s*deseada/);
  assert.match(tarjeta, /motivo:\s*motivo\.trim\(\)/);
  assert.match(tarjeta, /onSaved/);
});

test("el panel integra la tarjeta, la carga en el refresco y la refresca al guardar", () => {
  assert.match(panel, /PruebaProGlobalCard/);
  assert.match(panel, /consultarPruebaProGlobalAdmin/);
  assert.match(panel, /setPruebaProGlobal\(resultadoPrueba\)/);
  assert.match(panel, /onSaved=\{cargar\}/);
  assert.match(panel, /Promise\.all\(\[[\s\S]*consultarPruebaProGlobalAdmin\(\)/);
});

test("la RPC de escritura mantiene guard AAL2 y auditoría con antes/después/motivo", () => {
  assert.match(sql, /if not public\.es_superadmin_aal2\(\) then/i);
  assert.match(sql, /prueba_pro_global_cambiada/);
  assert.match(sql, /insert into public\.audit_log/i);
  const desde = sql.indexOf(
    "create or replace function public.admin_guardar_prueba_pro_global",
  );
  const hasta = sql.indexOf("-- 4. Init interno", desde);
  assert.ok(desde > 0 && hasta > desde);
  const cuerpo = sql.slice(desde, hasta);
  assert.match(cuerpo, /'antes',\s*v_antes/);
  assert.match(cuerpo, /'despues',\s*v_despues/);
  assert.match(cuerpo, /'motivo',\s*v_motivo/);
});

test("el helper valida MOTIVO_MAX=200 antes de llamar a la RPC", () => {
  assert.match(nube, /export const MOTIVO_MAX = 200;/);
  assert.match(nube, /const motivo = texto\(input\.motivo\);/);
  assert.match(
    nube,
    /if \(motivo !== null && motivo\.length > MOTIVO_MAX\) \{/,
  );
  assert.match(nube, /motivo: "motivo_muy_largo"/);
  assert.match(
    nube,
    /El motivo no puede superar los \$\{MOTIVO_MAX\} caracteres\./,
  );
  assert.match(nube, /ok: false,[\s\S]*?motivo_muy_largo/);

  // El rechazo por largo ocurre antes de crear el cliente / llamar a la RPC.
  const inicio = nube.indexOf(
    "export async function guardarPruebaProGlobalAdmin",
  );
  const iMax = nube.indexOf("motivo.length > MOTIVO_MAX", inicio);
  const iCliente = nube.indexOf("const cliente = getSupabaseClient();", inicio);
  assert.ok(inicio >= 0, "no encontré el wrapper de escritura");
  assert.ok(iMax > inicio && iCliente > iMax);
});

test("la tarjeta confirma con ConfirmDialog antes de guardar y exige motivo <= 200", () => {
  assert.match(
    tarjeta,
    /import \{ ConfirmDialog \} from "@\/components\/ui\/confirm-dialog";/,
  );
  assert.match(tarjeta, /MOTIVO_MAX/);
  assert.match(tarjeta, /motivo\.trim\(\)\.length < 3/);
  assert.match(tarjeta, /motivo\.trim\(\)\.length > MOTIVO_MAX/);
  assert.match(tarjeta, /setConfirmarAbierto\(true\)/);
  assert.match(tarjeta, /<ConfirmDialog\b/);
  assert.match(tarjeta, /open=\{confirmarAbierto\}/);
  assert.match(
    tarjeta,
    /onConfirm=\{\(\) => void confirmarGuardado\(\)\}/,
  );

  // El click en Guardar sólo valida y abre la confirmación; la RPC se llama
  // desde confirmarGuardado, no desde guardar.
  const posGuardar = tarjeta.indexOf("const guardar = () =>");
  const posConfirmar = tarjeta.indexOf("const confirmarGuardado = async () =>");
  assert.ok(posGuardar >= 0 && posConfirmar > posGuardar);
  const cuerpoGuardar = tarjeta.slice(posGuardar, posConfirmar);
  assert.doesNotMatch(cuerpoGuardar, /guardarPruebaProGlobalAdmin\(/);
  assert.match(cuerpoGuardar, /setConfirmarAbierto\(true\)/);

  const cuerpoConfirmar = tarjeta.slice(
    posConfirmar,
    tarjeta.indexOf("return (", posConfirmar),
  );
  assert.match(cuerpoConfirmar, /guardarPruebaProGlobalAdmin\(/);
  assert.equal(
    (tarjeta.match(/guardarPruebaProGlobalAdmin\(/g) ?? []).length,
    1,
  );
});

test("cancelar la confirmación no llama a la RPC", () => {
  const inicio = tarjeta.indexOf("<ConfirmDialog");
  const fin = tarjeta.indexOf("</ConfirmDialog>", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no encontré el ConfirmDialog");
  const dialogo = tarjeta.slice(inicio, fin);
  assert.match(dialogo, /setConfirmarAbierto\(false\)/);
  assert.doesNotMatch(dialogo, /guardarPruebaProGlobalAdmin\(/);

  // El handler de cierre sólo apaga el diálogo; no confirma ni guarda.
  const cierre = dialogo.slice(dialogo.indexOf("onClose={"));
  assert.doesNotMatch(cierre, /confirmarGuardado|guardarPruebaProGlobalAdmin/);
  assert.match(cierre, /setConfirmarAbierto\(false\)/);
});

test("los helpers por negocio validan MOTIVO_MAX y llaman a las RPC admin", () => {
  assert.match(nube, /export function iniciarPruebaProAdmin\(/);
  assert.match(nube, /export function terminarPruebaProAdmin\(/);
  assert.match(nube, /"admin_iniciar_prueba_pro"/);
  assert.match(nube, /"admin_terminar_prueba_pro"/);
  assert.match(nube, /p_negocio_id: negocioId/);
  assert.match(nube, /p_motivo: motivo/);
  assert.match(nube, /motivo_muy_largo/);
  assert.match(nube, /mensajeErrorAccionPruebaPro/);

  const inicio = nube.indexOf("async function llamarAccionPruebaProAdmin");
  const iMax = nube.indexOf("motivo.length > MOTIVO_MAX", inicio);
  const iCliente = nube.indexOf("const cliente = getSupabaseClient();", inicio);
  assert.ok(inicio >= 0, "no encontré el helper de acciones por negocio");
  assert.ok(iMax > inicio && iCliente > iMax, "la validación de motivo debe ir antes del cliente");
});

test("PruebaProSheet pide confirmación explícita con motivo y usa los helpers", () => {
  assert.match(sheet, /export function PruebaProSheet/);
  assert.match(sheet, /iniciarPruebaProAdmin\(/);
  assert.match(sheet, /terminarPruebaProAdmin\(/);
  assert.match(sheet, /<Sheet/);
  assert.match(sheet, /<Textarea/);
  assert.match(sheet, /const limpio = motivo\.trim\(\);/);
  assert.match(sheet, /limpio\.length < 3/);
  assert.match(sheet, /limpio\.length > MOTIVO_MAX/);
  assert.match(sheet, /maxLength=\{MOTIVO_MAX\}/);
  assert.match(sheet, /Confirmar prueba Pro/);
  assert.match(sheet, /Confirmar terminación/);
  assert.match(sheet, /onSuccess\(\)/);
});

test("NegociosPro muestra la acción sólo cuando corresponde y nunca para Founder/ya usada", () => {
  assert.match(negocios, /onPrueba:/);
  assert.match(negocios, /const pruebaIniciable =/);
  assert.match(negocios, /!negocio\.esLifetime/);
  assert.match(negocios, /!negocio\.esPruebaPro/);
  assert.match(negocios, /!negocio\.proTrialUsado/);
  assert.match(negocios, /negocio\.planCodigo === "freemium"/);
  assert.match(negocios, /negocio\.cupoNumero === null/);
  assert.match(negocios, /!negocio\.ultimoPago/);
  assert.match(
    negocios,
    /pruebaTerminable =\s*!negocio\.esLifetime && negocio\.esPruebaPro/,
  );
  assert.match(negocios, /onPrueba\(negocio, "iniciar"\)/);
  assert.match(negocios, /onPrueba\(negocio, "terminar"\)/);
});

test("el panel integra PruebaProSheet y refresca al terminar", () => {
  assert.match(panel, /PruebaProSheet/);
  assert.match(panel, /setPruebaAccion/);
  assert.match(panel, /onPrueba=\{\(negocio, modo\) =>/);
  assert.match(panel, /setPruebaAccion\(null\)/);
});

test("NegocioPro parsea proTrialUsado desde admin_suscripciones_resumen", () => {
  assert.match(resumen, /proTrialUsado: boolean;/);
  assert.match(
    resumen,
    /proTrialUsado: booleano\(fila\.pro_trial_usado \?\? fila\.proTrialUsado\)/,
  );
});

test("la migración 163 agrega las RPC admin con guard AAL2, motivo y auditoría", () => {
  assert.match(
    sql163,
    /create or replace function public\.admin_iniciar_prueba_pro\(\s*p_negocio_id uuid,\s*p_motivo text\s*\)/i,
  );
  assert.match(
    sql163,
    /create or replace function public\.admin_terminar_prueba_pro\(\s*p_negocio_id uuid,\s*p_motivo text\s*\)/i,
  );
  assert.match(sql163, /if not public\.es_superadmin_aal2\(\) then/i);
  assert.match(
    sql163,
    /iniciar_prueba_pro_interno\(p_negocio_id, 'superadmin'\)/,
  );
  assert.match(sql163, /'pro_trial_iniciado_admin'/);
  assert.match(sql163, /'pro_trial_terminado_admin'/);
  assert.match(sql163, /'es_founder'/);
  assert.doesNotMatch(sql163, /admin_resetear_prueba_pro/);
  assert.equal(sql163, espejo163);
});

test("otorgar Founder (manual o invitación) consume y limpia la prueba Pro", () => {
  assert.match(sql163, /pro_trial_hasta = null/);
  assert.match(sql163, /pro_trial_usado = true/);
  assert.match(sql163, /where coalesce\(s\.es_lifetime, false\)/);

  const inicioAdmin = sql163.indexOf(
    "create or replace function public.admin_marcar_lifetime",
  );
  const finAdmin = sql163.indexOf(
    "grant execute on function public.admin_marcar_lifetime",
    inicioAdmin,
  );
  assert.ok(inicioAdmin >= 0 && finAdmin > inicioAdmin);
  const admin = sql163.slice(inicioAdmin, finAdmin);
  assert.match(admin, /pro_trial_hasta = null/);
  assert.match(admin, /pro_trial_usado = true/);

  const inicioInv = sql163.indexOf(
    "create or replace function public.f4_aplicar_founder_invitacion",
  );
  const finInv = sql163.indexOf(
    "revoke all on function public.f4_aplicar_founder_invitacion",
    inicioInv,
  );
  assert.ok(inicioInv >= 0 && finInv > inicioInv);
  const inv = sql163.slice(inicioInv, finInv);
  assert.match(inv, /pro_trial_hasta = null/);
  assert.match(inv, /pro_trial_usado = true/);
  assert.match(inv, /founder_tipo = v_tipo/);
});
