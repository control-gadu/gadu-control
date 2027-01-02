"use client";

import {
  actualizarComision,
  listarComisionesEquipo,
} from "@/lib/rendimientoNube";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  UserPlus,
  UserX,
  Percent,
} from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { SinPermiso } from "@/components/auth/SinPermiso";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { textoUso } from "@/components/suscripcion/helpers";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { ListSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatDateShort } from "@/lib/format";
import {
  cambiarEstadoMiembro,
  invitarMiembro,
  listarEquipo,
  listarInvitacionesPendientes,
  otorgarPrecioCostoGestor,
  type InvitacionPendiente,
  type MiembroEquipo,
} from "@/lib/negocioNube";
import {
  esEmailValido,
  etiquetaEstado,
  mensajeInvitacion,
  nombreDesdeEmail,
} from "@/lib/negocio";
import { cn } from "@/lib/utils";
import { useGeneroRol } from "@/hooks/useGeneroRol";
import { conTimeout } from "@/lib/conTimeout";
import {
  etiquetaRolGenero,
  resolverGenero,
} from "@/lib/rolGenero";
import {
  accionMiembro,
  etiquetaMiembro,
  ordenarMiembros,
  resumenEquipo,
  tonoMensajeAccion,
  tonoMensajeInvitacion,
  type TonoMensajeEquipo,
} from "./equipoPanel";
import { InvitacionCreadaSheet } from "./invitacion-creada-sheet";
import {
  datosInvitacionCreada,
  type DatosInvitacionCreada,
  type RolInvitacion,
} from "./invitacionesUi";
import { InvitacionesPendientesCard } from "./invitaciones-pendientes-card";

/**
 * Panel "Mi equipo" (`/admin/equipo`): invitar empleadas/revendedoras y dar de
 * alta o de baja su acceso al negocio.
 *
 * - Solo la dueña entra (el superadmin tampoco: no tiene negocio).
 * - Las RPC de la Fase 3 pueden no existir todavía: se muestra un aviso ámbar
 *   con el SQL a aplicar, sin romper la pantalla.
 * - Dar de baja es lógico: la persona deja de ver los datos, su historial queda.
 */

const OPCIONES_ROL: Array<{ value: RolInvitacion; label: string }> = [
  { value: "empleado", label: "Empleado/a" },
  { value: "revendedor", label: "Revendedor/a" },
  { value: "gestor_catalogo", label: "Gestor/a de catálogo" },
];

const ESTILOS_TONO: Record<TonoMensajeEquipo, string> = {
  success: "border-accent/30 bg-accent-soft/60 text-accent",
  aviso: "border-amber/40 bg-amber-soft/60 text-amber",
  error: "border-danger/40 bg-danger-soft/60 text-danger",
};

const SQL_FASE_3 = "supabase/sql/fase3-equipo-invitaciones.sql";

function nombreVisible(miembro: MiembroEquipo): string {
  const nombre = miembro.nombre?.trim();
  if (nombre) return nombre;
  return nombreDesdeEmail(miembro.email);
}

function AvisoPanel({
  tono,
  texto,
}: {
  tono: TonoMensajeEquipo;
  texto: string;
}) {
  const Icono = tono === "success" ? CheckCircle2 : AlertTriangle;
  return (
    <p
      role={tono === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-md border px-3 py-2 text-sm",
        ESTILOS_TONO[tono],
      )}
    >
      <Icono
        className="mt-0.5 h-4 w-4 shrink-0"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span className="min-w-0">{texto}</span>
    </p>
  );
}

/** La regla de rol se resuelve antes de montar la pantalla con datos. */
export default function EquipoPage() {
  const { cargando, esAdmin, acceso } = useAcceso();
  const { genero } = useGeneroRol();

  if (cargando) {
    return (
      <div className="space-y-5 pb-8" aria-busy="true">
        <PageHeader
          backHref="/admin"
          eyebrow="Administración"
          title="Mi equipo"
          subtitle="Verificando tu acceso…"
        />
        <ListSkeleton rows={3} />
      </div>
    );
  }

  // Empleadas, revendedoras y superadmin (sin negocio) no entran.
  if (!esAdmin) {
    const titular = etiquetaRolGenero(
      "admin",
      resolverGenero(genero, acceso?.nombre),
    ).toLowerCase();
    return <SinPermiso motivo={`El equipo es solo para ${titular}.`} />;
  }

  return <EquipoContenido />;
}

function EquipoContenido() {
  const { toast } = useToast();
  const { nombreNegocio, negocioId, userId } = useAcceso();
  const { genero } = useGeneroRol();
  const {
    uso: usoPlan,
    limites: limitesPlan,
    puedeInvitar,
    mensajeInvitar,
    refrescar: refrescarSuscripcion,
  } = useSuscripcion();

  const [miembros, setMiembros] = useState<MiembroEquipo[]>([]);
  const [nombreNegocioNube, setNombreNegocioNube] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [sinSql, setSinSql] = useState(false);

  const [email, setEmail] = useState("");
  const [rol, setRol] = useState<RolInvitacion>("empleado");
  const [cambiandoCosto, setCambiandoCosto] = useState<string | null>(null);
  const [invitando, setInvitando] = useState(false);
  const [avisoInvitacion, setAvisoInvitacion] = useState<{
    tono: TonoMensajeEquipo;
    texto: string;
  } | null>(null);

  const [aDesactivar, setADesactivar] = useState<MiembroEquipo | null>(null);
  const [accionando, setAccionando] = useState<string | null>(null);
  const [comisiones, setComisiones] = useState<Map<string, number>>(new Map());
  const [comisionMiembro, setComisionMiembro] = useState<MiembroEquipo | null>(null);
  const [porcentajeComision, setPorcentajeComision] = useState("0");
  const [guardandoComision, setGuardandoComision] = useState(false);
  const [avisoAccion, setAvisoAccion] = useState<{
    tono: TonoMensajeEquipo;
    texto: string;
  } | null>(null);

  const [invitacionCreada, setInvitacionCreada] =
    useState<DatosInvitacionCreada | null>(null);
  const [pendientes, setPendientes] = useState<InvitacionPendiente[]>([]);
  const [cargandoPendientes, setCargandoPendientes] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);

    try {
      const resultado = await conTimeout(listarEquipo(), 8_000);

      if (resultado.motivo === "sin_sql") {
        setSinSql(true);
        setMiembros([]);
        return;
      }

      if (!resultado.ok) {
        setSinSql(false);
        setMiembros([]);
        console.warn("[equipo] no se pudo listar:", resultado.error);
        setErrorCarga(
          resultado.motivo && resultado.motivo !== "error"
            ? mensajeInvitacion(resultado.motivo)
            : "No pudimos cargar el equipo. Revisá la conexión y probá de nuevo.",
        );
        return;
      }

      setSinSql(false);
      setMiembros(ordenarMiembros(resultado.miembros));
      setNombreNegocioNube(resultado.nombreNegocio ?? null);
    } catch (fallo) {
      console.warn("[equipo] error inesperado:", fallo);
      setErrorCarga(
        "No pudimos cargar el equipo. Revisá la conexión y probá de nuevo.",
      );
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar, negocioId]);

  useEffect(() => {
    void conTimeout(listarComisionesEquipo(), 8_000)
      .then((resultado) => {
        if (resultado.ok) setComisiones(resultado.comisiones);
      })
      .catch(() => {
        // Sin comisiones: la lista de equipo igual se muestra.
      });
  }, [negocioId]);

  /**
   * Invitaciones por link sin usar (Fase 6).
   *
   * Si falta el SQL de la Fase 6 (`motivo === "sin_sql"`) no se muestra la
   * sección. Cualquier otro fallo se registra y se oculta: la pantalla de equipo
   * sigue funcionando como antes.
   */
  const cargarPendientes = useCallback(async () => {
    setCargandoPendientes(true);

    try {
      const resultado = await conTimeout(listarInvitacionesPendientes(), 8_000);

      if (!resultado.ok) {
        if (resultado.motivo !== "sin_sql" && resultado.error) {
          console.warn(
            "[equipo] no se pudieron leer las invitaciones pendientes:",
            resultado.error,
          );
        }
        setPendientes([]);
        return;
      }

      setPendientes(resultado.invitaciones);
    } catch (fallo) {
      console.warn(
        "[equipo] error inesperado leyendo invitaciones pendientes:",
        fallo,
      );
      setPendientes([]);
    } finally {
      setCargandoPendientes(false);
    }
  }, []);

  useEffect(() => {
    void cargarPendientes();
  }, [cargarPendientes, negocioId]);

  const abrirComision = (miembro: MiembroEquipo) => {
    setComisionMiembro(miembro);
    setPorcentajeComision(
      String(
        comisiones.get(miembro.usuarioId) ??
          miembro.porcentajeComision ??
          0,
      ),
    );
  };

  const guardarComision = async () => {
    if (!comisionMiembro) return;
    const valor = Number(porcentajeComision.replace(",", "."));
    if (!Number.isFinite(valor) || valor < 0 || valor > 100) {
      toast({ title: "Ingresá un porcentaje entre 0 y 100", tone: "error" });
      return;
    }
    setGuardandoComision(true);
    const resultado = await actualizarComision(
      comisionMiembro.usuarioId,
      valor,
    );
    setGuardandoComision(false);
    if (!resultado.ok) {
      toast({
        title: "No pudimos guardar la comisión",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    setComisiones((actual) => {
      const siguiente = new Map(actual);
      siguiente.set(comisionMiembro.usuarioId, valor);
      return siguiente;
    });
    toast({ title: "Comisión actualizada", tone: "success" });
    setComisionMiembro(null);
  };

  const resumen = resumenEquipo(miembros);
  const nombreDelNegocio = nombreNegocioNube ?? nombreNegocio;
  const activosTexto = `${resumen.activos} ${
    resumen.activos === 1 ? "miembro activo" : "miembros activos"
  }`;
  const subtitulo =
    cargando && miembros.length === 0
      ? "Cargando el equipo del negocio…"
      : `${nombreDelNegocio ? `${nombreDelNegocio} · ` : ""}${activosTexto}`;

  const empleadoPermitido = puedeInvitar("empleado");
  const revendedorPermitido = puedeInvitar("revendedor");
  const gestorPermitido = puedeInvitar("gestor_catalogo");
  const planCompleto = !empleadoPermitido && !revendedorPermitido && !gestorPermitido;
  const rolPermitido = puedeInvitar(rol);
  const soyDueno = miembros.some(
    (miembro) => miembro.usuarioId === userId && miembro.esDueno,
  );

  const invitar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();

    if (planCompleto) {
      setAvisoInvitacion({
        tono: "aviso",
        texto:
          "Tu plan ya está completo: no quedan lugares para empleadas, gestores de catálogo ni revendedoras. Mejorá de plan o desactivá a alguien para liberar un lugar.",
      });
      return;
    }

    if (!rolPermitido) {
      setAvisoInvitacion({
        tono: "aviso",
        texto: mensajeInvitar(rol),
      });
      return;
    }

    const correo = email.trim();
    if (!esEmailValido(correo)) {
      setAvisoInvitacion({
        tono: tonoMensajeInvitacion(false, "email_invalido"),
        texto: mensajeInvitacion("email_invalido"),
      });
      return;
    }

    setInvitando(true);
    setAvisoInvitacion(null);

    try {
      const resultado = await invitarMiembro(correo, rol);
      const motivo = resultado.motivo ?? (resultado.ok ? "invitado" : "error");
      const texto = mensajeInvitacion(motivo);
      const tonoBase = tonoMensajeInvitacion(resultado.ok, motivo);
      const tono =
        !resultado.ok &&
        (motivo === "limite_empleados" || motivo === "limite_revendedores")
          ? "aviso"
          : tonoBase;

      // Fase 6: si el correo todavía no tiene cuenta, la invitación queda
      // pendiente y se comparte por link/WhatsApp desde el modal.
      const creada = datosInvitacionCreada({
        resultado,
        correoPedido: correo,
        rolPedido: rol,
        origen: typeof window !== "undefined" ? window.location.origin : "",
      });

      if (creada) {
        setInvitacionCreada(creada);
        setAvisoInvitacion(null);
        setEmail("");
        // El alta puede haber consumido el último lugar del plan: refrescamos
        // el equipo, las pendientes y la suscripción.
        await Promise.all([
          cargar(),
          cargarPendientes(),
          refrescarSuscripcion().catch(() => undefined),
        ]);
        return;
      }

      if (resultado.ok && resultado.pendiente) {
        // La RPC creó la invitación pendiente pero no devolvió un link que
        // podamos compartir: avisamos y dejamos copiarlo desde la lista.
        setAvisoInvitacion({
          tono: "aviso",
          texto:
            "La invitación quedó pendiente, pero no pudimos armar el link para compartir. Recargá la página y copialo desde “Invitaciones por link sin usar”.",
        });
        setEmail("");
        await Promise.all([
          cargar(),
          cargarPendientes(),
          refrescarSuscripcion().catch(() => undefined),
        ]);
        return;
      }

      setAvisoInvitacion({ tono, texto });

      if (resultado.ok) {
        setEmail("");
        toast({
          title: "Invitación lista",
          description: texto,
          tone: "success",
        });
        // El alta puede haber consumido el último lugar del plan: refrescamos
        // el equipo y también la suscripción para actualizar uso/límites.
        await Promise.all([
          cargar(),
          cargarPendientes(),
          refrescarSuscripcion().catch(() => undefined),
        ]);
      } else if (motivo === "sin_sql") {
        setSinSql(true);
      }
    } catch {
      setAvisoInvitacion({
        tono: "error",
        texto: mensajeInvitacion("error"),
      });
    } finally {
      setInvitando(false);
    }
  };

  const cambiarEstado = async (miembro: MiembroEquipo) => {
    const activo = !miembro.activo;

    setAccionando(miembro.usuarioId);
    setAvisoAccion(null);

    // Optimista: la fila muestra el estado nuevo mientras contesta la RPC.
    setMiembros((actual) =>
      actual.map((fila) =>
        fila.usuarioId === miembro.usuarioId ? { ...fila, activo } : fila,
      ),
    );

    try {
      const resultado = await cambiarEstadoMiembro(miembro.usuarioId, activo);

      if (resultado.ok) {
        toast({
          title: activo ? "Acceso reactivado" : "Acceso desactivado",
          description: activo
            ? `${nombreVisible(miembro)} vuelve a ver la libreta del negocio.`
            : `${nombreVisible(miembro)} deja de ver los datos; su historial queda intacto.`,
          tone: "success",
        });
      } else {
        const motivo = resultado.motivo ?? "error";
        setAvisoAccion({
          tono: tonoMensajeAccion(false, motivo),
          texto: mensajeInvitacion(motivo),
        });
        if (motivo === "sin_sql") setSinSql(true);
      }
    } catch {
      setAvisoAccion({ tono: "error", texto: mensajeInvitacion("error") });
    } finally {
      setADesactivar(null);
      setAccionando(null);
      // La lista vuelve a la verdad del servidor (revierte el optimista si falló)
      // y el uso del plan puede haber cambiado. También refrescamos pendientes:
      // un alta exitosa puede liberar/ocupar lugares del plan.
      await Promise.all([
        cargar(),
        cargarPendientes(),
        refrescarSuscripcion().catch(() => undefined),
      ]);
    }
  };

  /**
   * Fase 175: la lectura de `precio_costo` del gestor_catalogo es sólo lectura
   * y la habilita/revoca la dueña. La RPC valida el dueño real en servidor.
   */
  const cambiarPrecioCosto = async (miembro: MiembroEquipo) => {
    if (!soyDueno || miembro.rol !== "gestor_catalogo") return;

    const habilitar = !miembro.verPrecioCosto;
    setCambiandoCosto(miembro.usuarioId);
    setAvisoAccion(null);

    try {
      const resultado = await conTimeout(
        otorgarPrecioCostoGestor(miembro.usuarioId, habilitar),
        8_000,
      );
      if (!resultado.ok) {
        const motivo = resultado.motivo ?? "error";
        setAvisoAccion({
          tono: tonoMensajeAccion(false, motivo),
          texto: mensajeInvitacion(motivo),
        });
        return;
      }

      await cargar();
      toast({
        title: habilitar ? "Costo habilitado" : "Costo oculto",
        description: habilitar
          ? `${nombreVisible(miembro)} ahora puede ver el precio de costo (sólo lectura).`
          : `${nombreVisible(miembro)} ya no puede ver el precio de costo.`,
        tone: "success",
      });
    } catch {
      setAvisoAccion({ tono: "error", texto: mensajeInvitacion("error") });
    } finally {
      setCambiandoCosto(null);
    }
  };

  return (
    <div className="space-y-5 pb-8">
      <PageHeader
        backHref="/admin"
        eyebrow="Administración"
        title="Mi equipo"
        subtitle={subtitulo}
      />

      <Card>
        <div className="space-y-4 p-4 md:p-5">
          <div className="flex items-start gap-2">
            <UserPlus
              className="mt-0.5 h-5 w-5 shrink-0 text-accent"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2 className="text-h2 text-ink">Invitar a mi equipo</h2>
              <p className="mt-0.5 text-sm text-ink-2">
                Entra con su propia cuenta de Google y comparte la libreta del
                negocio. La empleada cobra y carga ventas; la revendedora solo ve
                los clientes que cargó ella. El gestor de catálogo solo edita el
                catálogo (sin clientes, ventas ni caja).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-line bg-surface-2/50 px-3 py-2">
            <p className="tabular text-sm text-ink-2">
              Empleadas / catálogo:{" "}
              <span className="font-semibold text-ink">
                {limitesPlan
                  ? textoUso(usoPlan?.empleados, limitesPlan.empleados)
                  : "—"}
              </span>
              <span aria-hidden="true" className="px-1.5 text-ink-3">
                ·
              </span>
              Revendedoras:{" "}
              <span className="font-semibold text-ink">
                {limitesPlan
                  ? textoUso(usoPlan?.revendedores, limitesPlan.revendedores)
                  : "—"}
              </span>
            </p>
            <Link
              href="/suscripcion"
              className="focus-ring inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline"
            >
              Mi suscripción
            </Link>
          </div>

          {!limitesPlan ? (
            <p className="text-xs text-amber">
              Todavía no pudimos leer los límites de tu plan. El servidor igual
              los valida al invitar; si falla, revisá Mi suscripción.
            </p>
          ) : null}

          {planCompleto ? (
            <div className="rounded-md border border-amber/40 bg-amber-soft/60 p-3">
              <p className="font-display text-h2 text-ink">Plan completo</p>
              <p className="mt-1 text-sm text-ink-2">
                Ya usaste todos los lugares de empleadas, gestores de catálogo y
                revendedoras de tu plan actual. Desactivá a alguien o mejorá de
                plan para sumar más.
              </p>
              <Link
                href="/suscripcion"
                className={cn(
                  buttonVariants({ variant: "primary", size: "md" }),
                  "mt-3 inline-flex gap-2",
                )}
              >
                Ver mi suscripción
              </Link>
            </div>
          ) : (
            <form onSubmit={invitar} className="space-y-3">
            <Field
              label="Correo de Google"
              htmlFor="equipo-email"
              hint="Tiene que ser el mismo correo con el que ya entró a la app."
            >
              <Input
                id="equipo-email"
                type="email"
                value={email}
                onChange={(evento) => setEmail(evento.target.value)}
                placeholder="nombre@gmail.com"
                autoComplete="email"
                inputMode="email"
                disabled={invitando}
                required
              />
            </Field>

            <div className="space-y-1.5">
              <p className="text-sm font-medium text-ink-2">Rol</p>
              <Segmented
                value={rol}
                onChange={(valor) =>
                  setRol(
                    valor === "revendedor" || valor === "gestor_catalogo"
                      ? valor
                      : "empleado",
                  )
                }
                options={OPCIONES_ROL}
                ariaLabel="Rol para la invitación"
              />
              {!rolPermitido ? (
                <p className="rounded-md border border-amber/40 bg-amber-soft/60 px-3 py-2 text-sm text-amber">
                  {mensajeInvitar(rol)}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button
                type="submit"
                loading={invitando}
                disabled={invitando || !rolPermitido}
                className="gap-2"
              >
                <UserPlus
                  className="h-4 w-4"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                Invitar
              </Button>
              <p className="text-xs text-ink-3">
                No se puede invitar a otra administradora: ese rol queda solo
                para la dueña.
              </p>
            </div>
          </form>
          )}

          {avisoInvitacion ? (
            <AvisoPanel
              tono={avisoInvitacion.tono}
              texto={avisoInvitacion.texto}
            />
          ) : null}
        </div>
      </Card>

      {avisoAccion ? (
        <AvisoPanel tono={avisoAccion.tono} texto={avisoAccion.texto} />
      ) : null}

      {pendientes.length > 0 ? (
        <InvitacionesPendientesCard
          invitaciones={pendientes}
          nombreNegocio={nombreDelNegocio}
          cargando={cargandoPendientes}
        />
      ) : null}

      {sinSql ? (
        <Card tone="amber">
          <div className="space-y-3 p-4 md:p-5">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-amber"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1">
                <h2 className="font-display text-h2 text-ink">
                  Falta aplicar el SQL de la Fase 3
                </h2>
                <p className="text-sm text-ink-2">
                  Corré{" "}
                  <code className="rounded-xs bg-surface px-1 py-0.5 font-mono text-xs">
                    {SQL_FASE_3}
                  </code>{" "}
                  en el SQL Editor de Supabase y recargá esta página. Mientras
                  tanto, podés invitar a tu equipo directamente por SQL: la
                  libreta sigue funcionando igual.
                </p>
              </div>
            </div>
            <Button
              variant="outline"
              onClick={() => void cargar()}
              loading={cargando}
              className="gap-2"
            >
              <RefreshCw
                className="h-4 w-4"
                strokeWidth={2}
                aria-hidden="true"
              />
              Reintentar
            </Button>
          </div>
        </Card>
      ) : errorCarga ? (
        <Card tone="danger">
          <div className="space-y-3 p-4 md:p-5">
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-danger"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 space-y-1">
                <h2 className="font-display text-h2 text-ink">
                  No pudimos cargar el equipo
                </h2>
                <p className="text-sm text-ink-2">{errorCarga}</p>
              </div>
            </div>
            <Button
              variant="outline"
              onClick={() => void cargar()}
              loading={cargando}
              className="gap-2"
            >
              <RefreshCw
                className="h-4 w-4"
                strokeWidth={2}
                aria-hidden="true"
              />
              Reintentar
            </Button>
          </div>
        </Card>
      ) : (
        <Card>
          <div className="border-b border-line p-4 md:p-5">
            <h2 className="text-h2 text-ink">Miembros del equipo</h2>
            <p className="mt-0.5 text-sm text-ink-3 tabular">
              {resumen.total} en total · {activosTexto}
            </p>
          </div>

          {cargando ? (
            <ListSkeleton rows={3} className="rounded-none border-0" />
          ) : (
            <ul className="divide-y divide-line">
              {miembros.map((miembro) => {
                const accion = accionMiembro(miembro);
                const nombre = nombreVisible(miembro);
                const ocupada = accionando === miembro.usuarioId;
                const actualizandoCosto = cambiandoCosto === miembro.usuarioId;

                return (
                  <li
                    key={miembro.usuarioId}
                    className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between md:p-5"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <Avatar name={nombre} size="md" />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <p className="min-w-0 truncate font-semibold text-ink">
                            {nombre}
                          </p>
                          <Badge
                            tone={miembro.esDueno ? "accent" : "neutral"}
                          >
                            {etiquetaMiembro(
                              miembro,
                              resolverGenero(genero, miembro.nombre),
                            )}
                          </Badge>
                          <Badge tone={miembro.activo ? "accent" : "danger"}>
                            {etiquetaEstado(miembro.activo)}
                          </Badge>
                          {!miembro.esDueno && miembro.rol !== "admin" ? (
                            <Badge
                              tone={miembro.perfilCompleto ? "accent" : "danger"}
                            >
                              {miembro.perfilCompleto
                                ? "Perfil completo"
                                : "Perfil incompleto"}
                            </Badge>
                          ) : null}
                          {miembro.rol === "revendedor" ? (
                            <Badge tone="outline">
                              Comisión{" "}
                              {comisiones.get(miembro.usuarioId) ??
                                miembro.porcentajeComision ??
                                0}
                              %
                            </Badge>
                          ) : null}
                          {miembro.rol === "gestor_catalogo" ? (
                            <Badge
                              tone={miembro.verPrecioCosto ? "accent" : "neutral"}
                            >
                              {miembro.verPrecioCosto
                                ? "Ve precio de costo"
                                : "Sin precio de costo"}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="truncate text-sm text-ink-2">
                          {miembro.email ?? "Sin correo"}
                        </p>
                        {miembro.telefono ? (
                          <p className="truncate text-sm text-ink-2">
                            {miembro.telefono}
                          </p>
                        ) : null}
                        {miembro.creadoEn ? (
                          <p className="text-xs text-ink-3">
                            Se unió el {formatDateShort(miembro.creadoEn)}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {miembro.rol === "revendedor" || accion !== "ninguna" ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end sm:pl-3">
                        {miembro.rol === "revendedor" ? (
                          <Button
                            variant="outline"
                            onClick={() => abrirComision(miembro)}
                            aria-label={`Editar la comisión de ${nombre}`}
                            className="w-full gap-2 sm:w-auto"
                          >
                            <Percent
                              className="h-4 w-4"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            Editar comisión
                          </Button>
                        ) : null}
                        {miembro.rol === "gestor_catalogo" && soyDueno ? (
                          <Button
                            variant="outline"
                            onClick={() => void cambiarPrecioCosto(miembro)}
                            loading={actualizandoCosto}
                            disabled={ocupada || actualizandoCosto}
                            aria-label={`${
                              miembro.verPrecioCosto
                                ? "Ocultar"
                                : "Habilitar"
                            } el precio de costo de ${nombre}`}
                            className="w-full gap-2 sm:w-auto"
                          >
                            {miembro.verPrecioCosto
                              ? "Ocultar precio de costo"
                              : "Habilitar precio de costo"}
                          </Button>
                        ) : null}
                        {accion === "desactivar" ? (
                          <Button
                            variant="ghost"
                            onClick={() => setADesactivar(miembro)}
                            disabled={ocupada}
                            aria-label={`Desactivar el acceso de ${nombre}`}
                            className="w-full gap-2 text-danger sm:w-auto"
                          >
                            <UserX
                              className="h-4 w-4"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            Desactivar acceso
                          </Button>
                        ) : accion === "reactivar" ? (
                          <Button
                            variant="outline"
                            onClick={() => void cambiarEstado(miembro)}
                            loading={ocupada}
                            aria-label={`Reactivar el acceso de ${nombre}`}
                            className="w-full gap-2 sm:w-auto"
                          >
                            <RotateCcw
                              className="h-4 w-4"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            Reactivar
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          {!cargando && resumen.invitados === 0 ? (
            <p className="border-t border-line px-4 py-3 text-sm text-ink-3 md:px-5">
              Todavía no invitaste a nadie. Empezá con el formulario de arriba.
            </p>
          ) : null}
        </Card>
      )}

      <Sheet
        open={Boolean(comisionMiembro)}
        onClose={() => setComisionMiembro(null)}
        title="Comisión de la revendedora"
        description={
          comisionMiembro
            ? `Porcentaje que retiene ${nombreVisible(comisionMiembro)} de sus ventas.`
            : ""
        }
      >
        <div className="space-y-4">
          <Field
            label="Porcentaje de comisión"
            htmlFor="equipo-comision"
            hint="Ej. 15 para que retenga el 15% y transfiera el 85%."
          >
            <Input
              id="equipo-comision"
              type="number"
              min="0"
              max="100"
              step="0.5"
              inputMode="decimal"
              value={porcentajeComision}
              onChange={(evento) => setPorcentajeComision(evento.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setComisionMiembro(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void guardarComision()} loading={guardandoComision}>
              Guardar comisión
            </Button>
          </div>
        </div>
      </Sheet>

      <ConfirmDialog
        open={Boolean(aDesactivar)}
        title={
          aDesactivar
            ? `¿Desactivar el acceso de ${nombreVisible(aDesactivar)}?`
            : "¿Desactivar el acceso?"
        }
        description="Deja de ver los datos del negocio enseguida, pero su historial de ventas y cobros queda intacto. Podés reactivarla cuando quieras."
        confirmLabel="Desactivar acceso"
        cancelLabel="Cancelar"
        tone="danger"
        loading={
          Boolean(aDesactivar) && accionando === aDesactivar?.usuarioId
        }
        onConfirm={() => {
          if (aDesactivar) void cambiarEstado(aDesactivar);
        }}
        onClose={() => {
          if (!accionando) setADesactivar(null);
        }}
      />

      <InvitacionCreadaSheet
        invitacion={invitacionCreada}
        onClose={() => setInvitacionCreada(null)}
      />
    </div>
  );
}
