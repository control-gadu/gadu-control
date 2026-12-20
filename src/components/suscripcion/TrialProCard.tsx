"use client";

import { ArrowUpRight, Clock, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateShort } from "@/lib/format";
import type { Suscripcion } from "@/lib/suscripcion";
import { rutaConOrigen, type OrigenGadu } from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

/**
 * Tarjeta de prueba Pro de 15 días.
 *
 * No es un plan pago: mientras está activa, la app muestra catálogo ampliado y
 * landing Pro, pero la suscripción sigue siendo Freemium: sin cupo, sin precio
 * pactado y sin pago. El equipo conserva el límite Freemium. Al vencer vuelve
 * a Freemium y no se puede repetir.
 */
export function TrialProCard({
  suscripcion,
  iniciando,
  onIniciar,
  esAdmin,
  origen = null,
  habilitada = false,
}: {
  suscripcion: Suscripcion;
  iniciando: boolean;
  onIniciar: () => void;
  /** La prueba solo la puede iniciar la dueña/admin. */
  esAdmin: boolean;
  /** Conserva el contexto de Turnos en el CTA. */
  origen?: OrigenGadu | null;
  /** Flag global (Fase 162). Default fail-closed: sin dato, no se ofrece la prueba. */
  habilitada?: boolean;
}) {
  const esPrueba = suscripcion.esPruebaPro === true;
  const usada = suscripcion.proTrialUsado === true;
  const esFreemium =
    suscripcion.plan.codigo === "freemium" ||
    suscripcion.esGratis === true;
  const hrefPlan =
    (origen &&
      rutaConOrigen(
        "/suscripcion?plan=pro&dias=30#contratar-plan",
        origen,
      )) ||
    "/suscripcion?plan=pro&dias=30#contratar-plan";

  if (!esAdmin) return null;
  if (suscripcion.esLifetime || suscripcion.limitesIlimitados === true) {
    return null;
  }
  // Solo Freemium o una prueba activa: un Pro/Premium pago no muestra la tarjeta.
  if (!esPrueba && !esFreemium) return null;

  const hasta = suscripcion.proTrialHasta
    ? formatDateShort(suscripcion.proTrialHasta)
    : null;
  const dias = Math.max(0, suscripcion.diasRestantes ?? 0);

  if (esPrueba) {
    return (
      <Card>
        <div className="space-y-3 p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="eyebrow">Prueba Pro</p>
              <h2 className="font-display text-title text-ink">
                {dias > 0 ? `Te quedan ${dias} días` : "Último día de prueba"}
              </h2>
              <p className="mt-1 text-sm text-ink-2">
                Tenés catálogo de hasta 100 productos y landing, sin cupo
                promocional ni precio pactado. El Pro pago tiene 300 productos.
                El equipo sigue en 1 empleada y 1 revendedora.
                {hasta ? ` Termina el ${hasta}.` : ""}
              </p>
            </div>
            <Badge tone="accent">Prueba activa</Badge>
          </div>

          <div className="flex items-start gap-2 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2.5 text-sm text-ink-2">
            <Clock
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <p>
              Si no pasás a Pro, al vencer volvés a Freemium permanente con 30
              productos, los que superen los 30 quedan pausados sin borrarse
              y la landing se despublica conservando tus datos. No se bloquea
              la libreta.
            </p>
          </div>

          <a
            href={hrefPlan}
            className={cn(
              buttonVariants({ variant: "primary", size: "sm" }),
              "w-fit gap-2",
            )}
          >
            Pasar a Pro
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </Card>
    );
  }

  if (usada) {
    return (
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 md:p-5">
          <div>
            <p className="eyebrow">Prueba Pro</p>
            <p className="mt-1 text-sm text-ink-2">
              La prueba de 15 días ya fue usada en este negocio.
            </p>
          </div>
          <a
            href={hrefPlan}
            className={cn(
              buttonVariants({ variant: "outline", size: "sm" }),
              "gap-2",
            )}
          >
            Ver planes
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </Card>
    );
  }

  // Flag apagado: no se ofrece iniciar la prueba. Los estados de prueba activa
  // y "ya usada" ya se resolvieron arriba y se conservan intactos.
  if (!habilitada) return null;

  return (
    <Card>
      <div className="space-y-3 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">Probar Pro</p>
            <h2 className="font-display text-title text-ink">
              15 días de Pro, sin tarjeta
            </h2>
            <p className="mt-1 text-sm text-ink-2">
              Probá el catálogo de hasta 100 productos y publicá tu landing. El
              Pro pago tiene 300 productos. No consume cupo promocional ni fija
              precio; el equipo sigue con los límites Freemium. Si no
              contratás, volvés a Freemium con 30 productos y los excedentes
              pausados.
            </p>
          </div>
          <Badge tone="accent">
            <Sparkles className="mr-1 h-3 w-3" aria-hidden="true" />
            1 vez por negocio
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            loading={iniciando}
            onClick={onIniciar}
            iconLeft={<Sparkles className="h-4 w-4" />}
          >
            Iniciar prueba Pro
          </Button>
          <span className="text-xs text-ink-3">
            Al vencer: Freemium permanente, sin bloqueo.
          </span>
        </div>
      </div>
    </Card>
  );
}
