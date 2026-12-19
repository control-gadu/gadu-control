import type {
  EstadoSuscripcion,
  MotivoBloqueo,
  PlanSuscripcion,
  UsoSuscripcion,
} from "./suscripcion.ts";

/**
 * Conversores tolerantes para respuestas JSON de suscripciones.
 *
 * Módulo puro: lo comparten la lectura de `mi_suscripcion` y el parser del
 * listado de Superadmin. No importa Supabase ni Dexie.
 */

export function comoObjeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return comoObjeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

export function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

export function numero(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : 0;
}

export function booleano(valor: unknown): boolean {
  return valor === true || valor === "true";
}

export function estadoDe(valor: unknown): EstadoSuscripcion {
  return valor === "trial" ||
    valor === "activo" ||
    valor === "vencido" ||
    valor === "cancelado"
    ? valor
    : "trial";
}

export function motivoDe(valor: unknown): MotivoBloqueo {
  return valor === "vencida" || valor === "sin_saldo" || valor === "sin_suscripcion"
    ? valor
    : "ok";
}

export function planDe(valor: unknown): PlanSuscripcion | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  if (!id) return null;

  const codigo = texto(fila.codigo ?? fila.plan_codigo) ?? undefined;
  const precioUsd = numero(fila.precio_usd ?? fila.precioUsd);
  // La Prueba Pro usa el plan comercial Pro con precio 0: no es un plan gratis.
  const esPruebaPro =
    booleano(fila.es_prueba_pro) || booleano(fila.esPruebaPro);
  const limiteProductosCrudo = Number(
    fila.limite_productos ?? fila.limiteProductos,
  );
  const limiteProductos =
    Number.isFinite(limiteProductosCrudo) && limiteProductosCrudo >= 0
      ? Math.trunc(limiteProductosCrudo)
      : codigo === "premium"
        ? 1_000
        : codigo === "pro"
          ? 100
          : 30;

  return {
    id,
    codigo,
    nombre: texto(fila.nombre) ?? "Plan",
    precioUsd,
    precioBaseUsd: (() => {
      const crudo = Number(fila.precio_base_usd ?? fila.precioBaseUsd);
      return Number.isFinite(crudo) && crudo > 0
        ? Math.round(crudo * 100) / 100
        : null;
    })(),
    limiteEmpleados: Math.max(
      0,
      Math.trunc(numero(fila.limite_empleados ?? fila.limiteEmpleados)),
    ),
    limiteRevendedores: Math.max(
      0,
      Math.trunc(numero(fila.limite_revendedores ?? fila.limiteRevendedores)),
    ),
    limiteProductos,
    liberaLanding:
      fila.libera_landing === true ||
      fila.libera_landing === "true" ||
      fila.liberaLanding === true,
    temasLanding: Array.isArray(fila.temas_landing)
      ? (fila.temas_landing as string[])
      : Array.isArray(fila.temasLanding)
        ? (fila.temasLanding as string[])
        : [],
    disenosLanding: Array.isArray(fila.disenos_landing)
      ? (fila.disenos_landing as string[])
      : Array.isArray(fila.disenosLanding)
        ? (fila.disenosLanding as string[])
        : [],
    diasDuracion: Math.max(
      1,
      Math.trunc(numero(fila.dias_duracion ?? fila.diasDuracion)),
    ),
    activo: fila.activo === undefined ? undefined : booleano(fila.activo),
    esGratis:
      !esPruebaPro &&
      (fila.es_gratis === true ||
        fila.es_gratis === "true" ||
        fila.esGratis === true ||
        precioUsd === 0),
    esLifetime: booleano(fila.es_lifetime ?? fila.esLifetime),
  };
}

export function usoDe(valor: unknown): UsoSuscripcion {
  const fila = comoObjeto(valor);
  return {
    administradores: Math.max(
      0,
      Math.trunc(numero(fila?.administradores)),
    ),
    empleados: Math.max(0, Math.trunc(numero(fila?.empleados))),
    revendedores: Math.max(0, Math.trunc(numero(fila?.revendedores))),
  };
}
