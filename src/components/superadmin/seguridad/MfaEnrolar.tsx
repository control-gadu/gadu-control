"use client";

import * as React from "react";
import {
  Check,
  Copy,
  KeyRound,
  LogOut,
  QrCode,
  ShieldCheck,
} from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import {
  cerrarSesionMfa,
  crearChallengeTotp,
  iniciarEnrolamientoTotp,
  limpiarFactoresTotpSinVerificar,
  normalizarCodigoTotp,
  qrParaSrc,
  verificarCodigoTotp,
  type DatosEnrolamientoMfa,
} from "@/lib/mfaSuperadmin";

/**
 * Enrolamiento TOTP del SuperAdmin.
 *
 * 1. Explica el paso.
 * 2. Muestra QR + clave manual.
 * 3. Verifica un código de 6 dígitos.
 * 4. Ofrece cerrar sesión en todo momento.
 *
 * No hay "saltar" ni "recordar este dispositivo": si no se verifica, no se
 * entra al panel.
 */
export function MfaEnrolar({
  onListo,
}: {
  onListo: () => void | Promise<void>;
}) {
  const [datos, setDatos] = React.useState<DatosEnrolamientoMfa | null>(null);
  const [codigo, setCodigo] = React.useState("");
  const [copiado, setCopiado] = React.useState(false);
  const [error, setError] = React.useState("");
  const [cargando, setCargando] = React.useState(false);
  const [saliendo, setSaliendo] = React.useState(false);

  const comenzar = async () => {
    setError("");
    setCargando(true);
    // Best-effort: evita acumular factores TOTP abandonados. Nunca toca un
    // factor verificado.
    await limpiarFactoresTotpSinVerificar();
    const resultado = await iniciarEnrolamientoTotp();
    setCargando(false);

    if (!resultado.ok) {
      setError(resultado.error);
      return;
    }
    setDatos(resultado.data);
  };

  const copiarClave = async () => {
    if (!datos) return;
    try {
      await navigator.clipboard.writeText(datos.secret);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2_000);
    } catch {
      setError("No pudimos copiar la clave. Seleccionala y copiala a mano.");
    }
  };

  const verificar = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!datos) return;

    setError("");
    setCargando(true);

    const challenge = await crearChallengeTotp(datos.factorId);
    if (!challenge.ok) {
      setCargando(false);
      setError(challenge.error);
      return;
    }

    const resultado = await verificarCodigoTotp(
      datos.factorId,
      challenge.data.challengeId,
      codigo,
    );
    setCargando(false);

    if (!resultado.ok) {
      setError(resultado.error);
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
            <Badge tone="amber">2FA pendiente</Badge>
          </div>

          <div className="space-y-1.5">
            <h1 className="font-display text-title text-ink">
              Protegé el panel con 2FA
            </h1>
            <p className="text-sm text-ink-2">
              Además de tu cuenta de Google, vas a necesitar un código de 6
              dígitos de una app autenticadora. Es obligatorio para entrar al
              SuperAdmin.
            </p>
          </div>

          {!datos ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-md border border-line bg-surface-2/50 px-3 py-2.5 text-sm text-ink-2">
                <ShieldCheck
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-accent"
                  strokeWidth={1.75}
                />
                <p>
                  Vas a escanear un QR con Google Authenticator, Authy, 1Password
                  o similar. También vas a poder cargar la clave a mano.
                </p>
              </div>

              <Button
                type="button"
                fullWidth
                loading={cargando}
                onClick={() => void comenzar()}
                iconLeft={<QrCode className="h-4 w-4" />}
              >
                Configurar 2FA
              </Button>
            </div>
          ) : (
            <form onSubmit={verificar} className="space-y-4">
              <div className="rounded-lg border border-line bg-white p-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrParaSrc(datos.qrCode)}
                  alt="Código QR para configurar el segundo factor"
                  width={220}
                  height={220}
                  className="mx-auto h-auto w-full max-w-[220px]"
                />
              </div>

              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-3">
                  ¿No podés escanear?
                </p>
                <div className="flex items-start gap-2">
                  <code className="min-w-0 flex-1 break-all rounded-md border border-line bg-surface-2/60 px-2.5 py-2 font-mono text-xs text-ink">
                    {datos.secret}
                  </code>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void copiarClave()}
                    className="shrink-0"
                    iconLeft={
                      copiado ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )
                    }
                  >
                    {copiado ? "Copiada" : "Copiar clave"}
                  </Button>
                </div>
                <p className="text-xs text-ink-3">
                  Guardá esta clave en un lugar seguro. No la compartas.
                </p>
              </div>

              <Field
                label="Código de 6 dígitos"
                htmlFor="mfa-codigo"
                hint="El código cambia cada 30 segundos."
              >
                <Input
                  id="mfa-codigo"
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
                disabled={!codigo || codigo.length !== 6}
                iconLeft={<KeyRound className="h-4 w-4" />}
              >
                Verificar y activar
              </Button>
            </form>
          )}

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
