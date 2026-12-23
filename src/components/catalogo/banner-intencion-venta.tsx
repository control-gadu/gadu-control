"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LogIn, ShoppingBag } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Button } from "@/components/ui/button";
import { limpiarEstadoBoveda } from "@/lib/bovedaSesion";
import { consultarAccesoNube, listarNegociosAcceso } from "@/lib/accesoNube";
import {
  cambiarNegocioSeguro,
  type ResultadoCambioNegocio,
} from "@/lib/cambioNegocio";
import { decidirIntencionVenta, negocioCoincide, rolPermiteVenta } from "@/lib/intencionVenta";
import type { NegocioAccesoResumen } from "@/lib/negociosAcceso";
import { prepararBorradoLocal } from "@/lib/limpiezaLocal";
import { guardarNegocioActivo, limpiarNegocioActivo } from "@/lib/negocioActivo";
import { conBloqueoCambioNegocio, hayOtraPestanaActiva } from "@/lib/negocioPestanas";
import { esRefVendedor } from "@/lib/vendedoresNube";
import { urlVenta } from "@/lib/catalogo";

type Estado = "verificando" | "sin-sesion" | "vendedor" | "cambiar" | "otro";

interface CambioPendiente {
  destino: NegocioAccesoResumen;
  usuarioId: string;
  activoId: string | null;
  activoNombre: string | null;
}

function mensajeCambio(resultado: ResultadoCambioNegocio): string {
  if (resultado.motivo === "pendientes") {
    return "Tenés cambios sin sincronizar. Esperá a que termine la sincronización antes de cambiar de negocio.";
  }
  if (resultado.motivo === "no-miembro") {
    return "Ese negocio ya no está entre tus membresías activas.";
  }
  if (resultado.motivo === "otras-pestanas") {
    return "Hay otra pestaña abierta con este negocio. Cerrala antes de cambiar para no perder datos.";
  }
  if (resultado.motivo === "storage") {
    return "No pudimos guardar la preferencia en este dispositivo.";
  }
  return resultado.error ?? "No pudimos cambiar de negocio.";
}

/**
 * Banner de intención de venta de un link ?vender=1.
 *
 * El catálogo público no monta el AccesoProvider completo (un visitante no
 * necesita la libreta), así que leemos el acceso puntualmente. Si el dueño ya
 * tiene el acceso en memoria, se usa; si no, se consulta la nube una vez.
 *
 * Si el link pertenece a otro negocio de la misma cuenta, se ofrece cambiar
 * de negocio y continuar en Nueva venta. El cambio reutiliza la misma purga
 * segura del panel: bloquea si hay cola pendiente u otra pestaña activa.
 */
export function BannerIntencionVenta({
  productoId,
  negocioId,
  negocioSlug,
  clienteId,
  referido,
  cuotas,
  monto,
  cantidad,
  itemsPedido,
  promo,
  promoCuotas,
  promoMonto,
}: {
  productoId: string;
  negocioId: string;
  negocioSlug: string;
  clienteId?: string | null;
  /** Fase 55: link de quien compartió (`?ref=`), para atribuir la venta. */
  referido?: string | null;
  /** Plan acordado que viajó en el link de la consulta (opcional). */
  cuotas?: string | null;
  monto?: string | null;
  /** Cantidad pedida de un único producto (si es mayor a 1). */
  cantidad?: string | null;
  /**
   * Pedido multi-ítem de la vidriera (`items=` del enlace). Cuando viene, la
   * barra apunta a Nueva venta con el carrito actual y no con un solo producto.
   */
  itemsPedido?: ReadonlyArray<{ productoId: string; cantidad: number }> | null;
  promo?: boolean;
  promoCuotas?: string | null;
  promoMonto?: string | null;
}) {
  const router = useRouter();
  const { acceso: accesoEnMemoria } = useAcceso();
  const [estado, setEstado] = useState<Estado>("verificando");
  const [cambio, setCambio] = useState<CambioPendiente | null>(null);
  const [negocios, setNegocios] = useState<NegocioAccesoResumen[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState(false);
  const tabId = useRef(
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random()}`,
  );

  useEffect(() => {
    let activo = true;

    const resolver = async () => {
      setCambio(null);
      setError(null);

      let acceso = accesoEnMemoria;

      if (!acceso) {
        const resultado = await consultarAccesoNube();
        if (!activo) return;
        if (resultado.estado === "sin-sesion") {
          setEstado("sin-sesion");
          return;
        }
        acceso = resultado.acceso;
      }

      if (!acceso) {
        setEstado("otro");
        return;
      }

      if (negocioCoincide(acceso, negocioId, negocioSlug)) {
        setEstado(rolPermiteVenta(acceso.rol) ? "vendedor" : "otro");
        return;
      }

      const lista = await listarNegociosAcceso(acceso.userId);
      if (!activo) return;

      const decision = decidirIntencionVenta({
        activo: acceso,
        negocios: lista,
        negocioId,
        negocioSlug,
      });

      if (decision.estado === "cambiar") {
        setNegocios(lista);
        setCambio({
          destino: decision.destino,
          usuarioId: acceso.userId,
          activoId: acceso.negocioId ?? null,
          activoNombre: acceso.nombreNegocio ?? null,
        });
        setEstado("cambiar");
        return;
      }

      setEstado(decision.estado);
    };

    void resolver();
    return () => {
      activo = false;
    };
  }, [accesoEnMemoria, negocioId, negocioSlug]);

  if (estado === "verificando" || estado === "otro") return null;
  if (estado === "cambiar" && !cambio) return null;

  const planCuotas = Math.trunc(Number(cuotas));
  const planMonto = Number(monto);
  const planValido =
    cuotas != null &&
    monto != null &&
    Number.isInteger(planCuotas) &&
    planCuotas >= 1 &&
    planCuotas <= 48 &&
    Number.isFinite(planMonto) &&
    planMonto > 0;
  const cantidadNum = Math.trunc(Number(cantidad));
  const cantidadValida =
    cantidad != null &&
    Number.isInteger(cantidadNum) &&
    cantidadNum >= 2 &&
    cantidadNum <= 99;

  // Un único producto también entra por la vista de revisión previa.
  const cantidadEfectiva = cantidadValida ? cantidadNum : 1;
  const rutaVentaProducto = `/ventas/nueva?items=${encodeURIComponent(
    `${productoId}:${cantidadEfectiva}`,
  )}${
    clienteId ? `&cliente_id=${encodeURIComponent(clienteId)}` : ""
  }${
    // Fase 55: sólo un uuid válido viaja como origen de la venta.
    referido && esRefVendedor(referido)
      ? `&ref=${encodeURIComponent(referido.trim())}`
      : ""
  }${planValido ? `&cuotas=${planCuotas}&monto=${Math.round(planMonto)}` : ""}`;
  const esPedido = Boolean(itemsPedido && itemsPedido.length > 0);
  const rutaVenta = esPedido
    ? urlVenta({
        items: itemsPedido ?? [],
        referido:
          referido && esRefVendedor(referido) ? referido.trim() : null,
        cuotas: planValido ? planCuotas : null,
        monto: planValido ? planMonto : null,
        promo: promo === true,
        promoCuotas: promoCuotas != null ? Number(promoCuotas) : null,
        promoMonto: promoMonto != null ? Number(promoMonto) : null,
      })
    : rutaVentaProducto;

  const cargar = () => {
    if (estado === "sin-sesion") {
      router.push(`/login?next=${encodeURIComponent(rutaVenta)}`);
      return;
    }
    router.push(rutaVenta);
  };

  const cambiarYCargar = async () => {
    if (!cambio || cambiando) return;

    setCambiando(true);
    setError(null);

    const resultado = await cambiarNegocioSeguro({
      usuarioId: cambio.usuarioId,
      nuevoNegocioId: cambio.destino.negocioId,
      negocioActivo: cambio.activoId,
      negocios: negocios.map((negocio) => ({ negocioId: negocio.negocioId })),
      guardarPreferencia: (id) =>
        guardarNegocioActivo(cambio.usuarioId, id),
      limpiarPreferencia: () => limpiarNegocioActivo(cambio.usuarioId),
      otrasPestanas: hayOtraPestanaActiva(cambio.usuarioId, tabId.current),
      conBloqueo: conBloqueoCambioNegocio,
      prepararPurga: () => prepararBorradoLocal(cambio.usuarioId),
      recargar: () => {
        limpiarEstadoBoveda();
        if (typeof window !== "undefined") {
          window.location.assign(rutaVenta);
        }
      },
    });

    if (!resultado.ok) {
      setCambiando(false);
      setError(mensajeCambio(resultado));
    }
  };

  const destinoNombre = cambio?.destino.nombre?.trim() || "el negocio del link";
  const activoNombre = cambio?.activoNombre?.trim() || "tu negocio activo";

  return (
    <div className="fixed inset-x-3 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[60] mx-auto max-w-2xl sm:inset-x-auto sm:left-1/2 sm:w-[min(42rem,calc(100vw-2rem))] sm:-translate-x-1/2">
      <div className="rounded-2xl border border-white/15 bg-ink p-4 text-paper shadow-2xl sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-surface">
              <ShoppingBag aria-hidden="true" className="h-5 w-5" />
            </span>
            <div>
              <p className="font-display text-lg font-semibold leading-tight">
                {estado === "sin-sesion"
                  ? "Iniciá sesión para cargar esta venta"
                  : estado === "cambiar"
                    ? `Este producto es de ${destinoNombre}`
                    : esPedido
                      ? "Tu pedido está listo para cargar en la app de ventas"
                      : "Estás viendo este producto como vendedor"}
              </p>
              <p className="mt-1 text-sm text-paper/70">
                {estado === "sin-sesion"
                  ? esPedido
                    ? "Después de entrar, el pedido queda precargado en Nueva venta."
                    : "Después de entrar, el producto queda precargado en Nueva venta."
                  : estado === "cambiar"
                    ? `Estás activo en ${activoNombre}. Cambiá de negocio para cargar la venta con ${
                        esPedido ? "el pedido" : "el producto"
                      } ya precargado.`
                    : esPedido
                      ? "Revisá los productos del pedido y continuá en Nueva venta."
                      : "Podés abrir Nueva venta con este producto ya seleccionado."}
              </p>
              {error ? (
                <p
                  role="alert"
                  className="mt-2 rounded-md border border-danger/40 bg-danger-soft/20 px-2.5 py-1.5 text-xs text-paper"
                >
                  {error}
                </p>
              ) : null}
            </div>
          </div>

          <Button
            onClick={() =>
              void (estado === "cambiar" ? cambiarYCargar() : cargar())
            }
            variant="primary"
            loading={cambiando}
            disabled={cambiando}
            className="w-full shrink-0 gap-2 sm:w-auto"
            data-soporte-permitido
          >
            {estado === "sin-sesion" ? (
              <>
                <LogIn aria-hidden="true" className="h-4 w-4" />
                Iniciar sesión
              </>
            ) : estado === "cambiar" ? (
              <>
                Cambiar a {destinoNombre} y cargar venta
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </>
            ) : (
              <>
                {esPedido
                  ? "Ir a la app de ventas"
                  : "Cargar esta venta en el sistema"}
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
