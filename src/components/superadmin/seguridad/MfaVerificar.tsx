"use client";

import * as React from "react";
import { KeyRound, LoaderCircle, LogOut, RotateCw, ShieldCheck } from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import {
  cerrarSesionMfa,
  crearChallengeTotp,
  normalizarCodigoTotp,
  verificarCodigoTotp,
} from "@/lib/mfaSuperadmin";

/**
 * Verificación TOTP para una sesión en `aal1`.
 *
 * La cuenta ya tiene un factor verificado; acá solo se pide el código. No hay
 * botón de omitir: si no se verifica, no se monta el panel.
 */
export function MfaVerificar({
  factorId,
  onListo,
}: {
  factorId: string;
  onListo: () => void | Promise<void>;
}) {
  const [challengeId, setChallengeId] = React.useState<string | null>(null);
  const [codigo, setCodigo] = React.useState("");
  const [error, setError] = React.useState("");
  const [cargando, setCargando] = React.useState(false);
  const [saliendo, setSaliendo] = React.useState(false);

  const preparar = React.useCallback(async () => {
    setError("");
    setCargando(true);
    const resultado = await crearChallengeTotp(factorId);
    setCargando(false);

    if (!resultado.ok) {
      setChallengeId(null);
      setError(resultado.error);
      return;
    }
    setChallengeId(resultado.data.challengeId);
  }, [factorId]);

  React.useEffect(() => {
    void preparar();
  }, [preparar]);

  const verificar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!challengeId) {
      await preparar();
      return;
    }

    setError("");
    setCargando(true);
    const resultado = await verificarCodigoTotp(
      factorId,
      challengeId,
      codigo,
    );
    setCargando(false);

    if (!resultado.ok) {
      setError(resultado.error);
      // Un challenge vencido necesita uno nuevo; un código incorrecto puede
      // reintentarse contra el mismo challenge.
      if (resultado.error.toLowerCase().includes("venció")) {
        setChallengeId(null);
      }
      return;
    }

    await onListo();
  };

  const cerrar = async () => {
    if (saliendo) return;
    setSaliendo(true);
    try {
      await cerrarSesionMfa();
    } finally {
      setSaliendo(false);
    }
  };

  return (
    <div className="grid min-h-dvh place-items-center bg-paper px-4 py-10">
      <Card className="w-full max-w-md">
        <div className="space-y-5 p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <LogoGadu alt="" className="h-9 w-auto" />
              <span className="font-display text-base font-semibold tracking-tight text-ink">
                GADU Control
              </span>
            </div>
            <Badge tone="amber">2FA requerido</Badge>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-title text-ink">
              Verificá tu segundo factor
            </h1>
            <p className="text-sm text-ink-2">
              Esta sesión todavía no tiene el segundo factor aprobado. Ingresá
              el código de tu app autenticadora para entrar al SuperAdmin.
            </p>
          </div>

          <div className="flex items-start gap-2 rounded-md border border-line bg-surface-2/50 px-3 py-2.5 text-sm text-ink-2">
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
              strokeWidth={1.75}
            />
            <p>
              Si perdiste el teléfono, cerrá sesión y usá el respaldo de la
              cuenta. No hay forma de saltar este paso.
            </p>
          </div>

          <form onSubmit={verificar} className="space-y-4">
            <Field
              label="Código de 6 dígitos"
              htmlFor="mfa-verificar-codigo"
              hint="El código cambia cada 30 segundos."
              error={
                !challengeId && error
                  ? "No pudimos preparar el desafío. Reintentá."
                  : undefined
              }
            >
              <Input
                id="mfa-verificar-codigo"
                value={codigo}
                onChange={(evento) =>
                  setCodigo(normalizarCodigoTotp(evento.target.value))
                }
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                className="text-center font-mono text-lg tracking-[0.4em]"
                aria-invalid={Boolean(error) || undefined}
                autoFocus
              />
            </Field>

            <Button
              type="submit"
              fullWidth
              loading={cargando}
              disabled={!challengeId || codigo.length !== 6}
              iconLeft={<KeyRound className="h-4 w-4" />}
            >
              Verificar
            </Button>

            {!challengeId && !cargando ? (
              <Button
                type="button"
                variant="outline"
                fullWidth
                onClick={() => void preparar()}
                iconLeft={<RotateCw className="h-4 w-4" />}
              >
                Generar un desafío nuevo
              </Button>
            ) : null}
          </form>

          {cargando && !challengeId ? (
            <p className="flex items-center gap-2 text-sm text-ink-2">
              <LoaderCircle
                aria-hidden="true"
                className="h-4 w-4 animate-spin text-accent"
              />
              Preparando el desafío…
            </p>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger"
            >
              {error}
            </p>
          ) : null}

          <div className="border-t border-line pt-4">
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
