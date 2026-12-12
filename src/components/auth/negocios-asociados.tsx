"use client";

import { Building2 } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import type { RolNegocio } from "@/types/models";

const ROL_LABEL: Record<RolNegocio, string> = {
  admin: "Administración",
  empleado: "Empleado",
  revendedor: "Revendedor",
};

/**
 * Lista informativa, sin switch.
 *
 * No cambia el negocio activo, no toca IndexedDB y no expone datos de otras
 * cuentas. Se muestra sólo cuando el correo tiene más de un negocio.
 */
export function NegociosAsociados() {
  const { negocios, negocioId, cargandoNegocios } = useAcceso();

  if (cargandoNegocios || negocios.length <= 1) return null;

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
              Tu correo tiene acceso a más de un negocio. El cambio de negocio
              activo todavía no está disponible desde acá.
            </p>
          </div>
        </div>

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
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
