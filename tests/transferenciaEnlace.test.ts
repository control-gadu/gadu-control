import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buscarOfertaPorId,
  idOfertaDesdeBusqueda,
  urlAceptacionTransferencia,
} from "../src/lib/transferenciaEnlace.ts";
import type { OfertaTransferencia } from "../src/lib/transferenciaOferta.ts";

const ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const OFERTA = {
  id: ID,
  negocioId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  compradorEmail: "buyer@test.local",
  estado: "pendiente",
  planCodigo: "pro",
  planNombre: "Pro",
  planVenceEn: null,
  opciones: {
    catalogo: true,
    clientes: true,
    landing: true,
    consentimientoClientes: true,
  },
  corteEn: null,
  expiraEn: null,
} as OfertaTransferencia;

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("construye y lee el enlace directo de aceptación", () => {
  assert.equal(
    urlAceptacionTransferencia(ID, "https://gaducontrol.vercel.app/"),
    `https://gaducontrol.vercel.app/perfil/transferencia/aceptar?oferta=${ID}`,
  );
  assert.equal(
    urlAceptacionTransferencia("no-es-uuid", "https://x.test"),
    "/perfil/transferencia/aceptar",
  );
  assert.equal(
    idOfertaDesdeBusqueda(`?oferta=${ID}`),
    ID,
  );
  assert.equal(idOfertaDesdeBusqueda("?oferta=no-es-uuid"), null);
  assert.equal(idOfertaDesdeBusqueda(""), null);
});

test("filtra la oferta directa y tolera mayúsculas", () => {
  assert.equal(buscarOfertaPorId([OFERTA], ID.toUpperCase())?.id, ID);
  assert.equal(buscarOfertaPorId([OFERTA], null), null);
  assert.equal(
    buscarOfertaPorId([OFERTA], "cccccccc-cccc-4ccc-8ccc-cccccccccccc"),
    null,
  );
});

test("vendedor copia el enlace y comprador lo consume", () => {
  const vendedor = leer("src/app/perfil/transferencia/page.tsx");
  const comprador = leer("src/app/perfil/transferencia/aceptar/page.tsx");

  assert.match(vendedor, /urlAceptacionTransferencia/);
  assert.match(vendedor, /Copiar enlace de aceptación/);
  assert.match(vendedor, /Actualizar estado/);
  assert.match(comprador, /idOfertaDesdeBusqueda/);
  assert.match(comprador, /buscarOfertaPorId/);
  assert.match(comprador, /no está disponible/);
  assert.match(comprador, /ofertaId/);
});

test("G7 conserva estados y no cambia reglas de seguridad", () => {
  const vendedor = leer("src/app/perfil/transferencia/page.tsx");
  const comprador = leer("src/app/perfil/transferencia/aceptar/page.tsx");

  for (const estado of ["Pendiente", "Aceptada", "Cancelada", "Expirada"]) {
    assert.match(vendedor, new RegExp(estado));
  }
  assert.match(comprador, /Aceptar y transferir/);
  assert.match(comprador, /no se borra la cuenta del\s+vendedor/i);
  assert.doesNotMatch(vendedor + comprador, /dueno_id\s*:/);
});
