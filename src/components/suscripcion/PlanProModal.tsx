"use client";

import { Check, MessageCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import {
  BENEFICIOS_PREMIUM,
  BENEFICIOS_PRO,
  PRECIOS_PLAN,
  bajadaUpgrade,
  linkActivacionSuperadmin,
  linkUpgradeWhatsApp,
  precioProDesde,
  tituloUpgrade,
  type MotivoUpgrade,
  type PlanUpgrade,
} from "@/lib/planPro";
import { formatearArs } from "@/lib/suscripcion";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { useConfiguracionCobro } from "@/hooks/useConfiguracionCobro";
import { useContadorPro } from "@/hooks/useContadorPro";
import { esLicenciaFounder } from "@/lib/suscripcion";
import { cn } from "@/lib/utils";

export interface PlanUpgradeModalProps {
  open: boolean;
  onClose: () => void;
  motivo?: MotivoUpgrade;
  nombreComercio?: string | null;
  /** Negocio para armar el link interno de activación. */
  negocioId?: string | null;
  /** Plan actual, para no ofrecer el mismo. */
  planActual?: "freemium" | "pro" | "premium" | null;
  /**
   * F-03/mi-pagina: mostrar también la tarjeta del plan actual para comparar
   * Pro y Premium. Por defecto se conserva el comportamiento de upgrade.
   */
  mostrarActual?: boolean;
}

function TarjetaPlan({
  plan,
  nombreComercio,
  negocioId,
  alias,
  whatsappCobro,
  cobroCargando = false,
  mensajeBase,
  precioPro,
  cupoPro,
  tramoPro,
  cuenta,
  slug,
  esActual = false,
  onClose,
}: {
  plan: PlanUpgrade;
  esActual?: boolean;
  nombreComercio?: string | null;
  negocioId?: string | null;
  alias?: string | null;
  whatsappCobro?: string | null;
  cobroCargando?: boolean;
  mensajeBase?: string | null;
  precioPro?: number | null;
  cupoPro?: number | null;
  tramoPro?: number | null;
  cuenta?: string | null;
  slug?: string | null;
  onClose: () => void;
}) {
  const esPremium = plan === "premium";
  const beneficios = esPremium ? BENEFICIOS_PREMIUM : BENEFICIOS_PRO;
  const precio = esPremium
    ? PRECIOS_PLAN.premium
    : precioProDesde({ precioArs: precioPro });
  const linkSuperadmin = linkActivacionSuperadmin(
    negocioId,
    plan,
    typeof window !== "undefined" ? window.location.origin : undefined,
  );
  const whatsapp = linkUpgradeWhatsApp(
    plan,
    nombreComercio,
    undefined,
    {
      alias,
      linkSuperadmin,
      whatsapp: whatsappCobro,
      mensajeBase,
      cuenta,
      slug,
      cupo: esPremium ? null : cupoPro,
      tramo: esPremium ? null : tramoPro,
      monto: precio,
      referencia: !esPremium && slug ? `PRO-${slug}` : null,
      garantia: true,
      sinPermanencia: true,
    },
  );

  return (
    <div
      className={cn(
        "flex h-full flex-col rounded-lg border p-4",
        esPremium
          ? "border-accent/40 bg-accent-soft/30"
          : "border-line bg-surface-2/40",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display text-xl text-ink">
          {esPremium ? "Premium" : "Pro"}
        </h3>
        {esActual ? (
          <Badge tone="neutral">Tu plan actual</Badge>
        ) : esPremium ? (
          <Badge tone="accent">Más completo</Badge>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-ink-2">
        <span className="font-semibold text-ink">
          {formatearArs(precio)}
        </span>{" "}
        ARS/mes
      </p>
      {!esPremium && (cupoPro !== null || tramoPro !== null) ? (
        <p className="mt-1 text-xs text-ink-3">
          Próximo cupo
          {cupoPro !== null ? ` #${cupoPro}` : ""}
          {tramoPro !== null ? ` · Tramo ${tramoPro}` : ""} · estimado hasta
          confirmar el pago
        </p>
      ) : null}
      <p className="mt-1 text-xs text-ink-3">
        Garantía de 20 días y sin permanencia forzosa.
      </p>

      <ul className="mt-3 flex-1 space-y-2">
        {beneficios.map((beneficio) => (
          <li key={beneficio.titulo} className="flex items-start gap-2">
            <Check
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              aria-hidden="true"
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-ink">
                {beneficio.titulo}
              </span>
              <span className="block text-xs text-ink-2">
                {beneficio.detalle}
              </span>
            </span>
          </li>
        ))}
      </ul>

      {esActual ? (
        <span
          className={cn(
            buttonVariants({ variant: "outline" }),
            "mt-4 cursor-default justify-center opacity-60",
          )}
          aria-disabled="true"
        >
          Tu plan actual
        </span>
      ) : whatsapp ? (
        <a
          href={whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onClose}
          className={cn(
            buttonVariants({ variant: esPremium ? "primary" : "outline" }),
            "mt-4 gap-2",
          )}
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          Activar {esPremium ? "Premium" : "Pro"}
        </a>
      ) : (
        <p className="mt-4 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-xs text-ink-2">
          {cobroCargando
            ? "Cargando el WhatsApp de cobro…"
            : "No hay un WhatsApp de cobro configurado. Pedile a SuperAdmin que cargue el número."}
        </p>
      )}
    </div>
  );
}

/**
 * Modal de upgrade a Pro o Premium.
 *
 * Se abre al superar el tope de productos, al intentar publicar la landing en
 * Freemium o al necesitar más equipo. No activa nada solo: el cierre se hace
 * por WhatsApp con el mensaje prearmado.
 */
export function PlanUpgradeModal({
  open,
  onClose,
  motivo = "general",
  nombreComercio,
  negocioId,
  planActual = "freemium",
  mostrarActual = false,
}: PlanUpgradeModalProps) {
  const configCobro = useConfiguracionCobro();
  const contador = useContadorPro(open);
  const acceso = useAcceso();
  const { suscripcion } = useSuscripcion();
  const esFounder = esLicenciaFounder(suscripcion);
  if (esFounder) return null;
  const mostrarPro =
    planActual === "freemium" ||
    (planActual === "pro" && mostrarActual);
  const mostrarPremium = planActual !== "premium" || mostrarActual;
  if (!mostrarPro && !mostrarPremium) return null;
  const cuenta = acceso.acceso?.email ?? null;
  const slug = acceso.slug;
  const precioPro = contador.contador?.precioArs ?? null;
  const cupoPro = contador.contador?.siguienteCupo ?? null;
  const tramoPro = contador.contador?.tramo ?? null;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="lg"
      title={tituloUpgrade(motivo)}
      description={bajadaUpgrade(motivo)}
      footer={
        <div className="flex justify-end">
          <Button variant="ghost" onClick={onClose}>
            Ahora no
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {mostrarPro ? (
          <TarjetaPlan
            plan="pro"
            esActual={planActual === "pro"}
            nombreComercio={nombreComercio}
            negocioId={negocioId}
            alias={configCobro.alias}
            whatsappCobro={configCobro.whatsapp}
            cobroCargando={configCobro.cargando}
            mensajeBase={configCobro.mensaje}
            precioPro={precioPro}
            cupoPro={cupoPro}
            tramoPro={tramoPro}
            cuenta={cuenta}
            slug={slug}
            onClose={onClose}
          />
        ) : null}
        {mostrarPremium ? (
          <TarjetaPlan
            plan="premium"
            esActual={planActual === "premium"}
            nombreComercio={nombreComercio}
            negocioId={negocioId}
            alias={configCobro.alias}
            whatsappCobro={configCobro.whatsapp}
            cobroCargando={configCobro.cargando}
            mensajeBase={configCobro.mensaje}
            cuenta={cuenta}
            slug={slug}
            onClose={onClose}
          />
        ) : null}
      </div>

      <p className="mt-4 rounded-md border border-line bg-surface-2/50 px-3 py-2 text-xs text-ink-2">
        El mensaje de WhatsApp ya viene armado con el nombre de tu comercio
        {configCobro.alias ? ` y el alias ${configCobro.alias}` : ""}. La
        activación se confirma con Franco y queda aplicada a tu cuenta.
      </p>
    </Sheet>
  );
}

/** Alias de compatibilidad para llamadas viejas. */
export const PlanProModal = PlanUpgradeModal;
