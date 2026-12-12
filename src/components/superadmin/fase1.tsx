"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Eye,
  LifeBuoy,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";

import { SectionHeading } from "@/components/ui/section";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Select } from "@/components/ui/input";
import { Stat } from "@/components/ui/stat";
import { useToast } from "@/components/ui/toast";
import { formatDateTime } from "@/lib/format";
import type { AppNube } from "@/lib/appsNube";
import type { UsuarioNube } from "@/lib/usuariosNube";
import {
  ACCIONES_AUDITORIA,
  cerrarTodasLasSesiones,
  estadoSeguridad,
  etiquetaAccion,
  listarAuditoria,
  registrarEvento,
  tonoAccion,
  verResumenCuenta,
  type EstadoSeguridad,
  type EventoAuditoria,
  type ResumenCuenta,
} from "@/lib/auditoriaNube";
import { iniciarImpersonacionConCodigo } from "@/lib/impersonacionNube";
import { crearSolicitudSoportePorUsuario } from "@/lib/soporteConsentimientoNube";

/** Resume el detalle JSON en una línea legible. */
function detalleCorto(detalle: Record<string, unknown>): string {
  const partes: string[] = [];

  for (const [clave, valor] of Object.entries(detalle ?? {})) {
    if (valor === null || valor === undefined || valor === "") continue;

    if (clave === "rol_anterior" || clave === "rol_nuevo") {
      partes.push(`rol ${String(valor)}`);
      continue;
    }
    if (clave === "app_anterior" || clave === "app_nueva") {
      partes.push(`app ${valor ? "asignada" : "quitada"}`);
      continue;
    }

    const texto = typeof valor === "object" ? JSON.stringify(valor) : String(valor);
    partes.push(`${clave}: ${texto}`);
  }

  return partes.join(" · ");
}

/* -------------------------------------------------------------------------- */
/* Auditoría                                                                  */
/* -------------------------------------------------------------------------- */

export function SeccionAuditoria({ apps }: { apps: AppNube[] }) {
  const { toast } = useToast();
  const [eventos, setEventos] = useState<EventoAuditoria[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [accion, setAccion] = useState("");
  const [texto, setTexto] = useState("");
  const [hayMas, setHayMas] = useState(false);

  const cargar = useCallback(
    async (mas = false, antesDe: number | null = null) => {
      setCargando(true);
      const resultado = await listarAuditoria({
        accion,
        texto,
        limite: 50,
        antesDe,
      });
      setCargando(false);

      if (!resultado.ok) {
        setError(resultado.error ?? "No pudimos leer la auditoría.");
        setEventos([]);
        setHayMas(false);
        return;
      }

      setError(null);
      setHayMas(resultado.hayMas === true);
      setEventos((previos) =>
        mas && previos
          ? [...previos, ...resultado.eventos]
          : resultado.eventos,
      );
    },
    [accion, texto],
  );

  useEffect(() => {
    void cargar(false, null);
  }, [cargar]);

  const nombreApp = (id: string | null): string | null => {
    if (!id) return null;
    return apps.find((app) => app.id === id)?.nombre ?? null;
  };

  return (
    <section className="space-y-4">
      <SectionHeading
        title="Auditoría"
        hint="Quién hizo qué. La escriben triggers del servidor: no se puede editar ni borrar desde la app."
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void cargar()}
            loading={cargando}
            iconLeft={<RefreshCw className="h-4 w-4" />}
          >
            Recargar
          </Button>
        }
      />

      <Card className="space-y-4 p-5">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Select
            aria-label="Filtrar por acción"
            value={accion}
            onChange={(evento) => setAccion(evento.target.value)}
            className="sm:w-[220px]"
          >
            {ACCIONES_AUDITORIA.map((opcion) => (
              <option key={opcion.value || "todas"} value={opcion.value}>
                {opcion.label}
              </option>
            ))}
          </Select>

          <Input
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            placeholder="Buscar por email o acción"
            aria-label="Buscar en la auditoría"
            className="sm:flex-1"
          />
        </div>

        {error ? (
          <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : eventos === null ? (
          <p className="text-sm text-ink-2">Leyendo auditoría…</p>
        ) : eventos.length === 0 ? (
          <p className="text-sm text-ink-2">
            No hay eventos con ese filtro todavía.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {eventos.map((evento) => {
              const app = nombreApp(evento.app_id);

              return (
                <li key={evento.id} className="flex items-start gap-3 py-3">
                  <Activity
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0 text-ink-3"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={tonoAccion(evento.accion)}>
                        {etiquetaAccion(evento.accion)}
                      </Badge>
                      <span className="text-sm text-ink-3">
                        {formatDateTime(evento.creado_en)}
                      </span>
                    </div>

                    <p className="mt-1 truncate text-sm text-ink">
                      <span className="font-medium">
                        {evento.actor_email ?? "sistema"}
                      </span>
                      {evento.entidad_email ? (
                        <>
                          {" → "}
                          <span className="font-medium">{evento.entidad_email}</span>
                        </>
                      ) : null}
                      {app ? <span className="text-ink-3"> ({app})</span> : null}
                    </p>

                    {detalleCorto(evento.detalle) ? (
                      <p className="mt-0.5 truncate text-sm text-ink-3">
                        {detalleCorto(evento.detalle)}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {hayMas && !cargando ? (
          <div className="flex justify-center pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                void cargar(true, eventos?.[eventos.length - 1]?.id ?? null)
              }
              loading={cargando}
            >
              Ver más
            </Button>
          </div>
        ) : null}
      </Card>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Soporte (solo lectura, auditado)                                           */
/* -------------------------------------------------------------------------- */

export function SeccionSoporte({ cuentas }: { cuentas: UsuarioNube[] }) {
  const { toast } = useToast();
  const [userId, setUserId] = useState("");
  const [motivo, setMotivo] = useState("");
  const [cargando, setCargando] = useState(false);
  const [resumen, setResumen] = useState<ResumenCuenta | null>(null);
  const [entrando, setEntrando] = useState(false);
  const [solicitando, setSolicitando] = useState(false);
  const [solicitudId, setSolicitudId] = useState<string | null>(null);
  const [codigo, setCodigo] = useState("");

  const ver = useCallback(async () => {
    if (!userId) {
      toast({ title: "Elegí una cuenta", tone: "error" });
      return;
    }
    if (motivo.trim().length < 3) {
      toast({
        title: "Motivo obligatorio",
        description: "Escribí por qué necesitás ver esta cuenta (queda auditado).",
        tone: "error",
      });
      return;
    }

    setCargando(true);
    const resultado = await verResumenCuenta(userId, motivo);
    setCargando(false);

    if (!resultado.ok || !resultado.resumen) {
      toast({
        title: "No pudimos ver la cuenta",
        description: resultado.error ?? "Probá de nuevo.",
        tone: "error",
      });
      return;
    }

    setResumen(resultado.resumen);
    toast({
      title: "Acceso registrado",
      description: "El motivo quedó guardado en la auditoría.",
      tone: "success",
    });
  }, [motivo, toast, userId]);

  const solicitar = useCallback(async () => {
    if (!userId) {
      toast({ title: "Elegí una cuenta", tone: "error" });
      return;
    }
    if (motivo.trim().length < 3) {
      toast({
        title: "Motivo obligatorio",
        description: "La dueña necesita saber por qué pedís acceso.",
        tone: "error",
      });
      return;
    }

    setSolicitando(true);
    const resultado = await crearSolicitudSoportePorUsuario(userId, motivo);
    setSolicitando(false);

    if (!resultado.ok || !resultado.solicitudId) {
      toast({
        title: "No pudimos solicitar acceso",
        description: resultado.error ?? "Probá de nuevo.",
        tone: "error",
      });
      return;
    }

    setSolicitudId(resultado.solicitudId);
    setCodigo("");
    toast({
      title: "Solicitud enviada",
      description:
        "Pedile a la dueña que entre a su campanita y genere el código de 6 dígitos.",
      tone: "success",
    });
  }, [motivo, toast, userId]);

  const entrarConCodigo = useCallback(async () => {
    if (!solicitudId) return;
    if (!/^\d{6}$/.test(codigo.trim())) {
      toast({
        title: "Código inválido",
        description: "Ingresá los 6 dígitos que te dio la dueña.",
        tone: "error",
      });
      return;
    }

    setEntrando(true);
    const resultado = await iniciarImpersonacionConCodigo(
      solicitudId,
      codigo,
    );
    setEntrando(false);

    if (!resultado.ok || (!resultado.actionLink && !resultado.redirectTo)) {
      toast({
        title: "No pudimos entrar como esa cuenta",
        description: resultado.error ?? "El código puede haber vencido.",
        tone: "error",
      });
      return;
    }

    window.location.assign(resultado.actionLink ?? resultado.redirectTo ?? "/");
  }, [codigo, solicitudId, toast]);

  return (
    <section className="space-y-4">
      <SectionHeading
        title="Soporte"
        hint="Resumen de solo lectura de una cuenta. Cada acceso pide motivo y queda auditado."
      />

      <Card className="space-y-4 p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Cuenta" htmlFor="soporte-cuenta">
            <Select
              id="soporte-cuenta"
              value={userId}
              onChange={(evento) => setUserId(evento.target.value)}
            >
              <option value="">Elegí una cuenta</option>
              {cuentas.map((cuenta) => (
                <option key={cuenta.user_id} value={cuenta.user_id}>
                  {cuenta.email ?? cuenta.nombre ?? cuenta.user_id}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="Motivo del acceso"
            htmlFor="soporte-motivo"
            hint="Ej. reclamo de un cobro que no aparece."
          >
            <Input
              id="soporte-motivo"
              value={motivo}
              onChange={(evento) => setMotivo(evento.target.value)}
              placeholder="Motivo (queda en auditoría)"
            />
          </Field>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => void ver()}
            loading={cargando}
            disabled={!userId}
            iconLeft={<Eye className="h-4 w-4" />}
          >
            Ver resumen de la cuenta
          </Button>

          <Button
            variant="outline"
            onClick={() => void solicitar()}
            loading={solicitando}
            disabled={!userId}
            iconLeft={<LifeBuoy className="h-4 w-4" />}
          >
            Solicitar Acceso
          </Button>
        </div>

        {solicitudId ? (
          <div className="space-y-3 rounded-lg border border-amber/30 bg-amber-soft/40 p-3">
            <Field
              label="Ingresá el código de 6 dígitos que te dio la dueña"
              htmlFor="soporte-codigo"
              hint="El código vence a los 15 minutos de ser generado."
            >
              <Input
                id="soporte-codigo"
                value={codigo}
                onChange={(evento) =>
                  setCodigo(evento.target.value.replace(/\D/g, "").slice(0, 6))
                }
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="847291"
                className="font-mono text-lg tracking-[0.3em]"
              />
            </Field>
            <Button
              onClick={() => void entrarConCodigo()}
              loading={entrando}
              disabled={codigo.length !== 6}
              iconLeft={<LifeBuoy className="h-4 w-4" />}
            >
              Validar código e ingresar
            </Button>
          </div>
        ) : null}

        <p className="text-sm text-ink-3">
          “Solicitar Acceso” avisa a la dueña desde su campanita. Ella autoriza
          soporte técnico y genera un código de 6 dígitos. La sesión dura 15
          minutos, queda auditada y puede modificar datos mientras está abierta;
          el modo de solo lectura todavía no está disponible.
        </p>

        {resumen ? (
          <div className="space-y-4 border-t border-line pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">{resumen.rol ?? "sin rol"}</Badge>
              <span className="text-sm text-ink-2">
                {resumen.email ?? "sin email"}
                {resumen.negocio_nombre ? ` · ${resumen.negocio_nombre}` : ""}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
              <Stat label="Clientes" value={resumen.clientes} />
              <Stat label="Productos" value={resumen.productos} />
              <Stat label="Ventas" value={resumen.ventas} />
              <Stat label="Cuotas" value={resumen.cuotas} />
              <Stat label="Pagos" value={resumen.pagos} />
              <Stat label="Cierres" value={resumen.cierres} />
            </div>

            <p className="text-sm text-ink-3">
              Resumen de solo lectura de la cuenta. La sesión de soporte técnica
              es distinta: puede modificar datos y queda auditada.
            </p>
          </div>
        ) : null}
      </Card>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Seguridad de la sesión                                                     */
/* -------------------------------------------------------------------------- */

export function SeccionSeguridad() {
  const { toast } = useToast();
  const [estado, setEstado] = useState<EstadoSeguridad | null>(null);
  const [cerrando, setCerrando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    let activo = true;
    estadoSeguridad().then((siguiente) => {
      if (activo) setEstado(siguiente);
    });
    return () => {
      activo = false;
    };
  }, []);

  const cerrarTodo = useCallback(async () => {
    setCerrando(true);
    try {
      // Se anota antes: después del signOut global ya no hay sesión para escribir.
      await registrarEvento("sesiones_cerradas", {
        nivel_2fa: estado?.nivelActual ?? null,
      });
      const { ok, error } = await cerrarTodasLasSesiones();

      if (!ok) {
        toast({
          title: "No pudimos cerrar las sesiones",
          description: error ?? "Probá de nuevo.",
          tone: "error",
        });
        return;
      }

      window.location.href = "/login";
    } finally {
      setCerrando(false);
    }
  }, [estado, toast]);

  const conDosPasos = estado?.nivelSiguiente === "aal2" && estado?.nivelActual !== "aal2";

  return (
    <section className="space-y-4">
      <SectionHeading
        title="Seguridad"
        hint="Sesión del superadmin y segundo factor."
      />

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          {estado === null ? (
            <Badge tone="neutral">Consultando…</Badge>
          ) : estado.nivelActual === "aal2" ? (
            <Badge tone="accent">
              <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
              2FA activo
            </Badge>
          ) : (
            <Badge tone="amber">
              <ShieldAlert aria-hidden="true" className="h-3.5 w-3.5" />
              Sin segundo factor
            </Badge>
          )}
          <span className="text-sm text-ink-2">
            Nivel de la sesión: <code className="font-mono">{estado?.nivelActual ?? "—"}</code>
          </span>
        </div>

        <p className="text-sm text-ink-2">
          {conDosPasos
            ? "Tu cuenta tiene 2FA configurado pero esta sesión no lo verificó. Cerrá todas las sesiones y volvé a entrar para completarlo."
            : "Para exigir 2FA en el panel: activalo en Supabase (Authentication → Multi-Factor) y volvé a entrar; la app te va a pedir el código antes de dejarte operar."}
        </p>

        {confirmando ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="danger" onClick={() => void cerrarTodo()} loading={cerrando}>
              Sí, cerrar en todos los dispositivos
            </Button>
            <Button variant="ghost" onClick={() => setConfirmando(false)}>
              Cancelar
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            onClick={() => setConfirmando(true)}
            iconLeft={<LogOut className="h-4 w-4" />}
          >
            Cerrar todas mis sesiones
          </Button>
        )}
      </Card>
    </section>
  );
}
