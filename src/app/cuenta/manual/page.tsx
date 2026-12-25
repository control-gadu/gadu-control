import type { Metadata } from "next";

import { ManualOperativo } from "@/components/manual/ManualOperativo";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "Manual operativo — GADU Control",
  description:
    "Guía didáctica de la libreta: primeros pasos, permisos por perfil, catálogo, ventas, tenencia, devoluciones y respaldo.",
};

/**
 * Manual Operativo (`/cuenta/manual`).
 *
 * Ruta universal: la pueden abrir los tres roles del negocio (ver
 * `RUTAS_UNIVERSALES` en `navAcceso.ts`). El contenido se filtra dentro del
 * componente por perfil, así cada persona ve lo que le corresponde sin exponer
 * datos de administración.
 *
 * La cabecera se oculta al imprimir (trae el “Volver”) y se reemplaza por un
 * encabezado limpio sólo para papel/PDF.
 */
export default function ManualPage() {
  return (
    <div className="mx-auto max-w-[1080px] space-y-7 pb-4">
      <div className="print:hidden">
        <PageHeader
          backHref="/cuenta"
          eyebrow="Ayuda"
          title="Cómo usar la libreta"
          subtitle="Recorrido paso a paso, por perfil: qué hacer en el día a día, qué evitar y qué mirar antes de cerrar el día."
          size="lg"
        />
      </div>

      {/* Encabezado sólo para impresión: mismo texto, sin navegación. */}
      <div className="hidden print:block">
        <p className="eyebrow">Ayuda</p>
        <h1 className="mt-1 font-display text-title text-ink">
          Cómo usar la libreta
        </h1>
        <p className="mt-1.5 text-sm text-ink-2">
          Recorrido paso a paso, por perfil: qué hacer en el día a día, qué
          evitar y qué mirar antes de cerrar el día.
        </p>
      </div>

      <ManualOperativo />
    </div>
  );
}
