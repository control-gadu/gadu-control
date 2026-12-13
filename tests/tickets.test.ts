import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CANTIDAD_LABEL,
  CANTIDADES_CARGA,
  ESTADO_LABEL,
  MODALIDAD_LABEL,
  TIPO_LABEL,
  cantidadParaRpc,
  mensajeErrorTicket,
  soloDigitos,
  validarSolicitudCatalogo,
  type SolicitudCatalogoForm,
} from "../src/lib/tickets.ts";

const base: SolicitudCatalogoForm = {
  nombre: "Ana",
  whatsapp: "11 5555 5555",
  email: "ana@negocio.com",
  modalidad: "material",
  cantidad: "1-50",
  comentario: "Tengo fotos y una planilla.",
  honeypot: "",
};

test("normaliza el formulario de catálogo", () => {
  const resultado = validarSolicitudCatalogo({
    ...base,
    nombre: "  Ana  ",
    email: "ANA@NEGOCIO.COM ",
    whatsapp: "+54 9 11 5555-5555",
  });
  assert.equal(resultado.ok, true);
  if (!resultado.ok) return;
  assert.equal(resultado.datos.nombre, "Ana");
  assert.equal(resultado.datos.email, "ana@negocio.com");
  assert.equal(resultado.datos.whatsapp, "5491155555555");
});

test("exige nombre y al menos un contacto", () => {
  const sinContacto = validarSolicitudCatalogo({
    ...base,
    email: "",
    whatsapp: "",
  });
  assert.equal(sinContacto.ok, false);
  if (sinContacto.ok) return;
  assert.ok(sinContacto.errores.email);
  assert.ok(sinContacto.errores.whatsapp);

  const sinNombre = validarSolicitudCatalogo({ ...base, nombre: "A" });
  assert.equal(sinNombre.ok, false);
});

test("valida email, WhatsApp, modalidad, cantidad y comentario", () => {
  const email = validarSolicitudCatalogo({ ...base, email: "no-es-email" });
  assert.equal(email.ok, false);

  const whatsapp = validarSolicitudCatalogo({ ...base, whatsapp: "123" });
  assert.equal(whatsapp.ok, false);

  const comentario = validarSolicitudCatalogo({
    ...base,
    comentario: "x".repeat(1001),
  });
  assert.equal(comentario.ok, false);

  const modalidad = validarSolicitudCatalogo({
    ...base,
    modalidad: "otra" as never,
  });
  assert.equal(modalidad.ok, false);

  const cantidad = validarSolicitudCatalogo({
    ...base,
    cantidad: "999" as never,
  });
  assert.equal(cantidad.ok, false);
});

test("el honeypot invalida la solicitud sin revelar el motivo", () => {
  const resultado = validarSolicitudCatalogo({ ...base, honeypot: "bot" });
  assert.equal(resultado.ok, false);
  if (resultado.ok) return;
  assert.ok(resultado.errores.honeypot);
});

test("mapea la cantidad de UI a la RPC y conserva etiquetas", () => {
  assert.equal(cantidadParaRpc("mas_500"), "500+");
  assert.equal(cantidadParaRpc("51-200"), "51-200");
  assert.equal(CANTIDADES_CARGA.length, 4);
  assert.match(CANTIDAD_LABEL.mas_500, /Más de 500/);
  assert.equal(MODALIDAD_LABEL.visita, "Solicito visita al local");
  assert.equal(TIPO_LABEL.carga_catalogo, "Carga de catálogo");
  assert.ok(ESTADO_LABEL.abierto);
  assert.equal(soloDigitos("+54 9 11-5555"), "549115555");
});

test("mensajes de error accionables", () => {
  assert.match(mensajeErrorTicket("rate_limited"), /24 horas/);
  assert.match(mensajeErrorTicket("contacto_requerido"), /email o un WhatsApp/);
  assert.match(mensajeErrorTicket("sin_sql"), /unos minutos/);
});
