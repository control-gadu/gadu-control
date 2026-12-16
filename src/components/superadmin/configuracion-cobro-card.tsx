"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Save, Wallet } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { normalizarWhatsappCobro } from "@/lib/catalogo";
import {
  consultarConfiguracionCobro,
  guardarConfiguracionCobro,
} from "@/lib/configuracionPlataformaNube";

function vacia() {
  return { alias: "", cbu: "", whatsapp: "", mensaje: "" };
}

export function ConfiguracionCobroCard() {
  const { toast } = useToast();
  const [datos, setDatos] = useState(vacia);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [fuente, setFuente] = useState<"nube" | "entorno">("entorno");
  const [whatsappError, setWhatsappError] = useState<string | null>(null);
  const [whatsappNormalizado, setWhatsappNormalizado] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    void consultarConfiguracionCobro().then((config) => {
      if (!activo) return;
      setDatos({
        alias: config.alias ?? "",
        cbu: config.cbu ?? "",
        whatsapp: config.whatsapp ?? "",
        mensaje: config.mensaje ?? "",
      });
      setFuente(config.fuente);
      setCargando(false);
    });
    return () => {
      activo = false;
    };
  }, []);

  const guardar = async () => {
    if (datos.whatsapp && !normalizarWhatsappCobro(datos.whatsapp)) {
      toast({
        title: "WhatsApp inválido",
        description: "Corregí el número o dejalo vacío antes de guardar.",
        tone: "error",
      });
      return;
    }
    setGuardando(true);
    const resultado = await guardarConfiguracionCobro(datos);
    setGuardando(false);
    if (!resultado.ok) {
      toast({
        title: "No pudimos guardar los datos de cobro",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    setFuente("nube");
    toast({
      title: "Datos de cobro guardados",
      description: "El alias y el WhatsApp ya se usan en la activación.",
      tone: "success",
    });
  };

  return (
    <Card>
      <div className="space-y-4 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-h2 text-ink">Datos de cobro</h2>
            <p className="mt-1 text-sm text-ink-2">
              Alias, CBU/CVU y WhatsApp que se muestran al comercio y se
              incluyen en el mensaje de activación.
            </p>
            <p className="mt-1 text-xs text-ink-3">
              {fuente === "nube"
                ? "Configuración guardada en Supabase."
                : "Usando los valores de entorno hasta aplicar la migración."}
            </p>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Alias" htmlFor="config-alias">
            <Input
              id="config-alias"
              value={datos.alias}
              onChange={(evento) =>
                setDatos((actual) => ({ ...actual, alias: evento.target.value }))
              }
              maxLength={120}
              placeholder="paula.boutique"
              disabled={cargando}
            />
          </Field>
          <Field label="CBU / CVU" htmlFor="config-cbu">
            <Input
              id="config-cbu"
              value={datos.cbu}
              onChange={(evento) =>
                setDatos((actual) => ({ ...actual, cbu: evento.target.value }))
              }
              maxLength={40}
              inputMode="numeric"
              placeholder="0000000000000000000000"
              disabled={cargando}
            />
          </Field>
          <Field label="WhatsApp de cobro" htmlFor="config-whatsapp">
            <Input
              id="config-whatsapp"
              value={datos.whatsapp}
              onChange={(evento) => {
                const valor = evento.target.value;
                setDatos((actual) => ({ ...actual, whatsapp: valor }));
                const normalizado = normalizarWhatsappCobro(valor);
                setWhatsappNormalizado(normalizado);
                if (valor && !normalizado) {
                  setWhatsappError("El número no es válido. Usá formato +54 9 11 5555-4444 o 11 5555-4444.");
                } else {
                  setWhatsappError(null);
                }
              }}
              maxLength={40}
              inputMode="tel"
              placeholder="+54 9 351 555-4444"
              disabled={cargando}
              aria-invalid={whatsappError ? "true" : "false"}
              aria-describedby={whatsappError ? "whatsapp-error" : whatsappNormalizado ? "whatsapp-normalizado" : undefined}
            />
            {whatsappError ? (
              <p id="whatsapp-error" className="mt-1 text-xs text-danger" role="alert">{whatsappError}</p>
            ) : whatsappNormalizado ? (
              <p id="whatsapp-normalizado" className="mt-1 text-xs text-accent">
                Se guardará como: <code>{whatsappNormalizado}</code>
              </p>
            ) : null}
          </Field>
        </div>

        <Field
          label="Mensaje base opcional"
          htmlFor="config-mensaje"
          hint="Se usa como contexto adicional en la activación. Podés dejarlo vacío."
        >
          <Textarea
            id="config-mensaje"
            value={datos.mensaje}
            onChange={(evento) =>
              setDatos((actual) => ({ ...actual, mensaje: evento.target.value }))
            }
            maxLength={500}
            placeholder="Ej: transferí el pago y mandá el comprobante por WhatsApp."
            disabled={cargando}
          />
        </Field>

        <div className="flex justify-end">
          <Button
            type="button"
            onClick={() => void guardar()}
            loading={guardando}
            disabled={cargando}
            iconLeft={<Save className="h-4 w-4" />}
          >
            Guardar datos de cobro
          </Button>
        </div>
      </div>
    </Card>
  );
}
