"use client";

import { db } from "@/db/dexie";
import { STOCK_BAJO_UMBRAL } from "@/lib/constants";
import {
  saldoCuota,
  saldosNetosDeCuotas,
  TOLERANCIA_MONTO,
  ventaSinEfecto,
} from "@/lib/domain";
import { todayISO } from "@/lib/format";
import { getActiveUserId } from "@/lib/session";
import type { Notificacion } from "@/types/models";

/**
 * Centro de notificaciones local (campanita).
 *
 * No hay servicio push ni tabla en Supabase: los avisos se derivan de los datos
 * que ya viven en IndexedDB, así que funcionan sin conexión y se regeneran solos.
 *
 * - Cada evento tiene una `clave` estable (cuota o producto) para no duplicar.
 * - Si el evento desaparece (se cobró la cuota, se repuso el stock), el aviso se
 *   borra: la campanita nunca queda con deuda ya saldada.
 * - Leído/no leído se guarda aparte y no se pisa en cada barrido.
 */

/** Tope de avisos para no inundar la campanita en carteras grandes. */
const MAXIMO_AVISOS = 60;

interface Candidata {
  clave: string;
  tipo: Notificacion["tipo"];
  titulo: string;
  detalle: string;
  href: string;
  severidad: Notificacion["severidad"];
}

/* -------------------------------------------------------------------------- */
/* Detección                                                                  */
/* -------------------------------------------------------------------------- */

function tituloCliente(nombre: string | null | undefined): string {
  return (nombre ?? "").trim() || "Cliente";
}

/** Arma los avisos vigentes a partir de los datos locales. */
async function candidatasDelMomento(): Promise<Candidata[]> {
  const hoy = todayISO();
  const [cuotas, ventas, clientes, productos, ventaItems] = await Promise.all([
    db.cuotas.toArray(),
    db.ventas.toArray(),
    db.clientes.toArray(),
    db.productos.toArray(),
    db.venta_items.toArray(),
  ]);

  const ventasPorId = new Map(ventas.map((venta) => [venta.id, venta]));
  const clientesPorId = new Map(clientes.map((cliente) => [cliente.id, cliente]));
  // D2: los avisos muestran el saldo neto de devoluciones parciales.
  const saldosNetos = saldosNetosDeCuotas(ventas, cuotas);

  const candidatas: Candidata[] = [];

  for (const cuota of cuotas) {
    const saldo = saldosNetos.get(cuota.id) ?? saldoCuota(cuota);
    if (saldo <= TOLERANCIA_MONTO) continue;
    if (cuota.fecha_vencimiento > hoy) continue;

    const venta = ventasPorId.get(cuota.venta_id);
    if (!venta || ventaSinEfecto(venta)) continue;

    const cliente = clientesPorId.get(venta.cliente_id);
    const nombreCliente = tituloCliente(cliente?.nombre);
    const producto =
      ventaItems.find((item) => item.venta_id === venta.id)?.nombre_producto ??
      venta.notas ??
      "la venta";

    const vencida = cuota.fecha_vencimiento < hoy;

    candidatas.push({
      clave: `cuota:${cuota.id}:${vencida ? "vencida" : "hoy"}`,
      tipo: vencida ? "deuda_vencida" : "vence_hoy",
      titulo: vencida
        ? `Cuota vencida de ${nombreCliente}`
        : `Vence hoy: ${nombreCliente}`,
      detalle: `${producto} · cuota ${cuota.numero_cuota} · saldo ${saldo.toLocaleString(
        "es-AR",
        { style: "currency", currency: "ARS", maximumFractionDigits: 0 },
      )}`,
      href: cliente ? `/clientes/${cliente.id}` : "/",
      severidad: vencida ? "alta" : "media",
    });
  }

  for (const producto of productos) {
    if (!producto.activo) continue;
    const stock = Number(producto.stock_actual ?? 0);
    if (stock > STOCK_BAJO_UMBRAL) continue;

    candidatas.push({
      clave: `producto:${producto.id}:stock`,
      tipo: stock <= 0 ? "sin_stock" : "stock_bajo",
      titulo:
        stock <= 0
          ? `Sin stock: ${producto.nombre}`
          : `Stock bajo: ${producto.nombre}`,
      detalle:
        stock <= 0
          ? "No quedan unidades para vender a crédito."
          : `Quedan ${stock} unidades (umbral ${STOCK_BAJO_UMBRAL}).`,
      href: "/productos",
      severidad: stock <= 0 ? "alta" : "media",
    });
  }

  // Primero lo urgente; dentro de cada grupo, la deuda más vieja primero.
  candidatas.sort((a, b) => {
    if (a.severidad !== b.severidad) return a.severidad === "alta" ? -1 : 1;
    return a.clave.localeCompare(b.clave);
  });

  return candidatas.slice(0, MAXIMO_AVISOS);
}

/**
 * Barre los datos y actualiza la campanita.
 * Devuelve cuántos avisos nuevos aparecieron (para sonar solo cuando hay algo).
 */
export async function detectarNotificaciones(): Promise<number> {
  try {
    const candidatas = await candidatasDelMomento();
    const ahora = new Date().toISOString();
    const userId = getActiveUserId();

    const existentes = await db.notificaciones.toArray();
    const porClave = new Map(existentes.map((aviso) => [aviso.clave, aviso]));
    const vigentes = new Set(candidatas.map((candidata) => candidata.clave));

    let nuevas = 0;

    for (const candidata of candidatas) {
      const actual = porClave.get(candidata.clave);

      if (actual) {
        // Se refresca el texto (montos y stock cambian) sin tocar leído/fecha.
        if (
          actual.titulo !== candidata.titulo ||
          actual.detalle !== candidata.detalle ||
          actual.href !== candidata.href ||
          actual.severidad !== candidata.severidad
        ) {
          await db.notificaciones.update(actual.id, {
            titulo: candidata.titulo,
            detalle: candidata.detalle,
            href: candidata.href,
            severidad: candidata.severidad,
            tipo: candidata.tipo,
          });
        }
        continue;
      }

      const aviso: Notificacion = {
        id: crypto.randomUUID(),
        user_id: userId,
        clave: candidata.clave,
        tipo: candidata.tipo,
        titulo: candidata.titulo,
        detalle: candidata.detalle,
        href: candidata.href,
        severidad: candidata.severidad,
        creada_en: ahora,
        leida_en: null,
      };

      await db.notificaciones.put(aviso);
      nuevas += 1;
    }

    // Lo que ya no aplica (cuota cobrada, stock repuesto) se descarta.
    for (const aviso of existentes) {
      if (!vigentes.has(aviso.clave)) {
        await db.notificaciones.delete(aviso.id);
      }
    }

    return nuevas;
  } catch {
    // Un barrido fallido no debe romper la app: el próximo intento reintenta.
    return 0;
  }
}

/* -------------------------------------------------------------------------- */
/* Acciones                                                                   */
/* -------------------------------------------------------------------------- */

export async function marcarLeida(id: string): Promise<void> {
  try {
    await db.notificaciones.update(id, { leida_en: new Date().toISOString() });
  } catch {
    /* ignorado */
  }
}

export async function marcarTodasLeidas(): Promise<void> {
  try {
    const ahora = new Date().toISOString();
    await db.notificaciones
      .filter((aviso) => aviso.leida_en === null)
      .modify({ leida_en: ahora });
  } catch {
    /* ignorado */
  }
}

/** Borra los avisos ya leídos (los pendientes se quedan). */
export async function limpiarLeidas(): Promise<void> {
  try {
    await db.notificaciones
      .filter((aviso) => aviso.leida_en !== null)
      .delete();
  } catch {
    /* ignorado */
  }
}
