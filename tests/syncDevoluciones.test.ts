import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  protegerAnulacionPago,
  protegerDevolucionVenta,
} from "../src/lib/syncDevoluciones.ts";

/**
 * Tramo D6 — el push no puede pisar una devolución ni una anulación que ya
 * están en la nube. Un payload de `sync_queue` pudo encolarse antes de la RPC.
 */

const VENTA_REMOTA_DEVUELTA = {
  id: "venta-1",
  estado: "devuelta",
  total: 15000,
  devuelto_total: 15000,
  devolucion_total: true,
  devolucion_items: [
    {
      clave: "k1",
      fecha: "2026-12-17T12:00:00.000Z",
      autor: "u1",
      motivo: "Cliente devolvió",
      venta_item_id: "item-1",
      producto_id: null,
      cantidad: 2,
      subtotal: 15000,
    },
  ],
  devuelta_en: "2026-12-17T12:00:00.000Z",
  devuelta_por: "u1",
  updated_at: "2026-12-17T12:00:00.000Z",
  cliente_id: "cliente-1",
};

const PAYLOAD_VIEJO = {
  id: "venta-1",
  estado: "completada",
  total: 15000,
  devuelto_total: 0,
  devolucion_total: false,
  devolucion_items: [] as unknown[],
  devuelta_en: null as string | null,
  devuelta_por: null as string | null,
  updated_at: "2026-12-16T10:00:00.000Z",
  notas: "nota local",
  cliente_id: "cliente-1",
};

test("protegerDevolucionVenta: un payload viejo copia la devolución total remota", () => {
  const resultado = protegerDevolucionVenta(
    { ...PAYLOAD_VIEJO },
    VENTA_REMOTA_DEVUELTA,
  );

  assert.equal(resultado.estado, "devuelta");
  assert.equal(resultado.devuelto_total, 15000);
  assert.equal(resultado.devolucion_total, true);
  assert.deepEqual(resultado.devolucion_items, VENTA_REMOTA_DEVUELTA.devolucion_items);
  assert.equal(resultado.devuelta_en, VENTA_REMOTA_DEVUELTA.devuelta_en);
  assert.equal(resultado.devuelta_por, VENTA_REMOTA_DEVUELTA.devuelta_por);
  // Lo del payload que no es devolución se conserva.
  assert.equal(resultado.notas, "nota local");
  // La versión nunca retrocede.
  assert.equal(resultado.updated_at, "2026-12-17T12:00:00.000Z");
});

test("protegerDevolucionVenta: una devolución parcial remota mayor se conserva", () => {
  const remota = {
    ...VENTA_REMOTA_DEVUELTA,
    estado: "activa",
    devuelto_total: 5000,
    devolucion_total: false,
    devuelta_en: null,
    devuelta_por: null,
  };
  const resultado = protegerDevolucionVenta({ ...PAYLOAD_VIEJO }, remota);
  assert.equal(resultado.devuelto_total, 5000);
  assert.equal(resultado.devolucion_total, false);
  assert.equal(resultado.estado, "completada"); // la parcial no cambia estado
  assert.equal(resultado.devuelta_en, null);
  assert.equal(resultado.devuelta_por, null);
});

test("protegerDevolucionVenta: si el payload ya refleja la devolución, no se toca", () => {
  const payload = {
    ...PAYLOAD_VIEJO,
    estado: "devuelta",
    devuelto_total: 15000,
    devolucion_total: true,
    devolucion_items: VENTA_REMOTA_DEVUELTA.devolucion_items,
    devuelta_en: VENTA_REMOTA_DEVUELTA.devuelta_en,
    devuelta_por: VENTA_REMOTA_DEVUELTA.devuelta_por,
  };
  assert.equal(protegerDevolucionVenta(payload, VENTA_REMOTA_DEVUELTA), payload);
});

test("protegerDevolucionVenta: no reduce una devolución mayor del payload", () => {
  const payload = { ...PAYLOAD_VIEJO, devuelto_total: 6000 };
  const remota = {
    ...VENTA_REMOTA_DEVUELTA,
    estado: "activa",
    devolucion_total: false,
    devuelto_total: 5000,
  };
  assert.equal(protegerDevolucionVenta(payload, remota), payload);
});

test("protegerDevolucionVenta: sin fila remota (alta nueva) no cambia nada", () => {
  const payload = { ...PAYLOAD_VIEJO };
  assert.equal(protegerDevolucionVenta(payload, null), payload);
  assert.equal(protegerDevolucionVenta(payload, undefined), payload);
});

test("protegerDevolucionVenta: updated_at conserva el mayor, pero copia la devolución", () => {
  const payload = { ...PAYLOAD_VIEJO, updated_at: "2026-12-18T09:00:00.000Z" };
  const resultado = protegerDevolucionVenta(payload, VENTA_REMOTA_DEVUELTA);
  assert.equal(resultado.devuelto_total, 15000);
  assert.equal(resultado.updated_at, "2026-12-18T09:00:00.000Z");
});

test("protegerDevolucionVenta no muta los objetos recibidos", () => {
  const payload = { ...PAYLOAD_VIEJO, devolucion_items: [] as unknown[] };
  const remota = { ...VENTA_REMOTA_DEVUELTA };
  const antes = JSON.stringify({ payload, remota });
  const resultado = protegerDevolucionVenta(payload, remota);
  assert.notEqual(resultado, payload);
  assert.equal(JSON.stringify({ payload, remota }), antes);
});

/* -------------------------------------------------------------------------- */
/* Pagos: la anulación es terminal                                            */
/* -------------------------------------------------------------------------- */

const PAGO_REMOTO_ANULADO = {
  id: "pago-1",
  monto: 5000,
  anulado_en: "2026-12-17T12:00:00.000Z",
  anulado_por: "u1",
  created_at: "2026-12-01T10:00:00.000Z",
};

const PAGO_PAYLOAD_VIEJO = {
  id: "pago-1",
  monto: 5000,
  anulado_en: null as string | null | undefined,
  anulado_por: null as string | null | undefined,
  created_at: "2026-12-01T10:00:00.000Z",
};

test("protegerAnulacionPago: un payload viejo no des-anula el pago remoto", () => {
  const resultado = protegerAnulacionPago(
    { ...PAGO_PAYLOAD_VIEJO },
    PAGO_REMOTO_ANULADO,
  );
  assert.equal(resultado.anulado_en, PAGO_REMOTO_ANULADO.anulado_en);
  assert.equal(resultado.anulado_por, "u1");
  assert.equal(resultado.monto, 5000);
});

test("protegerAnulacionPago: sin anulado_en remoto deja pasar el payload", () => {
  const payload = { ...PAGO_PAYLOAD_VIEJO, anulado_en: "2026-12-18T00:00:00.000Z" };
  const remotoNoAnulado = { ...PAGO_REMOTO_ANULADO, anulado_en: null, anulado_por: null };
  assert.equal(protegerAnulacionPago(payload, remotoNoAnulado), payload);
  assert.equal(protegerAnulacionPago(payload, null), payload);
});

test("protegerAnulacionPago: si el payload ya trae la misma anulación, no se toca", () => {
  const payload = {
    ...PAGO_PAYLOAD_VIEJO,
    anulado_en: PAGO_REMOTO_ANULADO.anulado_en,
    anulado_por: PAGO_REMOTO_ANULADO.anulado_por,
  };
  assert.equal(protegerAnulacionPago(payload, PAGO_REMOTO_ANULADO), payload);
});

test("protegerAnulacionPago: la anulación remota gana aunque el payload traiga otra", () => {
  const payload = {
    ...PAGO_PAYLOAD_VIEJO,
    anulado_en: "2026-12-16T00:00:00.000Z",
    anulado_por: "u2",
  };
  const resultado = protegerAnulacionPago(payload, PAGO_REMOTO_ANULADO);
  assert.equal(resultado.anulado_en, PAGO_REMOTO_ANULADO.anulado_en);
  assert.equal(resultado.anulado_por, "u1");
});

test("protegerAnulacionPago no muta los objetos recibidos", () => {
  const payload = { ...PAGO_PAYLOAD_VIEJO };
  const remota = { ...PAGO_REMOTO_ANULADO };
  const antes = JSON.stringify({ payload, remota });
  const resultado = protegerAnulacionPago(payload, remota);
  assert.notEqual(resultado, payload);
  assert.equal(JSON.stringify({ payload, remota }), antes);
});

/* -------------------------------------------------------------------------- */
/* Estáticos: motor y aplicarDevolucionLocal                                  */
/* -------------------------------------------------------------------------- */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const sync = leer("src/db/syncEngine.ts");
const devolucionesLocal = leer("src/lib/devolucionesLocal.ts");

test("syncEngine importa y usa los helpers de protección antes del upsert", () => {
  assert.match(
    sync,
    /import \{\s*protegerAnulacionPago,\s*protegerDevolucionVenta,\s*\} from "@\/lib\/syncDevoluciones"/,
  );
  assert.match(sync, /protegerDevolucionVenta\(registro, remoto\)/);
  assert.match(sync, /protegerAnulacionPago\(registro, remoto\)/);
  assert.match(sync, /item\.table === "ventas" \|\| item\.table === "pagos"/);
  assert.match(sync, /\.from\(item\.table\)\s*\.select\("\*"\)\s*\.eq\("id", item\.recordId\)\s*\.maybeSingle\(\)/);

  // La fusión ocurre antes del upsert genérico.
  const fusion = sync.indexOf("protegerDevolucionVenta(registro, remoto)");
  const upsert = sync.indexOf("cliente.from(item.table).upsert(registro)");
  assert.ok(fusion >= 0 && upsert > fusion);
});

test("VERSION_POR_TABLA: pagos ya no referencia updated_at; usa anulado_en", () => {
  assert.match(sync, /type CampoVersion = "updated_at" \| "actualizado_en" \| "anulado_en";/);
  assert.match(sync, /\bpagos: "anulado_en",/);
  assert.doesNotMatch(sync, /\bpagos: "updated_at",/);
});

test("el pull también fusiona antes de reencolar una fila local más nueva", () => {
  // En la rama `local > remota` de mezclarTabla.
  assert.match(sync, /protegerDevolucionVenta\(registroLocal, comoRegistro\(remota\)\)/);
  assert.match(sync, /protegerAnulacionPago\(registroLocal, comoRegistro\(remota\)\)/);
  assert.match(sync, /tabla\.put\(fusion as T\)/);
  assert.match(sync, /encolarOperacion\(nombre, "UPDATE", remota\.id, fusion\)/);
});

test("claimLocalData no agrega updated_at a pagos (no existe esa columna)", () => {
  assert.match(
    sync,
    /reapropiarTabla\(db\.pagos, userId, negocioId, ahora, null\)/,
  );
  assert.match(sync, /campo: CampoVersion \| null = "updated_at"/);
  assert.match(sync, /if \(campo\) registro\[campo\] = ahora;/);
});

test("aplicarDevolucionLocal no pisa updated_at con la hora del cliente", () => {
  assert.doesNotMatch(devolucionesLocal, /\bupdated_at\s*:/);
  assert.match(devolucionesLocal, /stock_actual: producto\.stock_actual/);
  // Sigue sin encolar nada: la RPC ya escribió en la nube.
  assert.doesNotMatch(devolucionesLocal, /encolarOperacion/);
});

test("T5 queda intacto: debounce, cooldown, single-flight y backoff", () => {
  assert.match(
    sync,
    /esperaParaSyncAutomatico\(\s*Date\.now\(\),\s*ultimoDisparoSyncAutomatico,?\s*\)/,
  );
  assert.match(sync, /if \(sincronizacionEnCurso\) return sincronizacionEnCurso;/);
  assert.match(sync, /export const MAX_REINTENTOS_SYNC = 5;/);
  assert.match(sync, /const BACKOFF_BASE_MS = 5_000;/);
  assert.match(sync, /const BACKOFF_MAX_MS = 5 \* 60_000;/);
});
