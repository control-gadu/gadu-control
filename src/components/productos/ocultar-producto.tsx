"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CalendarClock, Eye, EyeOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { combosConProducto } from "@/lib/combosNube";
import {
  fechaHoyLocal,
  resumenPublicacionProducto,
} from "@/lib/producto";
import type { Producto } from "@/types/models";

type Opcion = "indefinido" | "semana" | "mes" | "fecha";

const OPCIONES: Array<{ valor: Opcion; label: string; detalle: string }> = [
  { valor: "indefinido", label: "Indefinido", detalle: "No aparece hasta que lo muestres." },
  { valor: "semana", label: "1 semana", detalle: "Vuelve solo en 7 días." },
  { valor: "mes", label: "1 mes", detalle: "Vuelve solo en 30 días." },
  { valor: "fecha", label: "Fecha elegida", detalle: "Elegí hasta cuándo ocultarlo." },
];

/**
 * Fase 56: modal para ocultar un producto del catálogo público.
 *
 * No borra ni cambia stock: sólo decide si el producto se muestra y hasta
 * cuándo. El vencimiento es una fecha `YYYY-MM-DD` local.
 */
export function OcultarProductoModal({
  producto,
  onClose,
  onGuardar,
}: {
  producto: Producto | null;
  onClose: () => void;
  onGuardar: (oculto: boolean, hasta: string | null) => Promise<void>;
}) {
  const [opcion, setOpcion] = useState<Opcion>("indefinido");
  const [fecha, setFecha] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [combos, setCombos] = useState<Array<{ id: string; nombre: string }>>([]);

  useEffect(() => {
    if (!producto) return;
    setOpcion("indefinido");
    setFecha(String(producto.oculto_hasta ?? "").slice(0, 10));
    setError("");
    setGuardando(false);
    // 3.4: si el producto está en combos, avisar que pueden dejar de publicarse.
    setCombos([]);
    void combosConProducto(producto.id)
      .then((filas) => setCombos(filas))
      .catch(() => undefined);
  }, [producto]);

  if (!producto) return null;

  const hoy = fechaHoyLocal();
  const publicacion = resumenPublicacionProducto(producto, hoy);
  const yaOculto = publicacion.estado === "oculto";
  // D8: pausado por plan y papelera tienen su flujo específico. Este modal
  // sólo muestra/republica ocultos (F56) y nunca fuerza cambios sobre ellos.
  const requiereFlujoEspecifico =
    publicacion.estado === "papelera" || publicacion.estado === "pausado_plan";

  if (requiereFlujoEspecifico) {
    return (
      <Sheet
        open
        onClose={onClose}
        title="Visibilidad del producto"
        description={producto.nombre}
      >
        <div className="space-y-4">
          <div
            role="status"
            className="rounded-lg border border-line bg-surface-2/50 px-3 py-2.5 text-sm text-ink-2"
          >
            <p className="flex items-center gap-2 font-semibold text-ink">
              <EyeOff aria-hidden="true" className="h-4 w-4" />
              {publicacion.etiqueta}
            </p>
            <p className="mt-1">{publicacion.nota}</p>
          </div>
          <Button type="button" variant="outline" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </Sheet>
    );
  }

  const calcularHasta = (): string | null => {
    if (opcion === "indefinido") return null;
    if (opcion === "fecha") return fecha || null;
    const dias = opcion === "semana" ? 7 : 30;
    const fin = new Date();
    fin.setDate(fin.getDate() + dias);
    return fechaHoyLocal(fin);
  };

  const ejecutar = async (oculto: boolean, hasta: string | null) => {
    setGuardando(true);
    setError("");
    try {
      await onGuardar(oculto, hasta);
    } catch {
      setError("No pudimos guardar el cambio. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  const guardar = async () => {
    const hasta = calcularHasta();
    if (opcion === "fecha") {
      if (!hasta) {
        setError("Elegí una fecha.");
        return;
      }
      if (hasta < hoy) {
        setError("La fecha no puede ser anterior a hoy.");
        return;
      }
    }
    await ejecutar(true, hasta);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={yaOculto ? "Producto oculto en el catálogo" : "Ocultar del catálogo"}
      description={
        yaOculto
          ? `${producto.nombre} · mostralo de nuevo cuando quieras`
          : `${producto.nombre} · dejá de mostrarlo sin borrarlo`
      }
    >
      <div className="space-y-4">
        <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2.5 text-sm text-ink-2">
          <p className="flex items-center gap-2 font-semibold text-ink">
            {yaOculto ? (
              <EyeOff aria-hidden="true" className="h-4 w-4" />
            ) : (
              <Eye aria-hidden="true" className="h-4 w-4" />
            )}
            {yaOculto ? "Ahora está oculto" : "Ahora se muestra en el catálogo"}
          </p>
          <p className="mt-1">
            {yaOculto
              ? "Sigue guardado con su stock y precios: sólo está fuera de la vidriera pública. Podés mostrarlo ahora mismo."
              : "Ocultarlo no borra el producto ni cambia el stock: sólo deja de aparecer en el catálogo público."}
          </p>
          {combos.length > 0 ? (
            <p className="mt-2 flex items-start gap-1.5 text-amber">
              <AlertTriangle
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                Está en {combos.length} combo{combos.length === 1 ? "" : "s"} (
                {combos.map((combo) => combo.nombre).join(", ")}); al ocultarlo
                pueden dejar de mostrarse.
              </span>
            </p>
          ) : null}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink-2">¿Hasta cuándo?</legend>
          {OPCIONES.map((item) => {
            const activo = opcion === item.valor;
            return (
              <button
                key={item.valor}
                type="button"
                aria-pressed={activo}
                onClick={() => setOpcion(item.valor)}
                disabled={guardando}
                className={
                  activo
                    ? "focus-ring flex w-full items-start gap-2 rounded-lg border border-accent bg-accent-soft/40 px-3 py-2 text-left"
                    : "focus-ring flex w-full items-start gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-left hover:border-line-strong"
                }
              >
                <span
                  aria-hidden="true"
                  className={
                    activo
                      ? "mt-0.5 h-4 w-4 shrink-0 rounded-full border-[5px] border-accent bg-surface"
                      : "mt-0.5 h-4 w-4 shrink-0 rounded-full border border-line-strong bg-surface"
                  }
                />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">
                    {item.label}
                  </span>
                  <span className="block text-xs text-ink-2">{item.detalle}</span>
                </span>
              </button>
            );
          })}
        </fieldset>

        {opcion === "fecha" ? (
          <Field label="Ocultar hasta" htmlFor="ocultar-hasta">
            <Input
              id="ocultar-hasta"
              type="date"
              min={hoy}
              value={fecha}
              onChange={(evento) => setFecha(evento.target.value)}
              disabled={guardando}
            />
          </Field>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          {yaOculto ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => void ejecutar(false, null)}
              disabled={guardando}
              iconLeft={<Eye aria-hidden="true" className="h-4 w-4" />}
            >
              {guardando ? "Guardando…" : "Mostrar ahora"}
            </Button>
          ) : null}
          <Button
            type="button"
            variant={yaOculto ? "outline" : "primary"}
            onClick={() => void guardar()}
            disabled={guardando}
            iconLeft={<CalendarClock aria-hidden="true" className="h-4 w-4" />}
          >
            {guardando
              ? "Guardando…"
              : yaOculto
                ? "Guardar fecha de ocultamiento"
                : "Ocultar producto"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={guardando}
          >
            Cancelar
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
