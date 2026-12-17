"use client";

import { useEffect, useState } from "react";
import { Banknote, Coins, HandCoins, TrendingUp } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { SinPermiso } from "@/components/auth/SinPermiso";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatMoney } from "@/lib/format";
import {
  listarMisLiquidaciones,
  obtenerMiRendimiento,
  type LiquidacionRevendedora,
  type RendimientoRevendedora,
} from "@/lib/rendimientoNube";
import { useGeneroRol } from "@/hooks/useGeneroRol";
import {
  etiquetaPluralRolGenero,
  resolverGenero,
} from "@/lib/rolGenero";

export default function RendimientoPage() {
  const { acceso, cargando, rol } = useAcceso();
  const { genero } = useGeneroRol();
  const generoResuelto = resolverGenero(genero, acceso?.nombre);
  const [rendimiento, setRendimiento] = useState<RendimientoRevendedora | null>(null);
  const [liquidaciones, setLiquidaciones] = useState<LiquidacionRevendedora[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    if (cargando || !acceso?.userId || rol !== "revendedor") return;
    let activo = true;
    void Promise.all([
      obtenerMiRendimiento(acceso.userId),
      listarMisLiquidaciones(),
    ]).then(([resultado, historial]) => {
      if (!activo) return;
      if (!resultado.ok || !resultado.rendimiento) {
        setError(resultado.error ?? "No pudimos calcular tu rendimiento.");
      } else {
        setRendimiento(resultado.rendimiento);
      }
      if (historial.ok) setLiquidaciones(historial.liquidaciones);
      setListo(true);
    });
    return () => {
      activo = false;
    };
  }, [acceso?.userId, cargando, rol]);

  if (cargando) {
    return (
      <div className="py-16 text-center text-sm text-ink-3">
        Calculando tu rendimiento…
      </div>
    );
  }

  if (rol !== "revendedor") {
    return (
      <SinPermiso
        motivo={`Mi rendimiento es solo para ${etiquetaPluralRolGenero(
          "revendedor",
          generoResuelto,
        ).toLowerCase()}.`}
      />
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow="Mis ventas"
        title="Mi rendimiento"
        subtitle="Tu comisión y el saldo que tenés que transferirle a la persona a cargo del negocio."
      />

      {error ? (
        <Card className="p-4 text-sm text-danger">{error}</Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          icon={TrendingUp}
          label="Ventas totales"
          value={formatMoney(rendimiento?.ventasTotales ?? 0)}
        />
        <MetricCard
          icon={Coins}
          label="Mi comisión"
          value={formatMoney(rendimiento?.comision ?? 0)}
          detail={`${rendimiento?.porcentajeComision ?? 0}% acordado`}
        />
        <MetricCard
          icon={Banknote}
          label="Monto a transferir a la dueña"
          value={formatMoney(rendimiento?.montoATransferir ?? 0)}
        />
        <MetricCard
          icon={HandCoins}
          label="Saldo pendiente de transferir"
          value={formatMoney(rendimiento?.saldoPendiente ?? 0)}
          accent
        />
      </div>

      {rendimiento && rendimiento.saldoAFavor > 0 ? (
        <Card className="border-amber/40 bg-amber-soft/40 p-4 text-sm text-ink-2">
          <p className="font-semibold text-ink">
            Saldo a favor: {formatMoney(rendimiento.saldoAFavor)}
          </p>
          <p className="mt-1">
            Después de las devoluciones, tu neto bajó por debajo de lo que ya
            transferiste. Ese exceso queda a favor tuyo: se descuenta de tus
            próximas comisiones o la dueña puede devolvértelo.
          </p>
        </Card>
      ) : null}

      <Card>
        <div className="p-4 md:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-h3 text-ink">Historial de liquidaciones</h2>
              <p className="mt-1 text-sm text-ink-2">
                Transferencias que ya le hiciste a la dueña.
              </p>
            </div>
            <Badge tone="neutral">{liquidaciones.length}</Badge>
          </div>

          {!listo ? (
            <p className="py-8 text-center text-sm text-ink-3">Cargando…</p>
          ) : liquidaciones.length === 0 ? (
            <div className="mt-4 rounded-lg border border-dashed border-line px-4 py-8 text-center">
              <p className="font-semibold text-ink">Todavía no registraste transferencias.</p>
              <p className="mt-1 text-sm text-ink-2">
                Cuando le transfieras el neto a la dueña, va a aparecer acá.
              </p>
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead className="border-b border-line bg-surface-2/60 text-[10px] uppercase tracking-[0.12em] text-ink-3">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Fecha</th>
                    <th className="px-3 py-2.5 font-semibold">Monto transferido</th>
                    <th className="px-3 py-2.5 font-semibold">Notas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {liquidaciones.map((fila) => (
                    <tr key={fila.id}>
                      <td className="px-3 py-3 text-ink-2">{formatDateTime(fila.fecha)}</td>
                      <td className="px-3 py-3 font-semibold text-ink tabular">
                        {formatMoney(fila.montoPagadoADuena)}
                      </td>
                      <td className="px-3 py-3 text-ink-2">{fila.notas ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
  accent = false,
}: {
  icon: typeof TrendingUp;
  label: string;
  value: string;
  detail?: string;
  accent?: boolean;
}) {
  return (
    <Card className={accent ? "border-accent/40" : undefined}>
      <div className="space-y-2 p-4 md:p-5">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent">
          <Icon aria-hidden="true" className="h-4 w-4" />
        </span>
        <p className="text-sm text-ink-3">{label}</p>
        <p className="amount text-2xl font-bold text-ink">{value}</p>
        {detail ? <p className="text-xs text-ink-3">{detail}</p> : null}
      </div>
    </Card>
  );
}
