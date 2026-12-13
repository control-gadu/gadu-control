"use client";

import { useEffect, useState } from "react";
import { Copy, Gift, Link2, Users } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { linkReferidoNegocio } from "@/lib/referidoNegocio";
import {
  consultarReferidoResumen,
  type ResumenReferido,
} from "@/lib/referidoNegocioNube";

/**
 * Tarjeta inicial de referidos de negocios.
 *
 * Sólo muestra el código, el link y el progreso agregado. No expone email,
 * teléfono ni ningún dato de los negocios referidos.
 */
export function TarjetaReferidos() {
  const { toast } = useToast();
  const [resumen, setResumen] = useState<ResumenReferido | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let activo = true;
    void consultarReferidoResumen().then((resultado) => {
      if (!activo) return;
      setCargando(false);
      if (resultado.ok && resultado.resumen) setResumen(resultado.resumen);
    });
    return () => {
      activo = false;
    };
  }, []);

  if (cargando || !resumen) return null;

  const link =
    linkReferidoNegocio(
      resumen.codigo,
      typeof window !== "undefined" ? window.location.origin : null,
    ) || resumen.link;

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Link de referido copiado", tone: "success" });
    } catch {
      toast({
        title: "No pudimos copiar",
        description: link,
        tone: "error",
      });
    }
  }

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Gift className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
            </span>
            <div>
              <h2 className="text-h2 text-ink">Invitá negocios y ganá Pro</h2>
              <p className="mt-1 text-sm text-ink-2">
                Cuando 10 negocios que invites pasen a Pro pago, ganás 3 meses de Pro.
              </p>
            </div>
          </div>
          {resumen.proCreditoHasta ? (
            <Badge tone="accent">Pro por referidos</Badge>
          ) : (
            <Badge tone="outline">Referidos</Badge>
          )}
        </div>

        <div className="rounded-lg border border-line bg-surface-2/60 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                Tu código
              </p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-ink">
                {resumen.codigo}
              </p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => void copiar()}>
              <Copy aria-hidden="true" className="h-4 w-4" />
              Copiar link
            </Button>
          </div>
          <p className="mt-2 flex items-center gap-1.5 break-all text-xs text-ink-3">
            <Link2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            {link}
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-md border border-line px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.1em] text-ink-3">Convertidos</p>
            <p className="amount mt-0.5 text-h3 text-ink">{resumen.convertidos}/10</p>
          </div>
          <div className="rounded-md border border-line px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.1em] text-ink-3">En garantía</p>
            <p className="amount mt-0.5 text-h3 text-ink">{resumen.enGarantia}</p>
          </div>
          <div className="rounded-md border border-line px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.1em] text-ink-3">Pendientes</p>
            <p className="amount mt-0.5 text-h3 text-ink">{resumen.pendientes}</p>
          </div>
          <div className="rounded-md border border-line px-3 py-2">
            <p className="text-[10px] uppercase tracking-[0.1em] text-ink-3">Próximo premio</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-ink">
              <Users aria-hidden="true" className="h-4 w-4 text-accent" />
              Faltan {resumen.faltanParaProximoBloque}
            </p>
          </div>
        </div>

        <p className="text-xs text-ink-3">
          Sumamos al contador cuando el negocio referido paga Pro. La garantía de 20 días
          protege el premio ante un reembolso; cada bloque de 10 acredita 3 meses de Pro.
        </p>

        {resumen.beneficios > 0 ? (
          <p className="text-xs font-medium text-accent">
            {resumen.beneficios} beneficio{resumen.beneficios === 1 ? "" : "s"} de Pro
            {resumen.proCreditoHasta
              ? ` · activo hasta ${new Date(resumen.proCreditoHasta).toLocaleDateString("es-AR")}`
              : ""}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
