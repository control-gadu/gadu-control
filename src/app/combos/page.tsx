"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, Package, Pencil, Plus, Trash2 } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ListSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { SinPermiso } from "@/components/auth/SinPermiso";
import { ComboModal } from "@/components/combos/combo-modal";
import { ImagenConRespaldo } from "@/components/catalogo/imagen-con-respaldo";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  consultarCombosPublicos,
  cambiarActivoComboNube,
  publicarComboNube,
  eliminarComboNube,
  listarCombosNube,
  textoMotivoNoPublicado,
  type ComboAdmin,
} from "@/lib/combosNube";
import { puedeGestionarCombos, esAdmin } from "@/lib/accesoActual";

/**
 * Combos del catÃ¡logo (Fase 58) â€” panel de la dueÃ±a y empleadas.
 *
 * Los combos se guardan directo en Supabase: no usan Dexie ni el motor de sync.
 */
function CombosSkeleton() {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
      {[0, 1, 2].map((indice) => (
        <li key={indice}>
          <Card className="flex h-full flex-col overflow-hidden">
            <div className="aspect-square w-full animate-pulse bg-surface-2" />
            <div className="space-y-2 p-4">
              <div className="h-4 w-2/3 animate-pulse rounded bg-surface-2" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-surface-2" />
              <div className="h-3 w-5/6 animate-pulse rounded bg-surface-2" />
            </div>
          </Card>
        </li>
      ))}
    </ul>
  );
}

export default function CombosPage() {
  const { rol, planPro, planCodigo, cargando: cargandoAcceso, negocio } = useAcceso();
  const negocioId = negocio.id;
  const { toast } = useToast();
  const [combos, setCombos] = useState<ComboAdmin[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<{ abierto: boolean; combo: ComboAdmin | null }>({
    abierto: false,
    combo: null,
  });
  const [aEliminar, setAEliminar] = useState<ComboAdmin | null>(null);
  const [eliminando, setEliminando] = useState(false);
  const [cambiandoActivo, setCambiandoActivo] = useState<string | null>(null);
  // C5: diagnÃ³stico de la RPC pÃºblica de combos.
  const [avisoVidriera, setAvisoVidriera] = useState<string | null>(null);

  const puedeGestionar = puedeGestionarCombos(rol, planCodigo, planPro);

  const cargar = useCallback(async () => {
    setCargando(true);
    const resultado = await listarCombosNube(negocioId);
    setCargando(false);
    if (!resultado.ok) {
      setError(resultado.error ?? "No pudimos cargar los combos.");
      return;
    }
    setError("");
    setCombos(resultado.combos);
  }, [negocioId]);

  // C5: si la vidriera pÃºblica no puede leer combos, avisarlo en el panel.
  useEffect(() => {
    let activo = true;
    if (!negocio.slug) {
      setAvisoVidriera(null);
      return;
    }
    void consultarCombosPublicos(negocio.slug)
      .then((estado) => {
        if (!activo) return;
        if (estado.estado === "ok") {
          setAvisoVidriera(null);
          return;
        }
        setAvisoVidriera(
          estado.estado === "no_sql"
            ? "La vidriera pÃºblica no encuentra la funciÃ³n de combos. AplicÃ¡ la Fase 58 en Supabase y recargÃ¡ el schema cache (NOTIFY pgrst, 'reload schema')."
            : `La vidriera pÃºblica no responde: ${
                estado.error ?? "revisÃ¡ la Fase 58 y el schema cache de Supabase."
              }`,
        );
      })
      .catch(() => {
        if (activo) {
          setAvisoVidriera("La vidriera pÃºblica no responde. RevisÃ¡ la Fase 58 en Supabase.");
        }
      });
    return () => {
      activo = false;
    };
  }, [negocio.slug]);

  useEffect(() => {
    if (!puedeGestionar) return;
    void cargar();
  }, [cargar, puedeGestionar]);

  // 3.5: deep link `/combos?editar=<id>` para abrir el modal directo.
  const [deepLinkHecho, setDeepLinkHecho] = useState(false);
  useEffect(() => {
    if (deepLinkHecho || combos.length === 0) return;
    const id = new URLSearchParams(window.location.search).get("editar");
    setDeepLinkHecho(true);
    if (!id) return;
    const combo = combos.find((fila) => fila.id === id);
    if (combo) setModal({ abierto: true, combo });
  }, [combos, deepLinkHecho]);

  // A5: mientras el acceso carga no se muestra "Sin permiso".
  if (cargandoAcceso) {
    return (
      <div className="space-y-5 pb-8">
        <PageHeader eyebrow="CatÃ¡logo" title="Combos" backHref="/productos" />
        <ListSkeleton rows={3} />
      </div>
    );
  }

  if (!puedeGestionar) {
    return (
      <SinPermiso
        motivo={
          "Los combos los crean la dueÃ±a o una empleada con permiso de productos, " +
          "y requieren plan Pro, Premium o Founder."
        }
      />
    );
  }

  const confirmarEliminacion = async () => {
    if (!aEliminar) return;
    setEliminando(true);
    const resultado = await eliminarComboNube(aEliminar.id, negocioId);
    setEliminando(false);
    if (!resultado.ok) {
      toast({
        title: "No pudimos eliminar el combo",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    toast({ title: "Combo eliminado", tone: "success" });
    setAEliminar(null);
    void cargar();
  };

  // C2: publicar/ocultar con un clic desde la tarjeta.
  const alternarActivo = async (combo: ComboAdmin) => {
    if (!negocioId) return;
    const publicar = !combo.activo;
    if (publicar && combo.origen === "consulta" && !esAdmin(rol)) {
      toast({
        title: "SÃ³lo la dueÃ±a puede publicar propuestas",
        description:
          "PodÃ©s revisar y editar el borrador; la aprobaciÃ³n final es de la dueÃ±a.",
        tone: "error",
      });
      return;
    }
    setCambiandoActivo(combo.id);
    const resultado =
      publicar && combo.origen === "consulta"
        ? await publicarComboNube(combo.id, negocioId)
        : await cambiarActivoComboNube(combo.id, publicar, negocioId);
    setCambiandoActivo(null);

    if (!resultado.ok) {
      toast({
        title: publicar ? "No pudimos publicar el combo" : "No pudimos ocultarlo",
        description: resultado.error,
        tone: "error",
      });
      return;
    }

    toast({
      title: publicar ? "Combo publicado" : "Combo oculto",
      description: publicar
        ? "Ya aparece en el catÃ¡logo pÃºblico."
        : "DejÃ³ de mostrarse en el catÃ¡logo pÃºblico.",
      tone: "success",
    });
    void cargar();
  };

  return (
    <div className="space-y-5 pb-8">
      <PageHeader
        eyebrow="CatÃ¡logo"
        title="Combos"
        subtitle="AgrupÃ¡ productos con un descuento manual. El catÃ¡logo lo muestra como oferta y la consulta llega por WhatsApp."
        backHref="/productos"
        action={
          <Button
            variant="primary"
            onClick={() => setModal({ abierto: true, combo: null })}
            iconLeft={<Plus className="h-4 w-4" aria-hidden="true" />}
          >
            Nuevo combo
          </Button>
        }
      />

      {avisoVidriera ? (
        <p
          role="status"
          className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-amber"
        >
          {avisoVidriera}
        </p>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger"
        >
          {error}
        </p>
      ) : null}

      {cargando ? (
        <CombosSkeleton />
      ) : combos.length === 0 ? (
        <EmptyState
          icon={Package}
          title="TodavÃ­a no hay combos"
          description="ArmÃ¡ un combo con 2 o mÃ¡s productos y un descuento. Aparece en tu catÃ¡logo pÃºblico."
        />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {combos.map((combo) => (
            <li key={combo.id} className="min-w-0">
              <Card className="flex h-full flex-col">
                {combo.imagenUrl ? (
                  <div className="relative aspect-square w-full overflow-hidden rounded-t-lg bg-surface-2">
                    <ImagenConRespaldo
                      src={combo.imagenUrl}
                      alt=""
                      respaldo={initials(combo.nombre) || "PM"}
                      loading="lazy"
                      className="h-full w-full object-cover"
                      respaldoClassName="flex h-full w-full items-center justify-center font-display text-4xl font-semibold text-ink-3"
                    />
                  </div>
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center rounded-t-lg border-b border-line bg-surface-2 text-ink-3">
                    <Package className="h-8 w-8" strokeWidth={1.5} aria-hidden="true" />
                  </div>
                )}
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="min-w-0 flex-1 truncate font-semibold text-ink">
                      {combo.nombre}
                    </h2>
                    {combo.origen === "consulta" ? (
                      <Badge tone="amber">Propuesta</Badge>
                    ) : null}
                    {!combo.activo ? (
                      <Badge tone="neutral">Oculto</Badge>
                    ) : combo.estado ? (
                      <Badge tone={combo.estado.publicado ? "accent" : "danger"}>
                        {combo.estado.publicado ? "Publicado" : "No visible"}
                      </Badge>
                    ) : (
                      <Badge tone="neutral">Sin verificar</Badge>
                    )}
                    {combo.descuentoPct > 0 ? (
                      <Badge tone="accent">âˆ’{combo.descuentoPct}%</Badge>
                    ) : null}
                  </div>
                  {combo.etiqueta ? (
                    <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">
                      {combo.etiqueta}
                    </p>
                  ) : null}
                  <p className="text-sm text-ink-2">
                    {combo.items.length} producto
                    {combo.items.length === 1 ? "" : "s"} base
                    {combo.estado ? (
                      <span className="text-ink-3">
                        {" "}
                        Â· {combo.estado.itemsDisponibles} disponible
                        {combo.estado.itemsDisponibles === 1 ? "" : "s"}
                      </span>
                    ) : null}
                  </p>
                  {combo.activo && combo.estado && !combo.estado.publicado ? (
                    <p className="text-xs font-medium text-danger">
                      {textoMotivoNoPublicado(combo.estado.motivo)}. Corregilo para
                      que se vea en el catÃ¡logo.
                    </p>
                  ) : null}
                  {!combo.activo ? (
                    <p className="text-xs font-medium text-ink-2">
                      {combo.origen === "consulta" ? esAdmin(rol) ? "Propuesta de consulta: revisÃ¡ stock, precio e imagen y publicala."
                          : "Propuesta de consulta: la dueÃ±a debe aprobarla antes de publicarla."
                        : "El combo estÃ¡ oculto: activalo para publicarlo."}
                    </p>
                  ) : null}
                  <div className="mt-auto flex flex-wrap items-center justify-end gap-1 border-t border-line pt-2">
                    {combo.estado?.publicado && negocio.slug ? (
                      <a
                        href={`/catalogo/${encodeURIComponent(negocio.slug)}#combos`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="focus-ring mr-auto rounded-md px-2 py-1 text-xs font-semibold text-accent hover:underline"
                      >
                        Ver en catÃ¡logo
                      </a>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="mr-auto text-accent"
                        onClick={() => setModal({ abierto: true, combo })}
                      >
                        Corregir
                      </Button>
                    )}
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => void alternarActivo(combo)}
                      disabled={
                        cambiandoActivo === combo.id ||
                        (!combo.activo &&
                          combo.origen === "consulta" &&
                          !esAdmin(rol))
                      }
                      aria-label={
                        combo.activo
                          ? `Ocultar ${combo.nombre}`
                          : `Publicar ${combo.nombre}`
                      }
                      title={combo.activo ? "Ocultar combo" : "Publicar combo"}
                    >
                      {combo.activo ? (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => setModal({ abierto: true, combo })}
                      aria-label={`Editar ${combo.nombre}`}
                      title="Editar combo"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {/* A3: el borrado es sÃ³lo de la dueÃ±a (RLS combos_delete_admin). */}
                    {esAdmin(rol) ? (
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setAEliminar(combo)}
                        aria-label={`Eliminar ${combo.nombre}`}
                        title="Eliminar combo"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <div className="flex justify-center">
        <Link
          href="/productos"
          className={cn(buttonVariants({ variant: "outline", size: "md" }))}
        >
          Volver a productos
        </Link>
      </div>

      {modal.abierto && negocioId ? (
        <ComboModal
          combo={modal.combo}
          negocioId={negocioId}
          onClose={() => setModal({ abierto: false, combo: null })}
          onGuardado={() => void cargar()}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(aEliminar)}
        title="Â¿Eliminar el combo?"
        description={
          aEliminar
            ? `${aEliminar.nombre} deja de mostrarse en el catÃ¡logo. Los productos y las ventas no se tocan.`
            : ""
        }
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        tone="danger"
        loading={eliminando}
        onConfirm={confirmarEliminacion}
        onClose={() => {
          if (!eliminando) setAEliminar(null);
        }}
      />
    </div>
  );
}

