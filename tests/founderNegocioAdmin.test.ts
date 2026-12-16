import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { parseNegocioAdmin } from "../src/lib/negocioAdmin.ts";
import { crearControlSecuenciaCarga } from "../src/lib/controlSecuenciaCarga.ts";
import { filtrarPorEstado } from "../src/components/superadmin/suscripciones/panelHelpers.ts";

/**
 * Founder en el listado de Superadmin.
 *
 * La tarjeta debe confiar en el flag Founder aunque el payload arrastre
 * `bloqueada: true`, un vencimiento viejo o un plan incompleto.
 */

const base = {
  id: "neg-1",
  nombre_negocio: "Couture boutique",
  slug: "couture-boutique",
  creado_en: "2026-01-01T00:00:00.000Z",
  dueno: {
    user_id: "user-1",
    email: "duena@example.com",
    nombre: "Dueña",
    telefono: null,
  },
  plan: {
    id: "plan-freemium",
    codigo: "freemium",
    nombre: "Freemium",
    precio_usd: 0,
    limite_empleados: 1,
    limite_revendedores: 1,
    limite_productos: 30,
    dias_duracion: 30,
  },
  suscripcion: {
    estado: "vencido",
    fecha_inicio: "2026-01-01T00:00:00.000Z",
    fecha_vencimiento: "2026-11-01T00:00:00.000Z",
    saldo_disponible: 0,
    es_lifetime: false,
    bloqueada: true,
    motivo: "vencida",
    estado_efectivo: "vencido",
    dias_restantes: 0,
  },
  uso: { administradores: 1, empleados: 0, revendedores: 0 },
};

test("Founder con bloqueada: true se fuerza a activo y cuenta como Founder", () => {
  const negocio = parseNegocioAdmin({
    ...base,
    suscripcion: {
      ...base.suscripcion,
      es_lifetime: true,
      bloqueada: true,
      motivo: "vencida",
      estado_efectivo: "vencido",
      dias_restantes: 9,
    },
  });

  assert.ok(negocio);
  assert.equal(negocio.suscripcion.esLifetime, true);
  assert.equal(negocio.suscripcion.estadoEfectivo, "activo");
  assert.equal(negocio.suscripcion.bloqueada, false);
  assert.equal(negocio.suscripcion.motivo, "ok");
  assert.equal(negocio.suscripcion.diasRestantes, 0);
  assert.equal(filtrarPorEstado([negocio], "founder").length, 1);
  assert.equal(filtrarPorEstado([negocio], "bloqueado").length, 0);
});

test("detecta es_lifetime en el nivel superior o dentro del plan", () => {
  const superior = parseNegocioAdmin({
    ...base,
    es_lifetime: true,
    suscripcion: { ...base.suscripcion, es_lifetime: false },
  });
  const enPlan = parseNegocioAdmin({
    ...base,
    plan: { ...base.plan, es_lifetime: true },
    suscripcion: { ...base.suscripcion, es_lifetime: false },
  });

  assert.ok(superior);
  assert.ok(enPlan);
  assert.equal(superior.suscripcion.esLifetime, true);
  assert.equal(enPlan.suscripcion.esLifetime, true);
  assert.equal(superior.suscripcion.bloqueada, false);
  assert.equal(enPlan.suscripcion.bloqueada, false);
});

test("Founder sin plan.id recibe un plan Founder y no cae en Sin plan", () => {
  const negocio = parseNegocioAdmin({
    ...base,
    plan: {
      codigo: "premium",
      nombre: "Founder",
      es_lifetime: true,
      precio_usd: 0,
    },
    suscripcion: {
      ...base.suscripcion,
      es_lifetime: true,
      bloqueada: true,
    },
  });

  assert.ok(negocio);
  assert.ok(negocio.plan);
  assert.equal(negocio.plan.id, "founder");
  assert.equal(negocio.plan.nombre, "Founder");
  assert.equal(negocio.plan.esLifetime, true);
  assert.equal(negocio.planCodigo, "premium");
  assert.equal(negocio.planPro, true);
  assert.equal(filtrarPorEstado([negocio], "founder").length, 1);
});

test("un negocio no Founder conserva su bloqueo real", () => {
  const negocio = parseNegocioAdmin(base);

  assert.ok(negocio);
  assert.equal(negocio.suscripcion.esLifetime, false);
  assert.equal(negocio.suscripcion.estadoEfectivo, "vencido");
  assert.equal(negocio.suscripcion.bloqueada, true);
  assert.equal(filtrarPorEstado([negocio], "bloqueado").length, 1);
});

test("una respuesta vieja de cargar() no pisa una recarga posterior", () => {
  const secuencia = crearControlSecuenciaCarga();
  const vieja = secuencia.iniciar();
  const nueva = secuencia.iniciar();

  // Simulamos que la respuesta nueva llega primero y la vieja después.
  const aplicadas: string[] = [];
  if (secuencia.esVigente(nueva)) aplicadas.push("nueva");
  if (secuencia.esVigente(vieja)) aplicadas.push("vieja");

  assert.deepEqual(aplicadas, ["nueva"]);
  secuencia.invalidar();
  assert.equal(secuencia.esVigente(nueva), false);
});

test("la página usa el control de secuencia en cargar()", () => {
  const pagina = readFileSync(
    new URL("../src/app/superadmin/negocios/page.tsx", import.meta.url),
    "utf8",
  );

  assert.match(pagina, /const secuenciaCarga = useRef\(crearControlSecuenciaCarga\(\)\)/);
  assert.match(pagina, /const solicitud = secuenciaCarga\.current\.iniciar\(\)/);
  assert.match(pagina, /if \(!secuenciaCarga\.current\.esVigente\(solicitud\)\) return/);
});
