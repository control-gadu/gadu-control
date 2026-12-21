"use client";

import React, { useEffect, useState } from "react";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { crearClienteLocal } from "@/hooks/useData";

interface NuevoClienteModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Se llama con el cliente recién guardado. */
  onSuccess?: (cliente: { id: string; nombre: string }) => void;
  /** Valores de esta sesión (p. ej. datos recién extraídos del pedido). */
  nombreInicial?: string;
  telefonoInicial?: string;
}

type Errores = {
  nombre?: string;
  telefono?: string;
};

const FORM_ID = "nuevo-cliente-form";

export function NuevoClienteModal({
  isOpen,
  onClose,
  onSuccess,
  nombreInicial = "",
  telefonoInicial = "",
}: NuevoClienteModalProps) {
  const { toast } = useToast();
  const { abrirAviso, bloqueado } = useSuscripcion();
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [direccion, setDireccion] = useState("");
  const [notas, setNotas] = useState("");
  const [errores, setErrores] = useState<Errores>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Al abrir, hereda únicamente los datos detectados/ingresados en esta sesión.
  // No se guardan aquí: si el usuario los edita, valen los del formulario.
  useEffect(() => {
    if (!isOpen) return;
    setNombre(nombreInicial);
    setTelefono(telefonoInicial);
    setDireccion("");
    setNotas("");
    setErrores({});
  }, [isOpen, nombreInicial, telefonoInicial]);

  const limpiar = () => {
    setNombre("");
    setTelefono("");
    setDireccion("");
    setNotas("");
    setErrores({});
  };

  const cerrar = () => {
    limpiar();
    onClose();
  };

  const validar = (): boolean => {
    const siguientes: Errores = {};
    if (nombre.trim().length < 2) {
      siguientes.nombre = "Escribí el nombre completo del cliente.";
    }
    const digitos = telefono.replace(/[^0-9]/g, "");
    if (telefono.trim() && digitos.length < 6) {
      siguientes.telefono =
        "Revisá el teléfono: tiene que tener al menos 6 dígitos.";
    }
    setErrores(siguientes);
    return Object.keys(siguientes).length === 0;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || !validar()) return;

    try {
      setIsSubmitting(true);
      const creada = await crearClienteLocal({
        nombre: nombre.trim(),
        telefono: telefono.trim() || null,
        direccion: direccion.trim() || null,
        notas: notas.trim() || null,
      });

      toast({
        title: "Cliente agregado",
        description: `${creada.nombre} ya está en tu libreta.`,
        tone: "success",
      });

      onSuccess?.({ id: creada.id, nombre: creada.nombre });
      cerrar();
    } catch (error) {
      const mensaje =
        error instanceof Error && error.message
          ? error.message
          : "";

      // Carrera: el plan venció con el formulario ya abierto. La capa de datos
      // frena el alta; mostramos el aviso de suscripción, no un error crudo.
      if (/carg[aá] saldo/i.test(mensaje)) {
        if (bloqueado) {
          abrirAviso();
        } else {
          toast({
            title: "Necesitás cargar saldo",
            description: mensaje,
            tone: "error",
          });
        }
        return;
      }

      toast({
        title: "No pudimos guardar el cliente",
        description:
          mensaje || "Probá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Sheet
      open={isOpen}
      onClose={cerrar}
      title="Nuevo cliente"
      description="Queda guardada en tu libreta, sin conexión."
      size="md"
      footer={
        <>
          <Button type="button" variant="ghost" onClick={cerrar}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form={FORM_ID}
            variant="primary"
            loading={isSubmitting}
            iconLeft={<UserPlus className="h-4 w-4" aria-hidden="true" />}
          >
            {isSubmitting ? "Guardando" : "Guardar cliente"}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Field
          label="Nombre y apellido"
          htmlFor="cliente-nombre"
          required
          error={errores.nombre}
        >
          <Input
            id="cliente-nombre"
            name="nombre"
            autoComplete="name"
            placeholder="Nombre y apellido"
            data-sheet-autofocus
            value={nombre}
            onChange={(event) => {
              setNombre(event.target.value);
              if (errores.nombre) {
                setErrores((prev) => ({ ...prev, nombre: undefined }));
              }
            }}
            aria-invalid={Boolean(errores.nombre)}
            className="min-h-11"
            autoFocus
          />
        </Field>

        <Field
          label="Teléfono (WhatsApp)"
          htmlFor="cliente-telefono"
          hint="Con código de área. Lo usamos para recordatorios."
          error={errores.telefono}
        >
          <Input
            id="cliente-telefono"
            name="telefono"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="Teléfono con código de área"
            value={telefono}
            onChange={(event) => {
              setTelefono(event.target.value);
              if (errores.telefono) {
                setErrores((prev) => ({ ...prev, telefono: undefined }));
              }
            }}
            aria-invalid={Boolean(errores.telefono)}
            className="min-h-11"
          />
        </Field>

        <Field label="Dirección" htmlFor="cliente-direccion">
          <Input
            id="cliente-direccion"
            name="direccion"
            autoComplete="street-address"
            placeholder="Ej. Av. San Martín 450"
            value={direccion}
            onChange={(event) => setDireccion(event.target.value)}
            className="min-h-11"
          />
        </Field>

        <Field
          label="Notas de cobranza"
          htmlFor="cliente-notas"
          hint="Opcional: cuándo paga, cómo avisarle."
        >
          <Textarea
            id="cliente-notas"
            name="notas"
            rows={3}
            placeholder="Ej. Cobrar los martes por la mañana."
            value={notas}
            onChange={(event) => setNotas(event.target.value)}
            className="min-h-11"
          />
        </Field>
      </form>
    </Sheet>
  );
}
