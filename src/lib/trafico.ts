/**
 * Tráfico del catálogo (Fase 83).
 *
 * Módulo puro (sin React ni Supabase) para poder testearlo con `node --test`.
 * Convierte la respuesta JSONB de `trafico_catalogo_admin` /
 * `admin_trafico_saas` a un modelo estable y calcula las tasas del embudo.
 *
 * Los datos son contadores agregados por día: no hay eventos, IP ni datos del
 * visitante. Si falta la Fase 83, los parsers devuelven `null` y la UI oculta
 * el bloque (nunca rompe la pantalla).
 */

export const EVENTOS_TRAFICO = [
  "visita",
  "vista",
  "click_whatsapp",
  "click_compartir",
] as const;

export type EventoTrafico = (typeof EVENTOS_TRAFICO)[number];

export const DIAS_TRAFICO = [7, 30] as const;

export type DiasTrafico = (typeof DIAS_TRAFICO)[number];

export interface TotalesTrafico {
  visitas: number;
  vistasProducto: number;
  clicsWhatsapp: number;
  clicsCompartir: number;
  compartidos: number;
  guardados: number;
  sesionesTiempo: number;
  segundosTotal: number;
  promedioSegundos: number;
  clics: number;
  ventas: number;
}

export interface PuntoTrafico {
  dia: string;
  visitas: number;
  vistasProducto: number;
  clicsWhatsapp: number;
  clicsCompartir: number;
  compartidos: number;
  guardados: number;
  sesionesTiempo: number;
  segundosTotal: number;
  promedioSegundos: number;
}

export interface HoraTrafico {
  hora: number;
  visitas: number;
  sesiones: number;
}

export interface ProductoVisto {
  productoId: string;
  nombre: string;
  categoria: string | null;
  imagenUrl: string | null;
  precioVenta: number;
  vistas: number;
  guardados: number;
  compartidos: number;
  clicsWhatsapp: number;
}

export interface NegocioVisto {
  negocioId: string;
  nombre: string;
  visitas: number;
  clics: number;
}

export interface TraficoAdmin {
  dias: number;
  desde: string | null;
  totales: TotalesTrafico;
  serie: PuntoTrafico[];
  topProductos: ProductoVisto[];
  topHoras: HoraTrafico[];
}

export interface TraficoSuperadmin {
  dias: number;
  desde: string | null;
  totales: TotalesTrafico;
  serie: PuntoTrafico[];
  topNegocios: NegocioVisto[];
  topHoras: HoraTrafico[];
}

export interface DuenoNegocio {
  userId: string | null;
  email: string | null;
  nombre: string | null;
  telefono: string | null;
}

export interface RedesNegocio {
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
}

export interface PlanNegocioAnalitica {
  codigo: string | null;
  nombre: string | null;
  esLifetime: boolean;
  estado: string | null;
  fechaVisibleHasta: string | null;
  fechaVencimiento: string | null;
}

export interface ProductosNegocio {
  cargados: number;
  publicados: number;
}

export interface MetricasNegocio {
  visitas: number;
  vistas: number;
  guardados: number;
  compartidos: number;
  whatsapp: number;
  segundos: number;
  sesionesTiempo: number;
  promedioSegundos: number;
}

export interface GaduNegocio {
  codigo: string;
  planCodigo: string | null;
  planNombre: string | null;
  activo: boolean;
  expiraEn: string | null;
  usosRestantes: number;
  inicioCiclo: string | null;
  visibleHasta: string | null;
  corteReal: string | null;
}

export interface NegocioAnalitica {
  negocioId: string;
  nombre: string;
  slug: string | null;
  dueno: DuenoNegocio;
  redes: RedesNegocio;
  plan: PlanNegocioAnalitica;
  productos: ProductosNegocio;
  metricas: MetricasNegocio;
  gadu: GaduNegocio | null;
}

export interface TraficoGlobal {
  dias: number;
  desde: string | null;
  totalNegocios: number;
  totales: TotalesTrafico;
  serie: PuntoTrafico[];
  topHoras: HoraTrafico[];
  negocios: NegocioAnalitica[];
}

export interface TraficoNegocio {
  dias: number;
  desde: string | null;
  negocio: NegocioAnalitica;
  serie: PuntoTrafico[];
  topProductos: ProductoVisto[];
  topHoras: HoraTrafico[];
  ventas: number;
}

export interface EmbudoTrafico {
  /** Vistas de producto por visita (0 si no hubo visitas). */
  vistasPorVisita: number;
  /** Clics de WhatsApp por vista (0 si no hubo vistas). */
  clicsPorVista: number;
  /** Ventas por clic de WhatsApp (0 si no hubo clics). */
  ventasPorClic: number;
}

export function esEventoTrafico(valor: unknown): valor is EventoTrafico {
  return typeof valor === "string" && (EVENTOS_TRAFICO as readonly string[]).includes(valor);
}

function objeto(valor: unknown): Record<string, unknown> | null {
  if (typeof valor === "object" && valor !== null && !Array.isArray(valor)) {
    return valor as Record<string, unknown>;
  }
  return null;
}

/** Tolera jsonb como objeto, como string JSON o envuelto en un array. */
function raiz(valor: unknown): Record<string, unknown> | null {
  if (typeof valor === "string") {
    try {
      return raiz(JSON.parse(valor));
    } catch {
      return null;
    }
  }
  if (Array.isArray(valor)) return raiz(valor[0] ?? null);
  return objeto(valor);
}

function numero(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.trunc(n);
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function dia(valor: unknown): string | null {
  const limpio = texto(valor);
  return limpio && /^\d{4}-\d{2}-\d{2}$/.test(limpio) ? limpio : null;
}

function punto(valor: unknown): PuntoTrafico | null {
  const fila = objeto(valor);
  if (!fila) return null;
  const fecha = dia(fila.dia);
  if (!fecha) return null;
  const sesionesTiempo = numero(
    fila.sesiones_tiempo ?? fila.sesionesTiempo,
  );
  const segundosTotal = numero(fila.segundos_total ?? fila.segundosTotal);
  return {
    dia: fecha,
    visitas: numero(fila.visitas),
    vistasProducto: numero(fila.vistas_producto ?? fila.vistasProducto),
    clicsWhatsapp: numero(fila.clics_whatsapp ?? fila.clicsWhatsapp),
    clicsCompartir: numero(fila.clics_compartir ?? fila.clicsCompartir),
    compartidos: numero(fila.compartidos),
    guardados: numero(fila.guardados),
    sesionesTiempo,
    segundosTotal,
    promedioSegundos:
      sesionesTiempo > 0
        ? Math.round(segundosTotal / sesionesTiempo)
        : numero(fila.promedio_segundos ?? fila.promedioSegundos),
  };
}

function productoVisto(valor: unknown): ProductoVisto | null {
  const fila = objeto(valor);
  if (!fila) return null;
  const productoId = texto(fila.producto_id ?? fila.productoId);
  if (!productoId) return null;
  return {
    productoId,
    nombre: texto(fila.nombre) ?? "Producto",
    categoria: texto(fila.categoria),
    imagenUrl: texto(fila.imagen_url ?? fila.imagenUrl),
    precioVenta: numero(fila.precio_venta ?? fila.precioVenta),
    vistas: numero(fila.vistas),
    guardados: numero(fila.guardados),
    compartidos: numero(fila.compartidos),
    clicsWhatsapp: numero(fila.clics_whatsapp ?? fila.clicsWhatsapp),
  };
}

function negocioVisto(valor: unknown): NegocioVisto | null {
  const fila = objeto(valor);
  if (!fila) return null;
  const negocioId = texto(fila.negocio_id ?? fila.negocioId);
  if (!negocioId) return null;
  return {
    negocioId,
    nombre: texto(fila.nombre) ?? "Negocio",
    visitas: numero(fila.visitas),
    clics: numero(fila.clics),
  };
}

function totales(valor: unknown): TotalesTrafico {
  const fila = objeto(valor);
  const visitas = numero(fila?.visitas);
  const vistasProducto = numero(fila?.vistas_producto ?? fila?.vistasProducto);
  const clicsWhatsapp = numero(fila?.clics_whatsapp ?? fila?.clicsWhatsapp);
  const clicsCompartir = numero(fila?.clics_compartir ?? fila?.clicsCompartir);
  const sesionesTiempo = numero(
    fila?.sesiones_tiempo ?? fila?.sesionesTiempo,
  );
  const segundosTotal = numero(fila?.segundos_total ?? fila?.segundosTotal);
  return {
    visitas,
    vistasProducto,
    clicsWhatsapp,
    clicsCompartir,
    compartidos: numero(fila?.compartidos ?? clicsCompartir),
    guardados: numero(fila?.guardados),
    sesionesTiempo,
    segundosTotal,
    promedioSegundos:
      sesionesTiempo > 0
        ? Math.round(segundosTotal / sesionesTiempo)
        : numero(fila?.promedio_segundos ?? fila?.promedioSegundos),
    clics: clicsWhatsapp + clicsCompartir,
    ventas: numero(fila?.ventas),
  };
}

function lista<T>(valor: unknown, convertir: (item: unknown) => T | null): T[] {
  if (!Array.isArray(valor)) return [];
  return valor.map(convertir).filter((item): item is T => item !== null);
}

function booleano(valor: unknown): boolean {
  return valor === true || valor === "true";
}

function horas(valor: unknown): HoraTrafico[] {
  return lista(valor, (item) => {
    const fila = objeto(item);
    if (!fila) return null;
    const hora = numero(fila.hora);
    if (hora < 0 || hora > 23) return null;
    return {
      hora,
      visitas: numero(fila.visitas),
      sesiones: numero(fila.sesiones ?? fila.visitas),
    };
  });
}

function negocioAnalitica(valor: unknown): NegocioAnalitica | null {
  const fila = objeto(valor);
  if (!fila) return null;
  const negocioId = texto(fila.negocio_id ?? fila.negocioId);
  if (!negocioId) return null;

  const dueno = objeto(fila.dueno);
  const redes = objeto(fila.redes);
  const plan = objeto(fila.plan);
  const productos = objeto(fila.productos);
  const metricas = objeto(fila.metricas);
  const gadu = objeto(fila.gadu);
  const sesionesTiempo = numero(
    metricas?.sesiones_tiempo ?? metricas?.sesionesTiempo,
  );
  const segundos = numero(metricas?.segundos);
  const promedio = numero(
    metricas?.promedio_segundos ?? metricas?.promedioSegundos,
  );

  return {
    negocioId,
    nombre: texto(fila.nombre) ?? "Negocio",
    slug: texto(fila.slug),
    dueno: {
      userId: texto(dueno?.user_id ?? dueno?.userId),
      email: texto(dueno?.email),
      nombre: texto(dueno?.nombre),
      telefono: texto(dueno?.telefono),
    },
    redes: {
      instagram: texto(redes?.instagram),
      facebook: texto(redes?.facebook),
      tiktok: texto(redes?.tiktok),
    },
    plan: {
      codigo: texto(plan?.codigo),
      nombre: texto(plan?.nombre),
      esLifetime: booleano(plan?.es_lifetime ?? plan?.esLifetime),
      estado: texto(plan?.estado),
      fechaVisibleHasta: texto(
        plan?.fecha_visible_hasta ?? plan?.fechaVisibleHasta,
      ),
      fechaVencimiento: texto(
        plan?.fecha_vencimiento ?? plan?.fechaVencimiento,
      ),
    },
    productos: {
      cargados: numero(productos?.cargados),
      publicados: numero(productos?.publicados),
    },
    metricas: {
      visitas: numero(metricas?.visitas),
      vistas: numero(metricas?.vistas),
      guardados: numero(metricas?.guardados),
      compartidos: numero(metricas?.compartidos),
      whatsapp: numero(metricas?.whatsapp),
      segundos,
      sesionesTiempo,
      promedioSegundos:
        sesionesTiempo > 0
          ? Math.round(segundos / sesionesTiempo)
          : promedio,
    },
    gadu: gadu
      ? {
          codigo: texto(gadu.codigo) ?? "",
          planCodigo: texto(gadu.plan_codigo ?? gadu.planCodigo),
          planNombre: texto(gadu.plan_nombre ?? gadu.planNombre),
          activo: booleano(gadu.activo),
          expiraEn: texto(gadu.expira_en ?? gadu.expiraEn),
          usosRestantes: numero(gadu.usos_restantes ?? gadu.usosRestantes),
          inicioCiclo: texto(gadu.inicio_ciclo ?? gadu.inicioCiclo),
          visibleHasta: texto(gadu.visible_hasta ?? gadu.visibleHasta),
          corteReal: texto(gadu.corte_real ?? gadu.corteReal),
        }
      : null,
  };
}

function base(valor: unknown): {
  cuerpo: Record<string, unknown>;
  dias: number;
  desde: string | null;
  serie: PuntoTrafico[];
  totales: TotalesTrafico;
} | null {
  const cuerpo = raiz(valor);
  if (!cuerpo || cuerpo.ok === false) return null;
  // Sin `totales` la respuesta no es del contrato: mejor ocultar el bloque.
  if (!objeto(cuerpo.totales)) return null;
  const dias = numero(cuerpo.dias);
  return {
    cuerpo,
    dias: dias > 0 ? dias : 30,
    desde: dia(cuerpo.desde),
    serie: lista(cuerpo.serie, punto).sort((a, b) => (a.dia < b.dia ? -1 : 1)),
    totales: totales(cuerpo.totales),
  };
}

export function parseTraficoAdmin(valor: unknown): TraficoAdmin | null {
  const datos = base(valor);
  if (!datos) return null;
  return {
    dias: datos.dias,
    desde: datos.desde,
    totales: datos.totales,
    serie: datos.serie,
    topProductos: lista(datos.cuerpo.top_productos ?? datos.cuerpo.topProductos, productoVisto),
    topHoras: horas(datos.cuerpo.top_horas ?? datos.cuerpo.topHoras),
  };
}

export function parseTraficoSuperadmin(valor: unknown): TraficoSuperadmin | null {
  const datos = base(valor);
  if (!datos) return null;
  return {
    dias: datos.dias,
    desde: datos.desde,
    totales: datos.totales,
    serie: datos.serie,
    topNegocios: lista(datos.cuerpo.top_negocios ?? datos.cuerpo.topNegocios, negocioVisto),
    topHoras: horas(datos.cuerpo.top_horas ?? datos.cuerpo.topHoras),
  };
}

export function parseTraficoGlobal(valor: unknown): TraficoGlobal | null {
  const datos = base(valor);
  if (!datos) return null;
  return {
    dias: datos.dias,
    desde: datos.desde,
    totalNegocios: numero(
      datos.cuerpo.total_negocios ?? datos.cuerpo.totalNegocios,
    ),
    totales: datos.totales,
    serie: datos.serie,
    topHoras: horas(datos.cuerpo.top_horas ?? datos.cuerpo.topHoras),
    negocios: lista(
      datos.cuerpo.negocios,
      negocioAnalitica,
    ),
  };
}

export function parseTraficoNegocio(valor: unknown): TraficoNegocio | null {
  const cuerpo = raiz(valor);
  if (!cuerpo || cuerpo.ok === false) return null;
  const negocio = negocioAnalitica(cuerpo.negocio);
  if (!negocio) return null;
  const dias = numero(cuerpo.dias);
  return {
    dias: dias > 0 ? dias : 30,
    desde: dia(cuerpo.desde),
    negocio,
    serie: lista(cuerpo.serie, punto).sort((a, b) => (a.dia < b.dia ? -1 : 1)),
    topProductos: lista(
      cuerpo.top_productos ?? cuerpo.topProductos,
      productoVisto,
    ),
    topHoras: horas(cuerpo.top_horas ?? cuerpo.topHoras),
    ventas: numero(cuerpo.ventas),
  };
}

/** Parte sobre total, redondeada a 4 decimales. `null` si el total es 0. */
export function tasaConversion(parte: number, total: number): number | null {
  if (!Number.isFinite(parte) || !Number.isFinite(total) || total <= 0) return null;
  return Math.round((parte / total) * 10000) / 10000;
}

export function resumenEmbudo(totales: TotalesTrafico): EmbudoTrafico {
  return {
    vistasPorVisita: tasaConversion(totales.vistasProducto, totales.visitas) ?? 0,
    clicsPorVista: tasaConversion(totales.clicsWhatsapp, totales.vistasProducto) ?? 0,
    ventasPorClic: tasaConversion(totales.ventas, totales.clicsWhatsapp) ?? 0,
  };
}

/** Valor máximo de una métrica de la serie (para escalar barras). */
export function maximoSerie(
  serie: readonly PuntoTrafico[],
  clave: keyof Omit<PuntoTrafico, "dia">,
): number {
  return serie.reduce((tope, puntoSerie) => Math.max(tope, puntoSerie[clave]), 0);
}

/** Porcentaje legible: `12,3 %` (o `—` si no hay base). */
export function formatearTasa(valor: number | null): string {
  if (valor == null || !Number.isFinite(valor)) return "—";
  return `${(valor * 100).toLocaleString("es-AR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} %`;
}

/** Día corto para el eje: `12/11`. */
export function etiquetaDia(dia: string): string {
  const [, mes, fecha] = dia.split("-");
  return mes && fecha ? `${fecha}/${mes}` : dia;
}

/** Duración legible: `45 s`, `2 min 05 s`, `1 h 10 min`. */
export function formatearDuracion(segundos: number | null | undefined): string {
  const total = Number.isFinite(Number(segundos))
    ? Math.max(0, Math.trunc(Number(segundos)))
    : 0;
  if (total < 60) return `${total} s`;
  const minutos = Math.floor(total / 60);
  const restantes = total % 60;
  if (minutos < 60) {
    return restantes > 0
      ? `${minutos} min ${String(restantes).padStart(2, "0")} s`
      : `${minutos} min`;
  }
  const horas = Math.floor(minutos / 60);
  const min = minutos % 60;
  return min > 0 ? `${horas} h ${min} min` : `${horas} h`;
}

/** RPCs de tráfico que usan el clasificador de errores del panel. */
const RPC_TRAFICO = [
  "trafico_catalogo_admin",
  "admin_trafico_saas",
  "admin_trafico_catalogo_global",
  "admin_trafico_negocio",
] as const;

/**
 * Clasifica errores de las RPC de tráfico.
 *
 * Devuelve true solo cuando el error indica que la función RPC llamada no
 * existe (PostgREST PGRST202 o PostgreSQL 42883 nombrando la RPC). Un error
 * interno del cuerpo —columna/relación inexistente, permiso o una función
 * auxiliar ausente— no es "falta SQL": debe mostrarse con su detalle real.
 */
export function esFaltaSql(
  mensaje: string,
  codigo?: string | null,
): boolean {
  const texto = String(mensaje ?? "");
  const code = String(codigo ?? "").trim().toUpperCase();
  const mencionaRpc = RPC_TRAFICO.some((rpc) =>
    texto.toLowerCase().includes(rpc),
  );

  // PostgREST no encontró la función en su schema cache.
  if (code === "PGRST202") return true;
  // PostgreSQL undefined_function: sólo si es la RPC de tráfico, no un helper.
  if (code === "42883") return mencionaRpc;
  // Errores de columna, tabla o permisos son fallas internas de la RPC.
  if (code === "42703" || code === "42P01" || code === "42501") return false;

  if (
    mencionaRpc &&
    /\bfunction\b[\s\S]*\b(does not exist|not found)\b/i.test(texto)
  ) {
    return true;
  }

  // Sin código útil, "could not find the function" es la firma de PostgREST.
  if (!code && /could not find the function/i.test(texto)) return true;

  return false;
}

/**
 * Extrae el motivo real de una RPC que respondió `{ ok: false, ... }`.
 *
 * No es una falta de SQL: la RPC existió, respondió y rechazó la operación
 * (por ejemplo `no_autorizado`). Devolver null si la respuesta no es un
 * `ok:false` reconocible para que el llamador use su mensaje genérico.
 */
export function mensajeRpcNoOk(valor: unknown): string | null {
  const cuerpo = raiz(valor);
  if (!cuerpo || cuerpo.ok !== false) return null;

  const motivo =
    texto(cuerpo.motivo) ?? texto(cuerpo.error) ?? "sin_motivo";
  const detalle = texto(cuerpo.detalle) ?? texto(cuerpo.message);
  const aclaracion =
    motivo === "no_autorizado"
      ? " Se requiere sesión de superadmin con AAL2."
      : "";
  const cabecera =
    motivo === "sin_motivo"
      ? "La RPC respondió ok=false."
      : `La RPC respondió ok=false: motivo ${motivo}.${aclaracion}`;

  return detalle && detalle !== motivo
    ? `${cabecera} Detalle: ${detalle}`
    : cabecera;
}
