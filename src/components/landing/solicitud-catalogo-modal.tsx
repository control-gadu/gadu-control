"use client";

import { useState } from "react";
import { ArrowRight, CheckCircle2, LoaderCircle, Send } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { crearSolicitudCatalogo } from "@/lib/ticketsNube";
import {
  CANTIDAD_LABEL,
  CANTIDADES_CARGA,
  MODALIDAD_LABEL,
  MODALIDADES_CARGA,
  mensajeErrorTicket,
  type CantidadCarga,
  type ErroresSolicitudCatalogo,
  type ModalidadCarga,
  type SolicitudCatalogoForm,
} from "@/lib/tickets";

const FORM_ID = "solicitud-catalogo-form";

const INICIAL: SolicitudCatalogoForm = {
  nombre: "",
  whatsapp: "",
  email: "",
  modalidad: "material",
  cantidad: "1-50",
  comentario: "",
  honeypot: "",
};

export function SolicitudCatalogoModal() {
  const [abierto, setAbierto] = useState(false);
  const [datos, setDatos] = useState<SolicitudCatalogoForm>(INICIAL);
  const [errores, setErrores] = useState<ErroresSolicitudCatalogo>({});
  const [enviando, setEnviando] = useState(false);
  const [errorGeneral, setErrorGeneral] = useState("");
  const [enviado, setEnviado] = useState(false);

  function cambiar<K extends keyof SolicitudCatalogoForm>(
    clave: K,
    valor: SolicitudCatalogoForm[K],
  ) {
    setDatos((previo) => ({ ...previo, [clave]: valor }));
    setErrores((previos) => ({ ...previos, [clave]: undefined }));
    setErrorGeneral("");
  }

  function cerrar() {
    if (enviando) return;
    setAbierto(false);
    if (enviado) {
      setDatos(INICIAL);
      setEnviado(false);
    }
  }

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErrorGeneral("");
    setErrores({});
    setEnviando(true);

    const resultado = await crearSolicitudCatalogo(datos);
    setEnviando(false);

    if (!resultado.ok) {
      if (resultado.errores) setErrores(resultado.errores);
      setErrorGeneral(
        resultado.mensaje ??
          mensajeErrorTicket(resultado.motivo ?? "error"),
      );
      return;
    }

    setEnviado(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[10px] bg-[#2d4fe3] px-5 py-3 text-sm font-bold text-[#fcfaf5] transition-colors hover:bg-[#233fb1] motion-reduce:transition-none"
      >
        Quiero que me carguen el catálogo{" "}
        <ArrowRight aria-hidden="true" className="h-4 w-4" />
      </button>

      <Sheet
        open={abierto}
        onClose={cerrar}
        title="Carga de catálogo"
        description="Contanos qué tenés y cómo preferís avanzar. La cotización la hacemos a mano según cantidad, modalidad y ubicación."
        size="md"
        footer={
          enviado ? (
            <Button type="button" variant="primary" onClick={cerrar} fullWidth>
              Cerrar
            </Button>
          ) : (
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={cerrar}
                disabled={enviando}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                form={FORM_ID}
                variant="primary"
                loading={enviando}
                iconLeft={<Send aria-hidden="true" className="h-4 w-4" />}
              >
                Enviar solicitud
              </Button>
            </div>
          )
        }
      >
        {enviado ? (
          <div className="space-y-3 py-2" role="status">
            <CheckCircle2 aria-hidden="true" className="h-8 w-8 text-accent" />
            <p className="font-display text-title text-ink">Solicitud recibida</p>
            <p className="text-sm text-ink-2">
              Te vamos a contactar por el email o WhatsApp que dejaste para
              revisar el material y cotizar. La carga es remota o con visita al
              local, según volumen y ubicación. No hay un precio fijo en la app.
            </p>
          </div>
        ) : (
          <form id={FORM_ID} onSubmit={enviar} className="space-y-4">
            <div className="rounded-md border border-accent/20 bg-accent-soft/30 px-3 py-2 text-sm text-ink-2">
              No fijamos un precio en la app. Revisamos cantidad, modalidad y
              ubicación —remota o con visita al local— y te pasamos una
              cotización manual.
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-ink-2">
                ¿Cómo preferís avanzar?
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {MODALIDADES_CARGA.map((modalidad) => (
                  <label
                    key={modalidad}
                    className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${
                      datos.modalidad === modalidad
                        ? "border-accent bg-accent-soft/40 text-accent"
                        : "border-line bg-surface text-ink-2"
                    }`}
                  >
                    <input
                      type="radio"
                      name="modalidad"
                      value={modalidad}
                      checked={datos.modalidad === modalidad}
                      onChange={() =>
                        cambiar("modalidad", modalidad as ModalidadCarga)
                      }
                      className="accent-accent"
                    />
                    {MODALIDAD_LABEL[modalidad]}
                  </label>
                ))}
              </div>
              {errores.modalidad ? (
                <p role="alert" className="text-sm font-medium text-danger">
                  {errores.modalidad}
                </p>
              ) : null}
            </fieldset>

            <Field
              label="Cantidad estimada"
              htmlFor="catalogo-cantidad"
              hint="Un aproximado alcanza; después lo ajustamos."
              error={errores.cantidad}
              required
            >
              <Select
                id="catalogo-cantidad"
                name="cantidad"
                value={datos.cantidad}
                onChange={(evento) =>
                  cambiar("cantidad", evento.target.value as CantidadCarga)
                }
              >
                {CANTIDADES_CARGA.map((cantidad) => (
                  <option key={cantidad} value={cantidad}>
                    {CANTIDAD_LABEL[cantidad]}
                  </option>
                ))}
              </Select>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Nombre"
                htmlFor="catalogo-nombre"
                error={errores.nombre}
                required
              >
                <Input
                  id="catalogo-nombre"
                  name="nombre"
                  autoComplete="name"
                  value={datos.nombre}
                  onChange={(evento) => cambiar("nombre", evento.target.value)}
                  placeholder="Tu nombre"
                  maxLength={80}
                />
              </Field>

              <Field
                label="WhatsApp"
                htmlFor="catalogo-whatsapp"
                hint="Con código de área."
                error={errores.whatsapp}
              >
                <Input
                  id="catalogo-whatsapp"
                  name="whatsapp"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={datos.whatsapp}
                  onChange={(evento) => cambiar("whatsapp", evento.target.value)}
                  placeholder="11 5555 5555"
                  maxLength={20}
                />
              </Field>
            </div>

            <Field
              label="Email"
              htmlFor="catalogo-email"
              hint="Podés dejar sólo uno de los dos: email o WhatsApp."
              error={errores.email}
            >
              <Input
                id="catalogo-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={datos.email}
                onChange={(evento) => cambiar("email", evento.target.value)}
                placeholder="vos@negocio.com"
                maxLength={320}
              />
            </Field>

            <Field
              label="Comentario"
              htmlFor="catalogo-comentario"
              hint="Rubro, si tenés fotos o planilla, y cualquier detalle útil."
              error={errores.comentario}
            >
              <Textarea
                id="catalogo-comentario"
                name="comentario"
                value={datos.comentario}
                onChange={(evento) => cambiar("comentario", evento.target.value)}
                placeholder="Ej.: tengo 120 productos en fotos y una planilla de Excel con precios."
                maxLength={1000}
              />
            </Field>

            {/* Honeypot: invisible para personas, tentador para bots. */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-[9999px] top-auto h-px w-px overflow-hidden"
            >
              <label htmlFor="catalogo-web">No completar</label>
              <input
                id="catalogo-web"
                name="empresa_web"
                tabIndex={-1}
                autoComplete="off"
                value={datos.honeypot}
                onChange={(evento) => cambiar("honeypot", evento.target.value)}
              />
            </div>

            {errores.honeypot ? (
              <p role="alert" className="text-sm font-medium text-danger">
                No pudimos validar la solicitud.
              </p>
            ) : null}

            {errorGeneral ? (
              <p role="alert" className="text-sm font-medium text-danger">
                {errorGeneral}
              </p>
            ) : null}

            {enviando ? (
              <p className="flex items-center gap-2 text-xs text-ink-3">
                <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                Enviando…
              </p>
            ) : null}
          </form>
        )}
      </Sheet>
    </>
  );
}
