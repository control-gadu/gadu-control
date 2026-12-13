"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Clock, Store } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageHeader } from "@/components/ui/page-header";
import { useToast } from "@/components/ui/toast";
import {
  aceptarOfertaTransferencia,
  consultarOfertasComprador,
} from "@/lib/transferenciaOfertaNube";
import type { OfertaTransferencia } from "@/lib/transferenciaOferta";
import {
  buscarOfertaPorId,
  idOfertaDesdeBusqueda,
} from "@/lib/transferenciaEnlace";

function fecha(valor: string | null): string {
  if (!valor) return "sin fecha";
  const d = new Date(valor);
  return Number.isNaN(d.getTime())
    ? "sin fecha"
    : d.toLocaleDateString("es-AR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

const MOTIVOS: Record<string, string> = {
  no_comprador: "Esta oferta no corresponde al email de tu cuenta.",
  no_pendiente: "La oferta ya fue aceptada, cancelada o expiró.",
  expirada: "La oferta expiró.",
  plan_no_elegible: "El negocio ya no tiene un plan Pro/Premium activo.",
  no_vigente: "La oferta ya no está vigente.",
  sin_sesion: "Volvé a iniciar sesión.",
};

export default function AceptarTransferenciaPage() {
  const { acceso } = useAcceso();
  const email = acceso?.email ?? null;
  const nombre = acceso?.nombre ?? null;
  const { toast } = useToast();
  const [ofertas, setOfertas] = useState<OfertaTransferencia[]>([]);
  const [ofertaId, setOfertaId] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [seleccionada, setSeleccionada] =
    useState<OfertaTransferencia | null>(null);
  const [aceptando, setAceptando] = useState(false);
  const [aceptada, setAceptada] = useState<OfertaTransferencia | null>(null);

  useEffect(() => {
    let cancelado = false;
    setOfertaId(
      idOfertaDesdeBusqueda(
        typeof window !== "undefined" ? window.location.search : "",
      ),
    );
    setCargando(true);
    void consultarOfertasComprador().then((lista) => {
      if (cancelado) return;
      setOfertas(lista);
      setCargando(false);
    });
    return () => {
      cancelado = true;
    };
  }, []);

  const ofertaDirecta = buscarOfertaPorId(ofertas, ofertaId);
  const visibles = ofertaId
    ? ofertaDirecta
      ? [ofertaDirecta]
      : []
    : ofertas;

  async function aceptar() {
    if (!seleccionada) return;
    setAceptando(true);
    try {
      const r = await aceptarOfertaTransferencia(seleccionada.id);
      if (!r.ok) {
        toast({
          title: "No se pudo aceptar",
          description:
            MOTIVOS[r.motivo ?? ""] ?? r.error ?? "Intentá de nuevo.",
          tone: "error",
        });
        return;
      }
      setAceptada(seleccionada);
      setOfertas((actuales) =>
        actuales.filter((oferta) => oferta.id !== seleccionada.id),
      );
      setSeleccionada(null);
      toast({
        title: "Transferencia aceptada",
        description: "Ya sos admin del negocio. Cambiá de negocio para empezar.",
        tone: "success",
      });
    } finally {
      setAceptando(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5 pb-8">
      <PageHeader
        eyebrow="Titularidad"
        title="Aceptar transferencia"
        subtitle="Ofertas pendientes para el email de tu cuenta."
        backHref="/perfil/transferencia"
        action={
          <Link
            href="/perfil/transferencia"
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 hover:text-ink"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            Volver
          </Link>
        }
      />

      <Card tone="flat">
        <div className="p-4 text-sm text-ink-2">
          Sesión: <strong className="text-ink">{email ?? "sin email"}</strong>
          {nombre ? ` · ${nombre}` : ""}
        </div>
      </Card>

      {aceptada ? (
        <Card tone="accent">
          <div className="flex items-start gap-3 p-5">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 text-accent" />
            <div>
              <p className="font-semibold text-ink">Oferta aceptada</p>
              <p className="mt-1 text-sm text-ink-2">
                {aceptada.negocioNombre ?? "El negocio"} ya te pertenece. Entrá a
                Mi perfil y cambiá al negocio para empezar a operar con datos
                limpios de tu cuenta.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {cargando ? (
        <Card>
          <p className="p-5 text-sm text-ink-2">Buscando ofertas…</p>
        </Card>
      ) : ofertaId && !ofertaDirecta ? (
        <Card tone="amber">
          <p className="p-5 text-sm text-ink-2">
            Esta oferta no está disponible: puede haber expirado, haber sido
            cancelada o corresponder a otro email. Pedile a la dueña que revise
            el estado o te comparta una oferta nueva.
          </p>
        </Card>
      ) : visibles.length === 0 ? (
        <Card>
          <p className="p-5 text-sm text-ink-2">
            No tenés ofertas pendientes para tu email. Si te compartieron una,
            pedile a la dueña que verifique el correo.
          </p>
        </Card>
      ) : (
        visibles.map((oferta) => (
          <Card key={oferta.id}>
            <div className="space-y-4 p-5">
              <div className="flex items-start gap-3">
                <Store aria-hidden="true" className="mt-0.5 h-5 w-5 text-accent" />
                <div>
                  <p className="font-semibold text-ink">
                    {oferta.negocioNombre ?? "Negocio"}
                  </p>
                  <p className="mt-0.5 text-sm text-ink-2">
                    {oferta.planNombre ?? oferta.planCodigo} · vence{" "}
                    {fecha(oferta.planVenceEn)}
                  </p>
                </div>
              </div>

              <div className="space-y-1 text-sm text-ink-2">
                <p>Incluye catálogo, clientes y landing.</p>
                <p className="flex items-center gap-2">
                  <Clock aria-hidden="true" className="h-4 w-4" />
                  La oferta expira el {fecha(oferta.expiraEn)}.
                </p>
                <p>
                  El corte contable se registra al aceptar. No se borran ventas,
                  gastos ni cierres históricos.
                </p>
              </div>

              <Button onClick={() => setSeleccionada(oferta)}>
                Revisar y aceptar
              </Button>
            </div>
          </Card>
        ))
      )}

      <ConfirmDialog
        open={seleccionada !== null}
        title="Aceptar transferencia"
        description={
          seleccionada
            ? `Vas a aceptar ${seleccionada.negocioNombre ?? "el negocio"} de ${seleccionada.compradorEmail}. La titularidad se transfiere en este paso.`
            : undefined
        }
        confirmLabel="Aceptar y transferir"
        loading={aceptando}
        onConfirm={aceptar}
        onClose={() => setSeleccionada(null)}
      >
        <div className="space-y-2 text-sm text-ink-2">
          <p>Quedarás como admin activo del negocio.</p>
          <p>
            Se revocan invitaciones pendientes y no se borra la cuenta del
            vendedor.
          </p>
          <p>Catálogo, clientes y landing se conservan con consentimiento.</p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
