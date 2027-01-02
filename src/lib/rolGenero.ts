/**
 * Rótulos de rol con género.
 *
 * El manifiesto de roles no asume un género: por defecto intentamos inferirlo
 * del nombre de la persona y, si no hay seguridad, caemos a una forma neutra
 * ("Titular", "Integrante", "Vendedor(a)"). La dueña puede fijarlo a mano
 * (Automático / Femenino / Masculino / Neutro) y esa preferencia se guarda
 * **solo en este dispositivo** (localStorage): no toca Supabase ni genera
 * *Egress*.
 *
 * Módulo puro (sin React ni Dexie) para testear con `node --test`.
 */

export type GeneroRol = "auto" | "f" | "m" | "n";
/** Género resuelto para mostrar. */
export type GeneroResuelto = "f" | "m" | "n";

export const GENERO_ROL_KEY = "pm.genero.rol";
export const GENERO_ROL_EVENT = "pm:genero-rol";

export function normalizarGeneroRol(valor: unknown): GeneroRol {
  return valor === "f" || valor === "m" || valor === "n" || valor === "auto"
    ? valor
    : "auto";
}

/** Nombres frecuentes en Argentina; se comparan sin acentos y en minúsculas. */
const NOMBRES_F = new Set([
  "paula", "sofia", "maria", "ana", "lucia", "luciana", "valentina", "camila",
  "julieta", "florencia", "martina", "agustina", "juana", "carla", "carla",
  "gabriela", "daniela", "carolina", "micaela", "milagros", "rocio", "antonella",
  "bianca", "candela", "dalma", "elena", "emilia", "francesca", "giuliana",
  "ines", "josefina", "laura", "lorena", "magali", "malena", "marcela",
  "mariela", "mercedes", "nadia", "natalia", "noelia", "paola", "patricia",
  "renata", "romina", "sabrina", "silvia", "soledad", "susana", "teresa",
  "veronica", "virginia", "ximena", "yazmin", "zoe",
]);

const NOMBRES_M = new Set([
  "juan", "jose", "carlos", "pedro", "luis", "martin", "nicolas", "santiago",
  "matias", "federico", "diego", "alejandro", "andres", "gabriel", "javier",
  "ricardo", "roberto", "francisco", "emanuel", "nahuel", "lucas", "tomas",
  "agustin", "facundo", "gonzalo", "hernan", "ignacio", "joaquin", "leandro",
  "marcos", "mauro", "maximiliano", "miguel", "pablo", "ramiro", "rodrigo",
  "sebastian", "sergio", "thiago", "valentin", "walter", "julio", "alberto",
  "enrique", "ernesto", "esteban", "gustavo", "hugo", "ivan", "leonardo",
  "manuel", "oscar", "raul", "ruben", "victor", "ariel", "bruno", "cesar",
]);

function sinAcentos(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Solo la primera palabra: "Paula Gómez" → "paula". */
function primerNombre(nombre: string | null | undefined): string {
  const limpio = sinAcentos(String(nombre ?? ""));
  if (!limpio) return "";
  return limpio.split(/\s+/)[0] ?? "";
}

/**
 * Infiere el género desde el nombre.
 *
 * - Diccionario de nombres comunes → acierto alto.
 * - Heurística conservadora: termina en "a" → femenino; en "o" → masculino.
 * - Todo lo demás → neutro (mejor "Titular" que equivocarse).
 */
export function inferirGenero(nombre: string | null | undefined): GeneroResuelto {
  const clave = primerNombre(nombre);
  if (!clave) return "n";
  if (NOMBRES_F.has(clave)) return "f";
  if (NOMBRES_M.has(clave)) return "m";
  if (clave.length >= 3 && clave.endsWith("a")) return "f";
  if (clave.length >= 3 && clave.endsWith("o")) return "m";
  return "n";
}

/** Resuelve la preferencia guardada + el nombre en un género mostrable. */
export function resolverGenero(
  preferencia: GeneroRol | null | undefined,
  nombre: string | null | undefined,
): GeneroResuelto {
  const pref = normalizarGeneroRol(preferencia);
  if (pref !== "auto") return pref;
  return inferirGenero(nombre);
}

export type RolConGenero =
  | "admin"
  | "empleado"
  | "revendedor"
  | "gestor_catalogo"
  | "superadmin";

/** Etiqueta singular del rol según el género resuelto. */
export function etiquetaRolGenero(
  rol: RolConGenero,
  genero: GeneroResuelto,
): string {
  if (rol === "superadmin") return "Superadmin";
  if (rol === "admin") {
    if (genero === "f") return "Dueña";
    if (genero === "m") return "Dueño";
    return "Titular";
  }
  if (rol === "empleado") {
    if (genero === "f") return "Empleada";
    if (genero === "m") return "Empleado";
    return "Integrante";
  }
  if (rol === "gestor_catalogo") return "Gestor de catálogo";
  if (genero === "f") return "Revendedora";
  if (genero === "m") return "Revendedor";
  return "Vendedor(a)";
}

/** Etiqueta plural del rol según el género resuelto. */
export function etiquetaPluralRolGenero(
  rol: RolConGenero,
  genero: GeneroResuelto,
): string {
  if (rol === "superadmin") return "Superadmins";
  if (rol === "admin") {
    if (genero === "f") return "Dueñas";
    if (genero === "m") return "Dueños";
    return "Titulares";
  }
  if (rol === "empleado") {
    if (genero === "f") return "Empleadas";
    if (genero === "m") return "Empleados";
    return "Integrantes";
  }
  if (rol === "gestor_catalogo") return "Gestores de catálogo";
  if (genero === "f") return "Revendedoras";
  if (genero === "m") return "Revendedores";
  return "Vendedores(as)";
}

/** Opciones del selector de `/perfil`. */
export const OPCIONES_GENERO: ReadonlyArray<{
  value: GeneroRol;
  label: string;
}> = [
  { value: "auto", label: "Automático" },
  { value: "f", label: "Femenino" },
  { value: "m", label: "Masculino" },
  { value: "n", label: "Neutro" },
];
