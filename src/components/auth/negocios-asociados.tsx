"use client";

import { Building2 } from "lucide-react";
import { useState } from "react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { ResultadoCambioNegocio } from "@/lib/cambioNegocio";
import type { RolNegocio } from "@/types/models";

const ROL_LABEL: Record<RolNegocio, string> = {
  admin: "Administración",
  empleado: "Empleado",
  revendedor: "Revendedor",
  gestor_catalogo: "Gestor de catálogo",
};

function mensajeCambio(resultado: ResultadoCambioNegocio): string {
  if (resultado.motivo === "pendientes") {
    return "Tenés cambios sin sincronizar. Esperá a que termine la sincronización antes de cambiar de negocio.";
  }
  if (resultado.motivo === "no-miembro") {
    return "Ese negocio ya no está entre tus membresías activas.";
  }
  if (resultado.motivo === "mismo") {
    return "Ese ya es tu negocio activo.";
  }
  if (resultado.motivo === "sin-red") {
    return "Sin conexión: para cambiar de negocio necesitás internet. No se borró nada en este dispositivo.";
  }
  if (resultado.motivo === "otras-pestanas") {
    return "Hay otra pestaña abierta con este negocio. Cerrala antes de cambiar para no perder datos.";
  }
  if (resultado.motivo === "storage") {
    return "No pudimos guardar la preferencia en este dispositivo.";
  }
  return resultado.error ?? "No pudimos cambiar de negocio.";
}

/**
 * Lista informativa y selector de negocio activo.
 *
 * El switch valida la membresía, bloquea si hay cola pendiente y recién
 * entonces purga la base local y recarga. No expone datos de otras cuentas.
 */
export function NegociosAsociados() {
  const { negocios, negocioId, cargandoNegocios, cambiarNegocio } = useAcceso();
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cambioPendiente, setCambioPendiente] = useState<{
    id: string;
    nombre: string;
  } | null>(null);

  if (cargandoNegocios || negocios.length <= 1) return null;

  const hayRed = () =>
    typeof navigator === "undefined" || navigator.onLine !== false;

  const cambiar = (id: string) => {
    if (!hayRed()) {
      setError(
        "Sin conexión: para cambiar de negocio necesitás internet. No se borró nada en este dispositivo.",
      );
      return;
    }
    setError(null);
    const destino = negocios.find((negocio) => negocio.negocioId === id);
    setCambioPendiente({ id, nombre: destino?.nombre ?? "el negocio" });
  };

  const confirmarCambio = async () => {
    const id = cambioPendiente?.id;
    if (!id || cambiando) return;
    if (!hayRed()) {
      setError(
        "Sin conexión: no se borró la copia local. Probá de nuevo cuando vuelva internet.",
      );
      setCambioPendiente(null);
      return;
    }
    setCambiando(id);
    setError(null);
    const resultado = await cambiarNegocio(id);
    setCambiando(null);
    setCambioPendiente(null);
    if (!resultado.ok) setError(mensajeCambio(resultado));
  };

  return (
    <Card>
      <div className="space-y-3 p-4 md:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <Building2 aria-hidden="true" className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-h3 text-ink">Negocios asociados</h2>
            <p className="mt-0.5 text-sm text-ink-3">
              Tu correo tiene acceso a más de un negocio. Al cambiar se limpia
              la copia local y se recarga; si hay cambios pendientes, el cambio
              se bloquea para no perderlos. Cambiar requiere conexión y
              confirmación.
            </p>
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-md border border-danger/30 bg-danger-soft/50 px-3 py-2 text-xs text-ink-2"
          >
            {error}
          </p>
        ) : null}

        <ul className="divide-y divide-line rounded-lg border border-line">
          {negocios.map((negocio) => {
            const activo = negocio.negocioId === negocioId;
            return (
              <li
                key={negocio.negocioId}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">
                    {negocio.nombre}
                  </p>
                  <p className="text-xs text-ink-3">
                    {ROL_LABEL[negocio.rol]}
                  </p>
                </div>
                <Badge tone={activo ? "accent" : "neutral"}>
                  {activo ? "Negocio activo" : "Disponible"}
                </Badge>
                {!activo ? (
                  <Button
                    size="sm"
                    variant="outline"
                    loading={cambiando === negocio.negocioId}
                    disabled={cambiando !== null}
                    onClick={() => cambiar(negocio.negocioId)}
                  >
                    Cambiar
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>

        <ConfirmDialog
          open={cambioPendiente !== null}
          title="¿Cambiar de negocio?"
          description={
            cambioPendiente
              ? `Se borrará la copia local de este dispositivo y se descargarán los datos de ${cambioPendiente.nombre}.`
              : undefined
          }
          confirmLabel="Cambiar de negocio"
          tone="danger"
          loading={cambiando !== null}
          onConfirm={() => void confirmarCambio()}
          onClose={() => {
            if (cambiando === null) setCambioPendiente(null);
          }}
        />
      </div>
    </Card>
  );
}
