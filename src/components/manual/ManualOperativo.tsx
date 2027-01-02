"use client";

import { useMemo, useState } from "react";
import {
  BookOpen,
  Filter,
  FilterX,
  Printer,
  Search,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";

import {
  CATEGORIAS_MANUAL,
  PERFILES,
  SECCIONES_MANUAL,
  SUGERENCIAS_BUSQUEDA,
  ILUSTRACIONES_SECCION,
  type CategoriaManual,
  type PerfilManual,
  type SeccionManual as DatosSeccion,
} from "./contenido";
import { SeccionManual } from "./secciones";

type FiltroPerfil = "todos" | PerfilManual;
type FiltroCategoria = CategoriaManual;

const FILTROS_PERFIL: readonly { id: FiltroPerfil; etiqueta: string }[] = [
  { id: "todos", etiqueta: "Todos" },
  ...PERFILES.map((perfil) => ({ id: perfil.id, etiqueta: perfil.etiqueta })),
];

/** Minúsculas y sin acentos: "Sincronización" encuentra "sincronizacion". */
function normalizar(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Todo el texto de una sección, para que la búsqueda no deje nada afuera. */
function textoBuscable(seccion: DatosSeccion): string {
  return [
    seccion.eyebrow,
    seccion.titulo,
    seccion.paraQue,
    ...seccion.diaADia.flatMap((paso) => [paso.titulo, paso.detalle]),
    ...seccion.evitar,
    seccion.ojo,
    seccion.tip,
  ].join(" ");
}

function coincide(
  seccion: DatosSeccion,
  filtroPerfil: FiltroPerfil,
  filtroCategoria: FiltroCategoria,
  texto: string,
) {
  const porPerfil =
    filtroPerfil === "todos" ||
    seccion.para === "todos" ||
    seccion.para.includes(filtroPerfil);
  const porCategoria =
    filtroCategoria === "todos" || seccion.categoria === filtroCategoria;
  if (!porPerfil || !porCategoria) return false;
  if (!texto) return true;
  return normalizar(textoBuscable(seccion)).includes(normalizar(texto));
}

/**
 * Manual Operativo: recorrido didáctico de la libreta.
 *
 * Se lee como una serie de situaciones reales (para qué sirve, cómo se usa en
 * el día a día, qué evitar). Filtra por perfil Y por categoría temática.
 * La búsqueda busca en todo el texto, no sólo en los títulos.
 */
export function ManualOperativo() {
  const [perfil, setPerfil] = useState<FiltroPerfil>("todos");
  const [categoria, setCategoria] = useState<FiltroCategoria>("todos");
  const [busqueda, setBusqueda] = useState("");

  const visibles = useMemo(
    () =>
      SECCIONES_MANUAL.filter((seccion) =>
        coincide(seccion, perfil, categoria, busqueda),
      ),
    [perfil, categoria, busqueda],
  );

  const hayFiltro =
    perfil !== "todos" || categoria !== "todos" || busqueda.trim().length > 0;

  const limpiar = () => {
    setPerfil("todos");
    setCategoria("todos");
    setBusqueda("");
  };

  const imprimir = () => {
    window.print();
  };

  // Render simple inline SVG illustration from string
  function IlustracionSeccion({ id }: { id: string }) {
    const svgString = ILUSTRACIONES_SECCION[id];
    if (!svgString) return null;
    return (
      <div className="flex-shrink-0" aria-hidden="true">
        <div
          className="w-10 h-10 flex items-center justify-center rounded-lg bg-accent-soft/30"
          dangerouslySetInnerHTML={{ __html: svgString }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Controles: no se imprimen. */}
      <div className="space-y-4 rounded-[24px] border border-line bg-surface p-4 shadow-paper print:hidden sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-accent">
              Tu guía de bolsillo
            </p>
            <h2 className="mt-1 font-display text-[1.65rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
              Encontrá lo que necesitás
            </h2>
          </div>
          <button
            type="button"
            onClick={imprimir}
            className="focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm font-semibold text-ink transition-colors hover:bg-surface-2"
          >
            <Printer aria-hidden="true" className="h-4 w-4" />
            Imprimir o guardar PDF
          </button>
        </div>

        {/* Categoría temática */}
        <div
          role="group"
          aria-label="Filtrar el manual por categoría"
          className="flex flex-wrap gap-2"
        >
          {CATEGORIAS_MANUAL.map((cat) => {
            const activo = categoria === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={activo}
                onClick={() => setCategoria(cat.id)}
                className={cn(
                  "focus-ring min-h-11 rounded-full border px-3.5 text-sm font-semibold transition-colors flex items-center gap-1.5",
                  activo
                    ? "border-accent/40 bg-accent-soft text-accent-ink"
                    : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
                )}
              >
                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                {cat.etiqueta}
              </button>
            );
          })}
        </div>

        {/* Perfil */}
        <div
          role="group"
          aria-label="Filtrar el manual por perfil"
          className="flex flex-wrap gap-2"
        >
          {FILTROS_PERFIL.map((filtro) => {
            const activo = perfil === filtro.id;
            return (
              <button
                key={filtro.id}
                type="button"
                aria-pressed={activo}
                onClick={() => setPerfil(filtro.id)}
                className={cn(
                  "focus-ring min-h-11 rounded-full border px-3.5 text-sm font-semibold transition-colors",
                  activo
                    ? "border-accent/40 bg-accent-soft text-accent-ink"
                    : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
                )}
              >
                {filtro.etiqueta}
              </button>
            );
          })}
        </div>

        {/* Búsqueda */}
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
          />
          <input
            type="search"
            value={busqueda}
            onChange={(evento) => setBusqueda(evento.target.value)}
            placeholder="Buscar: sincronizar, candado, SKU, devolución…"
            aria-label="Buscar en el manual"
            className="focus-ring w-full appearance-none rounded-[14px] border border-line bg-paper py-3 pl-10 pr-10 text-sm text-ink placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
          />
          {busqueda ? (
            <button
              type="button"
              onClick={() => setBusqueda("")}
              aria-label="Borrar la búsqueda"
              className="focus-ring absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-3">
          <p aria-live="polite" className="tabular">
            {visibles.length}{" "}
            {visibles.length === 1 ? "sección" : "secciones"}
            {hayFiltro
              ? ` de ${SECCIONES_MANUAL.length} · filtro activo`
              : " · todo el manual"}
          </p>
          {hayFiltro ? (
            <button
              type="button"
              onClick={() => {
                setPerfil("todos");
                setCategoria("todos");
                setBusqueda("");
              }}
              className="focus-ring rounded-sm font-semibold text-accent underline-offset-4 hover:underline flex items-center gap-1"
            >
              <FilterX className="h-3 w-3" aria-hidden="true" />
              Limpiar filtros
            </button>
          ) : null}
        </div>
      </div>

      {/* Ficha breve del rol gestor_catalogo: siempre visible, también al imprimir. */}
      <section
        aria-labelledby="manual-gestor-catalogo"
        className="rounded-[20px] border border-accent/30 bg-accent-soft/30 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-accent/30 bg-surface px-2.5 py-1 text-[0.68rem] font-bold uppercase tracking-[0.14em] text-accent">
            Rol acotado
          </span>
          <h2
            id="manual-gestor-catalogo"
            className="font-display text-[1.35rem] font-semibold leading-tight tracking-[-0.02em] text-ink"
          >
            Gestor de catálogo
          </h2>
        </div>
        <ul className="mt-3 grid gap-2 text-sm leading-relaxed text-ink-2 md:grid-cols-3">
          <li>
            <strong className="font-semibold text-ink">Sí puede:</strong> cargar
            y editar catálogo, stock y los datos propios de cada producto.
          </li>
          <li>
            <strong className="font-semibold text-ink">Costo y margen:</strong>{" "}
            sólo los ve si la dueña activa <code>ver_precio_costo</code>. Es
            lectura: no puede editar el costo.
          </li>
          <li>
            <strong className="font-semibold text-ink">No toca:</strong> caja,
            gastos, balance, borrados directos ni administración general.
          </li>
        </ul>
        <p className="mt-3 rounded-lg border border-line bg-surface/70 px-3 py-2 text-xs leading-relaxed text-ink-2">
          <strong className="font-semibold text-ink">Estado y control:</strong>{" "}
          la auditoría de cambios y los tramos de jornadas y aprobaciones están
          en evolución. No los tomes como funciones cerradas: consultá con la
          dueña el alcance vigente.
        </p>
      </section>

      {/* Índice: anclas rápidas, tampoco se imprime. */}
      {visibles.length > 1 ? (
        <nav aria-label="Índice del manual" className="print:hidden">
          <ul className="-mx-1 flex snap-x gap-1.5 overflow-x-auto px-1 pb-1">
            {visibles.map((seccion) => (
              <li key={`indice-${seccion.id}`} className="snap-start">
                <a
                  href={`#${seccion.id}`}
                  className="focus-ring inline-flex min-h-9 items-center whitespace-nowrap rounded-full border border-line bg-surface px-3 text-xs font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
                >
                  {seccion.titulo}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      {/* Secciones */}
      {visibles.length > 0 ? (
        <div className="space-y-4">
          {visibles.map((seccion) => (
            <SeccionManual key={seccion.id} seccion={seccion} />
          ))}
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-line bg-surface/60 p-6 text-center print:hidden">
          <p className="text-sm font-semibold text-ink">
            No encontramos "{busqueda || categoria || perfil}" en el manual
          </p>
          <p className="mt-1 text-sm text-ink-2">
            Probá con una palabra más corta o con uno de estos atajos:
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            {SUGERENCIAS_BUSQUEDA.map((sugerencia) => (
              <button
                key={sugerencia}
                type="button"
                onClick={() => {
                  setPerfil("todos");
                  setCategoria("todos");
                  setBusqueda(sugerencia);
                }}
                className="focus-ring min-h-9 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
              >
                {sugerencia}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setPerfil("todos");
              setCategoria("todos");
              setBusqueda("");
            }}
            className="focus-ring mt-3 text-xs font-semibold text-accent underline-offset-4 hover:underline"
          >
            Ver todo el manual
          </button>
        </div>
      )}

      {/* Pie: sirve en pantalla y en papel. */}
      <div className="rounded-[20px] border border-line bg-surface p-5 text-center">
        <BookOpen
          aria-hidden="true"
          className="mx-auto h-5 w-5 text-ink-3 print:hidden"
        />
        <p className="mt-2 text-xs leading-relaxed text-ink-3">
          Este manual se adapta al tema Día/Noche y a las paletas de la
          libreta. Si lo imprimís, se ocultan los filtros y queda sólo el
          contenido.
        </p>
        <p className="mt-1.5 text-xs text-ink-3">
          Si algo no coincide con lo que ves en pantalla, avisale a la dueña
          antes de enseñarlo al equipo.
        </p>
      </div>
    </div>
  );
}
