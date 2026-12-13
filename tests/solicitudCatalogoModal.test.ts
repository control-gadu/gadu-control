import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tramo C — modal de carga de catálogo.
 * Sin SQL: contrato de UI + llamada RPC.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const modal = leer("src/components/landing/solicitud-catalogo-modal.tsx");
const nube = leer("src/lib/ticketsNube.ts");

test("/inicio integra el modal y su CTA", () => {
  assert.match(inicio, /SolicitudCatalogoModal/);
  assert.match(inicio, /id="carga-catalogo"/);
  assert.match(inicio, /¿Preferís que lo carguemos nosotros\?/);
});

test("el modal pide todos los campos y usa la RPC pública", () => {
  assert.match(modal, /MODALIDADES_CARGA/);
  assert.match(modal, /CANTIDADES_CARGA/);
  assert.match(modal, /catalogo-nombre/);
  assert.match(modal, /catalogo-whatsapp/);
  assert.match(modal, /catalogo-email/);
  assert.match(modal, /catalogo-comentario/);
  assert.match(modal, /honeypot/);
  assert.match(modal, /empresa_web/);
  assert.match(modal, /crearSolicitudCatalogo/);
  assert.match(nube, /crear_ticket_publico_catalogo/);
  assert.match(nube, /p_cantidad/);
  assert.match(nube, /p_honeypot/);
});

test("aclarar cotización manual sin precio fijo", () => {
  assert.match(modal, /No fijamos un precio en la app/);
  assert.match(modal, /cotización manual/);
  assert.doesNotMatch(modal, /\$\s?\d/);
});

test("no hay SQL nuevo en este tramo", () => {
  assert.doesNotMatch(inicio, /supabase|create table|migration/i);
  assert.doesNotMatch(modal, /supabase|create table|migration/i);
});
