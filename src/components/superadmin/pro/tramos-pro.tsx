"use client";

import { useEffect, useState } from "react";
import { Save, TriangleAlert } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useCotizacionPanel } from "@/components/cotizacion/use-cotizacion-panel";
import { EstadoTasas } from "@/components/cotizacion/estado-tasas";
import { formatearArs } from "@/lib/suscripcion";
import { guardarTramoPro } from "@/lib/proCuposNube";
import { validarTramoPro } from "@/lib/proCupos";
import type { TramoPro } from "@/lib/resumenPro";

interface FormTramo {
  precioUsd: string;
  arsPorUsd: string;
  etiqueta: string;
}

/**
 * Editor de los 4 tramos Pro (Fase 114).
 *
 * Solo cambia el precio de los PRÓXIMOS cupos: no toca cupos ya asignados ni
 * `precio_pactado_ars`. Los rangos 1–20/21–40/41–60/61+ son fijos.
 */
export function TramosPro({
  tramos,
  onSaved,
}: {
  tramos: TramoPro[];
  onSaved: () => void | Promise<void>;
}) {
  const { toast } = useToast();
  const { cotizacion, simulado } = useCotizacionPanel();
  const [form, setForm] = useState<Record<number, FormTramo>>({});
  const [guardando, setGuardando] = useState<number | null>(null);
  const [motivo, setMotivo] = useState("");

  useEffect(() => {
    const siguiente: Record<number, FormTramo> = {};
    for (const tramo of tramos) {
      siguiente[tramo.tramo] = {
        precioUsd: tramo.precioUsd ? String(tramo.precioUsd) : "",
        arsPorUsd:
          tramo.arsPorUsd !== null
            ? String(tramo.arsPorUsd)
            : cotizacion.arsPorUsd > 0
              ? String(cotizacion.arsPorUsd)
              : "",
        etiqueta: tramo.etiqueta,
      };
    }
    setForm(siguiente);
    // La cotización solo completa el valor inicial; no pisa lo que se está
    // editando si el operador ya escribió una tasa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tramos]);

  const actualizar = (tramo: number, campo: keyof FormTramo, valor: string) => {
    setForm((actual) => ({
      ...actual,
      [tramo]: { ...actual[tramo], [campo]: valor },
    }));
  };

  const guardar = async (tramo: TramoPro) => {
    const actual = form[tramo.tramo];
    if (!actual) return;

    if (motivo.trim().length < 3) {
      toast({
        title: "Motivo obligatorio",
        description:
          "Escribí por qué cambiás el precio del tramo. Queda en la auditoría.",
        tone: "error",
      });
      return;
    }

    if (simulado || cotizacion.stale) {
      toast({
        title: "Actualizá la cotización",
        description:
          "No guardamos precios con un blue simulado, vencido o de respaldo.",
        tone: "error",
      });
      return;
    }

    const usd = Number(actual.precioUsd.replace(",", "."));
    const tasa = Number(actual.arsPorUsd.replace(",", "."));
    const error = validarTramoPro(tramo.tramo, usd, tasa);
    if (error) {
      toast({
        title: "No pudimos guardar el tramo",
        description:
          error === "tasa_invalida"
            ? "La tasa ARS/USD no es válida."
            : error === "precio_usd_invalido"
              ? "El precio en USD no es válido."
              : "Revisá el precio y la tasa.",
        tone: "error",
      });
      return;
    }

    setGuardando(tramo.tramo);
    const resultado = await guardarTramoPro({
      tramo: tramo.tramo,
      precioUsd: usd,
      arsPorUsd: tasa,
      etiqueta: actual.etiqueta,
      motivo: motivo.trim(),
    });
    setGuardando(null);

    if (!resultado.ok) {
      toast({
        title: "No pudimos guardar el tramo",
        description: resultado.error ?? "Probá de nuevo.",
        tone: "error",
      });
      return;
    }

    toast({
      title: `Tramo ${tramo.tramo} actualizado`,
      description: `Próximos cupos: ${formatearArs(resultado.precioArs ?? 0)}/mes. Los cupos ya asignados no cambian.`,
      tone: "success",
    });
    await onSaved();
  };

  if (tramos.length === 0) return null;

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-h2 text-ink">
              Precios por tramo
            </h2>
            <p className="mt-0.5 text-sm text-ink-3">
              Editá USD y tasa; el ARS se calcula automáticamente. Los cupos ya
              asignados conservan su precio pactado.
            </p>
          </div>
          <EstadoTasas cotizacion={cotizacion} />
        </div>

        <div className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/40 px-3 py-2 text-xs text-ink-2">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
          <p>
            Los rangos 1–20, 21–40, 41–60 y 61+ quedan fijos. Esto solo cambia el
            precio de las próximas asignaciones; no reescribe
            <code className="mx-1 rounded bg-paper/60 px-1">precio_pactado_ars</code>
            de quienes ya tienen cupo.
          </p>
        </div>

        {simulado || cotizacion.stale ? (
          <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-xs text-ink-2">
            {simulado
              ? "La cotización está simulada."
              : "La cotización está vencida o es de respaldo."}{" "}
            Actualizá el blue antes de guardar para evitar una tasa inventada.
          </p>
        ) : null}

        <div className="max-w-xl space-y-1.5">
          <label
            htmlFor="tramo-motivo"
            className="text-xs font-semibold uppercase tracking-[0.1em] text-ink-3"
          >
            Motivo del cambio
          </label>
          <Input
            id="tramo-motivo"
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
            placeholder="Ej. actualización de lista de precios de diciembre"
            maxLength={200}
            aria-required="true"
          />
          <p className="text-xs text-ink-3">
            Obligatorio. Queda registrado en la auditoría junto con el precio
            anterior y el nuevo.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-[0.12em] text-ink-3">
                <th className="px-2 py-2">Tramo</th>
                <th className="px-2 py-2">USD/mes</th>
                <th className="px-2 py-2">Tasa ARS/USD</th>
                <th className="px-2 py-2">ARS calculado</th>
                <th className="px-2 py-2">Etiqueta</th>
                <th className="px-2 py-2 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {tramos.map((tramo) => {
                const actual = form[tramo.tramo];
                if (!actual) return null;
                const usd = Number(actual.precioUsd.replace(",", "."));
                const tasa = Number(actual.arsPorUsd.replace(",", "."));
                const ars =
                  Number.isFinite(usd) && Number.isFinite(tasa)
                    ? Math.round(usd * tasa * 100) / 100
                    : 0;
                return (
                  <tr key={tramo.tramo} className="border-b border-line/70">
                    <td className="px-2 py-3">
                      <Badge tone="neutral">Tramo {tramo.tramo}</Badge>
                      <p className="mt-1 text-xs text-ink-3">
                        {tramo.desdeCupo}–{tramo.hastaCupo ?? "∞"}
                      </p>
                    </td>
                    <td className="px-2 py-3">
                      <Input
                        type="number"
                        min="0"
                        step="0.01"
                        value={actual.precioUsd}
                        onChange={(evento) =>
                          actualizar(tramo.tramo, "precioUsd", evento.target.value)
                        }
                        aria-label={`Precio USD del tramo ${tramo.tramo}`}
                        className="h-9 w-28"
                      />
                    </td>
                    <td className="px-2 py-3">
                      <Input
                        type="number"
                        min="0"
                        step="0.0001"
                        value={actual.arsPorUsd}
                        onChange={(evento) =>
                          actualizar(tramo.tramo, "arsPorUsd", evento.target.value)
                        }
                        aria-label={`Tasa ARS por USD del tramo ${tramo.tramo}`}
                        className="h-9 w-32"
                      />
                    </td>
                    <td className="px-2 py-3">
                      <span className="font-semibold text-ink">
                        {ars > 0 ? formatearArs(ars) : "—"}
                      </span>
                      <p className="text-xs text-ink-3">por mes</p>
                    </td>
                    <td className="px-2 py-3">
                      <Input
                        value={actual.etiqueta}
                        onChange={(evento) =>
                          actualizar(tramo.tramo, "etiqueta", evento.target.value)
                        }
                        aria-label={`Etiqueta del tramo ${tramo.tramo}`}
                        maxLength={80}
                        className="h-9 w-40"
                      />
                    </td>
                    <td className="px-2 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        loading={guardando === tramo.tramo}
                        disabled={guardando !== null || simulado || cotizacion.stale}
                        onClick={() => void guardar(tramo)}
                        iconLeft={<Save className="h-3.5 w-3.5" />}
                      >
                        Guardar
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Card>
  );
}
