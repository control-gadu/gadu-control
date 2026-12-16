"use client";

import { useCallback, useEffect, useState } from "react";
import {
  LifeBuoy,
  LoaderCircle,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  XCircle,
} from "lucide-react";

import { SinPermiso } from "@/components/auth/SinPermiso";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import {
  CANTIDAD_LABEL,
  CANTIDADES_CARGA,
  ESTADO_LABEL,
  MODALIDAD_LABEL,
  MODALIDADES_CARGA,
  TIPO_LABEL,
  TIPOS_TICKET,
  cantidadParaRpc,
  mensajeErrorTicket,
  type CantidadCarga,
  type EstadoTicket,
  type ModalidadCarga,
  type TipoTicket,
} from "@/lib/tickets";
import {
  cerrarTicket,
  consultarMiTicket,
  consultarMisTickets,
  crearTicket,
  responderTicket,
  type MiTicketDetalle,
  type MisTicketsResultado,
} from "@/lib/ticketsNube";
import { cn } from "@/lib/utils";

const NUEVO_FORM_ID = "nuevo-ticket-form";

interface NuevoTicket {
  tipo: TipoTicket;
  asunto: string;
  descripcion: string;
  modalidad: ModalidadCarga;
  cantidad: CantidadCarga;
}

const NUEVO_INICIAL: NuevoTicket = {
  tipo: "duda",
  asunto: "",
  descripcion: "",
  modalidad: "material",
  cantidad: "1-50",
};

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
  return "outline";
}

export function SoportePanel() {
  const { cargando: cargandoAcceso, esAdmin, negocioId } = useAcceso();
  const [lista, setLista] = useState<MisTicketsResultado["tickets"]>([]);
  const [seleccionado, setSeleccionado] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<MiTicketDetalle | null>(null);
  const [cargando, setCargando] = useState(true);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [error, setError] = useState("");
  const [errorDetalle, setErrorDetalle] = useState("");
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [nuevo, setNuevo] = useState<NuevoTicket>(NUEVO_INICIAL);
  const [errorNuevo, setErrorNuevo] = useState("");
  const [creando, setCreando] = useState(false);
  const [respuesta, setRespuesta] = useState("");
  const [respondiendo, setRespondiendo] = useState(false);
  const [cerrando, setCerrando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    const resultado = await consultarMisTickets();
    setCargando(false);
    if (!resultado.ok) {
      setError(mensajeErrorTicket(resultado.motivo));
      return;
    }
    setError("");
    setLista(resultado.tickets);
  }, []);

  useEffect(() => {
    if (!cargandoAcceso && esAdmin) void cargar();
  }, [cargandoAcceso, esAdmin, negocioId, cargar]);

  // Un cambio de negocio activo invalida el ticket abierto y la selección.
  useEffect(() => {
    setSeleccionado(null);
    setDetalle(null);
    setErrorDetalle("");
    setNuevoAbierto(false);
  }, [negocioId]);

  const abrir = useCallback(async (id: string) => {
    setSeleccionado(id);
    setDetalle(null);
    setErrorDetalle("");
    setCargandoDetalle(true);
    const resultado = await consultarMiTicket(id);
    setCargandoDetalle(false);
    if (!resultado.ok) {
      setErrorDetalle(mensajeErrorTicket(resultado.motivo));
      return;
    }
    setDetalle(resultado);
  }, []);

  async function recargarDetalle(id: string) {
    const resultado = await consultarMiTicket(id);
    if (resultado.ok) setDetalle(resultado);
  }

  async function crear(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErrorNuevo("");

    if (nuevo.asunto.trim().length < 3 || nuevo.asunto.trim().length > 120) {
      setErrorNuevo("El asunto debe tener entre 3 y 120 caracteres.");
      return;
    }
    if (
      nuevo.descripcion.trim().length < 3 ||
      nuevo.descripcion.trim().length > 4000
    ) {
      setErrorNuevo("La descripción debe tener entre 3 y 4.000 caracteres.");
      return;
    }

    setCreando(true);
    const metadata =
      nuevo.tipo === "carga_catalogo"
        ? {
            modalidad: nuevo.modalidad,
            cantidad_estimada: cantidadParaRpc(nuevo.cantidad),
          }
        : {};
    const resultado = await crearTicket({
      tipo: nuevo.tipo,
      asunto: nuevo.asunto.trim(),
      descripcion: nuevo.descripcion.trim(),
      metadata,
    });
    setCreando(false);

    if (!resultado.ok) {
      setErrorNuevo(mensajeErrorTicket(resultado.motivo));
      return;
    }

    setNuevoAbierto(false);
    setNuevo(NUEVO_INICIAL);
    await cargar();
    if (resultado.id) await abrir(resultado.id);
  }

  async function responder(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!seleccionado || respuesta.trim().length < 1) return;
    setRespondiendo(true);
    setErrorDetalle("");
    const resultado = await responderTicket(seleccionado, respuesta.trim());
    setRespondiendo(false);
    if (!resultado.ok) {
      setErrorDetalle(mensajeErrorTicket(resultado.motivo));
      return;
    }
    setRespuesta("");
    await recargarDetalle(seleccionado);
    await cargar();
  }

  async function cerrar() {
    if (!seleccionado) return;
    if (
      !window.confirm(
        "¿Cerrar este ticket? No vas a poder seguir respondiendo en este hilo.",
      )
    ) {
      return;
    }
    setCerrando(true);
    setErrorDetalle("");
    const resultado = await cerrarTicket(seleccionado);
    setCerrando(false);
    if (!resultado.ok) {
      setErrorDetalle(mensajeErrorTicket(resultado.motivo));
      return;
    }
    await recargarDetalle(seleccionado);
    await cargar();
  }

  if (cargandoAcceso) {
    return (
      <p className="flex items-center gap-2 text-sm text-ink-3">
        <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
        Cargando soporte…
      </p>
    );
  }

  if (!esAdmin) {
    return (
      <SinPermiso
        titulo="Soporte es para la dueña o admin"
        motivo="El staff puede consultar dudas con la dueña. Los tickets del negocio los administra una cuenta admin."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-ink-2">
          Consultas y fallas con seguimiento dentro de la app.
        </p>
        <div className="flex items-center gap-2">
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
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => setNuevoAbierto(true)}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            Nuevo ticket
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-danger/30 bg-danger-soft/30 px-3 py-2 text-sm text-danger">
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <Card>
          <div className="p-4 md:p-5">
            <div className="flex items-center gap-2">
              <MessageSquare aria-hidden="true" className="h-5 w-5 text-accent" />
              <h2 className="text-h3 text-ink">Mis tickets</h2>
            </div>

            {cargando ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-ink-3">
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                Cargando…
              </p>
            ) : lista.length === 0 ? (
              <div className="mt-4 rounded-md border border-line bg-surface-2/40 px-4 py-6 text-center">
                <LifeBuoy aria-hidden="true" className="mx-auto h-6 w-6 text-ink-3" />
                <p className="mt-2 text-sm font-medium text-ink">Todavía no abriste tickets</p>
                <p className="mt-1 text-xs text-ink-2">
                  Contanos una duda, una falla, un tema de plan o una carga de catálogo.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-line">
                {lista.map((ticket) => (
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
                      <span className="text-[11px] text-ink-3">
                        Actualizado {fecha(ticket.actualizadoEn)}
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
              <div className="flex min-h-[260px] flex-col items-center justify-center text-center">
                <LifeBuoy aria-hidden="true" className="h-8 w-8 text-ink-3" />
                <p className="mt-3 text-sm font-medium text-ink">Elegí un ticket</p>
                <p className="mt-1 max-w-xs text-xs text-ink-2">
                  Vas a ver el hilo completo y podés responder o cerrarlo.
                </p>
              </div>
            ) : cargandoDetalle ? (
              <p className="flex items-center gap-2 text-sm text-ink-3">
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                Cargando ticket…
              </p>
            ) : errorDetalle || !detalle?.ticket ? (
              <div className="space-y-2">
                <p className="text-sm text-danger">{errorDetalle || "No encontramos el ticket."}</p>
                <Button type="button" variant="ghost" size="sm" onClick={() => void abrir(seleccionado)}>
                  Reintentar
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs uppercase tracking-[0.1em] text-ink-3">
                      {TIPO_LABEL[detalle.ticket.tipo as TipoTicket] ?? detalle.ticket.tipo}
                    </p>
                    <h2 className="mt-1 text-h3 text-ink">{detalle.ticket.asunto}</h2>
                    <p className="mt-1 text-[11px] text-ink-3">
                      Abierto {fecha(detalle.ticket.creadoEn)}
                    </p>
                  </div>
                  <Badge tone={tonoEstado(detalle.ticket.estado)}>
                    {ESTADO_LABEL[detalle.ticket.estado as EstadoTicket] ?? detalle.ticket.estado}
                  </Badge>
                </div>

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
                          ? "Soporte GADU"
                          : "Tu negocio"}
                        {" · "}
                        {fecha(mensaje.creadoEn)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-ink-2">
                        {mensaje.mensaje}
                      </p>
                    </div>
                  ))}
                </div>

                {detalle.ticket.estado === "cerrado" ? (
                  <p className="rounded-md border border-line bg-surface-2/40 px-3 py-2 text-xs text-ink-3">
                    Este ticket está cerrado. Si necesitás algo más, abrí uno nuevo.
                  </p>
                ) : (
                  <form onSubmit={responder} className="space-y-2">
                    <Field label="Responder" htmlFor="ticket-respuesta">
                      <Textarea
                        id="ticket-respuesta"
                        value={respuesta}
                        onChange={(evento) => setRespuesta(evento.target.value)}
                        placeholder="Escribí tu respuesta…"
                        maxLength={4000}
                      />
                    </Field>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void cerrar()}
                        disabled={cerrando}
                      >
                        <XCircle aria-hidden="true" className="h-4 w-4" />
                        {cerrando ? "Cerrando…" : "Cerrar ticket"}
                      </Button>
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        loading={respondiendo}
                        disabled={!respuesta.trim()}
                      >
                        <Send aria-hidden="true" className="h-4 w-4" />
                        Enviar
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>

      <Sheet
        open={nuevoAbierto}
        onClose={() => {
          if (!creando) setNuevoAbierto(false);
        }}
        title="Nuevo ticket"
        description="Contanos qué necesitás. La dueña o admin del negocio puede seguir el hilo acá."
        size="md"
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setNuevoAbierto(false)}
              disabled={creando}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              form={NUEVO_FORM_ID}
              variant="primary"
              loading={creando}
              iconLeft={<Send aria-hidden="true" className="h-4 w-4" />}
            >
              Abrir ticket
            </Button>
          </div>
        }
      >
        <form id={NUEVO_FORM_ID} onSubmit={crear} className="space-y-4">
          <Field label="Tipo" htmlFor="nuevo-tipo" required>
            <Select
              id="nuevo-tipo"
              value={nuevo.tipo}
              onChange={(evento) =>
                setNuevo((previo) => ({
                  ...previo,
                  tipo: evento.target.value as TipoTicket,
                }))
              }
            >
              {TIPOS_TICKET.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {TIPO_LABEL[tipo]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Asunto" htmlFor="nuevo-asunto" required>
            <Input
              id="nuevo-asunto"
              value={nuevo.asunto}
              onChange={(evento) =>
                setNuevo((previo) => ({ ...previo, asunto: evento.target.value }))
              }
              placeholder="Ej.: No puedo publicar la landing"
              maxLength={120}
            />
          </Field>

          <Field
            label="Descripción"
            htmlFor="nuevo-descripcion"
            hint="Contanos qué pasó y qué intentaste."
            required
          >
            <Textarea
              id="nuevo-descripcion"
              value={nuevo.descripcion}
              onChange={(evento) =>
                setNuevo((previo) => ({
                  ...previo,
                  descripcion: evento.target.value,
                }))
              }
              placeholder="Detalle del problema o consulta…"
              maxLength={4000}
            />
          </Field>

          {nuevo.tipo === "carga_catalogo" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Modalidad" htmlFor="nuevo-modalidad">
                <Select
                  id="nuevo-modalidad"
                  value={nuevo.modalidad}
                  onChange={(evento) =>
                    setNuevo((previo) => ({
                      ...previo,
                      modalidad: evento.target.value as ModalidadCarga,
                    }))
                  }
                >
                  {MODALIDADES_CARGA.map((modalidad) => (
                    <option key={modalidad} value={modalidad}>
                      {MODALIDAD_LABEL[modalidad]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Cantidad estimada" htmlFor="nuevo-cantidad">
                <Select
                  id="nuevo-cantidad"
                  value={nuevo.cantidad}
                  onChange={(evento) =>
                    setNuevo((previo) => ({
                      ...previo,
                      cantidad: evento.target.value as CantidadCarga,
                    }))
                  }
                >
                  {CANTIDADES_CARGA.map((cantidad) => (
                    <option key={cantidad} value={cantidad}>
                      {CANTIDAD_LABEL[cantidad]}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}

          {nuevo.tipo === "carga_catalogo" ? (
            <p className="rounded-md border border-accent/20 bg-accent-soft/30 px-3 py-2 text-xs text-ink-2">
              La carga de catálogo se cotiza a mano según cantidad y modalidad.
              No hay un precio fijo en la app.
            </p>
          ) : null}

          {errorNuevo ? (
            <p role="alert" className="text-sm font-medium text-danger">
              {errorNuevo}
            </p>
          ) : null}
        </form>
      </Sheet>
    </div>
  );
}
