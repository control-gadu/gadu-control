"use client";

import { useEffect, useState } from "react";
import { Save, ShieldCheck } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { formatearArs } from "@/lib/suscripcion";
import {
  CUPOS_PRO_MINIMOS_PRUEBA,
  LIMITE_PRODUCTOS_PRUEBA_PRO,
} from "@/lib/planPro";
import {
  guardarPruebaProGlobalAdmin,
  MOTIVO_MAX,
  type ResultadoPruebaProGlobalAdmin,
} from "@/lib/pruebaProAdminNube";
import { cn } from "@/lib/utils";

/**
 * Switch global de la prueba Pro de 15 días (Fase 162, Tramo 3).
 *
 * El switch sólo prepara el cambio: recién se aplica al guardar con motivo.
 * El encendido es manual; el contexto de cupos (contador/tramo/precio) es una
 * ayuda para decidir, no un disparador automático.
 */

// Cupos con descuento de lanzamiento (precio), distinto de la compuerta de
// cupos Pro pagos que libera la Prueba Pro (CUPOS_PRO_MINIMOS_PRUEBA = 60).
const CUPOS_DESCUENTO_LANZAMIENTO = 60;

export function PruebaProGlobalCard({
  estado,
  cargando = false,
  onSaved,
}: {
  estado: ResultadoPruebaProGlobalAdmin | null;
  cargando?: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const { toast } = useToast();
  const [deseada, setDeseada] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [confirmarAbierto, setConfirmarAbierto] = useState(false);

  const estadoOk = estado?.ok === true;
  const actual = estadoOk && estado?.habilitada === true;

  useEffect(() => {
    if (estadoOk) {
      setDeseada(estado?.habilitada === true);
      setMotivo("");
      setErrorLocal(null);
      setConfirmarAbierto(false);
    }
  }, [estado, estadoOk]);

  if (!estado) {
    return (
      <Card>
        <div className="p-4 md:p-5">
          <p className="eyebrow">Prueba Pro · Control global</p>
          <h2 className="font-display text-h2 text-ink">
            Prueba Pro de 15 días
          </h2>
          <p className="mt-1 text-sm text-ink-3">
            {cargando
              ? "Cargando estado global de la prueba Pro…"
              : "No pudimos cargar el estado global de la prueba Pro."}
          </p>
        </div>
      </Card>
    );
  }

  if (!estado.ok) {
    return (
      <Card tone="amber">
        <div className="p-4 text-sm text-ink-2 md:p-5">
          <p className="eyebrow">Prueba Pro · Control global</p>
          <h2 className="mt-1 font-display text-h2 text-ink">
            Prueba Pro de 15 días
          </h2>
          <p className="mt-1">
            {estado.error ??
              "No pudimos leer el estado global de la prueba Pro."}
          </p>
          <p className="mt-1 text-xs text-ink-3">
            El switch no está disponible hasta recuperar la lectura.
          </p>
        </div>
      </Card>
    );
  }

  const contextoCupos = estado.contextoCupos ?? null;
  const faltanDescuento = contextoCupos
    ? Math.max(0, CUPOS_DESCUENTO_LANZAMIENTO - contextoCupos.cuposAsignados)
    : 0;

  const guardar = () => {
    if (guardando || !estado.ok) return;

    if (deseada === actual) {
      toast({
        title: "Sin cambios",
        description: "El estado global ya está en ese valor.",
        tone: "info",
      });
      return;
    }

    if (motivo.trim().length < 3) {
      toast({
        title: "Motivo obligatorio",
        description:
          "Escribí por qué cambiás el flag global. Queda en la auditoría.",
        tone: "error",
      });
      return;
    }

    if (motivo.trim().length > MOTIVO_MAX) {
      toast({
        title: "Motivo demasiado largo",
        description: `El motivo no puede superar los ${MOTIVO_MAX} caracteres.`,
        tone: "error",
      });
      return;
    }

    setErrorLocal(null);
    setConfirmarAbierto(true);
  };

  const confirmarGuardado = async () => {
    if (guardando || !estado.ok) return;

    setGuardando(true);
    setErrorLocal(null);
    const resultado = await guardarPruebaProGlobalAdmin({
      habilitada: deseada,
      motivo: motivo.trim(),
    });
    setGuardando(false);
    setConfirmarAbierto(false);

    if (!resultado.ok) {
      const textoError =
        resultado.error ?? "No pudimos guardar el estado global.";
      setErrorLocal(textoError);
      toast({
        title: "No pudimos guardar el estado global",
        description: textoError,
        tone: "error",
      });
      return;
    }

    toast({
      title: resultado.habilitada
        ? "Prueba Pro habilitada"
        : "Prueba Pro apagada",
      description: resultado.habilitada
        ? "Los negocios Freemium elegibles ya pueden iniciar la prueba de 15 días."
        : "No se pueden iniciar pruebas nuevas. Las pruebas ya activas no se cortan.",
      tone: "success",
    });
    setMotivo("");
    await onSaved();
  };

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="eyebrow">Prueba Pro · Control global</p>
            <h2 className="font-display text-h2 text-ink">
              Prueba Pro de 15 días
            </h2>
            <p className="mt-0.5 text-sm text-ink-3">
              Habilita o apaga la prueba para todos los negocios elegibles. El
              cambio se aplica al guardar con un motivo. La prueba Pro da{" "}
              {LIMITE_PRODUCTOS_PRUEBA_PRO} productos; el Pro pago tiene 300 y
              al vencer se vuelve a 30.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-ink-3">Estado actual</span>
            <Badge tone={actual ? "accent" : "neutral"}>
              {actual ? "Encendida" : "Apagada"}
            </Badge>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/40 px-3 py-2 text-xs text-ink-2">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-amber"
            aria-hidden="true"
          />
          <p>
            Apagar el flag no corta las pruebas ya activas: sólo impide iniciar
            pruebas nuevas. Las pruebas vigentes conservan su fecha de fin.
            Además, la compuerta de cupo {CUPOS_PRO_MINIMOS_PRUEBA} mantiene la
            prueba pausada hasta completar los {CUPOS_PRO_MINIMOS_PRUEBA} cupos
            Pro pago activos (excluye Founder, prueba y crédito por referidos).
          </p>
        </div>

        {estado.compuerta ? (
          <div
            className={cn(
              "rounded-md border px-3 py-2.5 text-xs",
              estado.compuerta.abierta
                ? "border-accent/30 bg-accent-soft/40 text-ink-2"
                : "border-amber/40 bg-amber-soft/40 text-ink-2",
            )}
          >
            <p className="font-semibold text-ink">
              Compuerta de cupo 60:{" "}
              {estado.compuerta.abierta ? "abierta" : "pausada"} ·{" "}
              {estado.compuerta.cuposPagos} / {estado.compuerta.cuposRequeridos}{" "}
              cupos Pro pagos activos
            </p>
            <p className="mt-0.5">
              {estado.compuerta.abierta
                ? `La prueba ya se puede ofrecer si el flag está encendido. Al llegar a los ${CUPOS_PRO_MINIMOS_PRUEBA} cupos Pro pagos se libera la prueba de 15 días (una sola vez por negocio).`
                : `Mientras no se completen los ${CUPOS_PRO_MINIMOS_PRUEBA} cupos Pro pagos, la prueba queda pausada aunque el flag esté encendido. Solo el inicio manual de SuperAdmin puede otorgarla.`}{" "}
              Prueba Pro = {LIMITE_PRODUCTOS_PRUEBA_PRO} productos · Pro pago = 300 · al vencer vuelve a 30.
            </p>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface-2/50 px-3 py-3">
          <button
            type="button"
            role="switch"
            aria-checked={deseada}
            aria-label="Habilitar la prueba Pro de 15 días"
            onClick={() => setDeseada((valor) => !valor)}
            disabled={guardando || cargando}
            className={cn(
              "focus-ring relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-50",
              deseada
                ? "border-accent bg-accent"
                : "border-line-strong bg-surface",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "inline-block h-5 w-5 rounded-full bg-paper shadow-sm transition-transform",
                deseada ? "translate-x-6" : "translate-x-1",
              )}
            />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink">
              {deseada === actual
                ? actual
                  ? "Prueba habilitada"
                  : "Prueba apagada"
                : deseada
                  ? "Se propone encender la prueba"
                  : "Se propone apagar la prueba"}
            </p>
            <p className="text-xs text-ink-3">
              El switch sólo prepara el cambio. Se aplica al guardar con motivo.
            </p>
          </div>
        </div>

        <div className="max-w-xl space-y-1.5">
          <label
            htmlFor="prueba-pro-motivo"
            className="text-xs font-semibold uppercase tracking-[0.1em] text-ink-3"
          >
            Motivo del cambio
          </label>
          <Input
            id="prueba-pro-motivo"
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
            placeholder="Ej. habilitar tras cubrir los 60 cupos con descuento"
            maxLength={200}
            aria-required="true"
            disabled={guardando}
          />
          <p className="text-xs text-ink-3">
            Obligatorio. Queda registrado en la auditoría junto con el estado
            anterior y el nuevo.
          </p>
        </div>

        {errorLocal ? (
          <p role="alert" className="text-sm text-danger">
            {errorLocal}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            loading={guardando}
            disabled={guardando || cargando || deseada === actual}
            onClick={() => void guardar()}
            iconLeft={<Save className="h-4 w-4" />}
          >
            Guardar cambio
          </Button>
          <span className="text-xs text-ink-3">
            La prueba nunca se enciende sola.
          </span>
        </div>

        {contextoCupos ? (
          <div className="space-y-3 border-t border-line pt-4">
            <div>
              <p className="eyebrow">Contexto de cupos</p>
              <p className="mt-1 text-xs text-ink-3">
                Contador de cupos Pro asignados (no se descuenta por bajas).
              </p>
            </div>

            <dl className="grid gap-2 sm:grid-cols-4">
              <div>
                <dt className="text-xs text-ink-3">Cupos asignados</dt>
                <dd className="font-semibold text-ink">
                  {contextoCupos.cuposAsignados}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-3">Próximo cupo</dt>
                <dd className="font-semibold text-ink">
                  #{contextoCupos.siguienteCupo}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-3">Tramo</dt>
                <dd className="font-semibold text-ink">
                  {contextoCupos.tramoEtiqueta}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-3">Precio próximo cupo</dt>
                <dd className="font-semibold text-ink">
                  {formatearArs(contextoCupos.precioArs)}/mes
                </dd>
              </div>
            </dl>

            <p className="text-xs text-ink-2">
              {faltanDescuento > 0
                ? `Faltan ${faltanDescuento} cupos con descuento para completar los ${CUPOS_DESCUENTO_LANZAMIENTO}.`
                : `Los ${CUPOS_DESCUENTO_LANZAMIENTO} cupos con descuento ya están cubiertos.`}{" "}
              {contextoCupos.tramo >= 4
                ? `El próximo cupo ya juega el tramo estándar (${contextoCupos.tramoEtiqueta}) de ${formatearArs(contextoCupos.precioArs)}/mes.`
                : `El próximo cupo cuesta ${formatearArs(contextoCupos.precioArs)}/mes.`}
            </p>
            <p className="text-xs text-ink-3">
              El encendido es manual: este contador es sólo referencia para
              decidir cuándo prender el flag.
            </p>
            <p className="text-xs text-ink-3">
              Sólo suma cupos escalonados del contador; los cupos manuales o
              grandfathered no lo mueven.
            </p>
          </div>
        ) : (
          <p className="text-xs text-ink-3">
            No pudimos leer el contexto de cupos
            {estado.contextoError ? `: ${estado.contextoError}` : "."} El switch
            global sigue disponible.
          </p>
        )}

        <ConfirmDialog
          open={confirmarAbierto}
          title={
            deseada
              ? "¿Habilitar la Prueba Pro de 15 días?"
              : "¿Apagar la Prueba Pro de 15 días?"
          }
          description={
            deseada
              ? "Se habilitará la prueba para todos los negocios elegibles. El cambio queda auditado."
              : "No se podrán iniciar pruebas nuevas. Las pruebas ya activas no se cortan. El cambio queda auditado."
          }
          confirmLabel={deseada ? "Habilitar prueba Pro" : "Apagar prueba Pro"}
          cancelLabel="Cancelar"
          tone={deseada ? "default" : "danger"}
          loading={guardando}
          confirmDisabled={guardando}
          onConfirm={() => void confirmarGuardado()}
          onClose={() => {
            if (!guardando) setConfirmarAbierto(false);
          }}
        >
          <p className="text-sm text-ink-2">
            Motivo: <strong className="text-ink">{motivo.trim()}</strong>
          </p>
        </ConfirmDialog>
      </div>
    </Card>
  );
}
