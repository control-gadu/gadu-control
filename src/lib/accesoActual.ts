import { normalizarModoCatalogo, normalizarTemaCatalogo, type TemaCatalogo, type ModoCatalogo } from "./temaCatalogo.ts";
import { normalizarMoneda, type Moneda } from "./monedas.ts";
import type { RolEfectivo, RolNegocio } from "@/types/models";

/**
 * Acceso vigente en este dispositivo (quién sos y en qué negocio).
 *
 * Este módulo es puro a propósito: no importa Dexie ni Supabase, así lo pueden
 * usar la capa de datos, las pantallas y los tests sin arrastrar dependencias.
 *
 * - `AccesoProvider` (componente) resuelve el acceso contra Supabase, lo deja
 *   acá con `setAccesoActual()` y notifica a los suscriptores.
 * - La capa de datos y las funciones de alta leen `getAccesoActual()` de forma
 *   sincrónica para estampar `negocio_id` / `creado_por` en cada escritura.
 * - Si todavía no se resolvió (o el usuario no tiene acceso), devuelve `null`:
 *   nadie debe asumir un rol "por las dudas".
 */

/** Acceso resuelto de la cuenta logueada. */
export interface ModulosAcceso {
  catalogo: boolean;
  variantes: boolean;
  pitchMode: boolean;
}

export interface Acceso {
  /** auth.uid() de Supabase. */
  userId: string;
  email: string | null;
  nombre: string | null;
  /** Rol efectivo: el del negocio, o `superadmin` si es soporte de la app. */
  rol: RolEfectivo;
  /** Negocio activo. `null` para superadmin (no pertenece a ninguno). */
  negocioId: string | null;
  nombreNegocio: string | null;
  /**
   * Slug del catálogo público (`/catalogo/<slug>`). `null` si la Fase 2.1 no
   * está aplicada en la base o el negocio todavía no tiene slug.
   */
  slug?: string | null;
  /** Teléfono del negocio para compartir por WhatsApp. */
  telefono?: string | null;
  /**
   * Logo del negocio (Fase 5). Lo usan la cabecera y los comprobantes de TODOS
   * los roles: la identidad es del negocio, no de la persona logueada.
   */
  logoUrl?: string | null;
  /** Tema visual del catálogo público (Fase 18). */
  temaCatalogo?: TemaCatalogo | null;
  /** Fase 70: modo por defecto del catálogo (día/noche). */
  modoCatalogo?: ModoCatalogo | null;
  /** Instagram configurado por el negocio (Fase 34). */
  instagramUrl?: string | null;
  /** Texto de envíos del catálogo (Fase 52). */
  enviosTexto?: string | null;
  /** Fase 85: moneda de trabajo del negocio (sólo formato). */
  moneda?: Moneda | null;
  /**
   * Fase 87: ISO en que la dueña confirmó la moneda en sus primeros pasos.
   * `null` = pendiente; `undefined` = la base todavía no tiene la columna.
   */
  monedaConfirmadaEn?: string | null;
  /** Feature flags del negocio (Fase 24). */
  modulos?: ModulosAcceso | null;
  /**
   * Plan Pro activo (freemium). Habilita la landing pública, quita el tope de
   * 30 productos y amplía revendedoras. `undefined` = columna ausente (base
   * sin la migración): se trata como Plan Gratis.
   */
  planPro?: boolean;
  /** Código de plan (`freemium` | `pro` | `premium`) para fallbacks offline. */
  planCodigo?: string | null;
  /**
   * Fase 175: la dueña habilitó que este gestor_catalogo lea `precio_costo`.
   * Es sólo lectura y viaja en la caché local para conservar el permiso offline.
   */
  verPrecioCosto?: boolean;
  /** La membresía está activa (una baja conserva el rol pero no da acceso). */
  activo: boolean;
  /** Origen del dato: nube, cache offline o modo legado (sin multi-tenant). */
  fuente: FuenteAcceso;
  /** ISO de la última consulta a la nube. */
  consultadoEn: string;
}

export type FuenteAcceso = "nube" | "cache" | "legado";

/** Estado del acceso para la UI. */
export type EstadoAcceso =
  | "cargando"
  | "listo"
  | "sin-sesion"
  /** La migración multi-tenant no está aplicada en Supabase. */
  | "sin-migracion"
  /** Hay sesión pero la cuenta no tiene negocio ni es superadmin. */
  | "sin-negocio"
  | "error";

/** Roles posibles dentro de un negocio (para validar lo que llega de la nube). */
export const ROLES_NEGOCIO: readonly RolNegocio[] = [
  "admin",
  "empleado",
  "revendedor",
  "gestor_catalogo",
];

/** Etiquetas para mostrar en la UI. */
export const ETIQUETA_ROL: Record<RolEfectivo, string> = {
  admin: "Dueña",
  empleado: "Empleada",
  revendedor: "Revendedora",
  gestor_catalogo: "Gestor de catálogo",
  superadmin: "Superadmin",
};

/** Clave de `settings` donde se cachea el acceso para abrir sin conexión. */
export const ACCESO_SETTINGS_KEY = "app.acceso.negocio";

/** Normaliza un rol que viene de la nube. Desconocido => null (nunca admin). */
export function normalizarRolNegocio(valor: unknown): RolNegocio | null {
  return ROLES_NEGOCIO.includes(valor as RolNegocio)
    ? (valor as RolNegocio)
    : null;
}

/** Normaliza un rol efectivo (incluye superadmin). Desconocido => null. */
export function normalizarRolEfectivo(valor: unknown): RolEfectivo | null {
  if (valor === "superadmin") return "superadmin";
  return normalizarRolNegocio(valor);
}

/* -------------------------------------------------------------------------- */
/* Permisos (una sola fuente de verdad para la UI)                            */
/* -------------------------------------------------------------------------- */

/** ¿Es la dueña del negocio? Único rol con acceso a la contabilidad. */
export function esAdmin(rol: RolEfectivo | null | undefined): boolean {
  return rol === "admin";
}

/** ¿Es empleada de mostrador? */
export function esEmpleado(rol: RolEfectivo | null | undefined): boolean {
  return rol === "empleado";
}

/** ¿Es revendedora de la calle? */
export function esRevendedor(rol: RolEfectivo | null | undefined): boolean {
  return rol === "revendedor";
}

/** ¿Es soporte de la plataforma? */
export function esSuperadmin(rol: RolEfectivo | null | undefined): boolean {
  return rol === "superadmin";
}

/** ¿Es el rol acotado al catálogo (sin clientes, ventas, caja ni administración)? */
export function esGestorCatalogo(rol: RolEfectivo | null | undefined): boolean {
  return rol === "gestor_catalogo";
}

/**
 * ¿Puede LEER `precio_costo`? La dueña siempre; el gestor de catálogo sólo si
 * la dueña activó `ver_precio_costo`. Esto no habilita la escritura del costo.
 */
export function puedeVerPrecioCosto(
  rol: RolEfectivo | null | undefined,
  verPrecioCosto: boolean | null | undefined,
): boolean {
  if (esAdmin(rol)) return true;
  return esGestorCatalogo(rol) && verPrecioCosto === true;
}

/** ¿Puede ver la pestaña Balance / cierre de caja? */
export function puedeVerBalance(rol: RolEfectivo | null | undefined): boolean {
  return esAdmin(rol);
}

/**
 * ¿Puede crear/editar el catálogo? La revendedora solo lee precios.
 * El gestor_catalogo también edita catálogo (nunca precio_costo ni borrado).
 */
export function puedeEditarProductos(
  rol: RolEfectivo | null | undefined,
): boolean {
  return esAdmin(rol) || esEmpleado(rol) || esGestorCatalogo(rol);
}

/** ¿Puede cargar clientes? Dueña, empleada y revendedora (no gestor_catalogo). */
export function puedeCrearClientes(rol: RolEfectivo | null | undefined): boolean {
  return esAdmin(rol) || esEmpleado(rol) || esRevendedor(rol);
}

/**
 * ¿La lista de clientes debe limitarse a los que cargó esta cuenta?
 * Solo la revendedora: `creado_por = usuario_actual`.
 */
export function soloClientesPropios(
  rol: RolEfectivo | null | undefined,
): boolean {
  return esRevendedor(rol);
}

/**
 * ¿Puede cargar ventas/pagos? Dueña, empleada y revendedora (no gestor_catalogo).
 * (La revendedora, solo para clientes propios: eso lo garantiza RLS y el
 * filtro de la vista.)
 */
export function puedeCobrar(rol: RolEfectivo | null | undefined): boolean {
  return esAdmin(rol) || esEmpleado(rol) || esRevendedor(rol);
}

/** ¿Puede ver los cierres de caja / contabilidad? Solo la dueña. */
export function puedeVerContabilidad(
  rol: RolEfectivo | null | undefined,
): boolean {
  return esAdmin(rol);
}

/**
 * ¿Puede crear/editar combos?
 * Sólo admin (dueña) y empleado con plan Pro, Premium o Founder.
 * El plan se determina por `planPro === true` (trial o Pro real) o
 * `planCodigo` en "pro" | "premium" | "founder".
 * Freemium, prueba vencida o sin plan -> false.
 */
export function puedeGestionarCombos(
  rol: RolEfectivo | null | undefined,
  planCodigo: string | null | undefined,
  planPro: boolean | undefined,
): boolean {
  if (!esAdmin(rol) && !esEmpleado(rol)) return false;
  if (planPro === true) return true;
  const codigo = String(planCodigo ?? "").toLowerCase();
  return codigo === "pro" || codigo === "premium" || codigo === "founder";
}

/** ¿Esta cuenta tiene acceso a la libreta (algún rol válido y activo)? */
export function tieneAcceso(acceso: Acceso | null | undefined): acceso is Acceso {
  if (!acceso) return false;
  if (!acceso.activo) return false;
  return normalizarRolEfectivo(acceso.rol) !== null;
}

/* -------------------------------------------------------------------------- */
/* Estado en memoria                                                          */
/* -------------------------------------------------------------------------- */

let actual: Acceso | null = null;
const oyentes = new Set<(acceso: Acceso | null) => void>();

/** Acceso vigente (sincrónico). `null` si todavía no se resolvió. */
export function getAccesoActual(): Acceso | null {
  return actual;
}

/**
 * Deja el acceso vigente y avisa a los suscriptores.
 * Si el acceso es igual al anterior no notifica (evita re-renders inútiles).
 */
export function setAccesoActual(siguiente: Acceso | null): void {
  const anterior = actual;
  actual = siguiente;

  if (
    anterior === siguiente ||
    (anterior !== null &&
      siguiente !== null &&
      anterior.userId === siguiente.userId &&
      anterior.rol === siguiente.rol &&
      anterior.negocioId === siguiente.negocioId &&
      anterior.activo === siguiente.activo &&
      anterior.nombreNegocio === siguiente.nombreNegocio &&
      anterior.slug === siguiente.slug &&
      anterior.telefono === siguiente.telefono &&
      anterior.logoUrl === siguiente.logoUrl &&
      anterior.temaCatalogo === siguiente.temaCatalogo &&
      anterior.modoCatalogo === siguiente.modoCatalogo &&
      anterior.planPro === siguiente.planPro &&
      anterior.planCodigo === siguiente.planCodigo &&
      anterior.verPrecioCosto === siguiente.verPrecioCosto)
  ) {
    return;
  }

  for (const oyente of [...oyentes]) {
    try {
      oyente(actual);
    } catch {
      // Un suscriptor roto no puede romper el resto de la app.
    }
  }
}

/** Suscribe a cambios del acceso. Devuelve la función para desuscribirse. */
export function subscribeAcceso(
  oyente: (acceso: Acceso | null) => void,
): () => void {
  oyentes.add(oyente);
  return () => {
    oyentes.delete(oyente);
  };
}

/** Limpia el acceso (al cerrar sesión o al cambiar de cuenta). */
export function limpiarAccesoActual(): void {
  setAccesoActual(null);
}

/* -------------------------------------------------------------------------- */
/* Cache para abrir sin conexión                                              */
/* -------------------------------------------------------------------------- */

/** Serializa el acceso para guardarlo en `settings` (JSON). */
export function serializarAcceso(acceso: Acceso): string {
  return JSON.stringify(acceso);
}

/**
 * Reconstruye un acceso cacheado de forma defensiva: si el JSON está roto o
 * el rol no es válido, devuelve `null` en vez de inventar permisos.
 */
export function deserializarAcceso(valor: string | null | undefined): Acceso | null {
  if (!valor) return null;

  try {
    const datos = JSON.parse(valor) as Partial<Acceso>;
    const rol = normalizarRolEfectivo(datos.rol);
    if (!rol || !datos.userId) return null;

    return {
      userId: String(datos.userId),
      email: datos.email ?? null,
      nombre: datos.nombre ?? null,
      rol,
      negocioId: datos.negocioId ? String(datos.negocioId) : null,
      nombreNegocio: datos.nombreNegocio ?? null,
      slug: typeof datos.slug === "string" && datos.slug ? datos.slug : null,
      telefono:
        typeof datos.telefono === "string" && datos.telefono
          ? datos.telefono
          : null,
      logoUrl:
        typeof datos.logoUrl === "string" && datos.logoUrl
          ? datos.logoUrl
          : null,
      temaCatalogo: normalizarTemaCatalogo(datos.temaCatalogo),
      modoCatalogo: normalizarModoCatalogo(datos.modoCatalogo),
      moneda: normalizarMoneda(datos.moneda),
      monedaConfirmadaEn:
        datos.monedaConfirmadaEn === undefined
          ? undefined
          : typeof datos.monedaConfirmadaEn === "string" &&
              datos.monedaConfirmadaEn
            ? datos.monedaConfirmadaEn
            : null,
      planPro: datos.planPro === true,
      planCodigo:
        typeof datos.planCodigo === "string" && datos.planCodigo.trim()
          ? datos.planCodigo.trim()
          : null,
      verPrecioCosto: datos.verPrecioCosto === true,
      activo: datos.activo !== false,
      fuente: "cache",
      consultadoEn:
        typeof datos.consultadoEn === "string"
          ? datos.consultadoEn
          : new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}
