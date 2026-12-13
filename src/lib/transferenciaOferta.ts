/**
 * G2: contrato puro de oferta de transferencia.
 *
 * No importa Supabase ni alias de Next; se testea con Node directamente.
 */

export interface OpcionesTransferencia {
  catalogo: boolean;
  clientes: boolean;
  landing: boolean;
  /** G4: consentimiento explícito para transferir clientes/PII. */
  consentimientoClientes: boolean;
}

export interface OfertaTransferencia {
  id: string;
  negocioId: string;
  negocioNombre?: string | null;
  compradorEmail: string;
  estado: "pendiente" | "aceptada" | "cancelada" | "expirada";
  planCodigo: string;
  planNombre: string | null;
  planVenceEn: string | null;
  opciones: OpcionesTransferencia;
  corteEn: string | null;
  corteDetalle?: Record<string, number> | null;
  expiraEn: string | null;
  creadoEn?: string | null;
  aceptadoEn?: string | null;
  canceladoEn?: string | null;
  motivoCancelacion?: string | null;
}

export interface ResultadoOferta {
  ok: boolean;
  motivo: string | null;
  transferenciaId: string | null;
  estado: string | null;
  expiraEn: string | null;
  oferta: OfertaTransferencia | null;
  error?: string;
}

function objeto(valor: unknown): Record<string, unknown> | null {
  if (Array.isArray(valor)) return objeto(valor[0]);
  if (typeof valor === "object" && valor !== null) {
    return valor as Record<string, unknown>;
  }
  return null;
}

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

function booleano(valor: unknown, porDefecto: boolean): boolean {
  return typeof valor === "boolean" ? valor : porDefecto;
}

function estado(valor: unknown): OfertaTransferencia["estado"] | null {
  return valor === "pendiente" ||
    valor === "aceptada" ||
    valor === "cancelada" ||
    valor === "expirada"
    ? valor
    : null;
}

export function parsearOpciones(valor: unknown): OpcionesTransferencia {
  const fila = objeto(valor);
  return {
    catalogo: booleano(fila?.catalogo, true),
    clientes: booleano(fila?.clientes, false),
    landing: booleano(fila?.landing, true),
    consentimientoClientes: booleano(fila?.consentimiento_clientes, false),
  };
}

function detalleCorte(valor: unknown): Record<string, number> | null {
  const fila = objeto(valor);
  if (!fila) return null;
  const salida: Record<string, number> = {};
  for (const [clave, dato] of Object.entries(fila)) {
    if (typeof dato === "number" && Number.isFinite(dato)) salida[clave] = dato;
  }
  return salida;
}

export function parsearOferta(valor: unknown): OfertaTransferencia | null {
  const fila = objeto(valor);
  const id = texto(fila?.id);
  const negocioId = texto(fila?.negocio_id);
  const compradorEmail = texto(fila?.comprador_email);
  const estadoOferta = estado(fila?.estado);
  const planCodigo = texto(fila?.plan_codigo);
  if (!id || !negocioId || !compradorEmail || !estadoOferta || !planCodigo) {
    return null;
  }
  return {
    id,
    negocioId,
    negocioNombre: texto(fila?.negocio_nombre),
    compradorEmail,
    estado: estadoOferta,
    planCodigo,
    planNombre: texto(fila?.plan_nombre),
    planVenceEn: texto(fila?.plan_vence_en),
    opciones: parsearOpciones(fila?.opciones),
    corteEn: texto(fila?.corte_en),
    corteDetalle: detalleCorte(fila?.corte_detalle),
    expiraEn: texto(fila?.expira_en),
    creadoEn: texto(fila?.creado_en),
    aceptadoEn: texto(fila?.aceptado_en),
    canceladoEn: texto(fila?.cancelado_en),
    motivoCancelacion: texto(fila?.motivo_cancelacion),
  };
}

/** Parser de la lista de ofertas pendientes del comprador. */
export function parsearOfertasComprador(valor: unknown): OfertaTransferencia[] {
  const filas = Array.isArray(valor) ? valor : [];
  return filas
    .map((fila) => parsearOferta(fila))
    .filter((oferta): oferta is OfertaTransferencia => oferta !== null);
}

export function parsearResultadoOferta(valor: unknown): ResultadoOferta {
  const fila = objeto(valor);
  if (!fila) {
    return {
      ok: false,
      motivo: "error",
      transferenciaId: null,
      estado: null,
      expiraEn: null,
      oferta: null,
      error: "Respuesta inesperada.",
    };
  }

  const oferta = parsearOferta(fila.transferencia);
  return {
    ok: fila.ok !== false,
    motivo: texto(fila.motivo),
    transferenciaId: texto(fila.transferencia_id) ?? oferta?.id ?? null,
    estado: texto(fila.estado) ?? oferta?.estado ?? null,
    expiraEn: texto(fila.expira_en) ?? oferta?.expiraEn ?? null,
    oferta,
  };
}
