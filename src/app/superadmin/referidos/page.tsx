import type { Metadata } from "next";

import { PageHeader } from "@/components/ui/page-header";
import { ReferidosPanel } from "@/components/superadmin/referidos-panel";

export const metadata: Metadata = {
  title: "Referidos · Superadmin",
  robots: { index: false, follow: false },
};

export default function SuperadminReferidosPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Superadmin / Referidos"
        title="Referidos de negocios"
        subtitle="Atribuciones, garantía, bloques de 10 y créditos Pro. Sin datos de pago ni MRR."
      />
      <ReferidosPanel />
    </div>
  );
}
