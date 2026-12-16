"use client";

import {
  CalendarClock,
  CreditCard,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDateShort } from "@/lib/format";
import {
  PRECIO_ESTANDAR_PRO,
  diasGarantia,
  garantiaVencida,
  puedePedirGarantia,
  type PlanProDatos,
} from "@/lib/planProDatos";
import type { ContadorPro } from "@/lib/contadorPro";
import {
  linkCobroPro,
  linkSolicitud,
  mensajeSolicitudCancelacion,
  mensajeSolicitudGarantia,
} from "@/lib/mensajeCobro";
import type { DatosCobro } from "@/lib/pagosInfo";
import { formatearArs } from "@/lib/suscripcion";
import { cn } from "@/lib/utils";

/**
 * Tarjeta "Tu cupo Pro" en /suscripcion.
 *
 * Muestra el cupo/tramo, el precio pactado, la vigencia del tramo, la garantía
 * de 20 días y la cancelación sin permanencia. Las acciones son pedidos por
 * WhatsApp: la baja y el reembolso los ejecuta SuperAdmin.
 *
 * Si la Fase 1 no está aplicada, `datos` llega `null` y no se renderiza nada.
 */
/**
 * Oferta para cuentas Freemium: muestra el próximo tramo estimado sin fingir
 * que el cupo ya está asignado. El precio y el cupo se confirman con el pago.
 */
function OfertaPlanPro({
  nombreNegocio,
  slug,
  cuenta,
  cobro,
  cobroCargando = false,
  contador,
  precioLista,
}: {
  nombreNegocio: string;
  slug?: string | null;
  cuenta?: string | null;
  cobro: DatosCobro;
  cobroCargando?: boolean;
  contador: ContadorPro | null;
  precioLista: number | null;
}) {
  const precio =
    contador?.precioArs && contador.precioArs > 0
      ? contador.precioArs
      : precioLista && precioLista > 0
        ? precioLista
        : 0;
  if (!precio) return null;

  const cupo = contador?.siguienteCupo ?? null;
  const tramo = contador?.tramoEtiqueta ?? null;
  const referencia = slug ? `PRO-${slug}` : null;
  const link = linkCobroPro(cobro.whatsapp, {
    comercio: nombreNegocio,
    slug,
    cuenta,
    plan: "Pro",
    monto: precio,
    alias: cobro.alias,
    cbu: cobro.cbu,
    referencia,
    garantia: true,
    sinPermanencia: true,
  });

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">Plan Pro</p>
            <h2 className="font-display text-title text-ink">
              Próximo cupo
            </h2>
            <p className="mt-1 text-sm text-ink-2">
              El cupo y el precio se confirman cuando registramos tu pago.
            </p>
          </div>
          <Badge tone="accent">
            {cupo !== null ? `Cupo #${cupo}` : "Cupos abiertos"}
          </Badge>
        </div>

        <div className="rounded-md border border-accent/25 bg-accent-soft/30 p-3">
          <p className="amount text-[2rem] text-ink">{formatearArs(precio)}/mes</p>
          <p className="mt-1 text-sm text-ink-2">
            {tramo ? `Tramo ${tramo}` : "Tarifa Pro"} · precio estimado de hoy
          </p>
          {contador?.precioUsd ? (
            <p className="mt-0.5 text-xs text-ink-3">
              Referencia: USD {contador.precioUsd.toLocaleString("es-AR")}/mes
            </p>
          ) : null}
        </div>

        <div className="space-y-1.5 text-sm text-ink-2">
          <p>
            <strong className="text-ink">Garantía de 20 días:</strong> si
            cancelás dentro de los primeros 20 días, te devolvemos un mes
            prorrateado.
          </p>
          <p>
            <strong className="text-ink">Sin permanencia forzosa:</strong> podés
            cancelar cuando quieras; no se renueva automáticamente.
          </p>
        </div>

        {link ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              buttonVariants({ variant: "primary", size: "sm" }),
              "gap-2",
            )}
          >
            <CreditCard className="h-4 w-4" aria-hidden="true" />
            Solicitar activación
          </a>
        ) : (
          <p
            role="status"
            className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2"
          >
            {cobroCargando
              ? "Cargando el WhatsApp de cobro…"
              : "No hay un WhatsApp de cobro configurado. Pedile a SuperAdmin que cargue el número."}
          </p>
        )}
      </div>
    </Card>
  );
}

export function PlanProCard({
  datos,
  nombreNegocio,
  slug,
  cuenta,
  cobro,
  cobroCargando = false,
  contador = null,
  precioLista = null,
}: {
  datos: PlanProDatos | null;
  nombreNegocio: string;
  slug?: string | null;
  cuenta?: string | null;
  cobro: DatosCobro;
  cobroCargando?: boolean;
  /** Contador público para la oferta cuando el negocio todavía es Freemium. */
  contador?: ContadorPro | null;
  precioLista?: number | null;
}) {
  if (datos?.esLifetime) return null;

  const visible =
    datos !== null &&
    (datos.cupoNumero !== null ||
      datos.precioPactadoArs !== null ||
      datos.garantiaEstado !== null ||
      datos.canceladoEn !== null);

  if (!visible) {
    return (
      <OfertaPlanPro
        nombreNegocio={nombreNegocio}
        slug={slug}
        cuenta={cuenta}
        cobro={cobro}
        cobroCargando={cobroCargando}
        contador={contador}
        precioLista={precioLista}
      />
    );
  }

  if (!datos) return null;

  const cancelado = datos.estadoCobro === "cancelado";
  const precio = datos.precioPactadoArs;
  const garantiaDias = diasGarantia(datos.garantiaHasta);
  const garantiaDisponible = puedePedirGarantia(datos);
  const garantiaYaVencida = garantiaVencida(datos);

  const accesoHasta = datos.fechaVisibleHasta
    ? formatDateShort(datos.fechaVisibleHasta)
    : null;
  const precioHasta = datos.precioPactadoHasta
    ? formatDateShort(datos.precioPactadoHasta)
    : null;
  const garantiaHastaTexto = datos.garantiaHasta
    ? formatDateShort(datos.garantiaHasta)
    : null;

  const referencia = datos.cupoNumero
    ? `CUPO-${datos.cupoNumero}`
    : slug
      ? `PRO-${slug}`
      : null;

  const linkPago = linkCobroPro(cobro.whatsapp, {
    comercio: nombreNegocio,
    slug,
    cuenta,
    plan: "Pro",
    cupo: datos.cupoNumero,
    tramo: datos.tramo,
    monto: precio,
    alias: cobro.alias,
    cbu: cobro.cbu,
    vence: accesoHasta,
    referencia,
    garantia: true,
    sinPermanencia: true,
  });

  const linkCancelar = linkSolicitud(
    cobro.whatsapp,
    mensajeSolicitudCancelacion({
      comercio: nombreNegocio,
      cupo: datos.cupoNumero,
      accesoHasta,
    }),
  );

  const linkGarantia = linkSolicitud(
    cobro.whatsapp,
    mensajeSolicitudGarantia({
      comercio: nombreNegocio,
      cupo: datos.cupoNumero,
      activadoEn: datos.fechaInicio
        ? formatDateShort(datos.fechaInicio)
        : null,
      monto: precio,
    }),
  );

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">Plan Pro</p>
            <h2 className="font-display text-title text-ink">Tu cupo</h2>
            <p className="mt-1 text-sm text-ink-2">
              Precio fijado al ingresar, no se recalcula mes a mes.
            </p>
          </div>
          <Badge tone={cancelado ? "neutral" : "accent"}>
            {cancelado
              ? "Cancelado"
              : datos.cupoNumero !== null
                ? `Cupo #${datos.cupoNumero}`
                : "Cupo Pro"}
          </Badge>
        </div>

        <dl className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-ink-3">Cupo</dt>
            <dd className="font-semibold text-ink">
              {datos.cupoNumero !== null ? `#${datos.cupoNumero}` : "Histórico"}
            </dd>
          </div>
          <div>
            <dt className="text-ink-3">Tramo</dt>
            <dd className="font-semibold text-ink">{datos.tramoEtiqueta}</dd>
          </div>
          <div>
            <dt className="text-ink-3">Precio pactado</dt>
            <dd className="font-semibold text-ink">
              {precio ? `${formatearArs(precio)}/mes` : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-ink-3">Vigencia del precio</dt>
            <dd className="font-semibold text-ink">
              {precioHasta ? `Hasta ${precioHasta}` : "Sin reajuste"}
            </dd>
          </div>
        </dl>

        {precio && precio < PRECIO_ESTANDAR_PRO ? (
          <p className="text-xs text-ink-3">
            Tarifa estándar: {formatearArs(PRECIO_ESTANDAR_PRO)}/mes al renovar
            el ciclo anual.
          </p>
        ) : null}

        {datos.garantiaEstado === "solicitada" ? (
          <div className="flex items-start gap-2 rounded-md border border-line bg-surface-2/50 px-3 py-2.5">
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              strokeWidth={1.75}
            />
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-ink">
                Pedido de devolución enviado
              </p>
              <p className="text-ink-2">
                Te contactamos para coordinar la transferencia del primer mes.
              </p>
            </div>
          </div>
        ) : datos.garantiaEstado === "aprobada" ? (
          <div className="flex items-start gap-2 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2.5">
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              strokeWidth={1.75}
            />
            <div className="min-w-0 text-sm">
              <p className="font-semibold text-ink">Reembolso aprobado</p>
              <p className="text-ink-2">
                El primer mes prorrateado ya quedó registrado a tu favor.
              </p>
            </div>
          </div>
        ) : datos.garantiaEstado === "vigente" && garantiaDisponible ? (
          <div className="flex items-start gap-2 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2.5">
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              strokeWidth={1.75}
            />
            <div className="min-w-0 space-y-2 text-sm">
              <p className="font-semibold text-ink">
                Garantía de 20 días activa
              </p>
              <p className="text-ink-2">
                Hasta el {garantiaHastaTexto} ({garantiaDias}{" "}
                {garantiaDias === 1 ? "día" : "días"}). Si cancelás dentro de
                los primeros 20 días, te devolvemos un mes prorrateado.
              </p>
              {linkGarantia ? (
                <a
                  href={linkGarantia}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "gap-2",
                  )}
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Pedir devolución
                </a>
              ) : null}
            </div>
          </div>
        ) : datos.garantiaEstado === "rechazada" ? (
          <p className="text-sm text-ink-2">
            La garantía fue rechazada. Si querés revisarlo, escribinos por
            WhatsApp.
          </p>
        ) : garantiaYaVencida ? (
          <p className="text-sm text-ink-3">
            La garantía de los primeros 20 días ya venció.
          </p>
        ) : null}

        <div className="flex items-start gap-2 rounded-md border border-line bg-surface-2/50 px-3 py-2.5">
          <CalendarClock
            aria-hidden="true"
            className="mt-0.5 h-4 w-4 shrink-0 text-accent"
            strokeWidth={1.75}
          />
          <div className="min-w-0 text-sm">
            {cancelado ? (
              <>
                <p className="font-semibold text-ink">Plan cancelado</p>
                <p className="text-ink-2">
                  {accesoHasta
                    ? `Mantenés el acceso hasta el ${accesoHasta}.`
                    : "El acceso se corta al terminar el período pago."}{" "}
                  Después pasás a Freemium.
                </p>
              </>
            ) : (
              <>
                <p className="font-semibold text-ink">
                  Sin permanencia forzosa
                </p>
                <p className="text-ink-2">
                  Podés cancelar cuando quieras. Mantenés el acceso hasta el{" "}
                  {accesoHasta ?? "fin del período pago"} y no se renueva
                  automáticamente.
                </p>
              </>
            )}
          </div>
        </div>

        {cobroCargando ? (
          <p
            role="status"
            className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink-2"
          >
            Cargando el WhatsApp de cobro…
          </p>
        ) : !linkPago ? (
          <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2">
            No hay un WhatsApp de cobro configurado. Pedile a SuperAdmin que
            cargue el número.
          </p>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:flex-wrap">
          {linkPago ? (
            <a
              href={linkPago}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ variant: "primary", size: "sm" }),
                "gap-2",
              )}
            >
              <CreditCard className="h-4 w-4" aria-hidden="true" />
              Pagar / renovar
            </a>
          ) : null}
          {!cancelado && linkCancelar ? (
            <a
              href={linkCancelar}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "gap-2",
              )}
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Pedir cancelación
            </a>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
