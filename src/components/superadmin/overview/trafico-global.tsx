"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BarChart3,
  Clock,
  Eye,
  Heart,
  MessageCircle,
  RefreshCw,
  Share2,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import {
  DIAS_TRAFICO,
  formatearDuracion,
  formatearTasa,
  maximoSerie,
  resumenEmbudo,
  type NegocioAnalitica,
  type TraficoGlobal,
} from "@/lib/trafico";
import { crearControlSecuenciaCarga } from "@/lib/controlSecuenciaCarga";
import { consultarTraficoGlobal } from "@/lib/traficoNube";
import { cn } from "@/lib/utils";

/**
 * Analítica global del catálogo para el Command Center (Fase 108).
 *
 * Incluye cuenta, catálogo, plan, Founder, GADU y métricas anónimas en una
 * sola RPC set-based. Si falta la migración, muestra una nota y no rompe.
 */
export function TraficoGlobal() {
  const [dias, setDias] = useState<string>("30");
  const [trafico, setTrafico] = useState<TraficoGlobal | null>(null);
  const [cargando, setCargando] = useState(true);
  const [sinSql, setSinSql] = useState(false);
  const [error, setError] = useState("");
  const secuenciaCarga = useRef(crearControlSecuenciaCarga());

  const cargar = useCallback(async () => {
    const solicitud = secuenciaCarga.current.iniciar();
    setCargando(true);
    setError("");
    setSinSql(false);

    const resultado = await consultarTraficoGlobal(Number(dias));
    if (!secuenciaCarga.current.esVigente(solicitud)) return;

    setCargando(false);
    if (resultado.ok) {
      setTrafico(resultado.trafico);
      return;
    }
    setSinSql(Boolean(resultado.sinSql));
    if (!resultado.sinSql) setError(resultado.error);
  }, [dias]);

  useEffect(() => {
    void cargar();
    return () => {
      secuenciaCarga.current.invalidar();
    };
  }, [cargar]);

  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "visible") void cargar();
    };
    const alFoco = () => {
      void cargar();
    };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("focus", alFoco);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("focus", alFoco);
    };
  }, [cargar]);

  return (
    <section
      aria-label="Analítica global del catálogo"
      className="rounded-xl border border-line bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
            Catálogo · analítica global
          </p>
          <h2 className="mt-1 font-display text-lg text-ink">
            Cuentas, catálogo y actividad anónima
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Segmented
            value={dias}
            onChange={setDias}
            ariaLabel="Período de analítica global"
            options={DIAS_TRAFICO.map((valor) => ({
              value: String(valor),
              label: `${valor} días`,
            }))}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => void cargar()}
            loading={cargando}
            iconLeft={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          >
            Reintentar
          </Button>
        </div>
      </div>

      {sinSql ? (
        <p className="mt-4 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2">
          Falta aplicar la Fase 108 (
          <code className="rounded bg-paper/60 px-1 text-xs">
            supabase/sql/fase108-analitica-catalogo.sql
          </code>
          ). Hasta entonces este bloque queda oculto.
        </p>
      ) : error ? (
        <p
          role="alert"
          className="mt-4 break-words whitespace-pre-wrap text-sm text-danger"
        >
          {error}
        </p>
      ) : cargando && !trafico ? (
        <p className="mt-4 text-sm text-ink-3">Cargando analítica…</p>
      ) : trafico ? (
        <TraficoContenido trafico={trafico} />
      ) : (
        <p className="mt-4 text-sm text-ink-3">Todavía no hay datos de catálogo.</p>
      )}
    </section>
  );
}

function TraficoContenido({ trafico }: { trafico: TraficoGlobal }) {
  const { totales, serie, topHoras, negocios } = trafico;
  const embudo = resumenEmbudo(totales);
  const tope = Math.max(1, maximoSerie(serie, "visitas"));

  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi icono={Eye} etiqueta="Visitas" valor={totales.visitas} />
        <Kpi
          icono={Clock}
          etiqueta="Tiempo prom."
          valor={formatearDuracion(totales.promedioSegundos)}
        />
        <Kpi
          icono={BarChart3}
          etiqueta="Vistas"
          valor={totales.vistasProducto}
        />
        <Kpi icono={Heart} etiqueta="Guardados" valor={totales.guardados} />
        <Kpi
          icono={Share2}
          etiqueta="Compartidos"
          valor={totales.compartidos}
        />
        <Kpi
          icono={MessageCircle}
          etiqueta="WhatsApp"
          valor={totales.clicsWhatsapp}
          detalle={formatearTasa(embudo.clicsPorVista)}
        />
      </div>

      <div
        className="flex h-20 items-end gap-0.5"
        role="img"
        aria-label={`Visitas globales por día en los últimos ${trafico.dias} días`}
      >
        {serie.map((punto) => (
          <div
            key={punto.dia}
            className="flex-1"
            title={`${punto.dia} · ${punto.visitas} visitas`}
          >
            <div
              className={cn(
                "w-full rounded-t bg-accent/60",
                punto.visitas === 0 && "bg-line",
              )}
              style={{
                height: `${Math.max(
                  punto.visitas === 0 ? 2 : 6,
                  (punto.visitas / tope) * 100,
                )}%`,
              }}
            />
          </div>
        ))}
      </div>

      {topHoras.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          <span className="mr-1 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-3">
            <Clock aria-hidden="true" className="h-3 w-3" />
            Horas pico
          </span>
          {topHoras.map((hora) => (
            <Badge key={hora.hora} tone="neutral">
              {String(hora.hora).padStart(2, "0")}:00 ·{" "}
              {hora.visitas.toLocaleString("es-AR")}
            </Badge>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-xs text-ink-2">
          <Users aria-hidden="true" className="h-3.5 w-3.5" />
          {trafico.totalNegocios.toLocaleString("es-AR")} cuentas ·{" "}
          {negocios.length.toLocaleString("es-AR")} listadas
        </p>
        <Link
          href="/superadmin/negocios"
          className={cn(
            buttonVariants({ variant: "ghost", size: "sm" }),
            "gap-1.5 text-xs",
          )}
        >
          Ver negocios
        </Link>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-xs">
          <thead className="border-b border-line text-[10px] uppercase tracking-[0.1em] text-ink-3">
            <tr>
              <th className="py-2 pr-3 font-semibold">Cuenta / negocio</th>
              <th className="py-2 pr-3 font-semibold">Plan</th>
              <th className="py-2 pr-3 font-semibold">Catálogo</th>
              <th className="py-2 pr-3 text-right font-semibold">Visitas</th>
              <th className="py-2 pr-3 text-right font-semibold">Tiempo</th>
              <th className="py-2 pr-3 text-right font-semibold">Guardados</th>
              <th className="py-2 pr-3 text-right font-semibold">Compartidos</th>
              <th className="py-2 pr-3 font-semibold">GADU</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {negocios.map((negocio) => (
              <FilaNegocio key={negocio.negocioId} negocio={negocio} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FilaNegocio({ negocio }: { negocio: NegocioAnalitica }) {
  const { dueno, plan, productos, metricas, gadu, redes } = negocio;
  return (
    <tr className="align-top">
      <td className="py-2.5 pr-3">
        <Link
          href={`/superadmin/negocios/${negocio.negocioId}`}
          className="font-semibold text-ink hover:text-accent"
        >
          {negocio.nombre}
        </Link>
        <p className="mt-0.5 max-w-[220px] truncate text-[11px] text-ink-3">
          {dueno.email ?? "Sin email"} · {dueno.telefono ?? "Sin teléfono"}
        </p>
        {redes.instagram || redes.facebook || redes.tiktok ? (
          <p className="mt-0.5 max-w-[220px] truncate text-[10px] text-ink-3">
            {[redes.instagram, redes.facebook, redes.tiktok]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
      </td>
      <td className="py-2.5 pr-3">
        <Badge tone={plan.esLifetime ? "accent" : "neutral"}>
          {plan.esLifetime ? "Founder" : (plan.nombre ?? "Freemium")}
        </Badge>
        {plan.estado ? (
          <p className="mt-0.5 text-[10px] text-ink-3">{plan.estado}</p>
        ) : null}
      </td>
      <td className="py-2.5 pr-3 text-ink-2">
        {productos.publicados.toLocaleString("es-AR")} publicados
        <p className="text-[10px] text-ink-3">
          {productos.cargados.toLocaleString("es-AR")} cargados
        </p>
      </td>
      <td className="py-2.5 pr-3 text-right tabular text-ink">
        {metricas.visitas.toLocaleString("es-AR")}
      </td>
      <td className="py-2.5 pr-3 text-right tabular text-ink-2">
        {formatearDuracion(metricas.promedioSegundos)}
      </td>
      <td className="py-2.5 pr-3 text-right tabular text-ink-2">
        {metricas.guardados.toLocaleString("es-AR")}
      </td>
      <td className="py-2.5 pr-3 text-right tabular text-ink-2">
        {metricas.compartidos.toLocaleString("es-AR")}
      </td>
      <td className="py-2.5 pr-3">
        {gadu ? (
          <span className="font-mono text-[11px] text-ink-2">
            {gadu.codigo}
            <span className="ml-1 text-[10px] text-ink-3">
              {gadu.activo ? "activo" : "consumido"}
            </span>
          </span>
        ) : (
          <span className="text-[11px] text-ink-3">—</span>
        )}
      </td>
    </tr>
  );
}

function Kpi({
  icono: Icono,
  etiqueta,
  valor,
  detalle,
}: {
  icono: typeof Eye;
  etiqueta: string;
  valor: number | string;
  detalle?: string;
}) {
  return (
    <div className="rounded-lg border border-line bg-paper/60 px-3 py-2.5">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-3">
        <Icono aria-hidden="true" className="h-3.5 w-3.5" />
        {etiqueta}
      </p>
      <p className="tabular mt-1 font-display text-xl text-ink">
        {typeof valor === "number" ? valor.toLocaleString("es-AR") : valor}
      </p>
      {detalle ? <p className="text-xs text-ink-3">{detalle}</p> : null}
    </div>
  );
}
