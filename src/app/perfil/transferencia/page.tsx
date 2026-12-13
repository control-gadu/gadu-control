"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Clock, Link2, Mail, ShieldCheck, Store } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import {
  consultarElegibilidadTransferencia,
  type EstadoElegibilidadTransferencia,
} from "@/lib/transferenciaNegocioNube";
import {
  cancelarOfertaTransferencia,
  consultarHistorialTransferencias,
  consultarOfertaTransferencia,
  crearOfertaTransferencia,
} from "@/lib/transferenciaOfertaNube";
import type { OfertaTransferencia } from "@/lib/transferenciaOferta";
import { urlAceptacionTransferencia } from "@/lib/transferenciaEnlace";

function fecha(valor: string | null): string {
  if (!valor) return "sin fecha";
  const d = new Date(valor);
  return Number.isNaN(d.getTime())
    ? "sin fecha"
    : d.toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric" });
}

function motivoLegible(motivo: string | null): string {
  switch (motivo) {
    case "no_dueno":
      return "Solo la dueña actual del negocio puede iniciar una transferencia.";
    case "plan_no_elegible":
      return "El negocio necesita un plan Pro o Premium activo. Freemium y la prueba Pro no habilitan el traspaso.";
    case "prueba_pro":
      return "La Prueba Pro no habilita el traspaso. Pasá a Pro o Premium para transferir.";
    case "founder":
      return "Las cuentas Founder/lifetime no están habilitadas para este flujo.";
    case "plan_vencido":
      return "El plan Pro/Premium está vencido. Regularizalo antes de transferir.";
    case "sin_negocio":
      return "No hay un negocio activo.";
    case "sin_sesion":
      return "Volvé a iniciar sesión.";
    default:
      return "La elegibilidad no está disponible en este momento.";
  }
}

const MOTIVOS_OFERTA: Record<string, string> = {
  pendiente: "Ya hay una oferta pendiente para este negocio.",
  caja_abierta: "Hay una caja abierta. Cerrala antes de ofertar.",
  email_invalido: "El email del comprador no es válido.",
  email_propio: "No podés ofertar el negocio a tu propio email.",
  opcion_no_disponible:
    "En un traspaso del mismo negocio no se pueden excluir catálogo, clientes ni landing.",
  consentimiento_requerido:
    "Necesitás consentimiento explícito para transferir clientes (PII).",
  plan_no_elegible: "El negocio no tiene un plan pago activo.",
  no_dueno: "Solo la dueña actual puede crear la oferta.",
  sin_sesion: "Volvé a iniciar sesión.",
};

export default function TransferenciaNegocioPage() {
  const { negocioId, nombreNegocio, esAdmin } = useAcceso();
  const { toast } = useToast();
  const [elegibilidad, setElegibilidad] =
    useState<EstadoElegibilidadTransferencia | null>(null);
  const [oferta, setOferta] = useState<OfertaTransferencia | null>(null);
  const [historial, setHistorial] = useState<OfertaTransferencia[]>([]);
  const [email, setEmail] = useState("");
  const [consentimiento, setConsentimiento] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [actualizando, setActualizando] = useState(false);
  const [copiando, setCopiando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [cancelando, setCancelando] = useState(false);

  useEffect(() => {
    let cancelado = false;
    if (!negocioId) {
      setCargando(false);
      return;
    }
    setCargando(true);
    (async () => {
      const [e, o, h] = await Promise.all([
        consultarElegibilidadTransferencia(),
        consultarOfertaTransferencia(),
        consultarHistorialTransferencias(),
      ]);
      if (cancelado) return;
      setElegibilidad(e);
      setOferta(o.ok ? o.oferta : null);
      setHistorial(h);
      setCargando(false);
    })();
    return () => {
      cancelado = true;
    };
  }, [negocioId]);

  async function recargarOferta() {
    const [o, h] = await Promise.all([
      consultarOfertaTransferencia(),
      consultarHistorialTransferencias(),
    ]);
    setOferta(o.ok ? o.oferta : null);
    setHistorial(h);
  }

  async function crear() {
    setGuardando(true);
    try {
      const r = await crearOfertaTransferencia(email, {
        catalogo: true,
        clientes: true,
        landing: true,
        consentimientoClientes: consentimiento,
      });
      if (!r.ok) {
        toast({
          title: "No se pudo crear la oferta",
          description: MOTIVOS_OFERTA[r.motivo ?? ""] ?? r.error ?? "Intentá de nuevo.",
          tone: "error",
        });
        return;
      }
      setConfirmar(false);
      setEmail("");
      await recargarOferta();
      toast({
        title: "Oferta creada",
        description: "La titularidad todavía no cambió. El comprador debe aceptar en G3.",
        tone: "success",
      });
    } finally {
      setGuardando(false);
    }
  }

  async function cancelar() {
    if (!oferta) return;
    setCancelando(true);
    try {
      const r = await cancelarOfertaTransferencia(oferta.id);
      if (!r.ok) {
        toast({
          title: "No se pudo cancelar",
          description: r.error ?? "Intentá de nuevo.",
          tone: "error",
        });
        return;
      }
      await recargarOferta();
      toast({ title: "Oferta cancelada", tone: "success" });
    } finally {
      setCancelando(false);
    }
  }

  async function actualizarEstado() {
    setActualizando(true);
    try {
      await recargarOferta();
      toast({ title: "Estado actualizado", tone: "success" });
    } finally {
      setActualizando(false);
    }
  }

  async function copiarEnlace() {
    if (!oferta) return;
    const url = urlAceptacionTransferencia(
      oferta.id,
      typeof window !== "undefined" ? window.location.origin : null,
    );
    setCopiando(true);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        toast({
          title: "Enlace copiado",
          description: "Pasáselo al comprador para que acepte la oferta.",
          tone: "success",
        });
      } else if (typeof window !== "undefined") {
        window.prompt("Copiá el enlace de aceptación:", url);
      }
    } catch {
      if (typeof window !== "undefined") {
        window.prompt("Copiá el enlace de aceptación:", url);
      }
    } finally {
      setCopiando(false);
    }
  }

  if (!negocioId) {
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5 pb-8">
        <PageHeader
          eyebrow="Titularidad"
          title="Transferir negocio"
          subtitle="No hay un negocio activo."
          backHref="/perfil"
        />
        <Card>
          <div className="p-5 text-sm text-ink-2">
            Elegí un negocio en{" "}
            <Link className="font-semibold text-accent underline" href="/perfil">
              Mi perfil
            </Link>{" "}
            antes de iniciar una transferencia.
          </div>
        </Card>
      </div>
    );
  }

  const puede = elegibilidad?.puedeTransferir === true;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 pb-8">
      <PageHeader
        eyebrow="Titularidad"
        title="Transferir negocio"
        subtitle="Oferta inicial: no cambia la titularidad hasta que el comprador acepte."
        backHref="/perfil"
        action={
          <Link
            href="/perfil"
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 hover:text-ink"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            Volver
          </Link>
        }
      />

      {!esAdmin ? (
        <Card tone="amber">
          <div className="p-5 text-sm text-ink-2">
            Solo la dueña o un admin del negocio puede ver esta sección. La RPC
            vuelve a validar que seas la dueña real.
          </div>
        </Card>
      ) : null}

      <Card>
        <div className="space-y-4 p-5">
          <div className="flex items-start gap-3">
            <Store aria-hidden="true" className="mt-0.5 h-5 w-5 text-accent" />
            <div>
              <p className="font-semibold text-ink">{nombreNegocio ?? "Negocio"}</p>
              <p className="mt-0.5 text-sm text-ink-2">
                {elegibilidad?.planNombre ?? "Plan no disponible"}
                {elegibilidad?.venceEn
                  ? ` · vence ${fecha(elegibilidad.venceEn)}`
                  : ""}
              </p>
            </div>
          </div>

          {cargando ? (
            <p className="text-sm text-ink-2">Revisando elegibilidad…</p>
          ) : puede ? (
            <div className="flex items-start gap-2 rounded-md border border-accent/25 bg-accent-soft/50 p-3 text-sm text-ink-2">
              <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
              <span>
                Elegible para ofertar. Se guardará un snapshot del plan y de las
                opciones; <strong>no se transfiere nada todavía</strong>.
              </span>
            </div>
          ) : (
            <p className="rounded-md border border-amber/30 bg-amber-soft/50 p-3 text-sm text-ink-2">
              {motivoLegible(elegibilidad?.motivo ?? null)}
            </p>
          )}
        </div>
      </Card>

      {oferta ? (
        <Card tone="amber">
          <div className="space-y-3 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Oferta pendiente</p>
                <p className="mt-1 font-semibold text-ink">
                  Para {oferta.compradorEmail}
                </p>
              </div>
              <span className="rounded-full border border-amber/30 bg-amber-soft px-2.5 py-1 text-xs font-semibold text-ink-2">
                Pendiente
              </span>
            </div>
            <p className="flex items-center gap-2 text-sm text-ink-2">
              <Clock aria-hidden="true" className="h-4 w-4" />
              Expira el {fecha(oferta.expiraEn)}
            </p>
            <p className="text-sm text-ink-2">
              La titularidad sigue siendo tuya. Compartí el enlace con el
              comprador para que acepte; si tenés otra pestaña abierta, cerrala
              antes de operar.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={copiarEnlace}
                loading={copiando}
                disabled={copiando}
              >
                <Link2 aria-hidden="true" className="h-4 w-4" />
                Copiar enlace de aceptación
              </Button>
              <Button
                variant="secondary"
                onClick={actualizarEstado}
                loading={actualizando}
                disabled={actualizando}
              >
                Actualizar estado
              </Button>
              <Button
                variant="danger"
                onClick={cancelar}
                loading={cancelando}
                disabled={cancelando}
              >
                Cancelar oferta
              </Button>
            </div>
          </div>
        </Card>
      ) : puede ? (
        <Card>
          <div className="space-y-4 p-5">
            <div>
              <p className="font-semibold text-ink">Crear oferta</p>
              <p className="mt-1 text-sm text-ink-2">
                El comprador recibirá la oferta por email. No se cambia el dueño
                en este paso.
              </p>
            </div>

            <Field
              label="Email del comprador"
              htmlFor="transferencia-email"
              hint="Tiene que ser distinto al email de tu cuenta."
              required
            >
              <Input
                id="transferencia-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="comprador@email.com"
              />
            </Field>

            <div className="space-y-3">
              <p className="text-sm font-semibold text-ink">Qué incluye</p>
              <ul className="space-y-2 text-sm text-ink-2">
                <li>Catálogo, precios y stock.</li>
                <li>Clientes y datos de contacto (PII).</li>
                <li>Landing, slug y configuración pública.</li>
              </ul>
              <p className="text-xs text-ink-3">
                En un traspaso del mismo negocio estos tres conjuntos se
                conservan unidos. Para excluir alguno hace falta un negocio
                nuevo, que no forma parte de este tramo.
              </p>
              <label className="flex items-start gap-3 rounded-md border border-line p-3 text-sm text-ink-2">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 accent-[var(--accent)]"
                  checked={consentimiento}
                  onChange={(e) => setConsentimiento(e.target.checked)}
                />
                <span>
                  Confirmo que tengo consentimiento explícito para transferir los
                  datos personales de clientes (PII) al comprador.
                </span>
              </label>
            </div>

            <Button
              onClick={() => setConfirmar(true)}
              disabled={!email.trim() || !consentimiento || guardando}
            >
              <Mail aria-hidden="true" className="h-4 w-4" />
              Revisar y crear oferta
            </Button>
          </div>
        </Card>
      ) : null}

      {historial.length > 0 ? (
        <Card>
          <div className="space-y-3 p-5">
            <div>
              <p className="font-semibold text-ink">Historial de ofertas</p>
              <p className="mt-1 text-sm text-ink-2">
                Estados recientes de este negocio. La titularidad se muestra tal
                como quedó registrada.
              </p>
            </div>
            <ul className="divide-y divide-line">
              {historial.map((item) => (
                <li key={item.id} className="space-y-1 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-ink">
                      {item.compradorEmail}
                    </span>
                    <span className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs font-semibold text-ink-2">
                      {item.estado === "pendiente"
                        ? "Pendiente"
                        : item.estado === "aceptada"
                          ? "Aceptada"
                          : item.estado === "cancelada"
                            ? "Cancelada"
                            : "Expirada"}
                    </span>
                  </div>
                  <p className="text-ink-2">
                    {item.planNombre ?? item.planCodigo} ·{" "}
                    {item.estado === "aceptada"
                      ? `corte ${fecha(item.corteEn)}`
                      : `creada ${fecha(item.creadoEn ?? item.corteEn)}`}
                  </p>
                  {item.estado === "aceptada" && item.corteDetalle ? (
                    <p className="text-xs text-ink-3">
                      Corte: {item.corteDetalle.productos ?? 0} productos ·{" "}
                      {item.corteDetalle.clientes ?? 0} clientes ·{" "}
                      {item.corteDetalle.cash_closures ?? 0} cierres de caja
                    </p>
                  ) : null}
                  {item.motivoCancelacion ? (
                    <p className="text-xs text-ink-3">
                      Motivo: {item.motivoCancelacion}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </Card>
      ) : null}

      <p className="text-center text-sm text-ink-2">
        ¿Sos el comprador?{" "}
        <Link
          href="/perfil/transferencia/aceptar"
          className="font-semibold text-accent underline"
        >
          Aceptá la oferta acá
        </Link>
        .
      </p>

      <ConfirmDialog
        open={confirmar}
        title="Crear oferta de transferencia"
        description={`Vas a ofrecer ${nombreNegocio ?? "el negocio"} a ${email.trim().toLowerCase()}. La titularidad no cambia hasta la aceptación.`}
        confirmLabel="Crear oferta"
        loading={guardando}
        onConfirm={crear}
        onClose={() => setConfirmar(false)}
      >
        <div className="space-y-2 text-sm text-ink-2">
          <p>La oferta vence a los 7 días.</p>
          <p>
            Incluye catálogo, clientes con consentimiento y landing. No se puede
            excluir ninguno en un traspaso del mismo negocio.
          </p>
          <p>No se modifica caja, gastos, balance ni la titularidad.</p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
