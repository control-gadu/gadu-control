"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CreditCard, MessageCircle, Ticket } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DURACIONES_PLAN,
  MESES_POR_DURACION,
  combinarPlanes,
  etiquetaDuracion,
  precioPeriodo,
  type DuracionPlan,
  type PlanComercial,
} from "@/lib/planesComerciales";
import { formatMoney } from "@/lib/format";
import { leerPlanesPublicosCliente } from "@/lib/planesPublicosCliente";
import { precioTramoPeriodo } from "@/lib/contadorPro";
import { linkCobroPro } from "@/lib/mensajeCobro";
import { textoDatosCobro, type DatosCobro } from "@/lib/pagosInfo";
import { rutaConOrigen, type OrigenGadu } from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

/**
 * Tarjeta de contratación que aparece cuando se llega desde una tarjeta de
 * plan (`/suscripcion?plan=equipo&dias=90`).
 *
 * Muestra el total vigente, los datos de transferencia y el paso a paso para
 * pagar. La activación se completa con el código prepago que se entrega al
 * acreditar el pago (o con uno que la persona ya tenga). No inventa una
 * pasarela de pago ni activa el plan sin acreditación.
 */
export function ContratarPlan({
  negocioNombre,
  cobro,
  cobroCargando = false,
  slug = null,
  cuenta = null,
  precioPro = null,
  cupoPro = null,
  tramoPro = null,
  cupoEsEstimado = false,
  precioUsdPro = null,
  origen = null,
  esFounder = false,
}: {
  negocioNombre: string | null;
  cobro: DatosCobro;
  cobroCargando?: boolean;
  slug?: string | null;
  cuenta?: string | null;
  /** Precio mensual del cupo Pro vigente, si la persona ya lo tiene. */
  precioPro?: number | null;
  /** Cupo actual (Pro) o próximo cupo estimado (Freemium). */
  cupoPro?: number | null;
  tramoPro?: number | null;
  cupoEsEstimado?: boolean;
  /** Referencia USD del precio Pro, si está configurada. */
  precioUsdPro?: number | null;
  /** Origen validado para conservar contexto en enlaces internos. */
  origen?: OrigenGadu | null;
  /** Founder/Lifetime no contrata ni paga planes. */
  esFounder?: boolean;
}) {
  const [planes, setPlanes] = useState<PlanComercial[]>(
    combinarPlanes(null),
  );
  const [tarifarioListo, setTarifarioListo] = useState(false);
  const [planId, setPlanId] = useState<string | null>(null);
  const [dias, setDias] = useState<DuracionPlan>(30);

  useEffect(() => {
    const parametros = new URLSearchParams(window.location.search);
    const plan = parametros.get("plan");
    const plazo = Number(parametros.get("dias"));
    setPlanId(plan);
    if (DURACIONES_PLAN.includes(plazo as DuracionPlan)) {
      setDias(plazo as DuracionPlan);
    }
  }, []);

  useEffect(() => {
    let activo = true;
    void leerPlanesPublicosCliente()
      .catch(() => [])
      .then((nube) => {
        if (activo && nube.length > 0) {
          setPlanes(combinarPlanes(nube));
        }
      })
      .finally(() => {
        if (activo) setTarifarioListo(true);
      });
    return () => {
      activo = false;
    };
  }, []);

  const plan = useMemo(
    () => planes.find((item) => item.id === planId) ?? null,
    [planes, planId],
  );

  const hrefInicioPrecios =
    (origen && rutaConOrigen("/inicio#precios", origen)) || "/inicio#precios";

  if (esFounder) return null;
  if (!plan) {
    if (!tarifarioListo || !planId) return null;
    return (
      <Card>
        <div className="space-y-3 p-4 md:p-5">
          <h2 className="font-display text-title text-ink">
            Tarifario no disponible
          </h2>
          <p className="text-sm text-ink-2">
            No pudimos cargar el precio vigente de este plan. No vamos a mostrarte
            un importe desactualizado; volvé a intentarlo o consultá el tarifario
            antes de contratar.
          </p>
          <Link
            href={hrefInicioPrecios}
            className="font-semibold text-accent underline underline-offset-4"
          >
            Ver planes vigentes
          </Link>
        </div>
      </Card>
    );
  }
  if (plan.precioArs === 0) return null;

  const esPlanPro = plan.id === "pro";
  const precio =
    esPlanPro && precioPro && precioPro > 0
      ? precioTramoPeriodo(precioPro, dias, plan.descuentos)
      : precioPeriodo(plan, dias);
  const whatsapp = !cobroCargando && cobro.whatsapp?.trim()
    ? linkCobroPro(cobro.whatsapp, {
        comercio: negocioNombre,
        slug,
        cuenta,
        plan: plan.nombre,
        monto: precio,
        alias: cobro.alias,
        cbu: cobro.cbu,
        referencia: esPlanPro && slug ? `PRO-${slug}` : null,
        garantia: esPlanPro,
        sinPermanencia: true,
      })
    : null;
  const datos = textoDatosCobro(cobro);

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-title text-ink">
              Contratar {plan.nombre}
            </h2>
            <p className="mt-1 text-sm text-ink-2">
              {plan.para} · hasta {plan.limiteEmpleados} empleadas y{" "}
              {plan.limiteRevendedores} revendedoras.
            </p>
          </div>
          <Badge tone="accent">Pago del período</Badge>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Plazo">
          {DURACIONES_PLAN.map((opcion) => (
            <button
              key={opcion}
              type="button"
              aria-pressed={dias === opcion}
              onClick={() => setDias(opcion)}
              className={cn(
                "focus-ring min-h-[38px] rounded-full border px-3 text-xs",
                dias === opcion
                  ? "border-ink bg-ink text-paper"
                  : "border-line bg-surface text-ink-2 hover:border-line-strong",
              )}
            >
              {etiquetaDuracion(opcion)}
            </button>
          ))}
        </div>

        <div className="rounded-md border border-accent/25 bg-accent-soft/30 p-3">
          <p className="flex flex-wrap items-baseline gap-1.5">
            <span className="amount text-[2rem] text-ink">
              {formatMoney(precio)}
            </span>
            <span className="text-xs text-ink-2">
              por {dias} días ·{" "}
              {formatMoney(Math.round(precio / MESES_POR_DURACION[dias]))}/mes
            </span>
          </p>
          <p className="mt-1 text-xs text-ink-2">
            Precio por negocio (una dueña), no por persona.
          </p>
          {cupoPro !== null || tramoPro !== null ? (
            <p className="mt-1 text-xs text-ink-2">
              {cupoEsEstimado ? "Próximo cupo" : "Cupo"}
              {cupoPro !== null ? ` #${cupoPro}` : ""}
              {tramoPro !== null ? ` · Tramo ${tramoPro}` : ""}
              {cupoEsEstimado
                ? " · estimado hasta confirmar el pago"
                : ""}
            </p>
          ) : null}
          {precioUsdPro ? (
            <p className="mt-0.5 text-xs text-ink-3">
              Referencia: USD {precioUsdPro.toLocaleString("es-AR")}/mes
            </p>
          ) : null}
          {esPlanPro ? (
            <p className="mt-2 border-t border-accent/20 pt-2 text-xs text-ink-2">
              Garantía de 20 días: si cancelás dentro de los primeros 20 días,
              te devolvemos un mes prorrateado.
            </p>
          ) : null}
          <p className="mt-1 text-xs text-ink-2">
            Sin permanencia forzosa: podés cancelar cuando quieras; no se
            renueva automáticamente.
          </p>
        </div>

        {cobroCargando ? (
          <p
            role="status"
            className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink-2"
          >
            Cargando los datos de cobro…
          </p>
        ) : cobro.configurado ? (
          <div className="space-y-2 text-sm">
            <p className="font-semibold text-ink">
              Transferí y enviá el comprobante
            </p>
            <p className="text-ink-2">
              {datos || "Pedinos los datos de cobro por WhatsApp."}
            </p>
            <p className="text-xs text-ink-2">
              Al acreditar el pago te enviamos el código para activar este plan
              y plazo. También podés canjear un código de 30, 90, 180 o 365 días
              si ya lo tenés.
            </p>
          </div>
        ) : (
          <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2">
            Faltan configurar los datos de cobro. Coordiná el pago por WhatsApp;
            el plan se activa con el código que te enviamos.
          </p>
        )}

        {!cobroCargando && cobro.configurado && !whatsapp ? (
          <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2">
            No hay un WhatsApp de cobro configurado. Pedile a SuperAdmin que
            cargue el número.
          </p>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {whatsapp ? (
            <a
              href={whatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ variant: "primary", size: "md" }),
                "gap-2",
              )}
            >
              <MessageCircle aria-hidden="true" className="h-4 w-4" />
              Enviar comprobante
            </a>
          ) : null}
          <a
            href="#codigo-prepago"
            className={cn(
              buttonVariants({ variant: "outline", size: "md" }),
              "gap-2",
            )}
          >
            <Ticket aria-hidden="true" className="h-4 w-4" />
            Ya tengo un código
          </a>
          <Link
            href={hrefInicioPrecios}
            className={cn(
              buttonVariants({ variant: "ghost", size: "md" }),
              "gap-2",
            )}
          >
            Ver todos los planes
            <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>

        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <CreditCard aria-hidden="true" className="h-3.5 w-3.5" />
          Pago por transferencia o código prepago. Sin comisión por venta.
        </p>
      </div>
    </Card>
  );
}
