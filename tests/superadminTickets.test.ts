import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo E — bandeja de tickets en SuperAdmin.
 * Sin SQL: contrato de UI, filtros y WhatsApp manual.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const page = leer("src/app/superadmin/tickets/page.tsx");
const panel = leer("src/components/superadmin/tickets-panel.tsx");
const layout = leer("src/app/superadmin/layout.tsx");
const nube = leer("src/lib/ticketsNube.ts");
const tickets = leer("src/lib/tickets.ts");

test("existe /superadmin/tickets y el ítem de menú", () => {
  assert.match(page, /TicketsPanel/);
  assert.match(page, /Tickets y consultas/);
  assert.match(layout, /\/superadmin\/tickets/);
  assert.match(layout, /label: "Tickets"/);
});

test("la bandeja usa las RPCs admin y muestra el hilo", () => {
  assert.match(nube, /admin_tickets/);
  assert.match(nube, /admin_ticket/);
  assert.match(nube, /admin_responder_ticket/);
  assert.match(panel, /consultarTicketsAdmin/);
  assert.match(panel, /consultarTicketAdmin/);
  assert.match(panel, /responderTicketAdmin/);
  assert.match(panel, /detalle\.mensajes/);
});

test("filtra por estado y tipo", () => {
  assert.match(panel, /estadoFiltro/);
  assert.match(panel, /tipoFiltro/);
  assert.match(panel, /ESTADOS_TICKET/);
  assert.match(panel, /TIPOS_TICKET/);
  assert.match(panel, /Todos los estados/);
  assert.match(panel, /Todos los tipos/);
});

test("muestra metadata de catálogo y cotización manual", () => {
  assert.match(panel, /metadata\.modalidad/);
  assert.match(panel, /metadata\.cantidad_estimada/);
  assert.match(panel, /Cotización manual/);
  assert.match(panel, /No hay precio fijo/);
  assert.doesNotMatch(tickets, /precio_ars|precio_fijo/);
});

test("WhatsApp usa wa.me y no envía automáticamente", () => {
  assert.match(panel, /https:\/\/wa\.me\//);
  assert.match(panel, /whatsappPhone/);
  assert.match(panel, /Abrir WhatsApp/);
  assert.match(panel, /target="_blank"/);
  assert.match(panel, /rel="noopener noreferrer"/);
  assert.doesNotMatch(panel, /[?&]text=/);
});

test("no toca la pantalla de cuentas ni agrega SQL", () => {
  assert.doesNotMatch(page, /supabase|create table|migration/i);
  assert.doesNotMatch(panel, /supabase|create table|migration/i);
  assert.doesNotMatch(layout, /cuentas\/page/);
});
