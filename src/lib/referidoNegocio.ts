/**
 * Atribución de referidos de negocios (Fase 145).
 *
 * El código de negocio usa prefijo G- y es distinto del `?ref=` UUID que las
 * revendedoras comparten en el catálogo. Esta capa es pura: no toca Supabase.
 */

export const PREFIJO_REFERIDO_NEGOCIO = "G-";
export const DIAS_ATRIBUCION_REFERIDO = 60;
export const CLAVE_REFERIDO_NEGOCIO = "gadu.referido.negocio.v1";

const PATRON_CODIGO = /^G-[A-Z0-9]{6,8}$/;

type Almacen = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type Registro = {
  codigo: string;
  expira: number;
};

function almacenLocal(): Almacen | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function normalizarCodigoReferidoNegocio(
  valor: string | null | undefined,
): string | null {
  const codigo = (valor ?? "").trim().toUpperCase();
  return PATRON_CODIGO.test(codigo) ? codigo : null;
}

export function esCodigoReferidoNegocio(valor: string | null | undefined): boolean {
  return normalizarCodigoReferidoNegocio(valor) !== null;
}

export function linkReferidoNegocio(
  codigo: string | null | undefined,
  origen?: string | null,
): string {
  const normalizado = normalizarCodigoReferidoNegocio(codigo);
  if (!normalizado) return "";
  const ruta = `/registro?ref=${encodeURIComponent(normalizado)}`;
  const base = (origen ?? "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^/\s]+$/i.test(base)) return ruta;
  return `${base}${ruta}`;
}

function leerRegistro(almacen: Almacen): Registro | null {
  try {
    const crudo = almacen.getItem(CLAVE_REFERIDO_NEGOCIO);
    if (!crudo) return null;
    const datos = JSON.parse(crudo) as Partial<Registro>;
    const codigo =
      typeof datos.codigo === "string"
        ? normalizarCodigoReferidoNegocio(datos.codigo)
        : null;
    const expira = typeof datos.expira === "number" ? datos.expira : 0;
    if (!codigo || !Number.isFinite(expira)) return null;
    return { codigo, expira };
  } catch {
    return null;
  }
}

/**
 * Guarda el primer toque. Devuelve `false` si ya había uno vigente, para no
 * sobreescribir la atribución original.
 */
export function guardarCodigoReferidoNegocio(
  codigo: string | null | undefined,
  ahora = Date.now(),
  almacen: Almacen | null = almacenLocal(),
): boolean {
  const normalizado = normalizarCodigoReferidoNegocio(codigo);
  if (!normalizado || !almacen) return false;

  const existente = leerRegistro(almacen);
  if (existente && existente.expira > ahora) return false;

  try {
    almacen.setItem(
      CLAVE_REFERIDO_NEGOCIO,
      JSON.stringify({
        codigo: normalizado,
        expira: ahora + DIAS_ATRIBUCION_REFERIDO * 24 * 60 * 60 * 1000,
      } satisfies Registro),
    );
    return true;
  } catch {
    return false;
  }
}

export function leerCodigoReferidoNegocio(
  ahora = Date.now(),
  almacen: Almacen | null = almacenLocal(),
): string | null {
  if (!almacen) return null;
  const registro = leerRegistro(almacen);
  if (!registro) return null;
  if (registro.expira <= ahora) {
    try {
      almacen.removeItem(CLAVE_REFERIDO_NEGOCIO);
    } catch {
      /* noop */
    }
    return null;
  }
  return registro.codigo;
}

export function limpiarCodigoReferidoNegocio(
  almacen: Almacen | null = almacenLocal(),
): void {
  try {
    almacen?.removeItem(CLAVE_REFERIDO_NEGOCIO);
  } catch {
    /* noop */
  }
}
