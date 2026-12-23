"use client";

import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type ModoCatalogo = "dia" | "noche" | null;

/**
 * Banner chico de aviso importante del catálogo público.
 *
 * Solo se muestra si el dueño lo tiene activo y con texto. Es descartable por
 * sesión del visitante (`sessionStorage`), pero respeta el estado
 * activo/inactivo del dueño: si el dueño lo desactiva, deja de mostrarse para
 * todos.
 *
 * Se coloca debajo de `EncabezadoCatalogo`, así no tapa la navegación ni
 * barras flotantes.
 */
export function BannerAvisoCatalogo({
  texto,
  activo,
  slug,
  modo = null,
}: {
  texto: string;
  activo: boolean;
  slug: string;
  modo?: ModoCatalogo;
}) {
  const [descartado, setDescartado] = useState(false);

  const claveDescartado = `pm.catalogo.aviso.descartado.${slug}`;
  const textoLimpio = texto.trim();
  const debeMostrar =
    activo === true && Boolean(textoLimpio) && !descartado;

  useEffect(() => {
    try {
      setDescartado(
        typeof sessionStorage !== "undefined"
          ? sessionStorage.getItem(claveDescartado) === "1"
          : false,
      );
    } catch {
      /* almacenamiento bloqueado */
    }
  }, [claveDescartado]);

  const descartar = useCallback(() => {
    setDescartado(true);
    try {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(claveDescartado, "1");
      }
    } catch {
      /* almacenamiento bloqueado */
    }
  }, [claveDescartado]);

  if (!debeMostrar) return null;

  const esNoche = modo === "noche";

  return (
    <div
      role="status"
      aria-label="Aviso importante del catálogo"
      className={cn(
        "flex items-start gap-3 rounded-md border px-3 py-2.5 text-sm",
        esNoche
          ? "border-amber/50 bg-amber-900/20 text-amber-100"
          : "border-amber/40 bg-amber-soft text-amber",
      )}
    >
      <span className="mt-0.5 shrink-0" aria-hidden="true">
        <X className="h-4 w-4 shrink-0" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">{textoLimpio}</p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={descartar}
        aria-label="Descartar aviso"
        className="shrink-0 text-amber hover:bg-amber/10"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}
