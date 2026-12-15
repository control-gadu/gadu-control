import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buscarNegocioDeLink,
  decidirIntencionVenta,
  negocioCoincide,
  rolPermiteVenta,
} from "../src/lib/intencionVenta.ts";
import type { NegocioAccesoResumen } from "../src/lib/negociosAcceso.ts";

/**
 * Tramo 1: el banner `?vender=1` debe distinguir entre el negocio activo y
 * otra membresía de la misma cuenta. Esto es la decisión pura que usa el
 * componente; el fetch de membresías queda fuera del test.
 */

const NEGOCIO_A = "11111111-1111-4111-8111-111111111111";
const NEGOCIO_B = "22222222-2222-4222-8222-222222222222";

const NEGOCIOS: readonly NegocioAccesoResumen[] = [
  {
    negocioId: NEGOCIO_A,
    nombre: "Boutique A",
    slug: "boutique-a",
    rol: "admin",
  },
  {
    negocioId: NEGOCIO_B,
    nombre: "Boutique B",
    slug: "boutique-b",
    rol: "empleado",
  },
];

test("si el link es del negocio activo, el banner es de vendedor", () => {
  assert.deepEqual(
    decidirIntencionVenta({
      activo: { negocioId: NEGOCIO_A, slug: "boutique-a", rol: "admin" },
      negocios: NEGOCIOS,
      negocioId: NEGOCIO_A,
      negocioSlug: "boutique-a",
    }),
    { estado: "vendedor", destino: null },
  );
});

test("si hay membresía en el negocio del link pero el activo es otro, ofrece cambiar", () => {
  const decision = decidirIntencionVenta({
    activo: { negocioId: NEGOCIO_A, slug: "boutique-a", rol: "admin" },
    negocios: NEGOCIOS,
    negocioId: NEGOCIO_B,
    negocioSlug: "boutique-b",
  });

  assert.equal(decision.estado, "cambiar");
  assert.equal(decision.destino?.negocioId, NEGOCIO_B);
  assert.equal(decision.destino?.rol, "empleado");
});

test("sin membresía en el negocio del link no se ofrece cambiar", () => {
  assert.deepEqual(
    decidirIntencionVenta({
      activo: { negocioId: NEGOCIO_A, slug: "boutique-a", rol: "admin" },
      negocios: NEGOCIOS,
      negocioId: "33333333-3333-4333-8333-333333333333",
      negocioSlug: "boutique-c",
    }),
    { estado: "otro", destino: null },
  );
});

test("el negocio del link también se reconoce por slug", () => {
  assert.equal(
    negocioCoincide(
      { negocioId: "otro-id", slug: "boutique-a", rol: "empleado" },
      NEGOCIO_A,
      "boutique-a",
    ),
    true,
  );
  assert.equal(
    buscarNegocioDeLink(NEGOCIOS, "no-existe", "boutique-b")?.negocioId,
    NEGOCIO_B,
  );
});

test("un rol sin permiso de venta no habilita el banner", () => {
  assert.equal(rolPermiteVenta("admin"), true);
  assert.equal(rolPermiteVenta("empleado"), true);
  assert.equal(rolPermiteVenta("revendedor"), true);
  assert.equal(rolPermiteVenta("superadmin"), false);
  assert.equal(rolPermiteVenta(null), false);

  assert.deepEqual(
    decidirIntencionVenta({
      activo: { negocioId: NEGOCIO_A, slug: "boutique-a", rol: "superadmin" },
      negocios: NEGOCIOS,
      negocioId: NEGOCIO_A,
      negocioSlug: "boutique-a",
    }),
    { estado: "otro", destino: null },
  );
});
