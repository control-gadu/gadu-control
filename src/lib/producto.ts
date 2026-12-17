/**
 * Helpers puros de productos (Fase 10): SKU/código.
 *
 * El código es único por negocio y case-insensitive en la base; acá se
 * normaliza para mostrarlo y para dar un error claro antes de sincronizar.
 *
 * Fase 44: también vive acá la clonación de un producto (duplicar), porque es
 * una decisión pura y testeable: qué se copia, qué se limpia y cómo se arma el
 * nombre de la copia.
 */

/** Normaliza el SKU: sin espacios en los extremos y en mayúsculas. */
export function normalizarCodigo(valor: string | null | undefined): string | null {
  const codigo = (valor ?? "").trim();
  if (!codigo) return null;
  return codigo.toUpperCase();
}

/** ¿Otro producto del mismo negocio ya usa este código? (case-insensitive) */
export function codigoEnUso(
  productos: ReadonlyArray<{ id: string; codigo?: string | null }>,
  codigo: string | null | undefined,
  excluirId?: string | null,
): boolean {
  const buscado = normalizarCodigo(codigo)?.toLowerCase();
  if (!buscado) return false;
  return productos.some(
    (producto) =>
      producto.id !== excluirId &&
      (producto.codigo ?? "").trim().toLowerCase() === buscado,
  );
}

/* -------------------------------------------------------------------------- */
/* Visibilidad pública (Fase 56)                                              */
/* -------------------------------------------------------------------------- */

export type VisibilidadProducto = "visible" | "oculto" | "vencido";

/** Fecha local en formato `YYYY-MM-DD` (la que usa la base para `date`). */
export function fechaHoyLocal(ahora: Date = new Date()): string {
  const anio = ahora.getFullYear();
  const mes = String(ahora.getMonth() + 1).padStart(2, "0");
  const dia = String(ahora.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

/**
 * Fecha `YYYY-MM-DD` en UTC.
 *
 * Es la misma que usa `current_date` en Supabase (la base corre en UTC). Sirve
 * para que el panel de combos evalúe `oculto_hasta` igual que la RPC pública y
 * no haya diferencias cerca de la medianoche argentina.
 */
export function fechaHoyBaseDatos(ahora: Date = new Date()): string {
  return ahora.toISOString().slice(0, 10);
}

/**
 * Estado de visibilidad de un producto en el catálogo.
 *
 * - `oculto=false` (o ausente) → `visible`.
 * - `oculto=true` sin fecha (o con fecha inválida) → `oculto` indefinido.
 * - `oculto=true` con `oculto_hasta` futura → `oculto`.
 * - `oculto=true` con `oculto_hasta` vencida → `vencido` (se muestra otra vez).
 *
 * `hoy` es local (`YYYY-MM-DD`); comparar strings ISO es seguro.
 */
export function estadoVisibilidad(
  producto: { oculto?: boolean | null; oculto_hasta?: string | null } | null | undefined,
  hoy: string = fechaHoyLocal(),
): VisibilidadProducto {
  if (!producto?.oculto) return "visible";

  const hasta = String(producto.oculto_hasta ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return "oculto";

  return hasta > hoy ? "oculto" : "vencido";
}

export type VistaCatalogoProductos = "publicados" | "ocultos";

/** ¿La ocultación sigue vigente hoy? Un `oculto_hasta` vencido es visible. */
export function esProductoOcultoVigente(
  producto: { oculto?: boolean | null; oculto_hasta?: string | null } | null | undefined,
  hoy: string = fechaHoyLocal(),
): boolean {
  return estadoVisibilidad(producto, hoy) === "oculto";
}

/** Separa la vista principal de publicados de la vista de ocultos vigentes. */
export function filtrarProductosPorVista<
  T extends { oculto?: boolean | null; oculto_hasta?: string | null },
>(
  productos: readonly T[],
  vista: VistaCatalogoProductos,
  hoy: string = fechaHoyLocal(),
): T[] {
  return productos.filter((producto) =>
    vista === "ocultos"
      ? esProductoOcultoVigente(producto, hoy)
      : !esProductoOcultoVigente(producto, hoy),
  );
}

/** ¿Se muestra en el catálogo hoy? */
export function estaVisible(
  producto: { oculto?: boolean | null; oculto_hasta?: string | null } | null | undefined,
  hoy: string = fechaHoyLocal(),
): boolean {
  return estadoVisibilidad(producto, hoy) === "visible";
}

/**
 * Etiqueta corta para la lista de productos: `null` si está visible.
 * `Oculto` (indefinido) u `Oculto hasta dd/mm`.
 */
export function etiquetaVisibilidad(
  producto: { oculto?: boolean | null; oculto_hasta?: string | null } | null | undefined,
  hoy: string = fechaHoyLocal(),
): string | null {
  if (estadoVisibilidad(producto, hoy) === "visible") return null;

  const hasta = String(producto?.oculto_hasta ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return "Oculto";
  if (estadoVisibilidad(producto, hoy) === "vencido") return null;

  const [anio, mes, dia] = hasta.split("-");
  return `Oculto hasta ${dia}/${mes}`;
}

/* -------------------------------------------------------------------------- */
/* D8: estado de publicación y acción rápida                                  */
/* -------------------------------------------------------------------------- */

export type EstadoPublicacionProducto =
  | "publicado"
  | "oculto"
  | "sin_stock"
  | "pausado_plan"
  | "papelera";

/** Única acción rápida que puede resolverse sin salir del catálogo. */
export type AccionRapidaPublicacion = "mostrar";

export interface ResumenPublicacionProducto {
  estado: EstadoPublicacionProducto;
  /** Etiqueta corta para mostrar en la UI. */
  etiqueta: string;
  /** ¿Hoy se ve en el catálogo público? (misma regla que la vitrina). */
  visible: boolean;
  /**
   * Atajo seguro: sólo `mostrar` cuando el producto está oculto por Fase 56.
   * Pausado por plan y papelera tienen su flujo específico (no se fuerzan acá).
   */
  accionRapida: AccionRapidaPublicacion | null;
  /** Explicación cuando el estado no se resuelve con la acción rápida. */
  nota: string | null;
}

/**
 * D8: estado de publicación de un producto y si admite el atajo "Mostrar".
 *
 * Orden de prioridad: pausado por plan → papelera → oculto (F56) → sin stock
 * → publicado. `oculto_hasta` vencido cuenta como publicado (la ocultación ya
 * expiró). No mira precios, cuotas ni planes: solo visibilidad y stock.
 */
export function resumenPublicacionProducto(
  producto: {
    activo?: boolean | null;
    pausado_por_plan?: boolean | null;
    oculto?: boolean | null;
    oculto_hasta?: string | null;
    stock_actual?: number | null;
  },
  hoy: string = fechaHoyLocal(),
): ResumenPublicacionProducto {
  if (producto.pausado_por_plan === true) {
    return {
      estado: "pausado_plan",
      etiqueta: "Pausado por el plan",
      visible: false,
      accionRapida: null,
      nota: "Se reactiva desde Cuenta → Productos pausados.",
    };
  }
  if (producto.activo === false) {
    return {
      estado: "papelera",
      etiqueta: "En la papelera",
      visible: false,
      accionRapida: null,
      nota: "Se republica desde la vista Papelera de Productos.",
    };
  }
  if (estadoVisibilidad(producto, hoy) === "oculto") {
    return {
      estado: "oculto",
      etiqueta: "Oculto en el catálogo",
      visible: false,
      accionRapida: "mostrar",
      nota: null,
    };
  }
  const stock = Number(producto.stock_actual ?? 0);
  if (!Number.isFinite(stock) || Math.trunc(stock) <= 0) {
    return {
      estado: "sin_stock",
      etiqueta: "Sin stock",
      visible: false,
      accionRapida: null,
      nota: "Cuando repongas stock vuelve a mostrarse solo.",
    };
  }
  return {
    estado: "publicado",
    etiqueta: "Publicado",
    visible: true,
    accionRapida: null,
    nota: null,
  };
}

/** Clave de un problema de catálogo detectado en un producto. */
export type ClaveProblemaProducto =
  | "sin_precio"
  | "sin_categoria"
  | "stock_0"
  | "oculto"
  | "sin_imagen"
  | "sin_cuotas"
  | "cuotas_invalidas";

export interface ProblemaProducto {
  clave: ClaveProblemaProducto;
  etiqueta: string;
}

/**
 * Problemas de catálogo de un producto (D1).
 *
 * Los usa la bandeja "Revisar catálogo" y el modal de combos para avisar antes
 * de publicar. No bloquea: solo describe qué falta corregir.
 *
 * @param soloContado — `true` cuando el producto se marcó intencionalmente
 *   como "solo de contado". En ese caso no se reporta "sin_cuotas" ni
 *   "cuotas_invalidas".
 */
export function problemasProducto(producto: {
  precio_venta?: number | null;
  categoria?: string | null;
  stock_actual?: number | null;
  oculto?: boolean | null;
  oculto_hasta?: string | null;
  imagen_url?: string | null;
  imagenes?: string[] | null;
  cantidad_cuotas?: number | null;
  precio_cuotas?: number | null;
} | null | undefined, soloContado = false): ProblemaProducto[] {
  if (!producto) return [];
  const problemas: ProblemaProducto[] = [];
  const precio = Number(producto.precio_venta);
  const stock = Number(producto.stock_actual);

  if (!Number.isFinite(precio) || precio <= 0) {
    problemas.push({ clave: "sin_precio", etiqueta: "Sin precio" });
  }
  if (!String(producto.categoria ?? "").trim()) {
    problemas.push({ clave: "sin_categoria", etiqueta: "Sin categoría" });
  }
  if (!Number.isFinite(stock) || Math.trunc(stock) <= 0) {
    problemas.push({ clave: "stock_0", etiqueta: "Sin stock" });
  }
  if (estadoVisibilidad(producto) === "oculto") {
    problemas.push({ clave: "oculto", etiqueta: "Oculto" });
  }
  if (!tieneFotoProducto(producto)) {
    problemas.push({ clave: "sin_imagen", etiqueta: "Sin imagen" });
  }

  // Bloque 3 (B1a): el plan de cuotas es obligatorio salvo que sea solo de contado.
  if (!soloContado) {
    const cuotas = Number(producto.cantidad_cuotas);
    const monto = Number(producto.precio_cuotas);
    const cuotasValidas =
      Number.isInteger(cuotas) && cuotas >= 1 && cuotas <= 48 && cuotas > 0;
    const montoValido = Number.isFinite(monto) && monto > 0;

    if (!cuotasValidas || !montoValido) {
      problemas.push({ clave: "sin_cuotas", etiqueta: "Sin plan de cuotas" });
    } else if (Number.isFinite(precio) && precio > 0 && monto < precio) {
      problemas.push({
        clave: "cuotas_invalidas",
        etiqueta: "Plan de cuotas menor al contado",
      });
    }
  }

  return problemas;
}

/** ¿El producto ya tiene una foto cargada? (sólo flujo interno). */
export function tieneFotoProducto(
  producto: {
    imagen_url?: string | null;
    imagenes?: string[] | null;
  } | null | undefined,
): boolean {
  if (
    Array.isArray(producto?.imagenes) &&
    producto.imagenes.some((url) => String(url ?? "").trim().length > 0)
  ) {
    return true;
  }
  return String(producto?.imagen_url ?? "").trim().length > 0;
}

/** Productos que todavía no tienen foto (para el filtro "Faltan fotos"). */
export function productosSinFoto<
  T extends { imagen_url?: string | null; imagenes?: string[] | null },
>(productos: readonly T[]): T[] {
  return productos.filter((producto) => !tieneFotoProducto(producto));
}

/* -------------------------------------------------------------------------- */
/* Semáforo interno de fotos (Fase 63)                                        */
/* -------------------------------------------------------------------------- */

export type EstadoFoto = "rojo" | "amarillo" | "verde";
export type MotivoEstadoFoto =
  | "sin_foto"
  | "foto_previa"
  | "foto_actualizada"
  | "manual";

export interface ResultadoEstadoFoto {
  estado: EstadoFoto;
  motivo: MotivoEstadoFoto;
  manual: boolean;
}

export interface ProductoConSemaforoFoto {
  imagen_url?: string | null;
  imagenes?: string[] | null;
  foto_estado?: EstadoFoto | null;
  foto_actualizada_en?: string | null;
}

/**
 * Estado del semáforo de fotos (sólo editor interno):
 * - manual rojo/amarillo/verde gana siempre;
 * - sin foto → rojo;
 * - foto con `foto_actualizada_en` → verde;
 * - foto previa sin timestamp → amarillo.
 */
export function estadoFotoProducto(
  producto: ProductoConSemaforoFoto | null | undefined,
): ResultadoEstadoFoto {
  const manual = producto?.foto_estado;
  if (manual === "rojo" || manual === "amarillo" || manual === "verde") {
    return { estado: manual, motivo: "manual", manual: true };
  }
  if (!tieneFotoProducto(producto)) {
    return { estado: "rojo", motivo: "sin_foto", manual: false };
  }
  if (String(producto?.foto_actualizada_en ?? "").trim()) {
    return { estado: "verde", motivo: "foto_actualizada", manual: false };
  }
  return { estado: "amarillo", motivo: "foto_previa", manual: false };
}

export type FiltroFoto = "todas" | "sin_foto" | "revisar";

/** Filtro del editor interno: rojo (sin foto/urgente) o todo lo no verde. */
export function filtrarProductosPorFoto<
  T extends ProductoConSemaforoFoto,
>(productos: readonly T[], filtro: FiltroFoto): T[] {
  if (filtro === "todas") return [...productos];
  return productos.filter((producto) => {
    const { estado } = estadoFotoProducto(producto);
    return filtro === "sin_foto" ? estado === "rojo" : estado !== "verde";
  });
}

/* -------------------------------------------------------------------------- */
/* SKU automático (Fase 53 / F3)                                              */
/* -------------------------------------------------------------------------- */

/** Tope de largo del código generado. */
const MAX_CODIGO_AUTOMATICO = 24;

/**
 * Prefijo del código a partir de la categoría (o del nombre si no hay).
 *
 * Toma la primera palabra con letras/números, sin acentos ni símbolos, y usa
 * hasta 4 caracteres en mayúsculas. Ej.: "Calzado" → `CALZ`, "Diseño" → `DISEN`.
 */
export function prefijoCodigo(
  nombre: string | null | undefined,
  categoria: string | null | undefined,
): string {
  const base = nombreComparable(categoria) || nombreComparable(nombre);
  const palabra = base.split(" ").find((parte) => /[a-z0-9]/.test(parte)) ?? "";
  const limpio = palabra.replace(/[^a-z0-9]/g, "");
  return (limpio.slice(0, 4) || "PROD").toUpperCase();
}

/**
 * Código único sugerido: `PREFIJO-001`, `PREFIJO-002`, …
 *
 * Compara contra los códigos ya usados (sin distinguir mayúsculas) para no
 * repetir. Pensado para crear y para duplicar sin chocar con el original.
 */
export function codigoAutomatico(
  nombre: string | null | undefined,
  categoria: string | null | undefined,
  existentes: ReadonlyArray<{ codigo?: string | null }> = [],
): string {
  const prefijo = prefijoCodigo(nombre, categoria);
  const usados = new Set(
    existentes
      .map((producto) => normalizarCodigo(producto.codigo)?.toLowerCase())
      .filter((codigo): codigo is string => Boolean(codigo)),
  );

  for (let numero = 1; numero <= 999; numero += 1) {
    const candidato = `${prefijo}-${String(numero).padStart(3, "0")}`;
    if (!usados.has(candidato.toLowerCase())) return candidato;
  }

  // Salida de emergencia: nunca devuelve un código vacío.
  return `${prefijo}-${String(Date.now()).slice(-6)}`.slice(
    0,
    MAX_CODIGO_AUTOMATICO,
  );
}

/* -------------------------------------------------------------------------- */
/* Duplicar producto (Fase 44)                                                */
/* -------------------------------------------------------------------------- */

/** Sufijo que puso una copia previa: " (copia)", " (copia 2)", " (copy 3)"… */
const SUFIJO_COPIA = / \((?:copia|copy)(?: \d+)?\)$/i;

/** Tope de seguridad para no encadenar sufijos sin fin. */
const MAX_INTENTOS_COPIA = 50;

/** Largo máximo del nombre resultante (mismo criterio que el editor). */
const MAX_NOMBRE_COPIA = 140;

/** Nombre normalizado para comparar sin acentos ni mayúsculas. */
function nombreComparable(valor: string | null | undefined): string {
  return (valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Nombre para la copia: `"Vestido (copia)"`, `"Vestido (copia 2)"`…
 *
 * - Si el producto ya era una copia, se le quita el sufijo antes de numerar
 *   (duplicar una copia no apila `(copia) (copia)`).
 * - Se compara contra los nombres existentes normalizados (sin acentos ni
 *   mayúsculas), así no se repite un nombre ya usado.
 */
export function nombreCopia(
  nombre: string,
  existentes: ReadonlyArray<{ nombre: string }> = [],
): string {
  const original = (nombre ?? "").trim() || "Producto";
  const raiz = original.replace(SUFIJO_COPIA, "").trim() || original;
  const usados = new Set(existentes.map((producto) => nombreComparable(producto.nombre)));

  const armar = (numero: number): string => {
    const sufijo = numero <= 1 ? " (copia)" : ` (copia ${numero})`;
    const espacio = Math.max(1, MAX_NOMBRE_COPIA - sufijo.length);
    const base = raiz.slice(0, espacio).trim() || "Producto";
    return `${base}${sufijo}`;
  };

  for (let numero = 1; numero <= MAX_INTENTOS_COPIA; numero += 1) {
    const candidato = armar(numero);
    if (!usados.has(nombreComparable(candidato))) return candidato;
  }
  return armar(MAX_INTENTOS_COPIA + 1);
}

/** Lo mínimo que se necesita del producto original para clonarlo. */
export interface ProductoOrigen {
  nombre: string;
  categoria?: string | null;
  descripcion?: string | null;
  codigo?: string | null;
  variantes?: Array<{ color: string; imagen?: string | null }>;
  etiquetas?: string[];
  guia_talles?: string | null;
  precio_venta: number;
  precio_oferta?: number | null;
  precio_cuotas?: number | null;
  cantidad_cuotas?: number | null;
  precio_costo: number;
  stock_actual: number;
  imagen_url?: string | null;
}

/**
 * Datos para crear la copia (mismo contrato que `ProductoInput`).
 *
 * Decisión de negocio:
 * - **SKU vacío**: la copia no hereda un código que ya identifica al original
 *   (el índice único por negocio lanzaría 23505 al sincronizar).
 * - **Stock 0**: una copia no es inventario físico; el stock se carga a mano.
 * - **Costo**: sólo la dueña lo conserva; para cualquier otro rol va en 0.
 * - **Slug**: no se envía; lo genera el trigger del servidor.
 */
export interface CopiaProductoInput {
  nombre: string;
  categoria: string;
  codigo: string | null;
  descripcion: string | null;
  variantes: Array<{ color: string; imagen?: string | null }>;
  etiquetas: string[];
  guia_talles: string | null;
  precio_venta: number;
  precio_oferta: number | null;
  precio_cuotas: number | null;
  cantidad_cuotas: number | null;
  precio_costo: number;
  stock_actual: number;
  imagen_url: string | null;
}

/** Número saneado no negativo (precios nunca quedan en NaN). */
function monto(valor: number | null | undefined): number {
  return typeof valor === "number" && Number.isFinite(valor) && valor > 0
    ? valor
    : 0;
}

/**
 * Arma los datos de la copia de un producto.
 *
 * Copia todo lo comercial (categoría, descripción, precios, plan de cuotas,
 * oferta, variantes, etiquetas, guía de talles e imagen) y limpia lo que no
 * puede repetirse (SKU) o no corresponde (stock).
 */
export function construirCopiaProducto(
  producto: ProductoOrigen,
  existentes: ReadonlyArray<{ nombre: string; codigo?: string | null }> = [],
  opciones: { esAdmin: boolean; conCodigo?: boolean } = { esAdmin: false },
): CopiaProductoInput {
  const variantes = (producto.variantes ?? []).map((variante) => ({
    color: variante.color,
    imagen: variante.imagen ?? null,
  }));
  const categoria = (producto.categoria ?? "").trim() || "General";

  return {
    nombre: nombreCopia(producto.nombre, existentes),
    categoria,
    // F3: la copia puede nacer con un SKU único (nunca el del original).
    codigo: opciones.conCodigo
      ? codigoAutomatico(producto.nombre, categoria, existentes)
      : null,
    descripcion: producto.descripcion ?? null,
    variantes,
    etiquetas: [...(producto.etiquetas ?? [])],
    guia_talles: producto.guia_talles ?? null,
    precio_venta: monto(producto.precio_venta),
    precio_oferta: producto.precio_oferta ?? null,
    precio_cuotas: producto.precio_cuotas ?? null,
    cantidad_cuotas: producto.cantidad_cuotas ?? null,
    // Sólo la dueña conserva el costo; para el resto va en 0 (y el trigger F19
    // lo vuelve a forzar del lado del servidor).
    precio_costo: opciones.esAdmin ? monto(producto.precio_costo) : 0,
    stock_actual: 0,
    imagen_url: producto.imagen_url ?? null,
  };
}
