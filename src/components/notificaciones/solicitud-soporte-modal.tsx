"use client";

import { useState } from "react";
import { Copy, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  generarCodigoSoporte,
  type CodigoSoporte,
  type SolicitudSoporte,
} from "@/lib/soporteConsentimientoNube";

export function SolicitudSoporteModal({
  solicitud,
  open,
  onClose,
}: {
  solicitud: SolicitudSoporte | null;
  open: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [codigo, setCodigo] = useState<CodigoSoporte | null>(null);
  const [generando, setGenerando] = useState<"escritura" | null>(null);

  const generar = async (tipo: "escritura") => {
    if (!solicitud) return;
    setGenerando(tipo);
    const resultado = await generarCodigoSoporte(solicitud.id, tipo);
    setGenerando(null);
    if (!resultado.ok || !resultado.codigo) {
      toast({
        title: "No pudimos generar el código",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    setCodigo(resultado.codigo);
  };

  const copiar = async () => {
    if (!codigo) return;
    try {
      await navigator.clipboard.writeText(codigo.codigo);
      toast({ title: "Código copiado", tone: "success" });
    } catch {
      toast({ title: "Código", description: codigo.codigo, tone: "error" });
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Solicitud de soporte técnico"
      description="Vos decidís si el equipo de soporte puede entrar y en qué modo."
    >
      {solicitud ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-danger/30 bg-danger-soft/50 p-4">
            <p className="flex items-start gap-2 text-sm font-semibold text-ink">
              <ShieldCheck
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-danger"
              />
              El equipo de soporte técnico quiere ingresar por este motivo:
            </p>
            <p className="mt-2 text-sm text-ink-2">{solicitud.motivo}</p>
          </div>

          {codigo ? (
            <div className="space-y-3 text-center">
              <p className="text-sm font-medium text-ink-2">
                Código de soporte técnico
              </p>
              <p className="font-mono text-5xl font-bold tracking-[0.2em] text-ink">
                {codigo.codigo}
              </p>
              <Button
                variant="outline"
                onClick={() => void copiar()}
                iconLeft={<Copy className="h-4 w-4" />}
              >
                Copiar código
              </Button>
              <p className="mx-auto max-w-sm text-sm text-ink-2">
                Compartí este código con el soporte técnico. Expira en 15 minutos
                y sólo sirve una vez.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-ink-2">
                El acceso de soporte técnico puede modificar datos mientras dura
                la sesión. El modo de solo lectura todavía no está disponible.
              </p>
              <Button
                fullWidth
                variant="primary"
                loading={generando === "escritura"}
                onClick={() => void generar("escritura")}
              >
                Generar Código de Soporte Técnico
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </Sheet>
  );
}
