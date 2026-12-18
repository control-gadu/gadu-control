"use client";

import { RegistroAccesos } from "@/components/cuenta/registro-accesos";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ShieldCheck } from "lucide-react";

/**
 * /cuenta/registro-accesos — Registro de accesos de soporte a tu cuenta.
 *
 * Muestra el historial de impersonaciones y consultas de soporte sobre tu cuenta.
 * Los datos provienen de la RPC `mi_registro_accesos` (Fase 23), que filtra por
 * el email de la cuenta autenticada y solo devuelve 3 acciones:
 * - impersonacion_inicio
 * - impersonacion_fin
 * - soporte_ver_cuenta
 */
export default function RegistroAccesosPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        backHref="/cuenta"
        eyebrow="Privacidad"
        title="Registro de accesos"
        subtitle="Cada vez que una persona de soporte ingresa o consulta tu cuenta, queda registrado acá."
      />

      <Card>
        <div className="p-4 md:p-5">
          <p className="flex items-start gap-2 text-sm text-ink-2">
            <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            Este registro solo muestra accesos de soporte a <strong>tu</strong> cuenta.
            No se exponen accesos de otras cuentas ni datos de terceros.
          </p>
        </div>
      </Card>

      <RegistroAccesos />
    </div>
  );
}