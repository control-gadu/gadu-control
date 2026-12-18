"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Gift,
  LoaderCircle,
  RotateCw,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import {
  consolidarReferidosAdmin,
  consultarReferidosAdmin,
  mensajeErrorReferidosAdmin,
  revertirReferidoAdmin,
  type AdminBeneficio,
  type AdminReferido,
  type AdminReferidosDashboard,
} from "@/lib/referidosAdminNube";

function fecha(valor: string | null): string {
  if (!valor) return "—";
  const d = new Date(valor);
  return Number.isFinite(d.getTime())
    ? d.toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" })
    : "—";
}

const ESTADO_LABEL: Record<AdminReferido["estado"], string> = {
  pendiente: "Pendiente",
  pro_pago: "En garantía",
  consolidado: "Consolidado",
  beneficio_otorgado: "Beneficio otorgado",
  rechazado: "Rechazado",
  revertido: "Revertido",
};

function tonoEstado(estado: AdminReferido["estado"]): BadgeTone {
  if (estado === "consolidado" || estado === "beneficio_otorgado") return "accent";
  if (estado === "revertido" || estado === "rechazado") return "danger";
  if (estado === "pro_pago") return "amber";
  return "neutral";
}

function tonoBeneficio(estado: AdminBeneficio["estado"]): BadgeTone {
  if (estado === "acreditado") return "accent";
  if (estado === "revertido") return "danger";
  return "neutral";
}

export function ReferidosPanel() {
  const { toast } = useToast();
  const [datos, setDatos] = useState<AdminReferidosDashboard | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    const resultado = await consultarReferidosAdmin();
    setCargando(false);
    if (!resultado.ok) {
      setError(
        resultado.motivo === "no_superadmin"
          ? mensajeErrorReferidosAdmin("no_superadmin")
          : resultado.error ?? "No pudimos cargar los referidos.",
      );
      return;
    }
    setError("");
    setDatos(resultado);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function revertir(referido: AdminReferido) {
    if (
      !window.confirm(
        `¿Revertir el referido de ${referido.referidoNombre}? Esta acción deja el beneficio sin efecto.`,
      )
    ) {
      return;
    }

    const resultado = await revertirReferidoAdmin(referido.id, "Reversión desde SuperAdmin");
    if (!resultado.ok) {
      toast({
        title: "No pudimos revertir",
        description: mensajeErrorReferidosAdmin(resultado.motivo),
        tone: "error",
      });
      return;
    }
    toast({ title: "Referido revertido", tone: "success" });
    await cargar();
  }

  async function consolidar() {
    const resultado = await consolidarReferidosAdmin(200);
    if (!resultado.ok) {
      toast({
        title: "No pudimos consolidar",
        description: resultado.error ?? "Error desconocido",
        tone: "error",
      });
      return;
    }
    toast({
      title: "Consolidación completada",
      description: `${resultado.revisados} revisados · ${resultado.consolidados} consolidados`,
      tone: "success",
    });
    await cargar();
  }

  const resumen = datos?.resumen;
  const referidos = datos?.referidos ?? [];
  const beneficios = datos?.beneficios ?? [];

  return (
    <div className="space-y-4">
      {error ? (
        <div className="rounded-lg border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <section aria-label="Métricas de referidos" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card tone="flat" className="p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">Atribuidos</p>
          <p className="amount mt-1 text-h2 text-ink">{resumen?.total ?? 0}</p>
          <p className="mt-1 text-xs text-ink-3">{resumen?.pendientes ?? 0} pendientes</p>
        </Card>
        <Card tone="flat" className="p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">En garantía</p>
          <p className="amount mt-1 text-h2 text-ink">{resumen?.enGarantia ?? 0}</p>
          <p className="mt-1 text-xs text-ink-3">Pago Pro confirmado</p>
        </Card>
        <Card tone="flat" className="p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">Consolidados</p>
          <p className="amount mt-1 text-h2 text-ink">{resumen?.consolidados ?? 0}</p>
          <p className="mt-1 text-xs text-ink-3">Listos para bloque</p>
        </Card>
        <Card tone="flat" className="p-4">
          <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">Créditos activos</p>
          <p className="amount mt-1 text-h2 text-ink">{resumen?.creditosActivos ?? 0}</p>
          <p className="mt-1 text-xs text-ink-3">
            {resumen?.beneficiosAcreditados ?? 0} beneficios acreditados
          </p>
        </Card>
      </section>

      <Card>
        <div className="p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users aria-hidden="true" className="h-5 w-5 text-accent" />
              <h2 className="text-h3 text-ink">Atribuciones</h2>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={consolidar}
                disabled={cargando}
              >
                <RotateCw aria-hidden="true" className="h-4 w-4" />
                Consolidar ahora
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => void cargar()} disabled={cargando}>
                <RotateCw aria-hidden="true" className="h-4 w-4" />
                Actualizar
              </Button>
            </div>
          </div>

          {cargando ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-ink-3">
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              Cargando…
            </p>
          ) : referidos.length === 0 ? (
            <p className="mt-4 text-sm text-ink-3">Todavía no hay referidos atribuidos.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.1em] text-ink-3">
                    <th className="px-2 py-2 font-semibold">Referente</th>
                    <th className="px-2 py-2 font-semibold">Referido</th>
                    <th className="px-2 py-2 font-semibold">Estado</th>
                    <th className="px-2 py-2 font-semibold">Garantía</th>
                    <th className="px-2 py-2 font-semibold">Crédito</th>
                    <th className="px-2 py-2 text-right font-semibold">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {referidos.map((referido) => (
                    <tr key={referido.id} className="border-b border-line/70">
                      <td className="px-2 py-2">
                        <Link
                          href={`/superadmin/negocios/${referido.referenteNegocioId}`}
                          className="font-medium text-ink hover:text-accent"
                        >
                          {referido.referenteNombre}
                        </Link>
                        <p className="font-mono text-[11px] text-ink-3">{referido.referenteCodigo}</p>
                      </td>
                      <td className="max-w-[190px] px-2 py-2">
                        <Link
                          href={`/superadmin/negocios/${referido.referidoNegocioId}`}
                          className="text-ink-2 hover:text-accent"
                        >
                          {referido.referidoNombre}
                        </Link>
                        <p className="text-[11px] text-ink-3">Alta {fecha(referido.creadoEn)}</p>
                      </td>
                      <td className="px-2 py-2">
                        <Badge tone={tonoEstado(referido.estado)}>
                          {ESTADO_LABEL[referido.estado]}
                        </Badge>
                      </td>
                      <td className="px-2 py-2 text-ink-2">{fecha(referido.garantiaHasta)}</td>
                      <td className="px-2 py-2 text-ink-2">{fecha(referido.proCreditoHasta)}</td>
                      <td className="px-2 py-2 text-right">
                        {referido.estado === "pro_pago" || referido.estado === "consolidado" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void revertir(referido)}
                            title="Revertir referido"
                          >
                            <XCircle aria-hidden="true" className="h-4 w-4" />
                            <span className="sr-only">Revertir</span>
                          </Button>
                        ) : (
                          <span className="text-xs text-ink-3">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <div className="p-4 md:p-5">
          <div className="flex items-center gap-2">
            <Gift aria-hidden="true" className="h-5 w-5 text-accent" />
            <h2 className="text-h3 text-ink">Beneficios por bloque</h2>
          </div>

          {beneficios.length === 0 ? (
            <p className="mt-4 text-sm text-ink-3">Todavía no hay bloques de 10 completados.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.1em] text-ink-3">
                    <th className="px-2 py-2 font-semibold">Referente</th>
                    <th className="px-2 py-2 font-semibold">Bloque</th>
                    <th className="px-2 py-2 font-semibold">Estado</th>
                    <th className="px-2 py-2 font-semibold">Desde</th>
                    <th className="px-2 py-2 font-semibold">Hasta</th>
                  </tr>
                </thead>
                <tbody>
                  {beneficios.map((beneficio) => (
                    <tr key={beneficio.id} className="border-b border-line/70">
                      <td className="px-2 py-2">
                        <Link
                          href={`/superadmin/negocios/${beneficio.referenteNegocioId}`}
                          className="text-ink hover:text-accent"
                        >
                          {beneficio.referenteNombre}
                        </Link>
                      </td>
                      <td className="px-2 py-2 text-ink-2">#{beneficio.bloque}</td>
                      <td className="px-2 py-2">
                        <Badge tone={tonoBeneficio(beneficio.estado)}>{beneficio.estado}</Badge>
                      </td>
                      <td className="px-2 py-2 text-ink-2">{fecha(beneficio.desde)}</td>
                      <td className="px-2 py-2 text-ink-2">{fecha(beneficio.hasta)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <p className="flex items-start gap-2 text-xs text-ink-3">
        <ShieldCheck aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        Este panel no muestra emails ni teléfonos de terceros, y no modifica pagos, cupos, precios ni MRR.
      </p>
    </div>
  );
}
