"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Crown,
  RefreshCw,
  Search,
  Store,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/input";
import { ListSkeleton } from "@/components/ui/skeleton";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import {
  ETIQUETA_FILTRO,
  filtrarNegocios,
  filtrarPorEstado,
  limpiarMotivoFounder,
  type FiltroNegocios,
} from "@/components/superadmin/suscripciones/panelHelpers";
import { formatDateShort } from "@/lib/format";
import { crearControlSecuenciaCarga } from "@/lib/controlSecuenciaCarga";
import { formatearArs } from "@/lib/suscripcion";
import {
  listarNegociosAdmin,
  marcarFounder,
  type NegocioAdmin,
} from "@/lib/suscripcionNube";
import { listarSaludNegocios } from "@/lib/saludNube";
import {
  actualizarModulos,
  MODULOS_DEFAULT,
  type ModulosNegocio,
} from "@/lib/modulosNube";
import { cn } from "@/lib/utils";

const FILTROS: readonly FiltroNegocios[] = [
  "todos",
  "founder",
  "activo",
  "trial",
  "vencido",
  "bloqueado",
] as const;

function tonoEstado(negocio: NegocioAdmin): BadgeTone {
  if (negocio.suscripcion.bloqueada) return "danger";
  if (negocio.suscripcion.estadoEfectivo === "trial") return "amber";
  if (negocio.suscripcion.estadoEfectivo === "activo") return "accent";
  return "neutral";
}

type NegocioVista = NegocioAdmin & { ultimaActividad?: string | null };

function diasDesde(fecha: string | null | undefined): number | null {
  if (!fecha) return null;
  const instante = new Date(fecha).getTime();
  if (!Number.isFinite(instante)) return null;
  return Math.max(0, Math.floor((Date.now() - instante) / 86_400_000));
}

function saludNegocio(negocio: NegocioVista): { tono: BadgeTone; etiqueta: string } {
  if (
    negocio.suscripcion.bloqueada ||
    negocio.suscripcion.estadoEfectivo === "vencido" ||
    negocio.suscripcion.motivo === "sin_saldo"
  ) {
    return { tono: "danger", etiqueta: "Crítico" };
  }
  if (
    negocio.suscripcion.estadoEfectivo === "trial" &&
    negocio.suscripcion.diasRestantes <= 7
  ) {
    return { tono: "amber", etiqueta: "En riesgo" };
  }
  const diasSinActividad = diasDesde(negocio.ultimaActividad);
  if (diasSinActividad !== null && diasSinActividad > 7) {
    return { tono: "amber", etiqueta: "En riesgo" };
  }
  return { tono: "accent", etiqueta: "Saludable" };
}

function etiquetaEstado(negocio: NegocioAdmin): string {
  if (negocio.suscripcion.bloqueada) return "Bloqueado";
  if (negocio.suscripcion.estadoEfectivo === "trial") return "Trial";
  if (negocio.suscripcion.estadoEfectivo === "activo") return "Activo";
  return negocio.suscripcion.estadoEfectivo;
}

/** "Licencia Founder · 12/03/2027 · motivo" (o el texto base si falta el dato). */
function textoLicenciaFounder(negocio: NegocioAdmin): string {
  const partes = ["Licencia Founder"];
  const otorgada = negocio.suscripcion.lifetimeOtorgadoEn;
  if (otorgada) partes.push(formatDateShort(otorgada));
  const motivo = negocio.suscripcion.lifetimeMotivo;
  if (motivo) partes.push(motivo);
  return partes.join(" · ");
}

export default function NegociosPage() {
  const { toast } = useToast();
  const [negocios, setNegocios] = useState<NegocioVista[]>([]);
  const [founderOcupado, setFounderOcupado] = useState<string | null>(null);
  const [founderPara, setFounderPara] = useState<NegocioVista | null>(null);
  const [motivoFounder, setMotivoFounder] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<FiltroNegocios>("todos");
  const [modulosPara, setModulosPara] = useState<NegocioVista | null>(null);
  const [modulosEdit, setModulosEdit] = useState<ModulosNegocio>(MODULOS_DEFAULT);
  const [guardandoModulos, setGuardandoModulos] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const secuenciaCarga = useRef(crearControlSecuenciaCarga());

  const cargar = useCallback(async () => {
    const solicitud = secuenciaCarga.current.iniciar();
    setCargando(true);
    const [resultado, salud] = await Promise.all([
      listarNegociosAdmin(),
      listarSaludNegocios(),
    ]);
    // Una respuesta de una carga anterior no debe pisar la recarga actual
    // (por ejemplo, la que dispara confirmarFounder).
    if (!secuenciaCarga.current.esVigente(solicitud)) return;
    setCargando(false);
    if (!resultado.ok) {
      setError(resultado.error ?? "No pudimos leer los negocios.");
      setNegocios([]);
      return;
    }
    const ultimaActividad = new Map(
      salud.ok ? salud.negocios.map((fila) => [fila.negocioId, fila.ultimaActividad]) : [],
    );
    setError(null);
    setNegocios(
      resultado.negocios.map((negocio) => ({
        ...negocio,
        ultimaActividad: ultimaActividad.get(negocio.id) ?? null,
      })),
    );
  }, []);

  useEffect(() => {
    void cargar();
    return () => secuenciaCarga.current.invalidar();
  }, [cargar]);

  const conteos = useMemo(() => {
    const base: Record<FiltroNegocios, number> = {
      todos: negocios.length,
      founder: 0,
      activo: 0,
      trial: 0,
      vencido: 0,
      bloqueado: 0,
    };
    for (const clave of FILTROS) {
      if (clave === "todos") continue;
      base[clave] = filtrarPorEstado(negocios, clave).length;
    }
    return base;
  }, [negocios]);

  const totalFounders = conteos.founder;

  const filtrados = useMemo(
    () => filtrarPorEstado(filtrarNegocios(negocios, busqueda), filtro),
    [negocios, busqueda, filtro],
  );

  const abrirFounder = (negocio: NegocioVista) => {
    setFounderPara(negocio);
    setMotivoFounder("");
  };

  const cerrarFounder = () => {
    if (founderOcupado) return;
    setFounderPara(null);
  };

  const confirmarFounder = async () => {
    if (!founderPara) return;
    const quitar = founderPara.suscripcion.esLifetime;
    setFounderOcupado(founderPara.id);
    const resultado = await marcarFounder(
      founderPara.id,
      !quitar,
      limpiarMotivoFounder(motivoFounder),
    );
    setFounderOcupado(null);
    if (!resultado.ok) {
      toast({
        title: "No pudimos actualizar Founder",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    if (resultado.sinCambios) {
      toast({
        title: "Sin cambios",
        description: "El negocio ya tenía esa licencia.",
        tone: "info",
      });
    } else {
      toast({
        title: resultado.esLifetime
          ? "Licencia Founder otorgada"
          : "Licencia Founder quitada",
        description: resultado.esLifetime
          ? "No vence, no se bloquea por saldo y no tiene tope de equipo."
          : "El negocio vuelve al ciclo normal de facturación.",
        tone: "success",
      });
    }
    setFounderPara(null);
    setMotivoFounder("");
    await cargar();
    // Avisa al Command Center (si quedó montado en otra pestaña/vista) que
    // Founder/saldo cambiaron, para que no muestre alertas viejas.
    window.dispatchEvent(new Event("gadu:negocios-actualizados"));
  };

  const abrirModulos = (negocio: NegocioVista) => {
    setModulosPara(negocio);
    setModulosEdit(negocio.modulos ?? MODULOS_DEFAULT);
  };

  const guardarModulos = async () => {
    if (!modulosPara) return;
    setGuardandoModulos(true);
    const resultado = await actualizarModulos(modulosPara.id, modulosEdit);
    setGuardandoModulos(false);
    if (!resultado.ok) {
      toast({
        title: "No pudimos guardar los módulos",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    toast({ title: "Módulos actualizados", tone: "success" });
    setModulosPara(null);
    await cargar();
  };

  const quitarFounder = founderPara?.suscripcion.esLifetime === true;
  const hayFiltros = busqueda.trim().length > 0 || filtro !== "todos";

  const limpiarFiltros = () => {
    setBusqueda("");
    setFiltro("todos");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Superadmin / Negocios"
        title="Negocios"
        subtitle="Cada cuenta, su dueño real y el estado de la suscripción."
        action={
          <div className="flex items-center gap-2">
            <Badge tone="amber" className="border border-amber/40">
              <Crown className="h-3 w-3" aria-hidden="true" />
              {totalFounders} {totalFounders === 1 ? "Founder" : "Founders"}
            </Badge>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void cargar()}
              loading={cargando}
              iconLeft={<RefreshCw className="h-4 w-4" />}
            >
              Actualizar
            </Button>
          </div>
        }
      />

      <Card className="p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full lg:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <Input
              value={busqueda}
              onChange={(evento) => setBusqueda(evento.target.value)}
              placeholder="Negocio, slug o email del dueño"
              aria-label="Buscar negocio"
              className="pl-9"
              autoComplete="off"
            />
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Filtrar negocios"
          >
            {FILTROS.map((valor) => {
              const activo = filtro === valor;
              const cantidad = conteos[valor];
              return (
                <button
                  key={valor}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => setFiltro(valor)}
                  className={cn(
                    "inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition",
                    activo
                      ? "border-ink bg-ink text-paper"
                      : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                    valor === "founder" && !activo && "border-amber/40 text-amber",
                  )}
                >
                  {valor === "founder" ? (
                    <Crown className="h-3 w-3" aria-hidden="true" />
                  ) : null}
                  {ETIQUETA_FILTRO[valor]}
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] tabular leading-none",
                      activo ? "bg-white/15 text-paper" : "bg-surface-2 text-ink-3",
                    )}
                  >
                    {cantidad}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      {cargando && negocios.length === 0 ? (
        <ListSkeleton rows={5} />
      ) : error ? (
        <Card className="p-5 text-sm text-danger">{error}</Card>
      ) : negocios.length === 0 ? (
        <Card className="p-8 text-center">
          <Store className="mx-auto h-7 w-7 text-ink-3" aria-hidden="true" />
          <p className="mt-3 font-semibold text-ink">Todavía no hay negocios</p>
          <p className="mt-1 text-sm text-ink-2">
            Cuando se cree el primer negocio va a aparecer acá.
          </p>
        </Card>
      ) : filtrados.length === 0 ? (
        <Card className="p-8 text-center">
          <Search className="mx-auto h-7 w-7 text-ink-3" aria-hidden="true" />
          <p className="mt-3 font-semibold text-ink">Ningún negocio coincide</p>
          <p className="mt-1 text-sm text-ink-2">
            Probá con otro término o quitá los filtros.
          </p>
          {hayFiltros ? (
            <Button variant="outline" size="sm" onClick={limpiarFiltros} className="mt-4">
              Limpiar filtros
            </Button>
          ) : null}
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {filtrados.map((negocio) => {
            const salud = saludNegocio(negocio);
            return (
            <Card key={negocio.id} className="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-3">
                    {negocio.slug ? `/catalogo/${negocio.slug}` : "Sin catálogo"}
                  </p>
                  <h2 className="mt-1 truncate font-display text-2xl text-ink">
                    {negocio.nombreNegocio}
                  </h2>
                  <p className="mt-1 truncate text-sm text-ink-2">
                    {negocio.dueno.nombre ?? "Sin nombre"} ·{" "}
                    {negocio.dueno.email ?? "Sin email"}
                  </p>
                  {negocio.suscripcion.esLifetime ? (
                    <p className="mt-1 line-clamp-2 text-xs font-semibold text-amber">
                      {textoLicenciaFounder(negocio)}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    title={`Salud: ${salud.etiqueta}`}
                    aria-label={`Salud: ${salud.etiqueta}`}
                    className={
                      salud.tono === "danger"
                        ? "h-2.5 w-2.5 rounded-full bg-danger"
                        : salud.tono === "amber"
                          ? "h-2.5 w-2.5 rounded-full bg-amber"
                          : "h-2.5 w-2.5 rounded-full bg-accent"
                    }
                  />
                  <div className="flex flex-wrap justify-end gap-1.5">
                    {negocio.suscripcion.esLifetime ? (
                      <Badge
                        tone="amber"
                        className="border border-amber/40"
                        title={textoLicenciaFounder(negocio)}
                      >
                        FOUNDER
                      </Badge>
                    ) : null}
                    <Badge tone={tonoEstado(negocio)}>{etiquetaEstado(negocio)}</Badge>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4 sm:grid-cols-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">
                    Plan
                  </p>
                  <p className="mt-1 text-sm font-semibold text-ink">
                    {negocio.plan?.nombre ?? "Sin plan"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">
                    Saldo
                  </p>
                  <p className="mt-1 text-sm font-semibold text-ink">
                    {negocio.suscripcion.esLifetime
                      ? "Sin cargo"
                      : formatearArs(negocio.suscripcion.saldoDisponible)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">
                    Vence
                  </p>
                  <p className="mt-1 text-sm text-ink-2">
                    {negocio.suscripcion.esLifetime
                      ? "Nunca"
                      : negocio.suscripcion.fechaVencimiento
                        ? formatDateShort(negocio.suscripcion.fechaVencimiento)
                        : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-[0.12em] text-ink-3">
                    Equipo
                  </p>
                  <p className="mt-1 text-sm text-ink-2">
                    {negocio.uso.empleados} empleadas · {negocio.uso.revendedores} rev.
                  </p>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                <p className="text-xs text-ink-3">
                  {negocio.creadoEn
                    ? `Desde ${formatDateShort(negocio.creadoEn)}`
                    : "Sin fecha"}
                </p>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={founderOcupado === negocio.id}
                    onClick={() => abrirFounder(negocio)}
                    className="gap-1.5"
                    iconLeft={<Crown className="h-3.5 w-3.5" />}
                  >
                    {negocio.suscripcion.esLifetime ? "Quitar Founder" : "Hacer Founder"}
                  </Button>
                  <Link
                    href={`/superadmin/negocios/${negocio.id}`}
                    className={cn(
                      buttonVariants({ variant: "ghost", size: "sm" }),
                      "gap-1.5",
                    )}
                  >
                    Gestionar
                    <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </Card>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(founderPara)}
        title={quitarFounder ? "Quitar licencia Founder" : "Marcar como Founder"}
        description={
          founderPara
            ? `${founderPara.nombreNegocio} · ${founderPara.dueno.email ?? "sin email"}`
            : undefined
        }
        confirmLabel={quitarFounder ? "Quitar Founder" : "Marcar Founder"}
        cancelLabel="Cancelar"
        tone={quitarFounder ? "danger" : "default"}
        loading={founderOcupado !== null}
        onConfirm={() => void confirmarFounder()}
        onClose={cerrarFounder}
      >
        <div className="space-y-4">
          <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2.5 text-sm text-ink-2">
            {quitarFounder
              ? "El negocio vuelve al ciclo normal de facturación: su licencia deja de ser vitalicia y, si está vencido o sin saldo, se va a bloquear como cualquier otro."
              : "Le damos licencia gratis de por vida: no vence, no se bloquea por saldo ni por facturación y no tiene tope de empleadas ni revendedoras. Deja de contar en el MRR."}
          </p>

          {founderPara?.suscripcion.esLifetime ? (
            <p className="text-xs text-ink-3">
              {textoLicenciaFounder(founderPara)}
            </p>
          ) : null}

          <Field
            label={quitarFounder ? "Motivo de la baja (opcional)" : "Motivo (opcional)"}
            htmlFor="founder-motivo"
            hint="Queda guardado en la auditoría de la plataforma."
          >
            <Input
              id="founder-motivo"
              value={motivoFounder}
              onChange={(evento) => setMotivoFounder(evento.target.value)}
              placeholder="Ej.: clienta fundadora 2027"
              maxLength={280}
              autoComplete="off"
            />
          </Field>
        </div>
      </ConfirmDialog>

      <Sheet
        open={Boolean(modulosPara)}
        onClose={() => setModulosPara(null)}
        title="Módulos de la app"
        description={
          modulosPara
            ? `Feature flags de ${modulosPara.nombreNegocio}.`
            : "Feature flags del negocio."
        }
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setModulosPara(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void guardarModulos()} loading={guardandoModulos}>
              Guardar módulos
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {(
            [
              ["catalogo", "Catálogo", "Productos, stock y link público."],
              ["variantes", "Variantes", "Colores y selector de variantes."],
              ["pitchMode", "Pitch Mode", "Modo presentación para inversores."],
            ] as const
          ).map(([clave, label, hint]) => {
            const activo = modulosEdit[clave];
            return (
              <button
                key={clave}
                type="button"
                role="switch"
                aria-checked={activo}
                onClick={() =>
                  setModulosEdit((actual) => ({ ...actual, [clave]: !activo }))
                }
                className="flex w-full items-center justify-between gap-4 rounded-lg border border-line px-4 py-3 text-left transition hover:bg-surface-2"
              >
                <span>
                  <span className="block text-sm font-semibold text-ink">{label}</span>
                  <span className="mt-0.5 block text-xs text-ink-2">{hint}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={
                    activo
                      ? "relative h-6 w-11 shrink-0 rounded-full bg-accent"
                      : "relative h-6 w-11 shrink-0 rounded-full bg-line-strong"
                  }
                >
                  <span
                    className={
                      activo
                        ? "absolute left-6 top-1 h-4 w-4 rounded-full bg-white shadow-sm"
                        : "absolute left-1 top-1 h-4 w-4 rounded-full bg-white shadow-sm"
                    }
                  />
                </span>
              </button>
            );
          })}
        </div>
      </Sheet>
    </div>
  );
}
