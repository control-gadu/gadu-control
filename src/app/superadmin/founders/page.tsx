import type { Metadata } from "next";

import { PageHeader } from "@/components/ui/page-header";
import { FounderInvitacionesPanel } from "@/components/superadmin/founder-invitaciones";

export const metadata: Metadata = {
  title: "Founders · Superadmin",
  robots: { index: false, follow: false },
};

export default function SuperadminFoundersPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Superadmin / Founders"
        title="Invitaciones Founder"
        subtitle="Invitá por correo con 6 meses, 1 año o vitalicio. El link se puede copiar aunque el proveedor de email no esté configurado."
      />
      <FounderInvitacionesPanel />
    </div>
  );
}
