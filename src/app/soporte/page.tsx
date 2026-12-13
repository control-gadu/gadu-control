import type { Metadata } from "next";

import { PageHeader } from "@/components/ui/page-header";
import { SoportePanel } from "@/components/soporte/soporte-panel";

export const metadata: Metadata = {
  title: "Soporte y consultas · GADU Control",
  robots: { index: false, follow: false },
};

export default function SoportePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Ayuda"
        title="Soporte y consultas"
        subtitle="Abrí un ticket, seguí la respuesta y cerralo cuando esté resuelto."
      />
      <SoportePanel />
    </div>
  );
}
