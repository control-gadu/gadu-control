import type { Metadata } from "next";

import { ManualOperativo } from "@/components/manual/ManualOperativo";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "Manual operativo — GADU Control",
  description:
    "Guía didáctica de la libreta: primeros pasos, permisos por perfil, catálogo, ventas, tenencia, devoluciones y respaldo.",
};

/**
 * Manual Operativo público (`/manual`).
 *
 * Ruta pública: se puede abrir sin iniciar sesión. El contenido es la guía
 * didáctica de la libreta y se filtra dentro del componente por perfil. No
 * muestra datos de ningún negocio ni requiere providers de la app.
 */
export default function ManualPublicoPage() {
  return (
    <div className="mx-auto max-w-[1080px] space-y-7 pb-4">
      <div className="print:hidden">
        <PageHeader
          backHref="/inicio"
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
