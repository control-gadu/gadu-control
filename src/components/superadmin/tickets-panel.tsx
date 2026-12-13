"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ExternalLink,
  LifeBuoy,
  LoaderCircle,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
} from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/input";
import {
  ESTADO_LABEL,
  ESTADOS_TICKET,
  MODALIDAD_LABEL,
  TIPO_LABEL,
  TIPOS_TICKET,
  mensajeErrorTicket,
  type EstadoTicket,
  type ModalidadCarga,
  type TipoTicket,
} from "@/lib/tickets";
import {
  consultarTicketAdmin,
  consultarTicketsAdmin,
  responderTicketAdmin,
  type AdminTicket,
  type AdminTicketDetalle,
} from "@/lib/ticketsNube";
import { whatsappPhone } from "@/lib/format";
import { cn } from "@/lib/utils";

function fecha(valor: string | null): string {
  if (!valor) return "—";
  const d = new Date(valor);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString("es-AR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
}

function tonoEstado(estado: string): BadgeTone {
  if (estado === "resuelto") return "accent";
  if (estado === "cerrado") return "neutral";
  if (estado === "esperando_negocio") return "amber";
  if (estado === "en_revision") return "outline";
  return "danger";
}

function telefonoDe(ticket: AdminTicket | null | undefined): string {
  return whatsappPhone(ticket?.telefonoNegocio ?? ticket?.contactoWhatsapp);
}

export function TicketsPanel() {
  const [estadoFiltro, setEstadoFiltro] = useState<"todos" | EstadoTicket>("todos");
  const [tipoFiltro, setTipoFiltro] = useState<"todos" | TipoTicket>("todos");
  const [tickets, setTickets] = useState<AdminTicket[]>([]);
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<AdminTicketDetalle | null>(null);
  const [cargando, setCargando] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [error, setError] = useState("");
  const [errorDetalle, setErrorDetalle] = useState("");
  const [respuesta, setRespuesta] = useState("");
  const [estadoRespuesta, setEstadoRespuesta] = useState<EstadoTicket>("en_revision");
  const [respondiendo, setRespondiendo] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    const resultado = await consultarTicketsAdmin(
      estadoFiltro === "todos" ? null : estadoFiltro,
    );
    setCargando(false);
    if (!resultado.ok) {
      setError(mensajeErrorTicket(resultado.motivo ?? "error"));
      return;
    }
    setError("");
    setTickets(resultado.tickets);
  }, [estadoFiltro]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrir = useCallback(async (id: string) => {
    setSeleccionado(id);
    setDetalle(null);
    setErrorDetalle("");
    setCargandoDetalle(true);
    const resultado = await consultarTicketAdmin(id);
    setCargandoDetalle(false);
    if (!resultado.ok) {
      setErrorDetalle(mensajeErrorTicket(resultado.motivo ?? "error"));
      return;
    }
    setDetalle(resultado);
    setEstadoRespuesta(
      (resultado.ticket?.estado as EstadoTicket) ?? "en_revision",
    );
  }, []);

  async function responder(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!seleccionado || respuesta.trim().length < 1) return;

    setRespondiendo(true);
    setErrorDetalle("");
    const resultado = await responderTicketAdmin(
      seleccionado,
      respuesta.trim(),
      estadoRespuesta,
    );
    setRespondiendo(false);

    if (!resultado.ok) {
      setErrorDetalle(mensajeErrorTicket(resultado.motivo ?? "error"));
      return;
    }

    setRespuesta("");
    const refrescado = await consultarTicketAdmin(seleccionado);
    if (refrescado.ok) setDetalle(refrescado);
    await cargar();
  }

  const filtrados = tickets.filter(
    (ticket) => tipoFiltro === "todos" || ticket.tipo === tipoFiltro,
  );
  const telefono = telefonoDe(detalle?.ticket);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            Estado
            <Select
              value={estadoFiltro}
              onChange={(evento) =>
                setEstadoFiltro(
                  evento.target.value as "todos" | EstadoTicket,
                )
              }
              className="min-w-[170px]"
            >
              <option value="todos">Todos los estados</option>
              {ESTADOS_TICKET.map((estado) => (
                <option key={estado} value={estado}>
                  {ESTADO_LABEL[estado]}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
            Tipo
            <Select
              value={tipoFiltro}
              onChange={(evento) =>
                setTipoFiltro(evento.target.value as "todos" | TipoTicket)
              }
              className="min-w-[180px]"
            >
              <option value="todos">Todos los tipos</option>
              {TIPOS_TICKET.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {TIPO_LABEL[tipo]}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void cargar()}
          disabled={cargando}
        >
          <RefreshCw aria-hidden="true" className="h-4 w-4" />
          Actualizar
        </Button>
      </div>

      {error ? (
        <div className="rounded-md border border-danger/30 bg-danger-soft/30 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <Card>
          <div className="p-4 md:p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare aria-hidden="true" className="h-5 w-5 text-accent" />
                <h2 className="text-h3 text-ink">Bandeja</h2>
              </div>
              <span className="text-xs text-ink-3">{filtrados.length}</span>
            </div>

            {cargando ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-ink-3">
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                Cargando…
              </p>
            ) : filtrados.length === 0 ? (
              <div className="mt-4 rounded-md border border-line bg-surface-2/40 px-4 py-8 text-center">
                <LifeBuoy aria-hidden="true" className="mx-auto h-6 w-6 text-ink-3" />
                <p className="mt-2 text-sm font-medium text-ink">No hay tickets</p>
                <p className="mt-1 text-xs text-ink-2">
                  Probá con otro estado o tipo.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-line">
                {filtrados.map((ticket) => (
                  <li key={ticket.id}>
                    <button
                      type="button"
                      onClick={() => void abrir(ticket.id)}
                      aria-current={seleccionado === ticket.id ? "true" : undefined}
                      className={cn(
                        "focus-ring flex w-full flex-col gap-1.5 rounded-md px-2 py-3 text-left transition-colors hover:bg-surface-2/60",
                        seleccionado === ticket.id && "bg-accent-soft/35",
                      )}
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={tonoEstado(ticket.estado)}>
                          {ESTADO_LABEL[ticket.estado as EstadoTicket] ?? ticket.estado}
                        </Badge>
                        <span className="text-[11px] text-ink-3">
                          {TIPO_LABEL[ticket.tipo as TipoTicket] ?? ticket.tipo}
                        </span>
                      </span>
                      <span className="line-clamp-2 text-sm font-medium text-ink">
                        {ticket.asunto}
                      </span>
                      <span className="truncate text-[11px] text-ink-3">
                        {ticket.negocioNombre ?? ticket.contactoNombre ?? "Solicitud pública"}
                        {" · "}
                        {fecha(ticket.actualizadoEn)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card>
          <div className="p-4 md:p-5">
            {!seleccionado ? (
              <div className="flex min-h-[320px] flex-col items-center justify-center text-center">
                <LifeBuoy aria-hidden="true" className="h-8 w-8 text-ink-3" />
                <p className="mt-3 text-sm font-medium text-ink">Elegí un ticket</p>
                <p className="mt-1 max-w-sm text-xs text-ink-2">
                  Vas a ver el hilo, los datos de contacto y podés responder o
                  actualizar el estado.
                </p>
              </div>
            ) : cargandoDetalle ? (
              <p className="flex items-center gap-2 text-sm text-ink-3">
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                Cargando ticket…
              </p>
            ) : errorDetalle || !detalle?.ticket ? (
              <div className="space-y-2">
                <p className="text-sm text-danger">
                  {errorDetalle || "No encontramos el ticket."}
                </p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void abrir(seleccionado)}
                >
                  Reintentar
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs uppercase tracking-[0.1em] text-ink-3">
                      {TIPO_LABEL[detalle.ticket.tipo as TipoTicket] ?? detalle.ticket.tipo}
                      {detalle.ticket.origen === "landing" ? " · público" : ""}
                    </p>
                    <h2 className="mt-1 text-h3 text-ink">{detalle.ticket.asunto}</h2>
                    <p className="mt-1 text-xs text-ink-3">
                      {detalle.ticket.negocioNombre ??
                        detalle.ticket.contactoNombre ??
                        "Solicitud pública"}
                      {" · "}
                      {fecha(detalle.ticket.creadoEn)}
                    </p>
                  </div>
                  <Badge tone={tonoEstado(detalle.ticket.estado)}>
                    {ESTADO_LABEL[detalle.ticket.estado as EstadoTicket] ??
                      detalle.ticket.estado}
                  </Badge>
                </div>

                <div className="flex flex-wrap gap-2">
                  {telefono ? (
                    <a
                      href={`https://wa.me/${telefono}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-line bg-surface-2 px-2.5 text-xs font-semibold text-ink-2 hover:text-ink"
                    >
                      <Phone aria-hidden="true" className="h-3.5 w-3.5" />
                      Abrir WhatsApp
                      <ExternalLink aria-hidden="true" className="h-3 w-3" />
                    </a>
                  ) : null}
                  {detalle.ticket.negocioId ? (
                    <span className="inline-flex min-h-[36px] items-center rounded-md border border-line px-2.5 text-xs text-ink-3">
                      Ticket de negocio
                    </span>
                  ) : (
                    <span className="inline-flex min-h-[36px] items-center rounded-md border border-line px-2.5 text-xs text-ink-3">
                      Solicitud pública
                    </span>
                  )}
                </div>

                {detalle.ticket.contactoEmail ? (
                  <p className="text-xs text-ink-3">
                    Contacto: {detalle.ticket.contactoEmail}
                    {detalle.ticket.contactoWhatsapp
                      ? ` · ${detalle.ticket.contactoWhatsapp}`
                      : ""}
                  </p>
                ) : detalle.ticket.contactoWhatsapp ? (
                  <p className="text-xs text-ink-3">
                    WhatsApp: {detalle.ticket.contactoWhatsapp}
                  </p>
                ) : null}

                {detalle.ticket.tipo === "carga_catalogo" ? (
                  <div className="rounded-md border border-accent/20 bg-accent-soft/30 px-3 py-2 text-xs text-ink-2">
                    <p className="font-semibold text-ink">Carga de catálogo</p>
                    <p className="mt-1">
                      Modalidad:{" "}
                      {typeof detalle.ticket.metadata.modalidad === "string"
                        ? MODALIDAD_LABEL[
                            detalle.ticket.metadata.modalidad as ModalidadCarga
                          ] ?? detalle.ticket.metadata.modalidad
                        : "—"}
                    </p>
                    <p>
                      Cantidad estimada:{" "}
                      {typeof detalle.ticket.metadata.cantidad_estimada === "string"
                        ? detalle.ticket.metadata.cantidad_estimada
                        : "—"}
                    </p>
                    <p className="mt-1 text-ink-3">
                      Cotización manual. No hay precio fijo en la app.
                    </p>
                  </div>
                ) : null}

                <div className="space-y-3">
                  {detalle.mensajes.map((mensaje) => (
                    <div
                      key={mensaje.id}
                      className={cn(
                        "rounded-md border px-3 py-2",
                        mensaje.autorTipo === "superadmin"
                          ? "border-accent/25 bg-accent-soft/30"
                          : "border-line bg-surface-2/40",
                      )}
                    >
                      <p className="text-[10px] uppercase tracking-[0.1em] text-ink-3">
                        {mensaje.autorTipo === "superadmin"
                          ? "SuperAdmin"
                          : "Negocio"}
                        {" · "}
                        {fecha(mensaje.creadoEn)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">
                        {mensaje.mensaje}
                      </p>
                    </div>
                  ))}
                </div>

                <form onSubmit={responder} className="space-y-3 border-t border-line pt-3">
                  <Field label="Respuesta" htmlFor="ticket-admin-respuesta">
                    <Textarea
                      id="ticket-admin-respuesta"
                      value={respuesta}
                      onChange={(evento) => setRespuesta(evento.target.value)}
                      placeholder="Escribí una respuesta para el negocio…"
                      maxLength={4000}
                    />
                  </Field>
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <label className="flex flex-col gap-1 text-xs font-medium text-ink-2">
                      Estado al responder
                      <Select
                        value={estadoRespuesta}
                        onChange={(evento) =>
                          setEstadoRespuesta(evento.target.value as EstadoTicket)
                        }
                        className="min-w-[190px]"
                      >
                        {ESTADOS_TICKET.map((estado) => (
                          <option key={estado} value={estado}>
                            {ESTADO_LABEL[estado]}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      loading={respondiendo}
                      disabled={!respuesta.trim()}
                    >
                      <Send aria-hidden="true" className="h-4 w-4" />
                      Responder
                    </Button>
                  </div>
                  {errorDetalle ? (
                    <p role="alert" className="text-sm font-medium text-danger">
                      {errorDetalle}
                    </p>
                  ) : null}
                </form>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
