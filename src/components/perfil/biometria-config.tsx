"use client";

import { useEffect, useState } from "react";
import { Fingerprint, ShieldCheck } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { estadoPinSeguridad } from "@/lib/pinNube";
import {
  biometriaRegistrada,
  biometriaSoportada,
  olvidarBiometria,
  registrarBiometria,
} from "@/lib/webauthnBoveda";

export function BiometriaConfig() {
  const { acceso } = useAcceso();
  const { toast } = useToast();
  const usuarioId = acceso?.userId ?? "";
  const negocioId = acceso?.negocioId ?? "";
  const [registrada, setRegistrada] = useState(false);
  const [tienePin, setTienePin] = useState<boolean | null>(null);
  const [procesando, setProcesando] = useState(false);

  useEffect(() => {
    if (!usuarioId || !negocioId) return;
    setRegistrada(biometriaRegistrada(usuarioId, negocioId));
    void estadoPinSeguridad(negocioId).then((resultado) => {
      if (resultado.ok) setTienePin(resultado.hasPin);
    });
  }, [usuarioId, negocioId]);

  const activar = async () => {
    if (!usuarioId || !negocioId) return;
    setProcesando(true);
    const resultado = await registrarBiometria(
      usuarioId,
      negocioId,
      acceso?.email ?? "",
      acceso?.nombre ?? "Dueña",
    );
    setProcesando(false);
    if (!resultado.ok) {
      toast({
        title: "No pudimos activar la biometría",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    setRegistrada(true);
    toast({
      title: "Biometría activada",
      description: "La próxima vez podés abrir la Bóveda con tu huella o FaceID.",
      tone: "success",
    });
  };

  const quitar = () => {
    if (!usuarioId || !negocioId) return;
    olvidarBiometria(usuarioId, negocioId);
    setRegistrada(false);
    toast({ title: "Biometría desactivada", tone: "success" });
  };

  return (
    <Card>
      <div className="space-y-3 p-4 md:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Fingerprint aria-hidden="true" className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-h3 text-ink">Biometría de la Bóveda</h2>
            <p className="mt-1 text-sm text-ink-2">
              Usá la huella o FaceID de este dispositivo para abrir el Balance sin
              escribir el PIN.
            </p>
          </div>
        </div>

        {!biometriaSoportada() ? (
          <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
            Este navegador o dispositivo no soporta WebAuthn. En iPhone usá Safari
            con la app abierta en HTTPS.
          </p>
        ) : tienePin === false ? (
          <p className="rounded-md border border-amber/30 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2">
            Primero creá el PIN de la Bóveda al entrar a Balance.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={registrada ? "outline" : "primary"}
              onClick={() => void (registrada ? quitar() : activar())}
              loading={procesando}
              iconLeft={<ShieldCheck className="h-4 w-4" />}
            >
              {registrada ? "Quitar biometría de este dispositivo" : "Activar biometría"}
            </Button>
            <span className="text-xs text-ink-3">
              {registrada ? "Biometría activa en este dispositivo" : "Sin registrar"}
            </span>
          </div>
        )}
      </div>
    </Card>
  );
}
