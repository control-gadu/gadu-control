"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";

import type { ContadorPro } from "@/lib/contadorPro";
import { formatMoney } from "@/lib/format";
import { precioMensualPro } from "@/lib/planProLanding";
import type { PlanComercial } from "@/lib/planesComerciales";

interface BuscadorPlanProps {
  planes: readonly PlanComercial[];
  contador: ContadorPro | null;
  pruebaProHabilitada: boolean;
  registroHref: string;
}

const formatoNumero = new Intl.NumberFormat("es-AR");

function numero(valor: number) {
  return formatoNumero.format(valor);
}

function cantidad(valor: number, singular: string, plural: string) {
  return `${numero(valor)} ${valor === 1 ? singular : plural}`;
}

function opcionesUnicas(
  planes: readonly PlanComercial[],
  campo: "limiteProductos" | "limiteEmpleados" | "limiteRevendedores",
): number[] {
  return [...new Set(planes.map((plan) => plan[campo]))]
    .filter((valor) => Number.isFinite(valor) && valor > 0)
    .sort((a, b) => a - b);
}

function GrupoOpciones({
  leyenda,
  opciones,
  valor,
  onCambio,
}: {
  leyenda: string;
  opciones: number[];
  valor: number;
  onCambio: (valor: number) => void;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-ink">{leyenda}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {opciones.map((opcion) => {
          const activo = opcion === valor;
          return (
            <button
              key={opcion}
              type="button"
              aria-pressed={activo}
              onClick={() => onCambio(opcion)}
              className={`focus-ring tabular min-h-[44px] min-w-[52px] rounded-full border px-3 text-sm font-semibold transition-colors motion-reduce:transition-none ${
                activo
                  ? "border-ink bg-ink text-paper"
                  : "border-line bg-transparent text-ink-2 hover:border-ink/40 hover:text-ink"
              }`}
            >
              {numero(opcion)}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function BuscadorPlan({
  planes,
  contador,
  pruebaProHabilitada,
  registroHref,
}: BuscadorPlanProps) {
  const ordenados = useMemo(
    () =>
      [...planes].sort((a, b) => {
        const porProductos = a.limiteProductos - b.limiteProductos;
        return porProductos !== 0
          ? porProductos
          : a.limiteEmpleados - b.limiteEmpleados;
      }),
    [planes],
  );
  const productosDisponibles = useMemo(
    () => opcionesUnicas(ordenados, "limiteProductos"),
    [ordenados],
  );
  const empleadosDisponibles = useMemo(
    () => opcionesUnicas(ordenados, "limiteEmpleados"),
    [ordenados],
  );
  const revendedorasDisponibles = useMemo(
    () => opcionesUnicas(ordenados, "limiteRevendedores"),
    [ordenados],
  );
  const [productos, setProductos] = useState(productosDisponibles[0] ?? 0);
  const [empleados, setEmpleados] = useState(empleadosDisponibles[0] ?? 0);
  const [revendedoras, setRevendedoras] = useState(revendedorasDisponibles[0] ?? 0);

  if (ordenados.length === 0) {
    return (
      <p className="mt-4 max-w-prose text-sm text-ink-2">
        Tarifario no disponible en este momento. No mostramos precios estimados.
      </p>
    );
  }

  const recomendado = ordenados.find(
    (plan) =>
      productos <= plan.limiteProductos &&
      empleados <= plan.limiteEmpleados &&
      revendedoras <= plan.limiteRevendedores,
  );
  const esPro = recomendado?.id === "pro";
  const precioPro = recomendado && esPro
    ? precioMensualPro(contador, recomendado)
    : null;
  const esGratis = recomendado?.precioArs === 0;
  const precio = recomendado
    ? esPro
      ? (precioPro ?? recomendado.precioArs)
      : recomendado.precioArs
    : null;
  const mostrarTarifaEstandar =
    recomendado && esPro && precioPro !== null && precioPro < recomendado.precioArs;

  return (
    <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)] lg:items-start">
      <div className="rounded-[1.2rem] border border-line bg-paper p-4 sm:p-5">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">
          Tres controles
        </p>
        <div className="mt-3 grid gap-4">
          <GrupoOpciones
            leyenda="Productos activos"
            opciones={productosDisponibles}
            valor={productos}
            onCambio={setProductos}
          />
          <GrupoOpciones
            leyenda="Personas en el equipo"
            opciones={empleadosDisponibles}
            valor={empleados}
            onCambio={setEmpleados}
          />
          <GrupoOpciones
            leyenda="Revendedoras"
            opciones={revendedorasDisponibles}
            valor={revendedoras}
            onCambio={setRevendedoras}
          />
        </div>
      </div>

      <div
        aria-live="polite"
        aria-atomic="true"
        className="rounded-[1.2rem] border border-accent/30 bg-accent-soft/45 p-4 sm:p-5"
      >
        {recomendado && precio !== null ? (
          <>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">
              Con tus números
            </p>
            <h3 className="mt-1 font-display text-title text-ink">
              Te alcanza {recomendado.nombre}.
            </h3>
            <p className="mt-1 text-sm text-ink-2">
              Hasta {cantidad(recomendado.limiteProductos, "producto", "productos")},{" "}
              {cantidad(recomendado.limiteEmpleados, "persona en el equipo", "personas en el equipo")} y{" "}
              {cantidad(recomendado.limiteRevendedores, "revendedora", "revendedoras")}.
            </p>

            <div className="mt-3 border-t border-accent/20 pt-3">
              <p className="flex flex-wrap items-baseline gap-x-2 text-ink">
                <span className="amount font-display text-h2 font-semibold">
                  {esGratis ? "Gratis" : formatMoney(precio)}
                  {!esGratis ? <span className="text-sm font-normal">/mes</span> : null}
                </span>
                {esGratis ? (
                  <span className="text-sm text-ink-2">Sin tarjeta · sin vencimiento</span>
                ) : null}
              </p>
              {recomendado && esPro && contador ? (
                <p className="mt-1 text-sm font-semibold text-accent">
                  Cupo {contador.siguienteCupo} · {contador.tramoEtiqueta}
                </p>
              ) : null}
              {mostrarTarifaEstandar && recomendado ? (
                <p className="text-sm text-ink-2">
                  Tarifa estándar {formatMoney(recomendado.precioArs)}/mes.
                </p>
              ) : null}
              {!esGratis ? (
                <p className="mt-1 text-sm text-ink-2">
                  Pago por transferencia o saldo prepago. Activación manual con código.
                </p>
              ) : null}
            </div>

            <div className="mt-3">
              <Link
                href={registroHref}
                className="focus-ring inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-surface transition-colors hover:bg-accent-ink motion-reduce:transition-none sm:w-auto"
              >
                Crear mi cuenta gratis
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-ink-2">
              <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-accent" />
              Precio por negocio, no por persona.
            </p>
          </>
        ) : (
          <>
            <h3 className="font-display text-h2 text-ink">
              Con esos números, ningún plan publicado alcanza.
            </h3>
            <p className="mt-2 text-sm text-ink-2">
              No inventamos un plan a medida. Revisá las opciones o consultá las
              condiciones actuales en las preguntas frecuentes.
            </p>
            <Link
              href="#preguntas"
              className="focus-ring mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-accent underline underline-offset-4"
            >
              Ver preguntas frecuentes
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Link>
          </>
        )}
      </div>

      <p className="text-sm text-ink-2 lg:col-span-2">
        {pruebaProHabilitada
          ? "La prueba Pro opt-in está habilitada por la plataforma; su disponibilidad se gestiona por etapas. Se activa desde Mi suscripción."
          : "La prueba Pro se habilita por etapas según disponibilidad. Se activa desde Mi suscripción."}
      </p>
    </div>
  );
}
