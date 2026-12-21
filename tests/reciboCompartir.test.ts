import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const modal = leer("src/components/receipt/ReciboPreviewModal.tsx");
const generador = leer("src/lib/receiptGenerator.ts");

/**
 * Comprobante por WhatsApp: antes de abrir el chat se confirma el destinatario
 * (nombre/teléfono del cliente si existe; sin forzar un chat ajeno), el botón
 * muestra estado de carga y ante error/cancelación se ofrece reintentar.
 */

test("el comprobante pide confirmar el destinatario antes de disparar el envío", () => {
  assert.match(modal, /Confirmá el destinatario/);
  assert.match(modal, /nombreDestinatario/);
  assert.match(modal, /telefonoDestinatario/);
  assert.match(modal, /formatPhone\(telefonoDestinatario\)/);
  assert.match(modal, /sin teléfono registrado/);
  assert.match(modal, /Sin teléfono: WhatsApp se abrirá sin un chat elegido/);

  // El botón principal abre la confirmación; recién "Confirmar y enviar" comparte.
  assert.match(modal, /onClick=\{pedirConfirmacionCompartir\}/);
  assert.match(modal, /Confirmar y enviar/);

  const inicio = modal.indexOf("const confirmarCompartir = async () => {");
  const fin = modal.indexOf("const descargar = async () => {", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const cuerpo = modal.slice(inicio, fin);
  assert.match(cuerpo, /await compartirReciboWhatsApp\(datos, blob\)/);
  assert.match(cuerpo, /setConfirmandoCompartir\(false\)/);
  assert.match(cuerpo, /setCompartiendo\(true\)/);
  assert.match(cuerpo, /setCompartiendo\(false\)/);
});

test("el envío tiene estado de carga visible y bloquea doble disparo", () => {
  assert.match(modal, /const \[compartiendo, setCompartiendo\] = useState\(false\)/);
  assert.match(modal, /Compartiendo comprobante…/);
  assert.match(modal, /role="status"/);
  assert.match(modal, /aria-live="polite"/);
  assert.match(modal, /loading=\{compartiendo\}/);
  assert.match(
    modal,
    /disabled=\{\s*!blob \|\|\s*generando \|\|\s*esperandoDatos \|\|\s*compartiendo \|\|\s*confirmandoCompartir\s*\}/,
  );
  assert.match(modal, /if \(!blob \|\| generando \|\| esperandoDatos \|\| compartiendo\) return;/);
});

test("si se cancela o falla, muestra el aviso y ofrece reintentar", () => {
  assert.match(modal, /else if \(resultado === "cancelado"\)/);
  assert.match(modal, /Se canceló el envío\. Revisá el destinatario y reintentá/);
  assert.match(modal, /No pudimos compartir el comprobante\. Reintentá o descargalo\./);
  assert.match(modal, /Reintentar envío/);
  assert.match(modal, /role="alert"/);
  assert.match(modal, /onClick=\{pedirConfirmacionCompartir\}/);
});

test("sin teléfono no se fuerza un chat ajeno: wa.me abre sin destinatario", () => {
  // El fallback del generador ya evitaba fijar un número; la UI lo confirma.
  assert.ok(
    generador.includes(
      'const url = telefono ? `https://wa.me/${telefono}` : "https://wa.me/";',
    ),
  );
  assert.match(modal, /Sin teléfono: WhatsApp se abrirá sin un chat elegido/);
});
