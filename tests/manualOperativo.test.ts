import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Manual Operativo: se valida el dato (contenido.ts) y la vista (componentes).
 * Son pruebas de texto: no montan React ni tocan red, así corren con
 * `node --test` igual que el resto de la suite.
 */

const contenido = readFileSync(
  new URL("../src/components/manual/contenido.ts", import.meta.url),
  "utf8",
);
const secciones = readFileSync(
  new URL("../src/components/manual/secciones.tsx", import.meta.url),
  "utf8",
);
const manual = readFileSync(
  new URL("../src/components/manual/ManualOperativo.tsx", import.meta.url),
  "utf8",
);
const pagina = readFileSync(
  new URL("../src/app/cuenta/manual/page.tsx", import.meta.url),
  "utf8",
);
const paginaPublica = readFileSync(
  new URL("../src/app/manual/page.tsx", import.meta.url),
  "utf8",
);
const shell = readFileSync(
  new URL("../src/components/layout/app-shell.tsx", import.meta.url),
  "utf8",
);
const rail = readFileSync(
  new URL("../src/components/layout/rail-nav.tsx", import.meta.url),
  "utf8",
);
const cuenta = readFileSync(
  new URL("../src/app/cuenta/page.tsx", import.meta.url),
  "utf8",
);

/* -------------------------------------------------------------------------- */
/* Contenido: estructura didáctica                                            */
/* -------------------------------------------------------------------------- */

test("el contenido tiene las siete secciones del manual", () => {
  const ids = [
    "primeros-pasos",
    "roles-permisos",
    "duena",
    "empleada",
    "revendedora",
    "catalogo-publico",
    "seguridad-respaldo",
  ];

  for (const id of ids) {
    assert.match(contenido, new RegExp(`id: "${id}"`), `falta la sección ${id}`);
  }
  assert.equal((contenido.match(/^\s{4}id: "/gm) ?? []).length, 7);
});

test("cada sección trae narrativa: para qué, día a día, evitar, ojo y tip", () => {
  assert.equal((contenido.match(/\n\s{4}paraQue:/g) ?? []).length, 7);
  assert.equal((contenido.match(/\n\s{4}diaADia:/g) ?? []).length, 7);
  assert.equal((contenido.match(/\n\s{4}evitar:/g) ?? []).length, 7);
  assert.equal((contenido.match(/\n\s{4}ojo:/g) ?? []).length, 7);
  assert.equal((contenido.match(/\n\s{4}tip:/g) ?? []).length, 7);

  // Los pasos son situaciones con título y detalle, no una línea suelta.
  const pasos = (contenido.match(/\n\s{8}titulo:/g) ?? []).length;
  assert.ok(pasos >= 28, `esperaba al menos 28 pasos, hay ${pasos}`);
  assert.match(contenido, /detalle:/);

  // Y cada rollo de perfil existe.
  assert.match(contenido, /para: "todos"/);
  assert.match(contenido, /para: \["duena"\]/);
  assert.match(contenido, /para: \["empleada"\]/);
  assert.match(contenido, /para: \["revendedora"\]/);
});

test("el relleno duplicado del borrador ya no está", () => {
  // La frase de la invitación (un solo uso) aparece una única vez.
  assert.equal(
    (contenido.match(/Es de un solo uso y caduca/g) ?? []).length,
    1,
  );
  // No quedan párrafos idénticos repetidos en el contenido (se ignoran los
  // separadores de comentario, que sí se repiten a propósito).
  const parrafos = contenido
    .split("\n")
    .map((linea) => linea.trim())
    .filter(
      (linea) =>
        linea.length > 60 &&
        !linea.startsWith("/*") &&
        !linea.startsWith("*") &&
        !linea.startsWith("//"),
    );
  assert.equal(
    new Set(parrafos).size,
    parrafos.length,
    "hay párrafos largos repetidos en el contenido",
  );
});

test("los conceptos que el manual debe enseñar están presentes", () => {
  const conceptos = [
    "candado de perfil",
    "SKU correlativo",
    "devolución",
    "tenencia",
    "consignación",
    "código de soporte",
    "Bóveda",
    "sincronización",
  ];

  for (const concepto of conceptos) {
    assert.match(
      contenido.toLowerCase(),
      new RegExp(concepto.toLowerCase()),
      `el manual no menciona «${concepto}»`,
    );
  }
});

/* -------------------------------------------------------------------------- */
/* Permisos: alineados con el código real                                     */
/* -------------------------------------------------------------------------- */

test("la revendedora ve el catálogo pero en sólo lectura", () => {
  assert.match(
    contenido,
    /accion: "Ver el catálogo y los precios",[\s\S]{0,200}?admin: "si",\s*empleado: "si",\s*revendedor: "limitado"/,
  );
});

test("la Bóveda es exclusiva de la dueña (protege Balance)", () => {
  assert.match(
    contenido,
    /accion: "Bóveda[^"]*",[\s\S]{0,240}?admin: "si",\s*empleado: "no",\s*revendedor: "no"/,
  );
  assert.match(contenido, /puedeVerBalance|Protege el Balance/);
});

test("Mi Rendimiento es sólo de la revendedora", () => {
  assert.match(
    contenido,
    /accion: "Mi Rendimiento \(\/rendimiento\)",[\s\S]{0,240}?admin: "no",\s*empleado: "no",\s*revendedor: "si"/,
  );
});

test("no se inventa un rol cliente dentro de la tabla", () => {
  // La tabla sólo tiene las tres columnas reales.
  assert.doesNotMatch(contenido, /cliente:\s*"/);
  assert.match(contenido, /NOTA_VISITANTE/);
  assert.match(contenido, /no tiene cuenta ni rol/);
});

test("los permisos cubren las cuatro áreas y todos los perfiles", () => {
  for (const area of [
    "Catálogo",
    "Ventas y cobros",
    "Equipo y plata",
    "Cuenta y perfil",
  ]) {
    assert.match(contenido, new RegExp(`"${area}"`));
  }
  assert.match(contenido, /export const FILAS_ROLES/);
  assert.match(contenido, /export const AREAS_ROLES/);
});

/* -------------------------------------------------------------------------- */
/* Componentes                                                                */
/* -------------------------------------------------------------------------- */

test("secciones.tsx exporta las piezas del manual", () => {
  assert.match(secciones, /export function Recuadro/);
  assert.match(secciones, /export function PasosBreves/);
  assert.match(secciones, /export function ListaEvitar/);
  assert.match(secciones, /export function TablaRoles/);
  assert.match(secciones, /export function NotaVisitante/);
  assert.match(secciones, /export function SeccionManual/);
});

test("los recuadros didácticos usan los textos del plan", () => {
  assert.match(secciones, /Ojo con esto/);
  assert.match(secciones, /Tip práctico/);
  assert.match(secciones, /En el día a día/);
  assert.match(secciones, /Qué evitar/);
});

test("los permisos se muestran con íconos, no con emojis", () => {
  assert.doesNotMatch(secciones, /[\u2705\u274C]/);
  assert.match(secciones, /lucide-react/);
});

test("el manual no importa estilos globales ni inventa un CSS propio", () => {
  for (const archivo of [secciones, manual, pagina]) {
    // Prohibido importar el CSS global desde el manual.
    assert.doesNotMatch(archivo, /from\s+["'][^"']*globals\.css/);
    assert.doesNotMatch(archivo, /@layer\s|:root\s*\{/);
  }
  // Usa los tokens existentes vía utilidades del tema.
  assert.match(secciones, /text-ink/);
  assert.match(secciones, /bg-surface/);
  assert.match(secciones, /border-line/);
  assert.match(manual, /focus-ring/);
});

test("el manual filtra por perfil y busca con contador y estado vacío", () => {
  assert.match(manual, /"todos"/);
  assert.match(manual, /PERFILES/);
  // Las etiquetas de perfil viven en el dato, no en la vista.
  assert.match(contenido, /etiqueta: "Dueña\/o"/);
  assert.match(contenido, /etiqueta: "Empleada\/o"/);
  assert.match(contenido, /etiqueta: "Revendedora\/or"/);
  assert.match(manual, /aria-pressed/);
  assert.match(manual, /aria-live="polite"/);
  assert.match(manual, /type="search"/);
  assert.match(manual, /No encontramos/);
  assert.match(manual, /SUGERENCIAS_BUSQUEDA/);
  assert.match(manual, /normalizar/);
});

test("el manual tiene índice con anclas y una impresión limpia", () => {
  assert.match(manual, /aria-label="Índice del manual"/);
  assert.match(manual, /href={`#\$\{seccion\.id\}`}/);
  assert.match(manual, /print:hidden/);
  assert.match(manual, /window\.print\(\)/);
});

test("la página usa PageHeader y el encabezado de impresión", () => {
  assert.match(pagina, /PageHeader/);
  assert.match(pagina, /backHref="\/cuenta"/);
  assert.match(pagina, /metadata/);
  assert.match(pagina, /print:hidden/);
  assert.match(pagina, /hidden print:block/);
});

test("la página pública /manual reutiliza el manual y mantiene la impresión", () => {
  assert.match(paginaPublica, /ManualOperativo/);
  assert.match(paginaPublica, /PageHeader/);
  assert.match(paginaPublica, /backHref="\/inicio"/);
  assert.match(paginaPublica, /metadata/);
  assert.match(paginaPublica, /print:hidden/);
  assert.match(paginaPublica, /hidden print:block/);
});

test("Manual ya no está en los menús ni en accesos secundarios", () => {
  assert.doesNotMatch(shell, /\/cuenta\/manual|href="\/manual"/);
  assert.doesNotMatch(shell, /Manual/);
  assert.doesNotMatch(rail, /\/cuenta\/manual|label: "Manual"|BookOpen/);
  assert.doesNotMatch(cuenta, /\/cuenta\/manual/);
});

test("el manual incluye la ficha breve de Gestor de catálogo", () => {
  const inicio = manual.indexOf('aria-labelledby="manual-gestor-catalogo"');
  const fin = manual.indexOf("</section>", inicio);
  assert.ok(inicio >= 0 && fin > inicio, "no se encontró la ficha del gestor");
  const ficha = manual.slice(inicio, fin);

  assert.match(ficha, /Gestor de catálogo/);
  assert.match(ficha, /Sí puede:/);
  assert.match(ficha, /cargar[\s\S]*?y editar catálogo, stock/);
  assert.match(ficha, /ver_precio_costo/);
  assert.match(ficha, /sólo los ve si la dueña activa/);
  assert.match(ficha, /lectura: no puede editar el costo/);
  assert.match(ficha, /No toca:/);
  for (const area of [
    "caja",
    "gastos",
    "balance",
    "borrados directos",
    "administración general",
  ]) {
    assert.match(ficha, new RegExp(area), `la ficha debe mencionar ${area}`);
  }
  assert.match(ficha, /auditoría de cambios/);
  assert.match(ficha, /tramos de jornadas y aprobaciones/);
  assert.match(ficha, /en evolución/);
  assert.match(ficha, /No los tomes como funciones cerradas/);
});
