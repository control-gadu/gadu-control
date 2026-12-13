import type { Metadata } from "next";

import { PageHeader } from "@/components/ui/page-header";
import { TicketsPanel } from "@/components/superadmin/tickets-panel";

export const metadata: Metadata = {
  title: "Tickets · SuperAdmin",
  robots: { index: false, follow: false },
};

export default function SuperadminTicketsPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="SuperAdmin / Soporte"
        title="Tickets y consultas"
        subtitle="Dudas, fallas, plan/pago y solicitudes de carga de catálogo. Respondé, actualizá el estado y abrí WhatsApp sin envío automático."
      />
      <TicketsPanel />
    </div>
  );
}
