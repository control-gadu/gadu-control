import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo D — portal del negocio en /soporte.
 * Sin SQL: contrato de UI y permisos.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const page = leer("src/app/soporte/page.tsx");
const panel = leer("src/components/soporte/soporte-panel.tsx");
const cuenta = leer("src/app/cuenta/page.tsx");

test("existe /soporte y monta el panel", () => {
  assert.match(page, /SoportePanel/);
  assert.match(page, /Soporte y consultas/);
  assert.match(page, /robots/);
});

test("el portal cubre crear, listar, ver hilo, responder y cerrar", () => {
  assert.match(panel, /crearTicket/);
  assert.match(panel, /consultarMisTickets/);
  assert.match(panel, /consultarMiTicket/);
  assert.match(panel, /responderTicket/);
  assert.match(panel, /cerrarTicket/);
  assert.match(panel, /TIPOS_TICKET/);
  assert.match(panel, /TIPO_LABEL/);
  assert.match(panel, /ESTADO_LABEL/);
  assert.match(panel, /detalle\.mensajes/);
});

test("sólo dueña/admin abre el portal", () => {
  assert.match(panel, /useAcceso/);
  assert.match(panel, /esAdmin/);
  assert.match(panel, /SinPermiso/);
});

test("no muestra datos internos de SuperAdmin ni otros negocios", () => {
  assert.doesNotMatch(panel, /admin_tickets|admin_ticket|admin_responder/);
  assert.doesNotMatch(panel, /contacto_email|contacto_whatsapp|telefono_negocio/);
});

test("la cuenta tiene tarjeta de Soporte y consultas", () => {
  assert.match(cuenta, /Soporte y consultas/);
  assert.match(cuenta, /href="\/soporte"/);
  assert.match(cuenta, /LifeBuoy/);
});

test("no hay SQL nuevo en este tramo", () => {
  assert.doesNotMatch(page, /supabase|create table|migration/i);
  assert.doesNotMatch(panel, /supabase|create table|migration/i);
});
