"use client";

import { useEffect, useState } from "react";
import { Fingerprint, ShieldCheck } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { estadoPinSeguridad } from "@/lib/pinNube";
import {
  autenticadorPlataformaDisponible,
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
  const [soporte, setSoporte] = useState<boolean | null>(null);
  const [plataforma, setPlataforma] = useState<boolean | null>(null);
  const [errorPin, setErrorPin] = useState<string | null>(null);
  const [consultandoPin, setConsultandoPin] = useState(false);

  useEffect(() => {
    if (!usuarioId || !negocioId) return;
    let activo = true;
    setRegistrada(biometriaRegistrada(usuarioId, negocioId));
    setSoporte(biometriaSoportada());
    setPlataforma(null);
    setTienePin(null);
    setErrorPin(null);
    setConsultandoPin(true);

    void autenticadorPlataformaDisponible().then((disponible) => {
      if (activo) setPlataforma(disponible);
    });
    void estadoPinSeguridad(negocioId).then((resultado) => {
      if (!activo) return;
      if (resultado.ok) {
        setTienePin(resultado.hasPin);
      } else {
        setTienePin(null);
        setErrorPin(
          resultado.error ?? "No pudimos leer si la Bóveda tiene PIN.",
        );
      }
    }).catch(() => {
      if (!activo) return;
      setTienePin(null);
      setErrorPin("No pudimos leer si la Bóveda tiene PIN.");
    }).finally(() => {
      if (activo) setConsultandoPin(false);
    });

    return () => {
      activo = false;
    };
  }, [usuarioId, negocioId]);

  const cargarEstadoPin = async () => {
    if (!negocioId) return;
    setConsultandoPin(true);
    setErrorPin(null);
    try {
      const resultado = await estadoPinSeguridad(negocioId);
      if (resultado.ok) {
        setTienePin(resultado.hasPin);
      } else {
        setTienePin(null);
        setErrorPin(
          resultado.error ?? "No pudimos leer si la Bóveda tiene PIN.",
        );
      }
    } catch {
      setTienePin(null);
      setErrorPin("No pudimos leer si la Bóveda tiene PIN.");
    } finally {
      setConsultandoPin(false);
    }
  };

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

        {soporte === null || (soporte && plataforma === null) ? (
          <p
            role="status"
            className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2"
          >
            Verificando si este dispositivo puede usar huella o FaceID…
          </p>
        ) : !soporte ? (
          <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
            Este navegador o dispositivo no soporta WebAuthn. En iPhone usá Safari
            con la app abierta en HTTPS.
          </p>
        ) : !plataforma ? (
          <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
            Este dispositivo no tiene un autenticador de plataforma disponible
            (huella, FaceID o PIN del sistema). Configuralo y volvé a intentar.
          </p>
        ) : errorPin ? (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-amber/30 bg-amber-soft/50 px-3 py-2 text-sm text-ink-2"
          >
            <p>{errorPin}</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void cargarEstadoPin()}
              loading={consultandoPin}
              disabled={consultandoPin}
            >
              Reintentar estado del PIN
            </Button>
          </div>
        ) : consultandoPin || tienePin === null ? (
          <p
            role="status"
            className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2"
          >
            Verificando el estado del PIN de la Bóveda…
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
