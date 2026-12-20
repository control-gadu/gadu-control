import {
  formatDateShort,
  formatDateTime,
  formatMoney,
  formatPhone,
  todayISO,
  whatsappPhone,
} from "@/lib/format";
import {
  cuotasPendientes,
  esCuotaParcial,
  resumenComprobantePago,
  totalSaldoPendiente,
  type CuotaEstadoCuenta,
} from "@/lib/estadoCuenta";
import { getAccesoActual } from "@/lib/accesoActual";
import {
  aplicarIdentidadComprobante,
  identidadDeAcceso,
  inicialesNegocio as inicialesDe,
} from "@/lib/identidadNegocio";
import { MARCA_AGUA } from "@/lib/marcaAgua";
import { escalaParaCaptura } from "@/lib/receiptEscala";

/**
 * Marca de rendimiento best-effort para diagnosticar la latencia del recibo.
 * No falla en SSR ni si `performance.mark` no está disponible.
 */
function marcarRecibo(nombre: string): void {
  try {
    if (
      typeof performance !== "undefined" &&
      typeof performance.mark === "function"
    ) {
      performance.mark(nombre);
    }
  } catch {
    /* diagnóstico best-effort: nunca debe romper el comprobante */
  }
}

/** Identidad del negocio activo (Fase 5), si hay sesión resuelta. */
function identidadDelNegocio() {
  const acceso = getAccesoActual();
  if (!acceso?.negocioId) return null;
  return identidadDeAcceso(acceso);
}

/**
 * La cabecera del comprobante es del NEGOCIO, nunca del perfil de quien cobra.
 * Si la app tiene acceso resuelto, sus datos pisan lo que haya pasado la
 * pantalla (empleada/revendedora incluida).
 */
function conIdentidadDelNegocio(
  data: ReciboData & { tipo: TipoComprobante },
): ReciboData & { tipo: TipoComprobante } {
  return aplicarIdentidadComprobante(data, identidadDelNegocio());
}

/**
 * Generador de comprobantes (boletas) premium.
 *
 * IMPORTANTE (fix de generación de imágenes):
 * `crearHTML` devuelve SOLO el fragmento visible (el <div> raíz del ticket),
 * nunca un documento HTML completo. Si se inyecta `<!DOCTYPE html><html><head>…`
 * dentro de un contenedor, el navegador deja <meta>/<style> como hermanos y
 * `firstElementChild` termina siendo un <meta> invisible: html2canvas captura
 * un nodo de 0×0 px y la imagen sale vacía. Por eso ahora capturamos el div
 * por id, nunca `firstElementChild`.
 */

export type TipoComprobante =
  | "pago"
  | "estado_de_cuenta"
  | "estado_cuenta"
  | "venta_inicial"
  | "cta_cancelada"
  | "catalogo"
  | "pagos";

export interface ReciboData {
  nombreNegocio?: string;
  clienteNombre: string;
  clienteTelefono?: string | null;
  numeroCuota?: number;
  totalCuotas?: number;
  montoPagado: number;
  fechaPago: string | Date;
  metodoPago: string;
  saldoRestante?: number;
  comprobanteId: string;
  producto?: string;
  totalVenta?: number;
  saldoVentaTotal?: number;
  /** Suma de lo ya abonado (para el estado de cuenta). */
  totalAbonado?: number;
  notas?: string;
  /** Datos del negocio/perfil que se imprimen en el comprobante. */
  negocioTelefono?: string | null;
  negocioEmail?: string | null;
  negocioDireccion?: string | null;
  /** Foto de perfil como data URL. */
  negocioFoto?: string | null;
  vendedorNombre?: string | null;
  cuotas?: CuotaEstadoCuenta[];
  /** Catálogo de productos disponibles. */
  productos?: Array<{ nombre: string; precio: number; stock?: number }>;
  /** Resumen de pagos realizados. */
  pagos?: Array<{
    fecha: string;
    monto: number;
    metodo?: string;
    cuota?: number;
    producto?: string;
  }>;
}

/* -------------------------------------------------------------------------- */
/* Paleta del comprobante                                                      */
/* -------------------------------------------------------------------------- */

/**
 * El comprobante ya no tiene temas propios: usa el tema global activo.
 *
 * Leemos las variables CSS resueltas de <html> en el momento de generar. Así
 * el papel, la tarjeta, la tinta, el acento y la tipografía coinciden con lo
 * que la persona ve en la app, tanto en modo día como en modo noche.
 */
interface PaletaRecibo {
  fondo: string;
  tarjeta: string;
  borde: string;
  texto: string;
  textoSuave: string;
  acento: string;
  acentoSuave: string;
  peligro: string;
  exito: string;
  sombra: string;
  radio: number;
  fuenteTitulo: string;
  fuenteCuerpo: string;
}

const FUENTE_SERIF = "Georgia, 'Times New Roman', serif";
const FUENTE_SANS =
  "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

const PALETA_FALLBACK: PaletaRecibo = {
  fondo: "rgb(244, 241, 233)",
  tarjeta: "rgb(252, 250, 245)",
  borde: "rgb(221, 214, 199)",
  texto: "rgb(25, 23, 18)",
  textoSuave: "rgb(87, 83, 74)",
  acento: "rgb(12, 92, 70)",
  acentoSuave: "rgb(228, 238, 231)",
  peligro: "rgb(156, 43, 32)",
  exito: "rgb(12, 92, 70)",
  sombra: "0 6px 20px rgba(25, 23, 18, 0.08)",
  radio: 16,
  fuenteTitulo: FUENTE_SERIF,
  fuenteCuerpo: FUENTE_SANS,
};

/** Convierte "#RRGGBB" o "r g b" a "r, g, b". */
function tripaDeColor(valor: string, respaldo: string): string {
  const limpio = valor.trim();
  if (!limpio) return respaldo;

  const hex = /^#([0-9a-f]{6})$/i.exec(limpio);
  if (hex) {
    const numero = parseInt(hex[1], 16);
    return `${(numero >> 16) & 255}, ${(numero >> 8) & 255}, ${numero & 255}`;
  }

  const partes = limpio.split(/[\s/]+/).filter(Boolean).slice(0, 3);
  if (partes.length === 3) {
    const numeros = partes.map((parte) => {
      const n = Number(parte.replace("%", ""));
      return parte.endsWith("%") ? Math.round(n * 2.55) : Math.round(n);
    });
    if (numeros.every((n) => Number.isFinite(n))) return numeros.join(", ");
  }

  return respaldo;
}

/** Normaliza una variable CSS a un color inline que html2canvas entienda. */
function colorDeVariable(valor: string, respaldo: string): string {
  const limpio = valor.trim();
  if (!limpio) return respaldo;
  if (/^(rgb|hsl|#)/i.test(limpio)) return limpio;
  return `rgb(${tripaDeColor(limpio, "25, 23, 18")})`;
}

function leerVariable(estilos: CSSStyleDeclaration, nombre: string): string {
  return estilos.getPropertyValue(nombre).trim();
}

/** Lee la paleta completa del tema global activo en <html>. */
function leerPaletaRecibo(): PaletaRecibo {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return PALETA_FALLBACK;
  }

  const estilos = window.getComputedStyle(document.documentElement);
  const paperTripa = tripaDeColor(
    leerVariable(estilos, "--paper"),
    "244, 241, 233",
  );
  const [paperR, paperG, paperB] = paperTripa.split(",").map(Number);
  const esOscuro =
    (paperR * 0.299 + paperG * 0.587 + paperB * 0.114) / 255 < 0.55;
  const inkTripa = tripaDeColor(
    leerVariable(estilos, "--ink"),
    "25, 23, 18",
  );

  return {
    fondo: colorDeVariable(leerVariable(estilos, "--paper"), PALETA_FALLBACK.fondo),
    tarjeta: colorDeVariable(
      leerVariable(estilos, "--surface"),
      PALETA_FALLBACK.tarjeta,
    ),
    borde: colorDeVariable(leerVariable(estilos, "--line"), PALETA_FALLBACK.borde),
    texto: colorDeVariable(leerVariable(estilos, "--ink"), PALETA_FALLBACK.texto),
    textoSuave: colorDeVariable(
      leerVariable(estilos, "--ink-2"),
      PALETA_FALLBACK.textoSuave,
    ),
    acento: colorDeVariable(
      leerVariable(estilos, "--accent"),
      PALETA_FALLBACK.acento,
    ),
    acentoSuave: colorDeVariable(
      leerVariable(estilos, "--accent-soft"),
      PALETA_FALLBACK.acentoSuave,
    ),
    peligro: colorDeVariable(
      leerVariable(estilos, "--danger"),
      PALETA_FALLBACK.peligro,
    ),
    exito: colorDeVariable(
      leerVariable(estilos, "--success"),
      PALETA_FALLBACK.exito,
    ),
    sombra: esOscuro
      ? "0 8px 28px rgba(0, 0, 0, 0.45)"
      : `0 6px 20px rgba(${inkTripa}, 0.08)`,
    radio: 16,
    fuenteTitulo:
      leerVariable(estilos, "--receipt-display") ||
      leerVariable(estilos, "--font-display") ||
      FUENTE_SERIF,
    fuenteCuerpo:
      leerVariable(estilos, "--receipt-body") ||
      leerVariable(estilos, "--font-sans") ||
      FUENTE_SANS,
  };
}

const ANCHO = 500;
const RECEIPT_ID = "pm-receipt";

/**
 * Escala de captura: 2× en móvil para que el preview aparezca rápido, 3–4× en
 * escritorio. La lógica vive en `receiptEscala.ts` para poder testearla.
 */

/** id del nodo raíz que html2canvas debe capturar. */
export const RECEIPT_ELEMENT_ID = RECEIPT_ID;

function fechaISO(fecha: string | Date): string {
  return fecha instanceof Date ? fecha.toISOString() : fecha;
}

function escapeHtml(text: string): string {
  // Evita inyección y caracteres que rompen el layout del ticket.
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Quita acentos para nombres de archivo estables. */
function slug(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .toLowerCase();
}

function deduplicarProductos(producto?: string): string {
  if (!producto) return "";
  const partes = producto
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return Array.from(new Set(partes)).join(", ");
}

/** Construye SOLO el fragmento visible del comprobante (sin html/head/body). */
export function crearHTML(data: ReciboData & { tipo: TipoComprobante }): string {
  const paleta = leerPaletaRecibo();
  const FONDO = paleta.fondo;
  const BLANCO = paleta.tarjeta;
  const TEXTO = paleta.texto;
  const DORADO = paleta.acento;
  const BORDE = paleta.borde;
  const GRIS_CLARO = paleta.textoSuave;
  const SERIF = paleta.fuenteTitulo;
  const SANS = paleta.fuenteCuerpo;

  // Aceptamos el alias viejo "estado_cuenta" para que nunca caiga en el
  // comprobante de venta ("Venta Registrada").
  const tipo: TipoComprobante =
    data.tipo === "estado_cuenta" ? "estado_de_cuenta" : data.tipo;

  const nombre = escapeHtml(data.clienteNombre || "Cliente");
  const negocio = escapeHtml(data.nombreNegocio || "GADU Control");
  // Monograma del negocio cuando no hay logo (nunca las iniciales del perfil).
  const iniciales = escapeHtml(inicialesDe(data.nombreNegocio || "GADU Control"));
  const comprobanteId = escapeHtml(data.comprobanteId.slice(0, 12).toUpperCase());
  const fecha = escapeHtml(formatDateTime(fechaISO(data.fechaPago)));
  const metodo = escapeHtml((data.metodoPago || "EFECTIVO").toUpperCase());
  const producto = escapeHtml(deduplicarProductos(data.producto));
  const monto = formatMoney(data.montoPagado);
  const totalVenta = formatMoney(data.totalVenta ?? 0);
  const pagoResumen = resumenComprobantePago({
    saldoCuotaRestante: data.saldoRestante,
    saldoVentaTotal: data.saldoVentaTotal,
    numeroCuota: data.numeroCuota,
    totalCuotas: data.totalCuotas,
    cuotas: data.cuotas,
  });
  const saldoColor =
    (pagoResumen.saldoVenta ?? 0) > 0.01 || (!pagoResumen.cuotaSaldada)
      ? paleta.peligro
      : paleta.exito;

  // Estado de cuenta: solo cuotas con saldo y suma real de lo pendiente.
  const cuotasEstado = cuotasPendientes(data.cuotas);
  const totalEstado = totalSaldoPendiente(
    data.cuotas,
    data.saldoRestante ?? data.saldoVentaTotal ?? 0,
  );

  const negocioTelefono = data.negocioTelefono
    ? escapeHtml(formatPhone(data.negocioTelefono))
    : "";
  const negocioEmail = data.negocioEmail ? escapeHtml(data.negocioEmail) : "";
  const negocioDireccion = data.negocioDireccion ? escapeHtml(data.negocioDireccion) : "";
  const vendedor = data.vendedorNombre ? escapeHtml(data.vendedorNombre) : "";
  // Solo data URLs o URLs http(s); si viene basura, se usa el monograma PM.
  const fotoPerfil =
    data.negocioFoto && /^(data:image\/|https?:\/\/)/i.test(data.negocioFoto)
      ? escapeHtml(data.negocioFoto)
      : "";

  // Título y monto principal según tipo de comprobante.
  let tituloTarjeta: string;
  let labelMonto: string;
  let montoPrincipal: string;

  switch (tipo) {
    case "pago":
      tituloTarjeta = "Pago Recibido";
      labelMonto = "MONTO ABONADO";
      montoPrincipal = monto;
      break;
    case "estado_de_cuenta":
      tituloTarjeta = "Estado de Cuenta";
      labelMonto = "SALDO PENDIENTE";
      montoPrincipal =
        totalEstado > 0.01 ? formatMoney(totalEstado) : "SIN SALDO";
      break;
    case "cta_cancelada":
      tituloTarjeta = "Cuenta Cancelada";
      labelMonto = "TOTAL";
      montoPrincipal = totalVenta;
      break;
    case "catalogo":
      tituloTarjeta = "Catálogo disponible";
      labelMonto = "PRODUCTOS";
      montoPrincipal = String(data.productos?.length ?? 0);
      break;
    case "pagos":
      tituloTarjeta = "Pagos realizados";
      labelMonto = "TOTAL COBRADO";
      montoPrincipal = formatMoney(
        (data.pagos ?? []).reduce((suma, pago) => suma + pago.monto, 0),
      );
      break;
    default:
      tituloTarjeta = "Venta Registrada";
      labelMonto = "TOTAL VENTA";
      montoPrincipal = totalVenta;
  }

  const bloques: Array<{ label: string; value: string }> = [];

  bloques.push({ label: labelMonto, value: montoPrincipal });

  if (tipo === "catalogo") {
    const productos = data.productos ?? [];
    productos.slice(0, 14).forEach((item) => {
      bloques.push({
        label: "",
        value: `${item.nombre} — ${formatMoney(item.precio)}${
          item.stock !== undefined ? ` · ${item.stock} disp.` : ""
        }`,
      });
    });
    if (productos.length > 14) {
      bloques.push({ label: "", value: `+ ${productos.length - 14} productos más` });
    }
    bloques.push({ label: "ACTUALIZADO", value: fecha });
    bloques.push({ label: "COMPROBANTE", value: comprobanteId });
  } else if (tipo === "pagos") {
    bloques.push({ label: "CLIENTE", value: nombre });
    const pagos = data.pagos ?? [];
    pagos.slice(0, 12).forEach((pago) => {
      bloques.push({
        label: "",
        value: `${formatDateShort(pago.fecha)} · ${formatMoney(pago.monto)}${
          pago.metodo ? ` · ${pago.metodo}` : ""
        }${pago.cuota ? ` · cuota ${pago.cuota}` : ""}`,
      });
    });
    if (pagos.length > 12) {
      bloques.push({ label: "", value: `+ ${pagos.length - 12} pagos más` });
    }
    bloques.push({ label: "COMPROBANTE", value: comprobanteId });
  } else {
    bloques.push({ label: "CLIENTE", value: nombre });

    if (tipo === "estado_de_cuenta" && (data.totalAbonado ?? 0) > 0.009) {
      bloques.push({
        label: "TOTAL ABONADO",
        value: formatMoney(data.totalAbonado ?? 0),
      });
    }

    if (producto) bloques.push({ label: "DETALLE", value: producto });

    if (tipo === "pago" && data.numeroCuota && data.totalCuotas) {
      bloques.push({
        label: "CUOTA",
        value: `${data.numeroCuota} de ${data.totalCuotas} · ${
          pagoResumen.cuotaSaldada ? "saldada" : "parcial"
        }`,
      });
      if (pagoResumen.saldoVenta !== null) {
        bloques.push({
          label: "SALDO DE LA VENTA",
          value:
            pagoResumen.saldoVenta <= 0.01
              ? "Venta saldada"
              : `${formatMoney(pagoResumen.saldoVenta)}${
                  pagoResumen.cuotasRestantes !== null
                    ? ` · restan ${pagoResumen.cuotasRestantes} cuota${
                        pagoResumen.cuotasRestantes === 1 ? "" : "s"
                      }`
                    : ""
                }`,
        });
      }
    }

    bloques.push({ label: "FECHA", value: fecha });

    // El método solo tiene sentido en un pago; en el resto es la condición.
    if (tipo === "pago") {
      bloques.push({ label: "MÉTODO", value: metodo });
    } else if (tipo === "venta_inicial" || tipo === "cta_cancelada") {
      bloques.push({ label: "CONDICIÓN", value: metodo });
    }

    bloques.push({ label: "COMPROBANTE", value: comprobanteId });
  }

  // Estado de cuenta: SOLO cuotas pendientes o parciales. Las pagadas no se
  // listan y el monto principal ya es la suma real de esos saldos.
  if (tipo === "estado_de_cuenta") {
    if (cuotasEstado.length === 0) {
      bloques.push({ label: "CRONOGRAMA", value: "Sin cuotas pendientes" });
    } else {
      const vistas = new Set<string>();
      cuotasEstado.slice(0, 6).forEach((cuota) => {
        const key = `${cuota.numero}-${cuota.fecha_vencimiento}-${cuota.saldo}`;
        if (vistas.has(key)) return;
        vistas.add(key);
        bloques.push({
          label: vistas.size === 1 ? "CRONOGRAMA" : "",
          value: `Cuota ${cuota.numero}: ${formatMoney(cuota.saldo ?? 0)} · ${formatDateShort(
            cuota.fecha_vencimiento,
          )}${esCuotaParcial(cuota) ? " · parcial" : ""}${
            cuota.producto ? ` · ${cuota.producto}` : ""
          }`,
        });
      });
      if (cuotasEstado.length > 6) {
        bloques.push({
          label: "",
          value: `+ ${cuotasEstado.length - 6} cuotas pendientes más`,
        });
      }
    }
  }

  // Cronograma del plan de cuotas en la boleta inicial (todas las cuotas).
  if (tipo === "venta_inicial" && data.cuotas?.length) {
    const vistas = new Set<string>();
    const cuotasVisibles = data.cuotas.slice(0, 8);
    cuotasVisibles.forEach((c) => {
      const key = `${c.numero}-${c.monto}`;
      if (vistas.has(key)) return;
      vistas.add(key);
      bloques.push({
        label: vistas.size === 1 ? "CRONOGRAMA" : "",
        value: `Cuota ${c.numero}: ${formatMoney(c.monto)} · ${formatDateShort(c.fecha_vencimiento)}`,
      });
    });
    const restantes = data.cuotas.length - cuotasVisibles.length;
    if (restantes > 0) {
      bloques.push({
        label: "",
        value: `+ ${restantes} cuota${restantes === 1 ? "" : "s"} más`,
      });
    }
  }

  const bloquesHTML = bloques
    .map(
      (b) => `
      <div style="display:block;width:100%;margin-bottom:18px;text-align:left;">
        ${
          b.label
            ? `<div style="font-family:${SANS};font-size:10px;font-weight:600;color:${DORADO};text-transform:uppercase;letter-spacing:0.08em;line-height:1.2;margin-bottom:6px;">${escapeHtml(
                b.label
              )}</div>`
            : ""
        }
        <div style="font-family:${SERIF};font-size:16px;color:${TEXTO};line-height:1.4;word-break:break-word;">${escapeHtml(
          b.value
        )}</div>
      </div>`
    )
    .join("");

  const saldoHTML =
    tipo === "pago" &&
    (data.saldoRestante !== undefined || data.saldoVentaTotal !== undefined)
      ? `
      <div style="display:block;width:100%;margin-top:22px;padding-top:16px;border-top:1px solid ${BORDE};text-align:center;">
        <div style="font-family:${SERIF};font-size:14px;font-weight:600;color:${saldoColor};line-height:1.4;">${escapeHtml(
          pagoResumen.textoCuota
        )}</div>
        <div style="font-family:${SERIF};font-size:14px;font-weight:600;color:${saldoColor};line-height:1.4;margin-top:4px;">${escapeHtml(
          pagoResumen.textoSaldo
        )}</div>
      </div>`
      : "";

  const notasHTML = data.notas?.trim()
    ? `
      <div style="display:block;width:100%;margin-top:16px;padding-top:12px;border-top:1px solid ${BORDE};text-align:center;">
        <div style="font-family:${SANS};font-size:12px;color:${GRIS_CLARO};line-height:1.5;">${escapeHtml(
          data.notas.trim()
        )}</div>
      </div>`
    : "";

  const footerHTML = `
    <div style="display:flex;flex-direction:row;justify-content:space-between;align-items:flex-start;width:100%;margin-top:24px;padding-top:16px;border-top:1px solid ${BORDE};font-family:${SANS};font-size:11px;color:${GRIS_CLARO};line-height:1.6;">
      <div style="text-align:left;">
        <div style="font-weight:600;color:${TEXTO};">${negocio}</div>
        ${vendedor ? `<div style="color:${TEXTO};">${vendedor}</div>` : ""}
      </div>
      <div style="text-align:right;">
        ${negocioTelefono ? `<div style="color:${DORADO};margin-bottom:2px;">${negocioTelefono}</div>` : ""}
        ${negocioEmail ? `<div>${negocioEmail}</div>` : ""}
        ${negocioDireccion ? `<div>${negocioDireccion}</div>` : ""}
        <div style="margin-top:8px;font-size:10px;color:${GRIS_CLARO};opacity:0.75;letter-spacing:0.04em;">${MARCA_AGUA}</div>
      </div>
    </div>`;

  const saludo =
    tipo === "catalogo"
      ? "Catálogo disponible"
      : tipo === "pagos"
        ? "Pagos realizados"
        : `¡Hola ${nombre}!`;
  const subtitulo =
    tipo === "catalogo"
      ? "Productos y precios"
      : tipo === "pagos"
        ? "Resumen de pagos"
        : tipo === "estado_de_cuenta"
          ? "Resumen de deuda"
          : "Tu comprobante está listo";

  // Nodo raíz único y capturable. Todo el contenido va dentro.
  return `
    <div id="${RECEIPT_ID}" style="width:${ANCHO}px;box-sizing:border-box;padding:40px;background:${FONDO};font-family:${SANS};color:${TEXTO};-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:geometricPrecision;">
      <div style="text-align:center;margin-bottom:20px;">
        <div style="width:72px;height:72px;border-radius:50%;background-color:${paleta.acentoSuave};border:1px solid ${BORDE};margin:0 auto 16px auto;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.05);${
          fotoPerfil
            ? `background-image:url('${fotoPerfil}');background-size:contain;background-position:center;background-repeat:no-repeat;`
            : `display:inline-flex;align-items:center;justify-content:center;`
        }">
          ${
            fotoPerfil
              ? ""
              : `<span style="font-family:${SERIF};font-size:18px;font-weight:700;color:${DORADO};">${iniciales}</span>`
          }
        </div>
        <h1 style="font-family:${SERIF};font-size:24px;font-weight:700;color:${TEXTO};margin:0 0 8px 0;line-height:1.3;word-break:break-word;">${saludo}</h1>
        <p style="font-family:${SANS};font-size:13px;color:${GRIS_CLARO};margin:0;line-height:1.4;">${subtitulo}</p>
      </div>

      <div style="background:${BLANCO};border-radius:${paleta.radio}px;padding:30px;box-shadow:${paleta.sombra};border:1px solid ${BORDE};">
        <div style="font-family:${SERIF};font-size:20px;font-weight:700;color:${TEXTO};margin-bottom:22px;line-height:1.3;text-align:left;">${tituloTarjeta}</div>
        <div style="width:100%;">${bloquesHTML}</div>
        ${saldoHTML}
        ${notasHTML}
      </div>

      ${footerHTML}
    </div>`;
}

/** Opciones tipadas de html2canvas (html2canvas 1.4 trae sus propios tipos). */
type Html2CanvasFn = (
  element: HTMLElement,
  options?: {
    scale?: number;
    useCORS?: boolean;
    logging?: boolean;
    backgroundColor?: string;
    allowTaint?: boolean;
    imageTimeout?: number;
    width?: number;
    height?: number;
    windowWidth?: number;
    windowHeight?: number;
  }
) => Promise<HTMLCanvasElement>;

/**
 * Carga html2canvas con un reintento.
 *
 * En la primera visita el service worker todavía se está instalando y el
 * `import()` dinámico puede fallar con "Loading chunk N failed". Reintentar una
 * vez, dejando pasar un tick, evita que el usuario pierda el comprobante por una
 * carrera del precache.
 */
async function cargarHtml2Canvas(): Promise<Html2CanvasFn> {
  const importar = async (): Promise<Html2CanvasFn> => {
    const modulo = await import("html2canvas");
    return (modulo.default ?? modulo) as unknown as Html2CanvasFn;
  };

  try {
    return await importar();
  } catch (error) {
    await new Promise((resolve) => setTimeout(resolve, 600));
    try {
      return await importar();
    } catch {
      throw error;
    }
  }
}

/**
 * Adelanta la descarga del chunk de html2canvas mientras el modal espera
 * fuentes/logo. El error se ignora: la generación real vuelve a intentarlo y
 * reporta el fallo en su propio flujo.
 */
export function precargarHtml2Canvas(): void {
  void cargarHtml2Canvas().catch(() => undefined);
}

/**
 * Espera las fuentes con un techo. `document.fonts.ready` puede quedarse
 * pendiente si una fuente remota nunca carga; el comprobante se puede generar
 * igual con la fuente de respaldo.
 */
async function esperarFuentes(ms = 1_200): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.ready) return;
  await Promise.race([
    document.fonts.ready.catch(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ]);
}

/** Espera una imagen remota sin bloquear la generación para siempre. */
function esperarImagen(src: string, ms = 2_500): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof Image === "undefined") {
      resolve();
      return;
    }

    const imagen = new Image();
    let terminado = false;
    const terminar = () => {
      if (terminado) return;
      terminado = true;
      clearTimeout(timer);
      imagen.onload = null;
      imagen.onerror = null;
      resolve();
    };
    const timer = setTimeout(terminar, ms);

    if (/^https?:\/\//i.test(src)) imagen.crossOrigin = "anonymous";
    imagen.onload = terminar;
    imagen.onerror = terminar;
    imagen.src = src;
    if (imagen.complete) terminar();
  });
}

/** Espera las <img> internas con un techo chico; si falla, se captura igual. */
async function esperarImagenesDelNodo(nodo: HTMLElement, ms = 2_000): Promise<void> {
  await Promise.race([
    Promise.all(
      Array.from(nodo.querySelectorAll("img")).map((img) =>
        img.complete
          ? img.decode().catch(() => undefined)
          : new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            }),
      ),
    ),
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  ]);
}

/**
 * Genera la imagen PNG del comprobante.
 *
 * Estrategia a prueba de fallos:
 * 1) Inyecta el fragmento en un contenedor fuera de pantalla.
 * 2) Localiza el nodo raíz por id (nunca `firstElementChild`).
 * 3) Mide el nodo y captura con html2canvas.
 * 4) Limpia siempre el contenedor.
 */
export async function generarImagenRecibo(
  data: ReciboData & { tipo: TipoComprobante },
): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("El comprobante solo se puede generar en el navegador.");
  }

  marcarRecibo("recibo:inicio");

  // Identidad del negocio: nombre, teléfono y logo salen del negocio activo.
  data = conIdentidadDelNegocio(data);

  // Se lee en el momento de generar: si la persona cambió el tema, la tarjeta
  // sale con el papel, la tinta y el acento del tema activo.
  const paleta = leerPaletaRecibo();

  // Contenedor fuera del flujo y del viewport, pero con ancho definido.
  const contenedor = document.createElement("div");
  contenedor.setAttribute("data-receipt-host", "true");
  Object.assign(contenedor.style, {
    position: "absolute",
    top: "0",
    left: "-10000px",
    width: `${ANCHO}px`,
    pointerEvents: "none",
    zIndex: "-1",
    background: paleta.fondo,
  } satisfies Partial<CSSStyleDeclaration>);
  contenedor.innerHTML = crearHTML(data);
  document.body.appendChild(contenedor);

  try {
    const nodo = contenedor.querySelector<HTMLElement>(`#${RECEIPT_ID}`);
    if (!nodo) {
      throw new Error("No se pudo construir el comprobante (nodo raíz ausente).");
    }

    // Fase 173: las esperas (fuentes, logo y <img> del nodo) corren EN
    // PARALELO: el techo total pasa de la suma (~5,7 s) al máximo (~2,5 s).
    // Las tres se siguen esperando antes de capturar; no se baja ningún techo.
    await Promise.all([
      // Aseguramos que las fuentes del sistema estén resueltas, pero con
      // techo: una fuente remota colgada no debe bloquear el comprobante.
      esperarFuentes(1_200),
      // La foto de perfil se usa como background-image: hay que intentar
      // decodificarla antes de capturar, pero sin esperar indefinidamente.
      data.negocioFoto && /^(data:image\/|https?:\/\/)/i.test(data.negocioFoto)
        ? esperarImagen(data.negocioFoto, 2_500)
        : Promise.resolve(),
      // Cualquier otra <img> del comprobante también debe estar lista, con techo.
      esperarImagenesDelNodo(nodo, 2_000),
    ]);
    marcarRecibo("recibo:esperas:fin");

    // Fuerza layout sincrónico antes de medir.
    const ancho = Math.max(nodo.scrollWidth, ANCHO);
    const alto = Math.max(nodo.scrollHeight, 1);
    nodo.style.width = `${ANCHO}px`;
    const escala = escalaParaCaptura(
      typeof window !== "undefined" ? window.innerWidth : 1024,
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1,
    );

    const html2canvas = await cargarHtml2Canvas();
    const canvas = await html2canvas(nodo, {
      scale: escala,
      useCORS: true,
      allowTaint: true,
      logging: false,
      backgroundColor: paleta.fondo,
      imageTimeout: 4_000,
      width: ancho,
      height: alto,
      windowWidth: ancho,
      windowHeight: alto,
    });

    if (!canvas || canvas.width < 2 || canvas.height < 2) {
      throw new Error(
        `El comprobante se generó vacío (${canvas?.width ?? 0}×${canvas?.height ?? 0}px).`
      );
    }
    marcarRecibo("recibo:html2canvas:fin");

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((resultado) => resolve(resultado), "image/png");
    });

    if (!blob) throw new Error("No pudimos convertir el comprobante a imagen PNG.");
    marcarRecibo("recibo:blob:fin");
    // Log de diagnóstico útil para QA sin exponer datos sensibles.
    if (process.env.NODE_ENV !== "production") {
      console.info("[receipt] generado", {
        ancho,
        alto,
        escala,
        salida: `${canvas.width}×${canvas.height}`,
      });
    }
    return blob;
  } finally {
    if (contenedor.parentNode) contenedor.parentNode.removeChild(contenedor);
  }
}

/** Texto plano para el fallback de WhatsApp cuando no hay imagen. */
export function mensajeReciboTexto(data: ReciboData & { tipo: TipoComprobante }): string {
  const nombre = data.clienteNombre || "cliente";
  const identidad = identidadDelNegocio();
  const marca = (identidad?.nombre || data.nombreNegocio || "GADU Control").trim();
  const tipo: TipoComprobante =
    data.tipo === "estado_cuenta" ? "estado_de_cuenta" : data.tipo;

  if (tipo === "pago") {
    const monto = Number.isFinite(data.montoPagado) ? data.montoPagado : 0;
    const estado = (data.saldoRestante ?? 0) > 0.01 ? "parcialmente pagado" : "pagado";
    return `¡Hola ${nombre}! Tu pago de ${formatMoney(monto)} ha sido ${estado}. Comprobante: ${data.comprobanteId.slice(
      0,
      8
    )}. - ${marca}`;
  }
  if (tipo === "estado_de_cuenta") {
    const saldo = totalSaldoPendiente(
      data.cuotas,
      data.saldoRestante ?? data.saldoVentaTotal ?? 0,
    );
    const detalle =
      saldo > 0.01
        ? `un saldo pendiente de ${formatMoney(saldo)}`
        : "sin saldo pendiente";
    return `¡Hola ${nombre}! Te envío tu estado de cuenta: ${detalle}. - ${marca}`;
  }
  if (tipo === "catalogo") {
    return `¡Hola! Te comparto el catálogo disponible (${data.productos?.length ?? 0} productos). - ${marca}`;
  }
  if (tipo === "pagos") {
    return `¡Hola ${nombre}! Te comparto el resumen de tus pagos realizados. - ${marca}`;
  }
  if (tipo === "cta_cancelada") {
    return `¡Hola ${nombre}! Tu cuenta ha sido cancelada. Total: ${formatMoney(
      data.totalVenta ?? 0
    )}. - ${marca}`;
  }
  return `¡Hola ${nombre}! Venta registrada por ${formatMoney(
    data.totalVenta ?? 0
  )}. Comprobante: ${data.comprobanteId.slice(0, 8)}. - ${marca}`;
}

/** Descarga el comprobante como PNG con nombre estable. */
export async function descargarRecibo(blob: Blob, comprobanteId: string): Promise<void> {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = `comprobante_${slug(comprobanteId)}_${todayISO()}.png`;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  // Revocamos en el siguiente tick para no cortar la descarga.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type ResultadoCompartir = "compartido" | "whatsapp" | "cancelado";

/**
 * Comparte el comprobante por WhatsApp.
 * Prefiere Web Share API con la imagen; si no está disponible, abre wa.me
 * con el texto del comprobante.
 */
export async function compartirReciboWhatsApp(
  data: ReciboData & { tipo: TipoComprobante },
  blobImage?: Blob
): Promise<ResultadoCompartir> {
  const telefono = whatsappPhone(data.clienteTelefono);

  if (blobImage && typeof navigator !== "undefined" && typeof navigator.share === "function") {
    const archivo = new File(
      [blobImage],
      `comprobante_${slug(data.comprobanteId)}.png`,
      { type: "image/png" }
    );

    let puedeCompartirArchivo = false;
    try {
      puedeCompartirArchivo =
        typeof navigator.canShare === "function"
          ? navigator.canShare({ files: [archivo] })
          : false;
    } catch {
      puedeCompartirArchivo = false;
    }

    if (puedeCompartirArchivo) {
      try {
        // Solo la imagen: sin texto/caption automático.
        await navigator.share({ title: "Comprobante", files: [archivo] });
        return "compartido";
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return "cancelado";
        // Cualquier otro error cae al fallback de wa.me.
      }
    }
  }

  // Fallback: abrir el chat sin texto; la persona adjunta la imagen descargada.
  const url = telefono ? `https://wa.me/${telefono}` : "https://wa.me/";
  window.open(url, "_blank", "noopener,noreferrer");
  return "whatsapp";
}
