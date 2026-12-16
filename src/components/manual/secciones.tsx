import {
  AlertTriangle,
  Check,
  Lightbulb,
  Minus,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import {
  ILUSTRACIONES_SECCION,
  AREAS_ROLES,
  FILAS_ROLES,
  NOTA_VISITANTE,
  PERFILES,
  type Acceso,
  type FilaRol,
  type PasoManual,
  type PerfilManual,
  type SeccionManual,
} from "./contenido";

/**
 * Piezas visuales del Manual Operativo.
 *
 * Todo sale de los tokens de `globals.css` (`--surface`, `--ink`, `--line`,
 * `--accent`, `--amber`): no hay colores nuevos ni estilos globales, así el
 * manual hereda Día/Noche y todas las paletas sin tocar el CSS de la app.
 */

/* -------------------------------------------------------------------------- */
/* Recuadros de riesgo y atajo                                                */
/* -------------------------------------------------------------------------- */

export function Recuadro({
  tipo,
  children,
}: {
  tipo: "ojo" | "tip";
  children: React.ReactNode;
}) {
  const esOjo = tipo === "ojo";
  const Icono = esOjo ? AlertTriangle : Lightbulb;

  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2.5",
        esOjo
          ? "border-amber/40 bg-amber-soft/55"
          : "border-accent/30 bg-accent-soft/45",
      )}
    >
      <p
        className={cn(
          "flex items-center gap-1.5 text-micro font-semibold uppercase tracking-[0.1em]",
          esOjo ? "text-amber" : "text-accent",
        )}
      >
        <Icono aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        {esOjo ? "Ojo con esto" : "Tip práctico"}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-ink-2">{children}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Pasos y lista de errores                                                   */
/* -------------------------------------------------------------------------- */

export function PasosBreves({ pasos }: { pasos: readonly PasoManual[] }) {
  return (
    <ol className="space-y-3">
      {pasos.map((paso, indice) => (
        <li key={paso.titulo} className="flex gap-2.5">
          <span
            aria-hidden="true"
            className="tabular mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold leading-none text-ink-2"
          >
            {indice + 1}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">{paso.titulo}</p>
            <p className="mt-0.5 text-sm leading-relaxed text-ink-2">
              {paso.detalle}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function ListaEvitar({ items }: { items: readonly string[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <X
            aria-hidden="true"
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger"
            strokeWidth={2.2}
          />
          <span className="text-sm leading-relaxed text-ink-2">{item}</span>
        </li>
      ))}
    </ul>
  );
}

/* -------------------------------------------------------------------------- */
/* Tabla de roles                                                             */
/* -------------------------------------------------------------------------- */

const ACCESO_ETIQUETA: Record<Acceso, string> = {
  si: "puede",
  no: "no puede",
  limitado: "con límite",
};

const ACCESO_TONO: Record<Acceso, "accent" | "neutral" | "amber"> = {
  si: "accent",
  no: "neutral",
  limitado: "amber",
};

const ACCESO_ICONO: Record<Acceso, typeof Check> = {
  si: Check,
  no: X,
  limitado: Minus,
};

const PERFIL_ETIQUETA: Record<PerfilManual, string> = {
  duena: "Dueña",
  empleada: "Empleada",
  revendedora: "Revendedora",
};

function ChipAcceso({
  perfil,
  acceso,
}: {
  perfil: PerfilManual;
  acceso: Acceso;
}) {
  const Icono = ACCESO_ICONO[acceso];
  const etiqueta = PERFIL_ETIQUETA[perfil];

  return (
    <Badge
      tone={ACCESO_TONO[acceso]}
      className="gap-1"
      title={`${etiqueta}: ${ACCESO_ETIQUETA[acceso]}`}
    >
      <Icono aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={2.4} />
      {etiqueta}
      <span className="sr-only">: {ACCESO_ETIQUETA[acceso]}</span>
    </Badge>
  );
}

function FilaPermiso({ fila }: { fila: FilaRol }) {
  return (
    <li className="ledger-row px-3 py-3 sm:px-4">
      <p className="text-sm font-medium text-ink">{fila.accion}</p>
      {fila.nota ? (
        <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{fila.nota}</p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <ChipAcceso perfil="duena" acceso={fila.admin} />
        <ChipAcceso perfil="empleada" acceso={fila.empleado} />
        <ChipAcceso perfil="revendedora" acceso={fila.revendedor} />
      </div>
    </li>
  );
}

/**
 * Permisos por área, en formato de renglones de libreta.
 *
 * Se agrupa por área (y no en una tabla de cuatro columnas) para que en el
 * celular se lea de corrido, sin scroll horizontal ni letra microscópica.
 */
export function TablaRoles() {
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">
          Permisos por perfil
        </h3>
        <p className="tabular text-xs text-ink-3">
          {FILAS_ROLES.length} reglas · 3 perfiles
        </p>
      </div>

      <div className="mt-2 space-y-4">
        {AREAS_ROLES.map((area) => {
          const filas = FILAS_ROLES.filter((fila) => fila.area === area);
          if (filas.length === 0) return null;

          return (
            <div key={area} className="surface-flat overflow-hidden">
              <p className="eyebrow border-b border-line bg-surface-2/50 px-3 py-2 sm:px-4">
                {area}
              </p>
              <ul>
                {filas.map((fila) => (
                  <FilaPermiso key={fila.accion} fila={fila} />
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-3">
        <span className="inline-flex items-center gap-1">
          <Check aria-hidden="true" className="h-3 w-3 text-accent" />
          Puede
        </span>
        <span className="inline-flex items-center gap-1">
          <Minus aria-hidden="true" className="h-3 w-3 text-amber" />
          Con límite (leé la nota)
        </span>
        <span className="inline-flex items-center gap-1">
          <X aria-hidden="true" className="h-3 w-3 text-danger" />
          No puede
        </span>
      </p>
    </div>
  );
}

/** Aclaración: el visitante del catálogo público no es un rol de cuenta. */
export function NotaVisitante() {
  return (
    <p className="mt-3 rounded-md border border-line/70 bg-surface-2/40 px-3 py-2.5 text-sm leading-relaxed text-ink-2">
      <span className="font-semibold text-ink">Visitante del catálogo: </span>
      {NOTA_VISITANTE}
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/* Sección completa                                                           */
/* -------------------------------------------------------------------------- */

function textoPara(seccion: SeccionManual): string {
  if (seccion.para === "todos") return "Para todo el equipo";
  return seccion.para
    .map((perfil) => PERFILES.find((def) => def.id === perfil)?.etiqueta ?? perfil)
    .join(" · ");
}

export function SeccionManual({ seccion }: { seccion: SeccionManual }) {
  const ilustracion = ILUSTRACIONES_SECCION[seccion.id];
  return (
    <section
      id={seccion.id}
      aria-labelledby={`${seccion.id}-titulo`}
      className="scroll-mt-24 break-inside-avoid"
    >
      <Card className="p-4 md:p-5 print:shadow-none">
        <div className="flex items-start gap-3">
          {ilustracion ? (
            <div className="flex-shrink-0" aria-hidden="true">
              <div
                className="w-10 h-10 flex items-center justify-center rounded-lg bg-accent-soft/30"
                dangerouslySetInnerHTML={{ __html: ILUSTRACIONES_SECCION[seccion.id] }}
              />
            </div>
          ) : null}
          <div className="min-w-0">
            <p className="eyebrow">{seccion.eyebrow}</p>
            <h2
              id={`${seccion.id}-titulo`}
              className="mt-1 font-display text-h2 text-ink"
            >
              {seccion.titulo}
            </h2>
            <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-ink-2">
              {seccion.paraQue}
            </p>
          </div>
        </div>

        <div className="mt-2.5">
          <Badge tone="outline">{textoPara(seccion)}</Badge>
        </div>

        <div className="mt-4">
          <h3 className="text-sm font-semibold text-ink">En el día a día</h3>
          <div className="mt-2">
            <PasosBreves pasos={seccion.diaADia} />
          </div>
        </div>

        <div className="mt-4">
          <h3 className="text-sm font-semibold text-ink">Qué evitar</h3>
          <div className="mt-2">
            <ListaEvitar items={seccion.evitar} />
          </div>
        </div>

        <div className="mt-4 grid gap-2.5">
          <Recuadro tipo="ojo">{seccion.ojo}</Recuadro>
          <Recuadro tipo="tip">{seccion.tip}</Recuadro>
        </div>

        {seccion.bloqueRoles ? (
          <>
            <TablaRoles />
            <NotaVisitante />
          </>
        ) : null}
      </Card>
    </section>
  );
}
