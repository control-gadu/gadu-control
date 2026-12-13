"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Copy,
  Crown,
  LoaderCircle,
  MailPlus,
  RotateCw,
  Send,
  XCircle,
} from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import {
  crearFounderInvitacion,
  enviarEmailFounderInvitacion,
  etiquetaEstadoFounder,
  etiquetaNivelFounder,
  listarFounderInvitaciones,
  mensajeErrorFounder,
  reenviarFounderInvitacion,
  revocarFounderInvitacion,
  type FounderInvitacion,
  type NivelFounder,
} from "@/lib/founderInvitacionesNube";

function fecha(valor: string | null): string {
  if (!valor) return "—";
  const d = new Date(valor);
  return Number.isFinite(d.getTime())
    ? d.toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" })
    : "—";
}

function tonoEstado(estado: FounderInvitacion["estado"]): BadgeTone {
  if (estado === "aceptada") return "accent";
  if (estado === "revocada" || estado === "vencida") return "danger";
  if (estado === "pendiente_negocio") return "amber";
  return "neutral";
}

export function FounderInvitacionesPanel() {
  const { toast } = useToast();
  const [email, setEmail] = useState("");
  const [nivel, setNivel] = useState<NivelFounder>("6m");
  const [creando, setCreando] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [invitaciones, setInvitaciones] = useState<FounderInvitacion[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [linkEmail, setLinkEmail] = useState<string | null>(null);
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    const resultado = await listarFounderInvitaciones();
    setCargando(false);
    if (!resultado.ok) {
      setError(
        resultado.motivo === "no_superadmin"
          ? mensajeErrorFounder("no_superadmin")
          : resultado.error ?? "No pudimos leer las invitaciones.",
      );
      return;
    }
    setError("");
    setInvitaciones(resultado.invitaciones);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      toast({ title: "Link copiado", tone: "success" });
    } catch {
      toast({
        title: "No pudimos copiar",
        description: "Seleccioná el link y copialo a mano.",
        tone: "error",
      });
    }
  }

  async function enviarEmail(destino: string, nivelEnvio: NivelFounder, url: string) {
    const resultado = await enviarEmailFounderInvitacion({
      email: destino,
      nivel: nivelEnvio,
      link: url,
    });
    if (!resultado.ok) {
      toast({
        title: "Invitación creada",
        description:
          resultado.motivo === "sin_proveedor"
            ? "El email no está configurado. Copiá el link y compartilo."
            : "No pudimos enviar el email. Copiá el link y compartilo.",
        tone: "info",
      });
      return;
    }
    toast({
      title: "Invitación enviada",
      description: `Email enviado a ${destino}.`,
      tone: "success",
    });
  }

  async function crear(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (creando) return;
    setCreando(true);
    setError("");

    const resultado = await crearFounderInvitacion(email, nivel);
    setCreando(false);

    if (!resultado.ok || !resultado.link) {
      const mensaje = mensajeErrorFounder(resultado.motivo);
      setError(resultado.error ?? mensaje);
      toast({ title: "No pudimos crear la invitación", description: mensaje, tone: "error" });
      return;
    }

    setLink(resultado.link);
    setLinkEmail(resultado.email ?? email);
    setEmail("");
    await cargar();
    await enviarEmail(resultado.email ?? email, nivel, resultado.link);
  }

  async function reenviar(invitacion: FounderInvitacion) {
    const resultado = await reenviarFounderInvitacion(invitacion.id);
    if (!resultado.ok || !resultado.link) {
      toast({
        title: "No pudimos reenviar",
        description: mensajeErrorFounder(resultado.motivo),
        tone: "error",
      });
      return;
    }
    setLink(resultado.link);
    setLinkEmail(invitacion.email);
    await cargar();
    await enviarEmail(invitacion.email, invitacion.nivel, resultado.link);
  }

  async function revocar(invitacion: FounderInvitacion) {
    if (!window.confirm(`¿Revocar la invitación de ${invitacion.email}?`)) return;
    const resultado = await revocarFounderInvitacion(invitacion.id, "Revocada desde SuperAdmin");
    if (!resultado.ok) {
      toast({
        title: "No pudimos revocar",
        description: mensajeErrorFounder(resultado.motivo),
        tone: "error",
      });
      return;
    }
    toast({ title: "Invitación revocada", tone: "success" });
    await cargar();
  }

  return (
    <div className="space-y-4">
      <Card>
        <form onSubmit={crear} className="space-y-4 p-4 md:p-5">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
              <Crown aria-hidden="true" className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-h3 text-ink">Invitar Founder</h2>
              <p className="mt-1 text-sm text-ink-2">
                La duración empieza cuando la persona acepta. La invitación vence a los 14 días.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto] sm:items-end">
            <Field label="Correo" htmlFor="founder-email" required>
              <Input
                id="founder-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="duena@comercio.com"
                autoComplete="email"
                required
              />
            </Field>
            <Field label="Nivel" htmlFor="founder-nivel" required>
              <Select
                id="founder-nivel"
                value={nivel}
                onChange={(e) => setNivel(e.target.value as NivelFounder)}
              >
                <option value="6m">6 meses</option>
                <option value="1y">1 año</option>
                <option value="lifetime">Vitalicio</option>
              </Select>
            </Field>
            <Button type="submit" loading={creando} className="w-full sm:w-auto">
              <MailPlus aria-hidden="true" className="h-4 w-4" />
              Crear invitación
            </Button>
          </div>

          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
        </form>
      </Card>

      {link ? (
        <Card>
          <div className="space-y-2 p-4 md:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-ink">Link listo para {linkEmail}</p>
                <p className="text-xs text-ink-3">
                  Si el email no salió, copiá este link y compartilo. Vale por 14 días.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => void copiar(link)}>
                <Copy aria-hidden="true" className="h-4 w-4" />
                Copiar link
              </Button>
            </div>
            <code className="block break-all rounded-md border border-line bg-surface-2 px-3 py-2 text-xs text-ink-2">
              {link}
            </code>
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="p-4 md:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-h3 text-ink">Invitaciones</h2>
            <Button type="button" variant="ghost" size="sm" onClick={() => void cargar()}>
              <RotateCw aria-hidden="true" className="h-4 w-4" />
              Actualizar
            </Button>
          </div>

          {cargando ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-ink-3">
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              Cargando…
            </p>
          ) : invitaciones.length === 0 ? (
            <p className="mt-4 text-sm text-ink-3">Todavía no hay invitaciones Founder.</p>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line text-xs uppercase tracking-[0.1em] text-ink-3">
                    <th className="px-2 py-2 font-semibold">Correo</th>
                    <th className="px-2 py-2 font-semibold">Nivel</th>
                    <th className="px-2 py-2 font-semibold">Estado</th>
                    <th className="px-2 py-2 font-semibold">Vence</th>
                    <th className="px-2 py-2 font-semibold">Negocio</th>
                    <th className="px-2 py-2 text-right font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {invitaciones.map((invitacion) => (
                    <tr key={invitacion.id} className="border-b border-line/70">
                      <td className="max-w-[230px] truncate px-2 py-2 text-ink">
                        {invitacion.email}
                      </td>
                      <td className="px-2 py-2 text-ink-2">
                        {etiquetaNivelFounder(invitacion.nivel)}
                      </td>
                      <td className="px-2 py-2">
                        <Badge tone={tonoEstado(invitacion.estado)}>
                          {etiquetaEstadoFounder(invitacion.estado)}
                        </Badge>
                      </td>
                      <td className="px-2 py-2 text-ink-2">{fecha(invitacion.expiraEn)}</td>
                      <td className="max-w-[180px] truncate px-2 py-2 text-ink-2">
                        {invitacion.negocioNombre ?? "—"}
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex justify-end gap-1">
                          {invitacion.estado === "pendiente" ||
                          invitacion.estado === "pendiente_negocio" ||
                          invitacion.estado === "vencida" ? (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => void reenviar(invitacion)}
                                title="Reenviar y generar link nuevo"
                              >
                                <Send aria-hidden="true" className="h-4 w-4" />
                                <span className="sr-only">Reenviar</span>
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => void revocar(invitacion)}
                                title="Revocar"
                              >
                                <XCircle aria-hidden="true" className="h-4 w-4" />
                                <span className="sr-only">Revocar</span>
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
