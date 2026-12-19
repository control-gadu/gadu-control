"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { formatDateShort } from "@/lib/format";
import {
  puedeCancelar,
  puedeReembolsar,
  puedeRegistrarPago,
} from "@/lib/proCupos";
import type { ModoAccionPruebaProAdmin } from "@/lib/pruebaProAdminNube";
import type { EstadoCobroPro } from "@/lib/planProDatos";
import {
  textoEstadoCobro,
  type NegocioPro,
} from "@/lib/resumenPro";
import { formatearArs } from "@/lib/suscripcion";

/**
 * Tabla operativa de negocios Pro: cupo, precio pactado, vencimiento, estado
 * de cobro y último pago. Las acciones abren las hojas de 2D.
 */

function tonoEstado(estado: EstadoCobroPro): BadgeTone {
  switch (estado) {
    case "al_dia":
      return "accent";
    case "en_gracia":
      return "amber";
    case "pendiente":
      return "danger";
    case "garantia":
      return "accent";
    case "cancelado":
      return "neutral";
    default:
      return "neutral";
  }
}

function comprobanteSeguro(url: string | null | undefined): string | null {
  const limpio = String(url ?? "").trim();
  return /^https?:\/\//i.test(limpio) ? limpio : null;
}

export interface NegociosProProps {
  negocios: NegocioPro[];
  onPago: (negocio: NegocioPro) => void;
  onReembolso: (negocio: NegocioPro) => void;
  onCancelacion: (negocio: NegocioPro) => void;
  onPrueba: (negocio: NegocioPro, modo: ModoAccionPruebaProAdmin) => void;
}

export function NegociosPro({
  negocios,
  onPago,
  onReembolso,
  onCancelacion,
  onPrueba,
}: NegociosProProps) {
  const [busqueda, setBusqueda] = useState("");
  const [bloque, setBloque] = useState("todos");
  const [estado, setEstado] = useState("todos");

  const filtrados = useMemo(() => {
    const texto = busqueda.trim().toLowerCase();

    return negocios.filter((negocio) => {
      if (bloque === "sin" && negocio.tramo !== null) return false;
      if (bloque !== "todos" && bloque !== "sin" && negocio.tramo !== Number(bloque)) {
        return false;
      }
      if (estado !== "todos" && negocio.estadoCobro !== estado) return false;
      if (!texto) return true;

      return [negocio.nombreNegocio, negocio.slug, negocio.duenoEmail]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(texto);
    });
  }, [negocios, busqueda, bloque, estado]);

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-h2 text-ink">Negocios Pro</h2>
            <p className="mt-0.5 text-sm text-ink-3">
              {filtrados.length} de {negocios.length} negocios · cupo, pago y
              estado de cobro.
            </p>
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_160px_180px]">
          <Field label="Buscar" htmlFor="pro-buscar">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <Input
                id="pro-buscar"
                value={busqueda}
                onChange={(evento) => setBusqueda(evento.target.value)}
                placeholder="Nombre, slug o email"
                className="pl-9"
                autoComplete="off"
              />
            </div>
          </Field>

          <Field label="Bloque" htmlFor="pro-bloque">
            <Select
              id="pro-bloque"
              value={bloque}
              onChange={(evento) => setBloque(evento.target.value)}
            >
              <option value="todos">Todos</option>
              <option value="1">1–20</option>
              <option value="2">21–40</option>
              <option value="3">41–60</option>
              <option value="4">61+</option>
              <option value="sin">Sin tramo</option>
            </Select>
          </Field>

          <Field label="Estado" htmlFor="pro-estado">
            <Select
              id="pro-estado"
              value={estado}
              onChange={(evento) => setEstado(evento.target.value)}
            >
              <option value="todos">Todos</option>
              <option value="al_dia">Al día</option>
              <option value="en_gracia">En gracia</option>
              <option value="pendiente">Pendiente</option>
              <option value="garantia">Garantía</option>
              <option value="cancelado">Cancelado</option>
            </Select>
          </Field>
        </div>

        {filtrados.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-2">
            No hay negocios con esos filtros.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase tracking-[0.08em] text-ink-3">
                  <th className="px-2 py-2 font-semibold">Negocio</th>
                  <th className="px-2 py-2 font-semibold">Cupo / tramo</th>
                  <th className="px-2 py-2 font-semibold">Precio</th>
                  <th className="px-2 py-2 font-semibold">Vence</th>
                  <th className="px-2 py-2 font-semibold">Estado</th>
                  <th className="px-2 py-2 font-semibold">Último pago</th>
                  <th className="px-2 py-2 text-right font-semibold">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtrados.map((negocio) => {
                  const puedePagar = puedeRegistrarPago(
                    negocio.planCodigo,
                    negocio.esLifetime,
                  );
                  const reembolsable = puedeReembolsar(negocio);
                  const cancelable = puedeCancelar(negocio);
                  const pruebaIniciable =
                    !negocio.esLifetime &&
                    !negocio.esPruebaPro &&
                    !negocio.proTrialUsado &&
                    negocio.planCodigo === "freemium" &&
                    negocio.cupoNumero === null &&
                    !negocio.ultimoPago;
                  const pruebaTerminable =
                    !negocio.esLifetime && negocio.esPruebaPro;

                  return (
                    <tr
                      key={negocio.negocioId}
                      className="border-b border-line/70 align-top last:border-0"
                    >
                      <td className="px-2 py-3">
                        <p className="font-medium text-ink">
                          {negocio.nombreNegocio}
                        </p>
                        <p className="text-xs text-ink-3">
                          {negocio.slug ?? "sin slug"} ·{" "}
                          {negocio.duenoEmail ?? "sin email"}
                        </p>
                        {negocio.esLifetime ? (
                          <Badge tone="amber" className="mt-1">
                            Founder
                          </Badge>
                        ) : null}
                      </td>

                      <td className="px-2 py-3 text-ink-2">
                        <p className="font-medium text-ink">
                          {negocio.esPruebaPro
                            ? "Prueba Pro"
                            : negocio.cupoNumero !== null
                              ? `#${negocio.cupoNumero}`
                              : "—"}
                        </p>
                        <p className="text-xs text-ink-3">
                          {negocio.esPruebaPro
                            ? "15 días, sin cupo"
                            : negocio.tramoEtiqueta}
                        </p>
                      </td>

                      <td className="px-2 py-3 text-ink-2">
                        {negocio.precioPactadoArs !== null
                          ? `${formatearArs(negocio.precioPactadoArs)}/mes`
                          : "—"}
                      </td>

                      <td className="px-2 py-3 text-ink-2">
                        {negocio.esPruebaPro && negocio.proTrialHasta
                          ? formatDateShort(negocio.proTrialHasta)
                          : negocio.planCodigo !== "freemium" &&
                              negocio.fechaVisibleHasta
                            ? formatDateShort(negocio.fechaVisibleHasta)
                            : "—"}
                        {negocio.enGracia ? (
                          <Badge tone="amber" className="ml-1">
                            Gracia
                          </Badge>
                        ) : null}
                        {negocio.esPruebaPro ? (
                          <Badge tone="accent" className="ml-1">
                            Prueba
                          </Badge>
                        ) : null}
                      </td>

                      <td className="px-2 py-3">
                        <Badge tone={tonoEstado(negocio.estadoCobro)}>
                          {textoEstadoCobro(negocio.estadoCobro)}
                        </Badge>
                      </td>

                      <td className="px-2 py-3 text-ink-2">
                        {negocio.ultimoPago ? (
                          <>
                            <p className="font-medium text-ink">
                              {formatearArs(negocio.ultimoPago.montoArs)}
                            </p>
                            <p className="text-xs text-ink-3">
                              {negocio.ultimoPago.aliasUsado ?? "sin alias"}
                              {negocio.ultimoPago.periodoDias
                                ? ` · ${negocio.ultimoPago.periodoDias} días`
                                : ""}
                            </p>
                            {comprobanteSeguro(
                              negocio.ultimoPago.comprobanteUrl,
                            ) ? (
                              <a
                                href={
                                  comprobanteSeguro(
                                    negocio.ultimoPago.comprobanteUrl,
                                  ) ?? undefined
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                className="mt-0.5 inline-block text-xs font-semibold text-accent underline-offset-4 hover:underline"
                              >
                                Ver comprobante
                              </a>
                            ) : null}
                          </>
                        ) : (
                          "—"
                        )}
                      </td>

                      <td className="px-2 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          {pruebaIniciable ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onPrueba(negocio, "iniciar")}
                            >
                              Dar prueba Pro
                            </Button>
                          ) : null}

                          {pruebaTerminable ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onPrueba(negocio, "terminar")}
                            >
                              Terminar prueba
                            </Button>
                          ) : null}

                          {puedePagar ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onPago(negocio)}
                            >
                              {negocio.esPruebaPro ? "Convertir a Pro" : "Pago"}
                            </Button>
                          ) : negocio.planCodigo === "premium" &&
                            !negocio.esLifetime ? (
                            <span className="text-xs text-ink-3">
                              Gestionar en ficha
                            </span>
                          ) : null}

                          {reembolsable ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onReembolso(negocio)}
                            >
                              Reembolsar
                            </Button>
                          ) : null}

                          {cancelable ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-danger"
                              onClick={() => onCancelacion(negocio)}
                            >
                              Cancelar
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
