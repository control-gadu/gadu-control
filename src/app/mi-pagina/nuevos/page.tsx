"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, LoaderCircle, Sparkles } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { ListSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import {
  actualizarEtiquetasProductoLocal,
  useProductos,
} from "@/hooks/useData";
import { normalizarEtiquetas } from "@/lib/catalogo";
import { cn } from "@/lib/utils";

const ETIQUETAS_NUEVOS = ["nuevo", "temporada"] as const;
type EtiquetaNuevos = (typeof ETIQUETAS_NUEVOS)[number];

/**
 * Selección manual de "Nuevos" para la dueña.
 *
 * No usa `created_at`: la dueña decide qué productos entran, aunque sean viejos.
 * La vista pública incluye los tags `nuevo` y `temporada`, así que este selector
 * administra ambos sin tocar stock, precios, fotos ni ventas.
 */
export default function NuevosPage() {
  const { esAdmin, cargando: cargandoAcceso } = useAcceso();
  const { productos, isLoading } = useProductos();
  const { toast } = useToast();
  const [busqueda, setBusqueda] = useState("");
  const [guardandoId, setGuardandoId] = useState<string | null>(null);

  const filtrados = useMemo(() => {
    const termino = busqueda.trim().toLowerCase();
    if (!termino) return productos;
    return productos.filter((producto) => {
      const texto = `${producto.nombre} ${producto.categoria}`.toLowerCase();
      return texto.includes(termino);
    });
  }, [busqueda, productos]);

  const resumen = useMemo(() => {
    let conNuevo = 0;
    let conTemporada = 0;
    let enNuevos = 0;
    for (const producto of productos) {
      const etiquetas = normalizarEtiquetas(producto.etiquetas);
      const esNuevo = etiquetas.includes("nuevo");
      const esTemporada = etiquetas.includes("temporada");
      if (esNuevo) conNuevo += 1;
      if (esTemporada) conTemporada += 1;
      if (esNuevo || esTemporada) enNuevos += 1;
    }
    return { conNuevo, conTemporada, enNuevos };
  }, [productos]);

  const alternar = async (
    productoId: string,
    etiqueta: EtiquetaNuevos,
    actuales: string[],
  ) => {
    const limpias = normalizarEtiquetas(actuales);
    const siguientes = limpias.includes(etiqueta)
      ? limpias.filter((item) => item !== etiqueta)
      : [...limpias, etiqueta];

    setGuardandoId(productoId);
    try {
      await actualizarEtiquetasProductoLocal(productoId, siguientes);
    } catch (error) {
      toast({
        title: "No pudimos guardar la selección",
        description:
          error instanceof Error ? error.message : "Probá de nuevo.",
        tone: "error",
      });
    } finally {
      setGuardandoId(null);
    }
  };

  if (cargandoAcceso) {
    return <ListSkeleton rows={5} />;
  }

  if (!esAdmin) {
    return (
      <div className="space-y-5 pb-10">
        <PageHeader
          backHref="/mi-pagina"
          eyebrow="Mi Página Web"
          title="Solo la dueña"
        />
        <Card className="p-8 text-center">
          <p className="mx-auto max-w-md text-sm text-ink-2">
            La selección de Nuevos la administra la cuenta dueña del negocio.
          </p>
          <Link
            href="/mi-pagina"
            className={cn(buttonVariants({ variant: "outline" }), "mt-4")}
          >
            Volver a Mi Página Web
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10">
      <PageHeader
        backHref="/mi-pagina"
        eyebrow="Mi Página Web"
        title="Nuevos"
        subtitle="Elegí a mano los productos de «Nuevos / Lo último». No se usa la fecha de alta: si publicás tarde un producto viejo, no aparece como nuevo."
        action={
          <Link
            href="/mi-pagina"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Volver a la página
          </Link>
        }
      />

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Sparkles aria-hidden="true" className="h-4 w-4 text-accent" />
              Selección de Nuevos
            </p>
            <p className="mt-1 max-w-prose text-xs leading-relaxed text-ink-2">
              Nuevos incluye los productos marcados como <strong>Nuevo</strong>{" "}
              o <strong>Nueva temporada</strong>. El cliente los ve en la vista
              “Nuevos” del catálogo público.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="accent">{resumen.enNuevos} en Nuevos</Badge>
            <span className="text-xs text-ink-3">
              {resumen.conNuevo} Nuevo · {resumen.conTemporada} Temporada
            </span>
          </div>
        </div>

        <div className="mt-4">
          <Input
            value={busqueda}
            onChange={(evento) => setBusqueda(evento.target.value)}
            placeholder="Buscar por nombre o categoría…"
            aria-label="Buscar productos para Nuevos"
            autoComplete="off"
          />
        </div>
      </Card>

      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : productos.length === 0 ? (
        <Card className="p-6 text-center text-sm text-ink-2">
          Todavía no tenés productos activos para seleccionar.
        </Card>
      ) : filtrados.length === 0 ? (
        <Card className="p-6 text-center text-sm text-ink-2">
          No encontramos productos con “{busqueda.trim()}”.
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
            {filtrados.map((producto) => {
              const etiquetas = normalizarEtiquetas(producto.etiquetas);
              const esNuevo = etiquetas.includes("nuevo");
              const esTemporada = etiquetas.includes("temporada");
              const guardando = guardandoId === producto.id;

              return (
                <li
                  key={producto.id}
                  className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {producto.nombre}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-ink-3">
                      {producto.categoria || "Sin categoría"} · stock{" "}
                      {producto.stock_actual}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <CasillaEtiqueta
                      etiqueta="nuevo"
                      activa={esNuevo}
                      guardando={guardando}
                      onCambiar={() =>
                        void alternar(producto.id, "nuevo", etiquetas)
                      }
                    />
                    <CasillaEtiqueta
                      etiqueta="temporada"
                      activa={esTemporada}
                      guardando={guardando}
                      onCambiar={() =>
                        void alternar(producto.id, "temporada", etiquetas)
                      }
                    />
                    {guardando ? (
                      <LoaderCircle
                        aria-label="Guardando"
                        className="h-4 w-4 animate-spin text-ink-3"
                      />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}

function CasillaEtiqueta({
  etiqueta,
  activa,
  guardando,
  onCambiar,
}: {
  etiqueta: EtiquetaNuevos;
  activa: boolean;
  guardando: boolean;
  onCambiar: () => void;
}) {
  const label = etiqueta === "nuevo" ? "Nuevo" : "Temporada";

  return (
    <label
      className={cn(
        "inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition",
        activa
          ? "border-accent bg-accent-soft text-accent"
          : "border-line bg-surface text-ink-2 hover:border-line-strong",
        guardando && "cursor-wait opacity-60",
      )}
    >
      <input
        type="checkbox"
        checked={activa}
        onChange={onCambiar}
        disabled={guardando}
        className="h-4 w-4 rounded border-line"
        style={{ accentColor: "rgb(var(--accent))" }}
      />
      {activa ? (
        <Check aria-hidden="true" className="h-3.5 w-3.5" />
      ) : null}
      {label}
    </label>
  );
}
