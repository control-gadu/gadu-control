"use client";

import * as React from "react";
import { LoaderCircle, LogOut, RefreshCw, ShieldAlert } from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  cerrarSesionMfa,
  factorTotpVerificado,
  leerEstadoMfa,
  resolverVistaMfa,
  type EstadoMfa,
} from "@/lib/mfaSuperadmin";
import { MfaEnrolar } from "./MfaEnrolar";
import { MfaVerificar } from "./MfaVerificar";

/**
 * Puerta MFA del SuperAdmin.
 *
 * Se monta SOLO después de que `SuperadminLayout` confirmó `esSuperadmin`.
 * Hasta que la sesión esté en `aal2`, no renderiza `children` (el panel).
 *
 * Importante: esto es la capa de UI. El endurecimiento del servidor (RLS/RPC
 * con `aal2`) es un paso posterior; no hay bypass por URL ni por query.
 */
export function SuperadminMfaGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const [estado, setEstado] = React.useState<EstadoMfa | null>(null);
  const [cargando, setCargando] = React.useState(true);
  const [error, setError] = React.useState("");
  const [saliendo, setSaliendo] = React.useState(false);

  const cargar = React.useCallback(async () => {
    setCargando(true);
    setError("");

    const resultado = await leerEstadoMfa();
    if (!resultado.ok) {
      setEstado(null);
      setError(resultado.error);
      setCargando(false);
      return;
    }

    setEstado(resultado.data);
    setCargando(false);
  }, []);

  React.useEffect(() => {
    void cargar();
  }, [cargar]);

  const cerrar = async () => {
    if (saliendo) return;
    setSaliendo(true);
    try {
      await cerrarSesionMfa();
    } finally {
      setSaliendo(false);
    }
  };

  if (cargando) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper px-4">
        <div className="text-center">
          <div className="flex flex-col items-center gap-2">
            <LogoGadu alt="" className="h-11 w-auto" />
            <span className="font-display text-base font-semibold tracking-tight text-ink">
              GADU Control
            </span>
          </div>
          <p
            role="status"
            className="mt-5 flex items-center justify-center gap-2 text-sm text-ink-2"
          >
            <LoaderCircle
              aria-hidden="true"
              className="h-4 w-4 animate-spin text-accent"
            />
            Verificando el segundo factor…
          </p>
        </div>
      </div>
    );
  }

  if (error || !estado) {
    return (
      <div className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
        <Card className="w-full max-w-md">
          <div className="space-y-5 p-6">
            <div className="flex items-center gap-3">
              <LogoGadu alt="" className="h-9 w-auto" />
              <span className="font-display text-base font-semibold tracking-tight text-ink">
                GADU Control
              </span>
            </div>
            <div className="flex items-start gap-2 rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2.5 text-sm text-ink-2">
              <ShieldAlert
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-danger"
                strokeWidth={1.75}
              />
              <div>
                <p className="font-semibold text-ink">
                  No pudimos verificar el segundo factor
                </p>
                <p className="mt-1">{error || "Probá de nuevo."}</p>
              </div>
            </div>

            <div className="space-y-2">
              <Button
                type="button"
                fullWidth
                onClick={() => void cargar()}
                iconLeft={<RefreshCw className="h-4 w-4" />}
              >
                Reintentar
              </Button>
              <Button
                type="button"
                variant="ghost"
                fullWidth
                loading={saliendo}
                onClick={() => void cerrar()}
                iconLeft={<LogOut className="h-4 w-4" />}
              >
                Cerrar sesión
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const vista = resolverVistaMfa(estado);

  if (vista === "verificado") {
    return <>{children}</>;
  }

  if (vista === "verificar") {
    const factor = factorTotpVerificado(estado.factors);
    if (factor) {
      return <MfaVerificar factorId={factor.id} onListo={cargar} />;
    }
  }

  return <MfaEnrolar onListo={cargar} />;
}
