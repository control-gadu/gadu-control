"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Sparkles, XCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { formatDateShort } from "@/lib/format";
import {
  iniciarPruebaProAdmin,
  terminarPruebaProAdmin,
  MOTIVO_MAX,
  type ModoAccionPruebaProAdmin,
} from "@/lib/pruebaProAdminNube";
import type { NegocioPro } from "@/lib/resumenPro";

const FORM_ID = "form-prueba-pro-negocio";

/**
 * Hoja de confirmación para la prueba Pro manual de un negocio (Fase 163).
 *
 * - Iniciar: respeta la regla de una sola vez y el bloqueo de Founder; la RPC
 *   es la que decide y deja la auditoría con el motivo.
 * - Terminar: cierra la prueba ahora, conserva `pro_trial_usado=true` y aplica
 *   el mismo cierre que el vencimiento natural.
 */
export function PruebaProSheet({
  negocio,
  modo,
  onClose,
  onSuccess,
}: {
  negocio: NegocioPro | null;
  modo: ModoAccionPruebaProAdmin;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
}) {
  const { toast } = useToast();
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const esIniciar = modo === "iniciar";

  useEffect(() => {
    setMotivo("");
    setError(null);
    setGuardando(false);
  }, [negocio?.negocioId, modo]);

  const cerrar = () => {
    if (!guardando) onClose();
  };

  const guardar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!negocio) return;

    const limpio = motivo.trim();
    if (limpio.length < 3) {
      setError("Escribí un motivo de al menos 3 caracteres para la auditoría.");
      return;
    }
    if (limpio.length > MOTIVO_MAX) {
      setError(`El motivo no puede superar los ${MOTIVO_MAX} caracteres.`);
      return;
    }

    setGuardando(true);
    setError(null);

    const resultado = esIniciar
      ? await iniciarPruebaProAdmin({
          negocioId: negocio.negocioId,
          motivo: limpio,
        })
      : await terminarPruebaProAdmin({
          negocioId: negocio.negocioId,
          motivo: limpio,
        });
    setGuardando(false);

    if (!resultado.ok) {
      setError(resultado.error ?? "No pudimos completar la acción de prueba Pro.");
      return;
    }

    if (esIniciar) {
      toast({
        title: "Prueba Pro iniciada",
        description: resultado.proTrialHasta
          ? `Vigente hasta el ${formatDateShort(resultado.proTrialHasta)}.`
          : "Se otorgaron 15 días de prueba.",
        tone: "success",
      });
    } else {
      toast({
        title: "Prueba Pro terminada",
        description:
          "El negocio volvió a Freemium y no podrá repetir la prueba.",
        tone: "success",
      });
    }

    await onSuccess();
  };

  return (
    <Sheet
      open={Boolean(negocio)}
      onClose={cerrar}
      size="sm"
      title={
        esIniciar
          ? "Iniciar prueba Pro de 15 días"
          : "Terminar prueba Pro"
      }
      description={
        negocio
          ? `${negocio.nombreNegocio}${
              negocio.cupoNumero !== null
                ? ` · cupo #${negocio.cupoNumero}`
                : ""
            }${
              !esIniciar && negocio.proTrialHasta
                ? ` · prueba hasta ${formatDateShort(negocio.proTrialHasta)}`
                : ""
            }`
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={cerrar} disabled={guardando}>
            Volver
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant={esIniciar ? "primary" : "danger"}
            loading={guardando}
            iconLeft={
              esIniciar ? (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4" aria-hidden="true" />
              )
            }
          >
            {esIniciar ? "Confirmar prueba Pro" : "Confirmar terminación"}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={guardar} className="space-y-4">
        <div className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2.5 text-sm text-ink-2">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-amber"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p>
            {esIniciar
              ? "Se otorgan 15 días de prueba Pro con catálogo de hasta 100 productos (el Plan Pro pago tiene 300). Sólo se puede usar una vez por negocio: si ya la usó, ya tuvo plan pago o es Founder, la RPC la rechaza. El inicio manual de SuperAdmin es un override auditado de la compuerta de cupo 60: la prueba se libera al completar los 60 cupos Pro pagos."
              : "La prueba se termina ahora: el negocio vuelve a Freemium con 30 productos, se despublica la landing y se pausan los productos que exceden el tope. No podrá repetir la prueba."}
          </p>
        </div>

        <Field
          label="Motivo"
          htmlFor="prueba-pro-negocio-motivo"
          hint="Obligatorio. Queda en la auditoría junto con el estado anterior y el nuevo."
          required
        >
          <Textarea
            id="prueba-pro-negocio-motivo"
            rows={3}
            value={motivo}
            onChange={(evento) => setMotivo(evento.target.value)}
            maxLength={MOTIVO_MAX}
            required
          />
        </Field>

        {error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger-soft/50 px-3 py-2 text-sm text-danger"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <span>{error}</span>
          </p>
        ) : null}
      </form>
    </Sheet>
  );
}
