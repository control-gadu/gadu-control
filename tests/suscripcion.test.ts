import { test } from "node:test";
import assert from "node:assert/strict";

import {
  evaluarSuscripcion,
  estaVencida,
  etiquetaEstadoSuscripcion,
  formatearArs,
  mensajeBloqueo,
  mensajeLimitePlan,
  puedeInvitarRol,
  textoDiasRestantes,
  textoVigenciaSuscripcion,
  diasRestantesHasta,
  type PlanSuscripcion,
  type Suscripcion,
} from "../src/lib/suscripcion.ts";
import {
  deserializarSuscripcion,
  serializarSuscripcion,
} from "../src/lib/suscripcionActual.ts";
import {
  datosDeCobro,
  linkComprobante,
  mensajeComprobante,
  textoDatosCobro,
} from "../src/lib/pagosInfo.ts";

/**
 * Tests puros de la Fase 4: estado de la suscripción, límites de plan,
 * cache offline y datos de cobro.
 */

const AHORA = new Date("2026-11-14T12:00:00.000Z");

const PLAN: PlanSuscripcion = {
  id: "55555555-5555-4555-8555-555555555555",
  nombre: "Emprendedor",
  precioUsd: 7,
  limiteEmpleados: 1,
  limiteRevendedores: 2,
  diasDuracion: 30,
};

function suscripcion(extra: Partial<Suscripcion> = {}): Suscripcion {
  return {
    negocioId: "99999999-9999-4999-8999-999999999999",
    nombreNegocio: "Couture Boutique",
    plan: PLAN,
    estado: "trial",
    estadoEfectivo: "trial",
    fechaInicio: "2026-10-01T12:00:00.000Z",
    fechaVencimiento: "2026-11-29T12:00:00.000Z",
    saldoDisponible: 0,
    diasRestantes: 15,
    vencida: false,
    bloqueada: false,
    motivo: "ok",
    uso: { administradores: 1, empleados: 0, revendedores: 0 },
    limites: { empleados: 1, revendedores: 2 },
    consultadoEn: "2026-11-14T12:00:00.000Z",
    ...extra,
  };
}

test("calcula días restantes por fecha", () => {
  assert.equal(diasRestantesHasta("2026-11-20T12:00:00.000Z", AHORA), 6);
  assert.equal(diasRestantesHasta("2026-11-14T23:00:00.000Z", AHORA), 0);
  assert.equal(diasRestantesHasta("2026-11-01T12:00:00.000Z", AHORA), 0);
  assert.equal(diasRestantesHasta(null, AHORA), 0);
});

test("vence cuando la fecha ya pasó", () => {
  assert.equal(estaVencida("2026-11-20T12:00:00.000Z", AHORA), false);
  assert.equal(estaVencida("2026-11-01T12:00:00.000Z", AHORA), true);
  assert.equal(estaVencida(null, AHORA), true);
});

test("el trial no se bloquea aunque el saldo sea 0", () => {
  const evaluado = evaluarSuscripcion(
    { estado: "trial", fechaVencimiento: "2026-11-29T12:00:00.000Z", saldoDisponible: 0 },
    AHORA,
  );
  assert.equal(evaluado.bloqueada, false);
  assert.equal(evaluado.motivo, "ok");
  assert.equal(evaluado.estadoEfectivo, "trial");
  assert.equal(evaluado.diasRestantes, 15);
});

test("el Plan Freemium no se bloquea por fecha ni por saldo", () => {
  const evaluado = evaluarSuscripcion(
    {
      estado: "activo",
      fechaVencimiento: "2020-01-01T12:00:00.000Z",
      saldoDisponible: 0,
      esGratis: true,
    },
    AHORA,
  );
  assert.equal(evaluado.bloqueada, false);
  assert.equal(evaluado.motivo, "ok");
  assert.equal(evaluado.estadoEfectivo, "activo");
  assert.equal(evaluado.diasRestantes, 0);
});

test("una suscripción activa sin saldo se bloquea para cargar", () => {
  const evaluado = evaluarSuscripcion(
    { estado: "activo", fechaVencimiento: "2026-11-29T12:00:00.000Z", saldoDisponible: 0 },
    AHORA,
  );
  assert.equal(evaluado.bloqueada, true);
  assert.equal(evaluado.motivo, "sin_saldo");
  assert.equal(evaluado.estadoEfectivo, "activo");

  const conSaldo = evaluarSuscripcion(
    { estado: "activo", fechaVencimiento: "2026-11-29T12:00:00.000Z", saldoDisponible: 20 },
    AHORA,
  );
  assert.equal(conSaldo.bloqueada, false);
  assert.equal(conSaldo.motivo, "ok");
});

test("Pro y Premium activos no se bloquean por saldo prepago 0", () => {
  for (const planCodigo of ["pro", "premium"]) {
    const evaluado = evaluarSuscripcion(
      {
        estado: "activo",
        fechaVencimiento: "2026-11-29T12:00:00.000Z",
        saldoDisponible: 0,
        planCodigo,
      },
      AHORA,
    );
    assert.equal(evaluado.bloqueada, false, planCodigo);
    assert.equal(evaluado.motivo, "ok", planCodigo);
  }

  // Un plan legacy/prepago sigue bloqueado por saldo.
  const legacy = evaluarSuscripcion(
    {
      estado: "activo",
      fechaVencimiento: "2026-11-29T12:00:00.000Z",
      saldoDisponible: 0,
      planCodigo: "basico",
    },
    AHORA,
  );
  assert.equal(legacy.bloqueada, true);
  assert.equal(legacy.motivo, "sin_saldo");
});

test("vencida siempre bloquea, aunque tenga saldo", () => {
  const evaluado = evaluarSuscripcion(
    { estado: "activo", fechaVencimiento: "2026-11-01T12:00:00.000Z", saldoDisponible: 100 },
    AHORA,
  );
  assert.equal(evaluado.vencida, true);
  assert.equal(evaluado.bloqueada, true);
  assert.equal(evaluado.motivo, "vencida");
  assert.equal(evaluado.estadoEfectivo, "vencido");
  assert.equal(evaluado.diasRestantes, 0);
});

test("los límites del plan deciden si se puede invitar", () => {
  const base = suscripcion({
    uso: { administradores: 1, empleados: 1, revendedores: 2 },
  });

  assert.equal(puedeInvitarRol(base, "empleado").permitido, false);
  assert.equal(puedeInvitarRol(base, "revendedor").permitido, false);
  assert.deepEqual(puedeInvitarRol(base, "empleado"), {
    permitido: false,
    limite: 1,
    usados: 1,
    restantes: 0,
  });

  const libre = suscripcion({ uso: { administradores: 1, empleados: 0, revendedores: 1 } });
  assert.equal(puedeInvitarRol(libre, "empleado").permitido, true);
  assert.equal(puedeInvitarRol(libre, "revendedor").permitido, true);
  assert.equal(puedeInvitarRol(libre, "revendedor").restantes, 1);

  // Sin datos no se bloquea la UI.
  assert.equal(puedeInvitarRol(null, "empleado").permitido, true);
});

test("textos de bloqueo, límites y estado", () => {
  assert.equal(
    mensajeBloqueo("vencida"),
    "Tu suscripción venció. Cargá saldo para seguir.",
  );
  assert.ok(mensajeBloqueo("sin_saldo").includes("saldo"));
  assert.ok(mensajeBloqueo("ok").includes("al día"));

  assert.ok(mensajeLimitePlan("empleado", 1).includes("1"));
  assert.ok(mensajeLimitePlan("revendedor", 5).includes("revendedoras"));
  assert.ok(mensajeLimitePlan("empleado", 0).includes("no incluye"));

  assert.equal(etiquetaEstadoSuscripcion("trial"), "Prueba gratis");
  assert.equal(etiquetaEstadoSuscripcion("activo"), "Activa");
  assert.equal(etiquetaEstadoSuscripcion("vencido"), "Vencida");

  assert.equal(textoDiasRestantes(1), "1 día restante");
  assert.equal(textoDiasRestantes(12), "12 días restantes");
  assert.equal(textoDiasRestantes(0), "Vence hoy");
  assert.equal(textoDiasRestantes(0, true), "Vencida");
});

test("la vigencia no miente para Freemium ni Founder", () => {
  assert.equal(
    textoVigenciaSuscripcion({ esGratis: true, diasRestantes: 36_500 }),
    "Plan gratis · sin vencimiento",
  );
  assert.equal(
    textoVigenciaSuscripcion({
      esLifetime: true,
      esGratis: false,
      diasRestantes: 0,
    }),
    "Licencia de por vida · sin vencimiento",
  );
  assert.equal(
    textoVigenciaSuscripcion({ diasRestantes: 7, vencida: false }),
    "7 días restantes",
  );
});

test("formatea precios en pesos argentinos", () => {
  const siete = formatearArs(7);
  assert.ok(siete.includes("7"), siete);
  assert.ok(siete.includes("$"), siete);
  assert.ok(!siete.includes("US$"), siete);
  assert.ok(!siete.includes("USD"), siete);
  assert.ok(formatearArs(12.5).includes("12,5"));
  // Planes en ARS: 7.000 / 15.000.
  assert.ok(formatearArs(7000).includes("7.000"));
  assert.ok(formatearArs(15000).includes("15.000"));
});

test("el cache offline se reconstruye y recalcula el vencimiento", () => {
  const original = suscripcion({
    estado: "activo",
    saldoDisponible: 30,
    // Fecha futura relativa a hoy: el test no depende del calendario real.
    fechaVencimiento: new Date(Date.now() + 10 * 86_400_000).toISOString(),
  });
  const reconstruido = deserializarSuscripcion(serializarSuscripcion(original));
  assert.ok(reconstruido);
  assert.equal(reconstruido?.negocioId, original.negocioId);
  assert.equal(reconstruido?.plan.nombre, "Emprendedor");
  assert.equal(reconstruido?.saldoDisponible, 30);
  assert.equal(reconstruido?.bloqueada, false);

  // Cache viejo, ya vencido: al reconstruir NO puede decir "al día".
  const vencido = suscripcion({
    estado: "trial",
    fechaVencimiento: "2020-01-01T00:00:00.000Z",
  });
  const rehidratado = deserializarSuscripcion(serializarSuscripcion(vencido));
  assert.equal(rehidratado?.bloqueada, true);
  assert.equal(rehidratado?.motivo, "vencida");

  assert.equal(deserializarSuscripcion(null), null);
  assert.equal(deserializarSuscripcion("{roto"), null);
  assert.equal(deserializarSuscripcion(JSON.stringify({ negocioId: "x" })), null);
});

test("datos de cobro desde variables de entorno", () => {
  const vacio = datosDeCobro({});
  assert.equal(vacio.configurado, false);
  assert.equal(vacio.alias, null);

  const cobro = datosDeCobro({
    NEXT_PUBLIC_ALIAS_COBRO: "  paula.boutique  ",
    NEXT_PUBLIC_CBU_COBRO: "0000003100010000000001",
    NEXT_PUBLIC_WHATSAPP_COBRO: "11 5555-0101",
  });
  assert.equal(cobro.configurado, true);
  assert.equal(cobro.alias, "paula.boutique");
  assert.equal(cobro.cbu, "0000003100010000000001");
  assert.ok(textoDatosCobro(cobro).includes("Alias: paula.boutique"));
  assert.ok(textoDatosCobro(cobro).includes("CBU/CVU"));

  const link = linkComprobante(cobro, "Couture Boutique", "Emprendedor");
  assert.ok(link);
  assert.match(link, /^https:\/\/wa\.me\/5491155550101\?text=/);
  assert.ok(decodeURIComponent(link.split("?text=")[1]).includes("comprobante"));
  assert.ok(
    mensajeComprobante("Couture Boutique", "Emprendedor").includes("Emprendedor"),
  );
});
