"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Banknote,
  CalendarDays,
  Check,
  Clock,
  MapPin,
  Minus,
  PackagePlus,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  Users,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState } from "@/components/ui/empty-state";
import { ListSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { Avatar } from "@/components/ui/avatar";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { BloqueoCard } from "@/components/suscripcion/BloqueoCard";
import { Monograma } from "@/components/productos/Monograma";
import { ProductoRapidoModal } from "@/components/productos/ProductoRapidoModal";
import { PlanUpgradeModal } from "@/components/suscripcion/PlanProModal";
import {
  limiteProductosDeSuscripcion,
  limiteProductosFallback,
  puedeAgregarProducto,
} from "@/lib/planPro";
import {
  ReciboPreviewModal,
  type ReciboConTipo,
} from "@/components/receipt/ReciboPreviewModal";
import {
  crearVentaACreditoLocal,
  useClientes,
  useProductos,
} from "@/hooks/useData";
import { NuevoClienteModal } from "@/components/clientes/NuevoClienteModal";
import { ClienteDelPedido } from "@/components/ventas/cliente-del-pedido";
import { NuevaVentaCargando } from "@/components/ventas/nueva-venta-cargando";
import { ReservaEncargoModal } from "@/components/ventas/reserva-encargo-modal";
import { RevisionPrecargaVenta } from "@/components/ventas/revision-precarga-venta";
import { UbicacionProductoSheet } from "@/components/ventas/ubicacion-producto-sheet";
import { useReservasEncargo } from "@/hooks/useReservasEncargo";
import {
  calcularPlanCuotas,
  describirVencimientos,
} from "@/lib/cuotasCalculator";
import {
  aplicarReservasCatalogo,
  esUuid,
  planParaVenta,
  precioParaVenta,
} from "@/lib/catalogo";
import {
  estadoReserva,
  stockVisible,
  type ReservaEncargo,
} from "@/lib/reservaEncargo";
import {
  armarRevisionPrecarga,
  dependenciasPrecargaVenta,
  parsearItemsPrecarga,
  planificarCargaRevisionPrecarga,
} from "@/lib/ventaPrecarga";
import { consultarPromosActivas } from "@/lib/promoNube";
import {
  calcularDescuentoPromo,
  type PromoPublica,
} from "@/lib/promoRelampago";
import {
  DATOS_COMPRADOR_VACIO,
  nombreCompletoComprador,
  type DatosComprador,
} from "@/lib/comprador";
import { FRECUENCIAS } from "@/lib/constants";
import { listarEquipo } from "@/lib/negocioNube";
import { formatDateShort, formatMoney, formatPhone } from "@/lib/format";
import type { FrecuenciaCuota, Producto } from "@/types/models";
import type { MiembroEquipo } from "@/lib/negocioNube";

type Modo = "producto" | "prestamo";

interface ItemCarrito {
  productoId: string;
  nombre: string;
  precioUnitario: number;
  cantidad: number;
  /** Precio de lista para poder volver desde la oferta. */
  precioLista?: number;
  /** Precio de la oferta relámpago vigente, si existe. */
  precioPromo?: number | null;
  promoAplicada?: boolean;
}

const PRESTAMO_NOMBRE = "Préstamo de dinero";

const FRECUENCIAS_PLAN = FRECUENCIAS.filter(
  (frecuencia) => frecuencia.value !== "personalizado",
).map((frecuencia) => ({
  value: frecuencia.value,
  label: frecuencia.label,
}));

const NOMBRE_FRECUENCIA: Record<string, string> = {
  diario: "diarias",
  semanal: "semanales",
  quincenal: "quincenales",
  mensual: "mensuales",
};

const INTERESES_RAPIDOS = [0, 10, 15, 20];
const MAX_CUOTAS = 48;

function numeroDe(valor: string): number {
  const numero = Number(valor.replace(",", "."));
  return Number.isFinite(numero) ? numero : 0;
}

function clampCuotas(valor: number): number {
  if (!Number.isFinite(valor)) return 1;
  return Math.min(MAX_CUOTAS, Math.max(1, Math.floor(valor)));
}

function mensajeDeError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return "Revisá que el cliente exista y que el stock siga disponible.";
}

function formatearVencimientoReserva(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "—";
  const dia = String(fecha.getDate()).padStart(2, "0");
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const horas = String(fecha.getHours()).padStart(2, "0");
  const minutos = String(fecha.getMinutes()).padStart(2, "0");
  return `${dia}/${mes} ${horas}:${minutos}`;
}

/** Diagnóstico de latencia: marks best-effort en confirmarVenta (sin PII). */
function marcarVenta(nombre: string): void {
  try {
    if (
      typeof performance !== "undefined" &&
      typeof performance.mark === "function"
    ) {
      performance.mark(nombre);
    }
  } catch {
    /* best-effort: nunca debe romper la venta */
  }
}

export default function NuevaVentaPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const productoIdUrl = searchParams.get("producto_id");
  const clienteIdUrl = searchParams.get("cliente_id");
  // B3: precarga de varios productos, cantidad y plan acordado.
  const itemsUrl = searchParams.get("items");
  const cantidadUrl = Math.trunc(Number(searchParams.get("cantidad")));
  const cuotasUrl = Math.trunc(Number(searchParams.get("cuotas")));
  const montoUrl = Number(searchParams.get("monto"));
  // Fase 55: link que originó la venta (sólo se guarda si es un uuid válido).
  const refUrl = searchParams.get("ref");
  const origenRef = esUuid(refUrl) ? refUrl!.trim() : null;
  const precargaHecha = useRef(false);
  const planPromoAplicado = useRef<string | null>(null);
  const { toast } = useToast();
  // P5 (D2): la dueña puede atribuir la venta a quien la atendió.
  const { acceso, esAdmin, slug, planPro, planCodigo, negocio } = useAcceso();
  const { suscripcion } = useSuscripcion();
  const esFounder =
    suscripcion?.esLifetime === true || suscripcion?.limitesIlimitados === true;
  const limiteFallback = limiteProductosFallback(
    planCodigo,
    planPro,
    suscripcion?.esPruebaPro === true,
  );
  const limiteProductos = suscripcion
    ? limiteProductosDeSuscripcion(suscripcion)
    : limiteFallback;
  const [atendio, setAtendio] = useState<string | null>(null);
  const [equipo, setEquipo] = useState<MiembroEquipo[]>([]);
  const [promosVigentes, setPromosVigentes] = useState<PromoPublica[]>([]);

  useEffect(() => {
    if (!esAdmin) return;
    // Por defecto, la propia dueña. Un `?ref=` sólo se copia a "Atendió"
    // después de comprobar que sea un miembro activo real del equipo.
    setAtendio((actual) => actual ?? acceso?.userId ?? null);
  }, [esAdmin, acceso?.userId]);

  useEffect(() => {
    if (!esAdmin || !origenRef || equipo.length === 0) return;
    if (!equipo.some((miembro) => miembro.usuarioId === origenRef)) return;
    setAtendio((actual) =>
      actual === null || actual === acceso?.userId ? origenRef : actual,
    );
  }, [esAdmin, equipo, origenRef, acceso?.userId]);

  useEffect(() => {
    if (!esAdmin) return;
    let activo = true;
    void listarEquipo()
      .then((resultado) => {
        if (!activo || !resultado.ok) return;
        setEquipo(resultado.miembros.filter((miembro) => miembro.activo));
      })
      .catch(() => undefined);
    return () => {
      activo = false;
    };
  }, [esAdmin]);
  const { clientes, isLoading: cargandoClientes } = useClientes();
  const { productos, isLoading: cargandoProductos } = useProductos();
  const {
    reservas: reservasEncargo,
    vigentes: reservasVigentes,
    convertirReserva,
    liberarReserva,
  } = useReservasEncargo();
  const { bloqueado, motivo, diasRestantes, abrirAviso } = useSuscripcion();

  const [modo, setModo] = useState<Modo>("producto");
  const [paso, setPaso] = useState(1);
  const [modalClienteAbierto, setModalClienteAbierto] = useState(false);
  // Datos que el vendedor pegó/ingresó en esta sesión para este pedido.
  // Nacen vacíos: nunca se precarga un comprador de ejemplo.
  const [datosCompradorPedido, setDatosCompradorPedido] =
    useState<DatosComprador>(DATOS_COMPRADOR_VACIO);
  const [clienteId, setClienteId] = useState("");
  const [buscarCliente, setBuscarCliente] = useState("");
  const [buscarProducto, setBuscarProducto] = useState("");
  const [buscadorProductosAbierto, setBuscadorProductosAbierto] = useState(false);
  const [items, setItems] = useState<ItemCarrito[]>([]);
  const [montoPrestamo, setMontoPrestamo] = useState("");
  const [interes, setInteres] = useState("0");
  const [frecuencia, setFrecuencia] = useState<FrecuenciaCuota>("semanal");
  const [cantidadCuotas, setCantidadCuotas] = useState(4);
  // B3: plan acordado a mano (9/10/12 cuotas con un valor por cuota distinto).
  const [planManual, setPlanManual] = useState(false);
  const [montoManual, setMontoManual] = useState("");
  // E5: aplicar el plan N×M que la clienta vio en el catálogo.
  const [usarPlan, setUsarPlan] = useState(false);
  const [saltarDomingos, setSaltarDomingos] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [productoRapidoAbierto, setProductoRapidoAbierto] = useState(false);
  const [productoParaReservar, setProductoParaReservar] =
    useState<Producto | null>(null);
  const [productoParaUbicacion, setProductoParaUbicacion] =
    useState<Producto | null>(null);
  const [reservasEnVenta, setReservasEnVenta] = useState<string[]>([]);
  // Si la venta ya se creó pero alguna reserva no pudo convertirse, guardamos
  // la venta y los ids fallidos para reintentar sin volver a registrar la venta.
  const [conversionPendiente, setConversionPendiente] = useState<{
    ventaId: string;
    ids: string[];
  } | null>(null);
  const [reintentandoReservas, setReintentandoReservas] = useState(false);
  const [planProAbierto, setPlanProAbierto] = useState(false);
  const [fechaInicio] = useState(() => new Date());

  // Plan Gratis: el alta rápida de producto también respeta el tope de 30.
  const abrirProductoRapido = () => {
    if (!puedeAgregarProducto(limiteProductos, productos.length)) {
      setPlanProAbierto(true);
      return;
    }
    setProductoRapidoAbierto(true);
  };

  // Comprobante de la venta recién creada (boleta inicial).
  const [reciboVenta, setReciboVenta] = useState<ReciboConTipo | null>(null);

  const esPrestamo = modo === "prestamo";
  const ventaEnfocada =
    Boolean(productoIdUrl) && !itemsUrl && !buscadorProductosAbierto;
  const interesNumero = Math.min(999, Math.max(0, numeroDe(interes)));

  const cliente = useMemo(
    () => clientes.find((c) => c.id === clienteId),
    [clientes, clienteId],
  );

  // Stock visible = stock real menos reservas por encargo vigentes. Las
  // reservas marcadas "usar en la venta" vuelven a sumarse para poder vender
  // justamente esas unidades; al confirmar se convierten en venta.
  const reservasSeleccionadasPorProducto = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const id of reservasEnVenta) {
      const reserva = reservasEncargo.find((fila) => fila.id === id);
      if (!reserva || estadoReserva(reserva) !== "vigente") continue;
      const cantidad = Number.isFinite(reserva.cantidad)
        ? Math.max(0, Math.trunc(reserva.cantidad))
        : 0;
      mapa.set(
        reserva.producto_id,
        (mapa.get(reserva.producto_id) ?? 0) + cantidad,
      );
    }
    return mapa;
  }, [reservasEnVenta, reservasEncargo]);

  const stockVisiblePorProducto = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const producto of productos) {
      mapa.set(producto.id, stockVisible(producto, reservasEncargo));
    }
    return mapa;
  }, [productos, reservasEncargo]);

  const productosConStockVisible = useMemo(
    () => aplicarReservasCatalogo(productos, reservasEncargo),
    [productos, reservasEncargo],
  );

  const productosParaVenta = useMemo(
    () =>
      productosConStockVisible.map((producto) => ({
        ...producto,
        stock_actual:
          producto.stock_actual +
          (reservasSeleccionadasPorProducto.get(producto.id) ?? 0),
      })),
    [productosConStockVisible, reservasSeleccionadasPorProducto],
  );

  const productoPorId = useMemo(
    () =>
      new Map(
        productosParaVenta.map((producto) => [producto.id, producto] as const),
      ),
    [productosParaVenta],
  );

  // Si una reserva se vence (o su producto sale del carrito) se desmarca para
  // no convertir en venta algo que ya no se está vendiendo.
  useEffect(() => {
    setReservasEnVenta((actuales) => {
      if (actuales.length === 0) return actuales;
      const idsEnCarrito = new Set(items.map((item) => item.productoId));
      const siguientes = actuales.filter((id) => {
        const reserva = reservasEncargo.find((fila) => fila.id === id);
        return (
          reserva !== undefined &&
          estadoReserva(reserva) === "vigente" &&
          idsEnCarrito.has(reserva.producto_id)
        );
      });
      return siguientes.length === actuales.length ? actuales : siguientes;
    });
  }, [items, reservasEncargo]);
  const promosPorProducto = useMemo(
    () =>
      new Map(
        promosVigentes.map((promo) => [promo.producto.id, promo] as const),
      ),
    [promosVigentes],
  );

  useEffect(() => {
    if (!slug) return;
    let activo = true;
    void consultarPromosActivas(slug)
      .then((resultado) => {
        if (!activo || resultado.estado !== "ok") return;
        setPromosVigentes(
          resultado.promos.filter(
            (promo) => new Date(promo.terminaEn).getTime() > Date.now(),
          ),
        );
      })
      .catch(() => undefined);
    return () => {
      activo = false;
    };
  }, [slug]);

  const precioOfertaDe = useCallback(
    (producto: Producto): number | null => {
      const promo = promosPorProducto.get(producto.id);
      if (!promo) return null;
      const descuento = calcularDescuentoPromo(
        producto.precio_venta,
        promo.descuentoPorcentaje,
        promo.precioPromocional,
      );
      if (!descuento) return null;
      const lista = precioParaVenta(producto);
      return descuento.promocional < lista ? descuento.promocional : null;
    },
    [promosPorProducto],
  );

  useEffect(() => {
    if (promosVigentes.length === 0) return;
    setItems((actuales) =>
      actuales.map((item) => {
        const producto = productoPorId.get(item.productoId);
        if (!producto) return item;
        const lista = item.precioLista ?? precioParaVenta(producto);
        const promocional = precioOfertaDe(producto);
        if (promocional == null || item.precioPromo != null) return item;
        return {
          ...item,
          precioLista: lista,
          precioPromo: promocional,
          promoAplicada: true,
          precioUnitario: promocional,
        };
      }),
    );
  }, [precioOfertaDe, productoPorId, promosVigentes.length]);

  const promoDelPlan = useMemo(() => {
    if (items.length !== 1) return null;
    const promo = promosPorProducto.get(items[0].productoId);
    return promo?.cuotasCantidad && promo.montoCuota ? promo : null;
  }, [items, promosPorProducto]);

  useEffect(() => {
    if (!promoDelPlan || planPromoAplicado.current === promoDelPlan.producto.id) {
      return;
    }
    planPromoAplicado.current = promoDelPlan.producto.id;
    setCantidadCuotas(clampCuotas(promoDelPlan.cuotasCantidad ?? 1));
    setPlanManual(true);
    setMontoManual(String(promoDelPlan.montoCuota ?? ""));
    setUsarPlan(false);
  }, [promoDelPlan]);

  const quitarPlanPromo = () => {
    planPromoAplicado.current = null;
    setPlanManual(false);
    setMontoManual("");
  };

  const alternarPrecioPromo = (productoId: string) => {
    setItems((actuales) =>
      actuales.map((item) => {
        if (item.productoId !== productoId || item.precioPromo == null) {
          return item;
        }
        const aplicar = !item.promoAplicada;
        return {
          ...item,
          promoAplicada: aplicar,
          precioUnitario: aplicar
            ? item.precioPromo
            : (item.precioLista ?? item.precioUnitario),
        };
      }),
    );
  };

  // Fase 33 / B3: deep link desde el catálogo. Precarga una sola vez los
  // productos (uno o varios) y, si viene, el cliente. No pisa un carrito
  // que ya exista.
  const itemsUrlParseo = useMemo(
    () => parsearItemsPrecarga(itemsUrl),
    [itemsUrl],
  );
  const itemsUrlPrecarga = itemsUrlParseo.items;

  // R1/R2: vista previa de los productos del enlace `?items=`. Se calcula en
  // vivo (stock visible + reservas) y no toca el carrito hasta "Cargar venta".
  const revisionPrecarga = useMemo(
    () =>
      armarRevisionPrecarga({
        items: itemsUrlPrecarga,
        productos,
        reservas: reservasEncargo,
        precioUnitarioDe: (producto) =>
          precioOfertaDe(producto) ?? precioParaVenta(producto),
      }),
    [itemsUrlPrecarga, productos, reservasEncargo, precioOfertaDe],
  );

  const dependenciasPrecarga = useMemo(
    () =>
      dependenciasPrecargaVenta({
        clienteIdUrl,
        productoIdUrl,
        cantidadItemsPrecargados: itemsUrlPrecarga.length,
      }),
    [clienteIdUrl, productoIdUrl, itemsUrlPrecarga.length],
  );
  const [precargaLista, setPrecargaLista] = useState(
    !dependenciasPrecarga.hay,
  );
  const [revisionPendiente, setRevisionPendiente] = useState(false);

  useEffect(() => {
    if (precargaHecha.current) return;

    if (!dependenciasPrecarga.hay) {
      precargaHecha.current = true;
      setPrecargaLista(true);
      return;
    }
    if (
      (dependenciasPrecarga.clientes && cargandoClientes) ||
      (dependenciasPrecarga.productos && cargandoProductos)
    ) {
      return;
    }

    const clienteValido = clienteIdUrl
      ? clientes.find((fila) => fila.id === clienteIdUrl)
      : null;

    if (clienteValido) setClienteId(clienteValido.id);

    // Las reservas no bloquean la revisión: si Dexie tarda, se calcula con
    // lo disponible y `revisionPrecarga` se recalcula en vivo cuando llegan.

    // R2: con `?items=` no se puebla el carrito todavía. Primero se muestra
    // la vista de revisión; "Cargar venta" es la que aplica el pedido.
    if (itemsUrlPrecarga.length > 0) {
      setRevisionPendiente(true);
      precargaHecha.current = true;
      setPrecargaLista(true);
      return;
    }

    // B3: items=<id>:<qty>,… o producto_id (+cantidad).
    const pedidos =
      itemsUrlPrecarga.length > 0
        ? itemsUrlPrecarga
        : productoIdUrl
          ? [{ productoId: productoIdUrl, cantidad: cantidadUrl > 0 ? cantidadUrl : 1 }]
          : [];

    const nuevos: ItemCarrito[] = [];
    for (const pedido of pedidos) {
      const producto = productosParaVenta.find(
        (fila) => fila.id === pedido.productoId,
      );
      if (!producto || producto.stock_actual <= 0) continue;
      nuevos.push({
        productoId: producto.id,
        nombre: producto.nombre,
        // E5: lo que la clienta vio en el catálogo (oferta si hay).
        precioUnitario: precioParaVenta(producto),
        cantidad: Math.min(
          Math.max(1, pedido.cantidad),
          producto.stock_actual,
          99,
        ),
      });
    }

    if (nuevos.length > 0) {
      setItems((previos) => (previos.length > 0 ? previos : nuevos));
      toast({
        title:
          nuevos.length === 1 ? "Producto precargado" : "Productos precargados",
        description:
          nuevos.length === 1
            ? `${nuevos[0].nombre} ya está en el carrito.`
            : `${nuevos.length} productos ya están en el carrito.`,
        tone: "success",
      });
    } else if (pedidos.length > 0) {
      toast({
        title: "No encontramos el producto",
        description:
          "Puede estar sin stock, dado de baja o no pertenecer a tu catálogo.",
        tone: "error",
      });
    }

    // B3: si el link trae un plan acordado, se precarga editable.
    if (
      !esPrestamo &&
      cuotasUrl >= 1 &&
      cuotasUrl <= 48 &&
      Number.isFinite(montoUrl) &&
      montoUrl > 0
    ) {
      setPlanManual(true);
      setCantidadCuotas(clampCuotas(cuotasUrl));
      setMontoManual(String(Math.round(montoUrl)));
      setUsarPlan(false);
    } else if (nuevos.length === 1 && nuevos[0].cantidad === 1) {
      const producto = productosParaVenta.find(
        (fila) => fila.id === nuevos[0].productoId,
      );
      if (producto && planParaVenta(producto)) setUsarPlan(true);
    }

    if (clienteValido) setPaso(2);
    else setPaso(1);
    precargaHecha.current = true;
    setPrecargaLista(true);
  }, [
    cargandoClientes,
    cargandoProductos,
    dependenciasPrecarga,
    clienteIdUrl,
    clientes,
    productoIdUrl,
    productosParaVenta,
    toast,
    itemsUrlPrecarga,
    cantidadUrl,
    cuotasUrl,
    montoUrl,
    esPrestamo,
  ]);

  // R2/R3: recién acá, al tocar "Cargar venta", se puebla el carrito. El
  // faltante que cubren reservas vigentes se agrega a `reservasEnVenta` para
  // que el stock visible alcance; al confirmar, esas reservas se convierten.
  const cargarRevisionPrecarga = () => {
    const plan = planificarCargaRevisionPrecarga({
      lineas: revisionPrecarga.lineas,
      reservas: reservasVigentes,
    });

    const nuevos: ItemCarrito[] = [];
    for (const item of plan.items) {
      const producto = productoPorId.get(item.productoId);
      if (!producto) continue;
      nuevos.push({
        productoId: producto.id,
        nombre: producto.nombre,
        precioUnitario: precioOfertaDe(producto) ?? precioParaVenta(producto),
        cantidad: item.cantidad,
      });
    }

    if (plan.reservasEnVenta.length > 0) {
      setReservasEnVenta((actuales) => {
        const siguientes = new Set(actuales);
        for (const id of plan.reservasEnVenta) siguientes.add(id);
        return Array.from(siguientes);
      });
    }

    if (nuevos.length > 0) {
      setItems((previos) => (previos.length > 0 ? previos : nuevos));
      toast({
        title:
          nuevos.length === 1 ? "Producto precargado" : "Productos precargados",
        description:
          nuevos.length === 1
            ? `${nuevos[0].nombre} ya está en el carrito.`
            : `${nuevos.length} productos ya están en el carrito.`,
        tone: "success",
      });
    } else {
      toast({
        title: "No hay productos disponibles",
        description:
          "Revisá el stock visible o reservá por encargo antes de cargar la venta.",
        tone: "error",
      });
    }

    // B3: si el link trae un plan acordado, se precarga editable.
    if (
      !esPrestamo &&
      cuotasUrl >= 1 &&
      cuotasUrl <= 48 &&
      Number.isFinite(montoUrl) &&
      montoUrl > 0
    ) {
      setPlanManual(true);
      setCantidadCuotas(clampCuotas(cuotasUrl));
      setMontoManual(String(Math.round(montoUrl)));
      setUsarPlan(false);
    } else if (nuevos.length === 1 && nuevos[0].cantidad === 1) {
      const producto = productoPorId.get(nuevos[0].productoId);
      if (producto && planParaVenta(producto)) setUsarPlan(true);
    }

    setRevisionPendiente(false);
    setPaso(clienteId ? 2 : 1);
  };

  // Fase 172 / WhatsApp: aplica al carrito los productos detectados al pegar
  // un mensaje. Ya vienen emparejados por la UI contra el catálogo; acá se
  // validan contra el catálogo vivo (stock/tope) y se fusionan con el carrito.
  const aplicarProductosDetectados = (
    detectados: ReadonlyArray<{ productoId: string; cantidad: number }>,
  ) => {
    const agregar: ItemCarrito[] = [];
    for (const detectado of detectados) {
      const producto = productoPorId.get(detectado.productoId);
      if (!producto) continue;
      const stock = Math.max(0, Math.trunc(Number(producto.stock_actual) || 0));
      if (stock <= 0) continue;
      const cantidad = Math.min(
        Math.max(1, Math.trunc(Number(detectado.cantidad) || 1)),
        stock,
        99,
      );
      agregar.push({
        productoId: producto.id,
        nombre: producto.nombre,
        precioUnitario: precioOfertaDe(producto) ?? precioParaVenta(producto),
        cantidad,
      });
    }

    if (agregar.length === 0) {
      toast({
        title: "No hay productos para aplicar",
        description:
          "Los productos detectados no están en tu catálogo o no tienen stock visible.",
        tone: "info",
      });
      return;
    }

    const porId = new Map(agregar.map((item) => [item.productoId, item]));
    setItems((previos) => {
      const mapa = new Map(previos.map((item) => [item.productoId, item]));
      for (const [id, item] of porId) {
        const existente = mapa.get(id);
        if (existente) {
          mapa.set(id, {
            ...existente,
            cantidad: Math.min(99, existente.cantidad + item.cantidad),
          });
        } else {
          mapa.set(id, item);
        }
      }
      return Array.from(mapa.values()).slice(0, 20);
    });
    setRevisionPendiente(false);
    setPaso(clienteId ? 2 : 1);
    toast({
      title:
        agregar.length === 1
          ? "Producto aplicado al pedido"
          : `${agregar.length} productos aplicados al pedido`,
      description: "Revisá las cantidades y continuá con la venta.",
      tone: "success",
    });
  };

  const descartarRevisionPrecarga = () => {
    setRevisionPendiente(false);
    setReservasEnVenta([]);
    setPaso(1);
  };

  // Único camino para consolidar un cliente en el pedido (elegido, creado en
  // un toque o desde el alta rápida): limpia los datos de sesión para que el
  // comprador anterior no se arrastre al próximo alta.
  const clienteListoDelPedido = (cliente: { id: string }) => {
    setClienteId(cliente.id);
    setBuscarCliente("");
    setDatosCompradorPedido(DATOS_COMPRADOR_VACIO);
    if (items.length > 0) setPaso(2);
  };

  const subtotalProductos = useMemo(
    () =>
      items.reduce((total, item) => total + item.precioUnitario * item.cantidad, 0),
    [items],
  );

  // En un préstamo el "monto base" es la plata prestada; en una venta, el
  // subtotal de los productos.
  const base = esPrestamo
    ? Math.max(0, numeroDe(montoPrestamo))
    : subtotalProductos;

  // E5: plan del producto cuando la venta tiene un solo ítem (1 unidad) con
  // plan propio. Con más cantidad, el total del plan ya no representa la venta.
  const planProducto = useMemo(() => {
    if (esPrestamo || items.length !== 1) return null;
    if ((items[0]?.cantidad ?? 0) !== 1) return null;
    const producto = productos.find((fila) => fila.id === items[0]?.productoId);
    return producto ? planParaVenta(producto) : null;
  }, [esPrestamo, items, productos]);

  const planActivo = Boolean(usarPlan && planProducto && !planManual);
  const promoDelItem = useMemo(
    () =>
      items.length === 1
        ? (promosPorProducto.get(items[0].productoId) ?? null)
        : null,
    [items, promosPorProducto],
  );
  const planListaConPromoContado = Boolean(
    planActivo &&
      planProducto &&
      promoDelItem &&
      !(promoDelItem.cuotasCantidad && promoDelItem.montoCuota),
  );
  const montoManualNumero = numeroDe(montoManual);

  // Si cambia el carrito y el plan deja de aplicar, se desactiva solo.
  useEffect(() => {
    if (!planProducto) setUsarPlan(false);
  }, [planProducto]);

  const total = useMemo(() => {
    if (planManual && montoManualNumero > 0) {
      return Math.round(montoManualNumero * cantidadCuotas);
    }
    if (planActivo && planProducto) return planProducto.total;
    return base <= 0 ? 0 : Math.round(base * (1 + interesNumero / 100));
  }, [
    base,
    interesNumero,
    planActivo,
    planManual,
    montoManualNumero,
    cantidadCuotas,
    planProducto,
  ]);

  // Con el plan aplicado mandan sus cuotas (N), no el selector manual.
  const cuotasDelPlan =
    planActivo && planProducto ? planProducto.cantidad : cantidadCuotas;

  const cuotas = useMemo(
    () =>
      calcularPlanCuotas({
        total,
        cantidadCuotas: cuotasDelPlan,
        frecuencia,
        saltarDomingos,
        fechaInicio,
      }),
    [total, cuotasDelPlan, frecuencia, saltarDomingos, fechaInicio],
  );

  const aplicarPlan = () => {
    if (!planProducto) return;
    setUsarPlan(true);
    setCantidadCuotas(clampCuotas(planProducto.cantidad));
  };

  const descripcionVencimientos = useMemo(
    () =>
      cuotas.length > 0
        ? describirVencimientos(cuotas, frecuencia, { saltarDomingos })
        : "",
    [cuotas, frecuencia, saltarDomingos],
  );

  const montoCuotaReferencia = cuotas[0]?.monto ?? 0;
  const cuotasParejas = cuotas.every(
    (cuota) => cuota.monto === montoCuotaReferencia,
  );

  const clientesFiltrados = useMemo(() => {
    const termino = buscarCliente.trim().toLowerCase();
    if (!termino) return clientes;
    return clientes.filter(
      (c) =>
        c.nombre.toLowerCase().includes(termino) ||
        (c.telefono ?? "").toLowerCase().includes(termino),
    );
  }, [clientes, buscarCliente]);

  const productosFiltrados = useMemo(() => {
    const termino = buscarProducto.trim().toLowerCase();
    if (!termino) return productosParaVenta;
    return productosParaVenta.filter(
      (p) =>
        p.nombre.toLowerCase().includes(termino) ||
        p.categoria.toLowerCase().includes(termino),
    );
  }, [productosParaVenta, buscarProducto]);

  const hayProblemaStock = esPrestamo
    ? false
    : items.some((item) => {
        const producto = productoPorId.get(item.productoId);
        return producto ? item.cantidad > producto.stock_actual : false;
      });

  // Antes de confirmar, cada reserva marcada debe seguir vigente y tener
  // una línea de venta que cubra su cantidad. Si hay varias reservas del
  // mismo producto se suman; así no se convierte de más ni se libera stock
  // ajeno sin querer.
  const problemaReservasEnVenta = useMemo(() => {
    if (esPrestamo || reservasEnVenta.length === 0) return null;
    const reservadoPorProducto = new Map<string, number>();
    for (const id of reservasEnVenta) {
      const reserva = reservasEncargo.find((fila) => fila.id === id);
      if (!reserva) {
        return "Una reserva seleccionada ya no existe. Volvé a elegirla o liberala para continuar.";
      }
      if (estadoReserva(reserva) !== "vigente") {
        return "Una reserva seleccionada ya no está vigente. Actualizá la selección para continuar.";
      }
      const cantidad = Math.max(1, Math.trunc(Number(reserva.cantidad) || 1));
      reservadoPorProducto.set(
        reserva.producto_id,
        (reservadoPorProducto.get(reserva.producto_id) ?? 0) + cantidad,
      );
    }
    for (const [productoId, cantidadReservada] of reservadoPorProducto) {
      const linea = items.find((item) => item.productoId === productoId);
      const nombre = productoPorId.get(productoId)?.nombre ?? "un producto";
      if (!linea || linea.cantidad <= 0) {
        return `La reserva de ${nombre} ya no tiene una línea en la venta. Volvé a agregar el producto o liberá la reserva para continuar.`;
      }
      if (linea.cantidad < cantidadReservada) {
        return `En esta venta hay ${linea.cantidad} unidad${linea.cantidad === 1 ? "" : "es"} de ${nombre}, pero las reservas seleccionadas suman ${cantidadReservada}. Ajustá la cantidad o liberá la reserva para continuar.`;
      }
    }
    return null;
  }, [esPrestamo, reservasEnVenta, reservasEncargo, items, productoPorId]);

  const puedeContinuarPaso2 = esPrestamo
    ? base > 0
    : items.length > 0 && !hayProblemaStock;

  const puedeConfirmar =
    Boolean(clienteId) &&
    base > 0 &&
    total > 0 &&
    cuotas.length > 0 &&
    !hayProblemaStock &&
    !conversionPendiente &&
    !problemaReservasEnVenta;

  const motivoNoConfirmar = (() => {
    if (!clienteId) return "Elegí un cliente en el Paso 1.";
    if (!esPrestamo && items.length === 0) {
      return "Agregá al menos un producto a la venta.";
    }
    if (!esPrestamo && hayProblemaStock) {
      return "Revisá el stock: hay cantidades por encima de lo disponible.";
    }
    if (conversionPendiente) {
      return "Terminá de convertir las reservas pendientes antes de registrar otra venta.";
    }
    if (!esPrestamo && problemaReservasEnVenta) {
      return problemaReservasEnVenta;
    }
    if (base <= 0) {
      return esPrestamo
        ? "Ingresá el monto del préstamo."
        : "El monto de la venta debe ser mayor a cero.";
    }
    if (total <= 0 || cuotas.length === 0) {
      return "Completá el plan de cuotas para poder confirmar.";
    }
    return null;
  })();

  const PASOS = [
    { numero: 1, label: "Cliente" },
    { numero: 2, label: esPrestamo ? "Préstamo" : "Productos" },
    { numero: 3, label: "Plan" },
  ] as const;

  const cambiarModo = (nuevo: Modo) => {
    if (nuevo === modo) return;
    setModo(nuevo);
    setPaso(1);
  };

  const irAPaso = (destino: number) => {
    if (destino === 1) {
      setPaso(1);
      return;
    }
    if (destino === 2 && clienteId) {
      setPaso(2);
      return;
    }
    if (destino === 3 && clienteId && puedeContinuarPaso2) setPaso(3);
  };

  const agregarProducto = (producto: Producto) => {
    // El stock que manda es el visible (real - reservas vigentes + las
    // reservas marcadas para esta venta), no el stock_actual crudo.
    const disponible =
      productoPorId.get(producto.id)?.stock_actual ?? producto.stock_actual;
    if (disponible <= 0) return;

    setItems((previos) => {
      const existente = previos.find((item) => item.productoId === producto.id);

      if (existente) {
        if (existente.cantidad >= disponible) return previos;
        return previos.map((item) =>
          item.productoId === producto.id
            ? { ...item, cantidad: item.cantidad + 1 }
            : item,
        );
      }

      return [
        ...previos,
        {
          productoId: producto.id,
          nombre: producto.nombre,
          // E5: la venta usa el precio vigente del catálogo.
          // Fase 76: si hay oferta relámpago, arranca aplicada y se puede alternar.
          precioUnitario: precioOfertaDe(producto) ?? precioParaVenta(producto),
          precioLista: precioParaVenta(producto),
          precioPromo: precioOfertaDe(producto),
          promoAplicada: precioOfertaDe(producto) != null,
          cantidad: 1,
        },
      ];
    });
  };

  /** Producto creado desde el alta express: se agrega solo a la venta. */
  const alCrearProducto = (producto: Producto) => {
    setBuscarProducto("");
    if (producto.stock_actual <= 0) {
      toast({
        title: "Producto sin stock",
        description:
          "Se guardó en el catálogo, pero cargale stock para poder venderlo.",
        tone: "info",
      });
      return;
    }
    agregarProducto(producto);
  };

  const cambiarCantidad = (productoId: string, delta: number) => {
    setItems((previos) =>
      previos.flatMap((item) => {
        if (item.productoId !== productoId) return [item];
        const producto = productoPorId.get(productoId);
        const maximo = producto ? producto.stock_actual : item.cantidad;
        const cantidad = Math.min(maximo, item.cantidad + delta);
        return cantidad <= 0 ? [] : [{ ...item, cantidad }];
      }),
    );
  };

  const quitarProducto = (productoId: string) => {
    setItems((previos) => previos.filter((item) => item.productoId !== productoId));
    setReservasEnVenta((actuales) => actuales.filter((id) => {
      const reserva = reservasEncargo.find((fila) => fila.id === id);
      return reserva ? reserva.producto_id !== productoId : false;
    }));
  };

  /** Suma a la venta las unidades de una reserva por encargo vigente. */
  const usarReservaEnVenta = (reserva: ReservaEncargo) => {
    if (estadoReserva(reserva) !== "vigente") return;
    if (reservasEnVenta.includes(reserva.id)) return;

    const producto = productoPorId.get(reserva.producto_id);
    if (!producto) {
      toast({
        title: "Producto no disponible",
        description: "El producto de esta reserva ya no está en tu catálogo.",
        tone: "error",
      });
      return;
    }

    const cantidadReserva = Math.max(
      1,
      Math.trunc(Number(reserva.cantidad) || 1),
    );
    const limite = producto.stock_actual + cantidadReserva;

    setReservasEnVenta((actuales) =>
      actuales.includes(reserva.id) ? actuales : [...actuales, reserva.id],
    );
    setItems((previos) => {
      const existente = previos.find(
        (item) => item.productoId === reserva.producto_id,
      );
      if (existente) {
        const cantidad = Math.min(limite, existente.cantidad + cantidadReserva);
        return previos.map((item) =>
          item.productoId === reserva.producto_id
            ? { ...item, cantidad }
            : item,
        );
      }
      return [
        ...previos,
        {
          productoId: producto.id,
          nombre: producto.nombre,
          precioUnitario: precioOfertaDe(producto) ?? precioParaVenta(producto),
          precioLista: precioParaVenta(producto),
          precioPromo: precioOfertaDe(producto),
          promoAplicada: precioOfertaDe(producto) != null,
          cantidad: Math.min(limite, cantidadReserva),
        },
      ];
    });

    toast({
      title: "Reserva lista para la venta",
      description: `${producto.nombre} · al confirmar la venta, la reserva se convierte en venta.`,
      tone: "info",
    });
  };

  const liberarReservaDesdeVenta = async (reserva: ReservaEncargo) => {
    const liberada = await liberarReserva(reserva.id);
    if (!liberada) {
      toast({
        title: "No pudimos liberar la reserva",
        description: "Probá de nuevo en unos segundos.",
        tone: "error",
      });
      return;
    }
    setReservasEnVenta((actuales) =>
      actuales.filter((id) => id !== reserva.id),
    );
    toast({
      title: "Reserva liberada",
      description: "El stock visible vuelve a estar disponible.",
      tone: "success",
    });
  };

  const confirmarVenta = async () => {
    if (enviando) return;
    if (problemaReservasEnVenta) {
      toast({
        title: "Revisá las reservas de esta venta",
        description: problemaReservasEnVenta,
        tone: "error",
      });
      return;
    }
    if (!puedeConfirmar || conversionPendiente) return;

    marcarVenta("venta:confirmar:inicio");
    setEnviando(true);
    try {
      const conceptos = esPrestamo
        ? [
            {
              productoId: null,
              nombreProducto: PRESTAMO_NOMBRE,
              cantidad: 1,
              precioUnitario: base,
            },
          ]
        : items.map((item) => ({
            productoId: item.productoId as string | null,
            nombreProducto: item.nombre,
            cantidad: item.cantidad,
            precioUnitario: item.precioUnitario,
          }));

      const notas = esPrestamo
        ? `${PRESTAMO_NOMBRE}${interesNumero > 0 ? ` · interés ${interesNumero}%` : ""}`
        : items.map((item) => `${item.nombre} (${item.cantidad} unid)`).join(", ");

      const ventaCreada = await crearVentaACreditoLocal({
        clienteId,
        items: conceptos,
        frecuencia,
        cuotas,
        notas,
        // P1.6: "Atendió" es referencia interna; el link `?ref=` conserva su
        // atribución y comisión por separado.
        atendioId:
          esAdmin &&
          esUuid(atendio) &&
          (atendio === acceso?.userId ||
            equipo.some((miembro) => miembro.usuarioId === atendio))
            ? atendio
            : null,
        origenRef,
        userId: acceso?.userId ?? undefined,
      });
      marcarVenta("venta:local:fin");

      // Las reservas marcadas "usar en la venta" pasan a convertidas: la venta
      // ya descontó el stock real y, si siguieran vigentes, se descontarían
      // dos veces del stock visible.
      if (!esPrestamo && reservasEnVenta.length > 0) {
        const productosVendidos = new Set(
          conceptos
            .map((concepto) => concepto.productoId)
            .filter((id): id is string => Boolean(id)),
        );
        const aConvertir: ReservaEncargo[] = [];
        for (const id of reservasEnVenta) {
          const reserva = reservasEncargo.find((fila) => fila.id === id);
          if (
            reserva &&
            productosVendidos.has(reserva.producto_id) &&
            estadoReserva(reserva) === "vigente"
          ) {
            aConvertir.push(reserva);
          }
        }
        const fallidas: string[] = [];
        for (const reserva of aConvertir) {
          const convertida = await convertirReserva(reserva.id, ventaCreada.venta.id);
          if (!convertida) fallidas.push(reserva.id);
        }
        if (fallidas.length > 0) {
          // La venta ya existe y descontó stock real. No soltamos las
          // reservas fallidas: si quedaran vigentes descontarían dos veces el
          // stock visible. Se reintenta la conversión sin recrear la venta.
          setConversionPendiente({
            ventaId: ventaCreada.venta.id,
            ids: fallidas,
          });
          setReservasEnVenta(fallidas);
          toast({
            title: "Venta registrada, con reservas pendientes",
            description: `No pudimos convertir ${fallidas.length} reserva${fallidas.length === 1 ? "" : "s"}. Cerrá la boleta y tocá “Reintentar conversión”.`,
            tone: "error",
            duration: 9000,
          });
        } else {
          setConversionPendiente(null);
          setReservasEnVenta([]);
        }
      }
      marcarVenta("venta:reservas:fin");

      toast({
        title: esPrestamo ? "Préstamo registrado" : "Venta registrada",
        description: `${cliente?.nombre ?? "El cliente"} · ${formatMoney(total)} en ${cuotasDelPlan} ${
          NOMBRE_FRECUENCIA[frecuencia] ?? "cuotas"
        }.`,
        tone: "success",
      });

      // Boleta inicial: se genera en el momento y se ofrece compartir.
      const detalle = conceptos.map((c) => c.nombreProducto).join(", ");
      const datosBoleta: ReciboConTipo = {
        tipo: "venta_inicial",
        nombreNegocio: "GADU Control",
        clienteNombre: cliente?.nombre ?? "Cliente",
        clienteTelefono: cliente?.telefono ?? null,
        comprobanteId: `VENTA-${Date.now().toString(36).toUpperCase()}`,
        montoPagado: 0,
        fechaPago: new Date(),
        metodoPago: esPrestamo ? "PRÉSTAMO" : "CRÉDITO",
        producto: detalle || PRESTAMO_NOMBRE,
        totalVenta: total,
        numeroCuota: 1,
        totalCuotas: cuotasDelPlan,
        cuotas: cuotas.map((cuota) => ({
          numero: cuota.numeroCuota,
          monto: cuota.monto,
          fecha_vencimiento: cuota.fechaVencimiento,
        })),
      };

      marcarVenta("venta:recibo:set");
      setReciboVenta(datosBoleta);
    } catch (error) {
      const mensaje = mensajeDeError(error);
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
        title: esPrestamo
          ? "No pudimos registrar el préstamo"
          : "No pudimos registrar la venta",
        description: mensaje,
        tone: "error",
      });
    } finally {
      setEnviando(false);
    }
  };

  const reintentarConversionReservas = async () => {
    if (!conversionPendiente || reintentandoReservas) return;
    setReintentandoReservas(true);
    const fallidas: string[] = [];
    try {
      for (const id of conversionPendiente.ids) {
        const reserva = reservasEncargo.find((fila) => fila.id === id);
        // Otra pestaña pudo convertirla o vencerla mientras tanto: ya no
        // descuenta stock visible, así que no hace falta volver a convertirla.
        if (!reserva || reserva.estado === "convertida") continue;
        if (estadoReserva(reserva) !== "vigente") continue;
        let convertida: ReservaEncargo | null = null;
        try {
          convertida = await convertirReserva(id, conversionPendiente.ventaId);
        } catch {
          convertida = null;
        }
        if (!convertida) fallidas.push(id);
      }
      if (fallidas.length === 0) {
        setConversionPendiente(null);
        setReservasEnVenta([]);
        toast({
          title: "Reservas convertidas",
          description: "Las reservas pendientes ya quedaron ligadas a la venta.",
          tone: "success",
        });
        // La venta ya existe y ya no hay pendientes: salimos del formulario
        // para que no se pueda registrar otra venta por accidente.
        router.push("/ventas");
      } else {
        setConversionPendiente({ ...conversionPendiente, ids: fallidas });
        setReservasEnVenta(fallidas);
        toast({
          title: "Aún hay reservas sin convertir",
          description: `Quedan ${fallidas.length} reserva${fallidas.length === 1 ? "" : "s"}. Podés volver a intentar sin registrar otra venta.`,
          tone: "error",
          duration: 9000,
        });
      }
    } finally {
      setReintentandoReservas(false);
    }
  };

  const etiquetaCuotas =
    cuotasDelPlan === 1 ? "cuota" : "cuotas";

  const cerrarBoleta = () => {
    setReciboVenta(null);
    // Si falló la conversión de alguna reserva, nos quedamos en la pantalla
    // para mostrar el aviso y permitir el reintento (no perder el pendiente).
    if (conversionPendiente) return;
    router.push("/ventas");
  };

  const modalReservaEncargo = (
    <ReservaEncargoModal
      open={productoParaReservar !== null}
      onClose={() => setProductoParaReservar(null)}
      producto={
        productoParaReservar
          ? {
              id: productoParaReservar.id,
              nombre: productoParaReservar.nombre,
            }
          : null
      }
      negocioId={acceso?.negocioId ?? null}
      stockVisibleActual={
        productoParaReservar
          ? (stockVisiblePorProducto.get(productoParaReservar.id) ?? 0)
          : null
      }
    />
  );

  const sheetUbicacionProducto = (
    <UbicacionProductoSheet
      open={productoParaUbicacion !== null}
      onClose={() => setProductoParaUbicacion(null)}
      producto={productoParaUbicacion}
    />
  );

  // La guarda va después de todos los hooks: si el plan está vencido o sin
  // saldo no montamos el formulario ni disparamos los datos de la venta.
  if (bloqueado) {
    return (
      <div className="space-y-6 pb-8">
        <PageHeader
          backHref="/ventas"
          eyebrow="Operaciones"
          title="Nueva venta"
          subtitle="Regularizá tu suscripción para volver a registrar ventas."
        />
        <BloqueoCard
          motivo={motivo}
          diasRestantes={diasRestantes}
          titulo="No podés registrar ventas por ahora"
        />
      </div>
    );
  }

  if (!precargaLista) {
    return <NuevaVentaCargando />;
  }

  // R2: el enlace `?items=` aterriza acá, antes del Paso 1. No se cargó nada
  // todavía: la dueña/revendedora decide entre cargar la venta o reservar.
  if (revisionPendiente) {
    return (
      <div className="min-w-0 space-y-6 overflow-x-clip pb-8">
        <PageHeader
          backHref="/ventas"
          eyebrow="Operaciones"
          title="Nueva venta"
          subtitle="Revisá el pedido del enlace antes de cargar la venta."
        />
        <RevisionPrecargaVenta
          revision={revisionPrecarga}
          onCargar={cargarRevisionPrecarga}
          onReservar={(productoId) => {
            const producto = productoPorId.get(productoId);
            if (producto) setProductoParaReservar(producto);
          }}
          onEditarUbicacion={(productoId) => {
            const producto = productoPorId.get(productoId);
            if (producto) setProductoParaUbicacion(producto);
          }}
          onDescartar={descartarRevisionPrecarga}
        />
        {modalReservaEncargo}
        {sheetUbicacionProducto}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-6 overflow-x-clip pb-8">
      <PageHeader
        backHref="/ventas"
        eyebrow="Operaciones"
        title={esPrestamo ? "Nuevo préstamo" : "Nueva venta"}
        subtitle={
          esPrestamo
            ? "Tres pasos: el cliente, el monto y cómo lo devuelve."
            : "Tres pasos: el cliente, lo que se lleva y cómo lo paga."
        }
      />

      {conversionPendiente ? (
        <div
          role="alert"
          className="rounded-md border border-amber/50 bg-amber-soft/40 p-4 text-sm text-ink-2"
        >
          <p className="font-semibold text-ink">
            Reservas pendientes de convertir
          </p>
          <p className="mt-1">
            La venta ya quedó registrada, pero {conversionPendiente.ids.length}{" "}
            reserva{conversionPendiente.ids.length === 1 ? "" : "s"} no se{" "}
            {conversionPendiente.ids.length === 1 ? "convirtió" : "convirtieron"}.
            Reintentá la conversión para que no vuelvan a descontar stock.
          </p>
          <Button
            type="button"
            size="sm"
            className="mt-3"
            onClick={() => void reintentarConversionReservas()}
            loading={reintentandoReservas}
            disabled={reintentandoReservas}
          >
            Reintentar conversión
          </Button>
        </div>
      ) : null}

      {/* Tipo de operación */}
      <div className="space-y-1">
        <p className="eyebrow">Tipo de operación</p>
        <Segmented
          value={modo}
          onChange={(valor) => cambiarModo(valor as Modo)}
          ariaLabel="Tipo de operación"
          options={[
            { value: "producto", label: "Venta de producto" },
            { value: "prestamo", label: "Préstamo de dinero" },
          ]}
        />
      </div>

      {/* Pasos */}
      <ol className="grid w-full grid-cols-3 gap-1 sm:flex sm:items-center sm:gap-2" aria-label="Pasos de la operación">
        {PASOS.map((pasoActual, indice) => {
          const completado = paso > pasoActual.numero;
          const activo = paso === pasoActual.numero;
          const habilitado =
            pasoActual.numero === 1 ||
            (pasoActual.numero === 2 && Boolean(clienteId)) ||
            (pasoActual.numero === 3 &&
              Boolean(clienteId) &&
              puedeContinuarPaso2);

          return (
            <li key={pasoActual.numero} className="flex min-w-0 items-center gap-1 sm:flex-1 sm:gap-2">
              <button
                type="button"
                onClick={() => irAPaso(pasoActual.numero)}
                disabled={!habilitado}
                aria-current={activo ? "step" : undefined}
                className={`focus-ring flex min-h-[44px] min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1.5 text-left transition-colors sm:gap-2 sm:px-2 ${
                  activo
                    ? "bg-surface"
                    : completado
                      ? "text-ink-2 hover:bg-surface/60"
                      : "text-ink-3"
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border text-xs font-semibold tabular sm:h-7 sm:w-7 sm:text-sm ${
                    activo
                      ? "border-accent bg-accent-soft text-accent"
                      : completado
                        ? "border-accent bg-accent text-surface"
                        : "border-line bg-surface text-ink-3"
                  }`}
                >
                  {completado ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                  ) : (
                    pasoActual.numero
                  )}
                </span>
                <span className="min-w-0 truncate text-[11px] font-semibold sm:text-sm">{pasoActual.label}</span>
              </button>
              {indice < PASOS.length - 1 ? (
                <span className="hidden h-px flex-1 bg-line sm:block" aria-hidden="true" />
              ) : null}
            </li>
          );
        })}
      </ol>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="min-w-0 space-y-4">
          {paso === 1 && !clienteId ? (
            <ClienteDelPedido
              clientes={clientes}
              productos={productosParaVenta}
              onAplicarProductos={aplicarProductosDetectados}
              onDatosChange={setDatosCompradorPedido}
              // El cliente ya está elegido/creado: si el pedido venía
              // precargado, seguimos directo a los productos.
              onClienteListo={clienteListoDelPedido}
            />
          ) : null}

          {/* PASO 1 — CLIENTE */}
          {paso === 1 ? (
            <Card>
              <div className="p-4 md:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-h2 text-ink">
                    {esPrestamo ? "¿A quién le prestás?" : "¿A quién le vendés?"}
                  </h2>
                  <Badge tone="outline">
                    {cargandoClientes
                      ? "Cargando…"
                      : `${clientes.length} ${
                          clientes.length === 1 ? "cliente" : "clientes"
                        }`}
                  </Badge>
                </div>

                <Field label="Buscar cliente" htmlFor="buscar-cliente">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <Input
                      id="buscar-cliente"
                      value={buscarCliente}
                      onChange={(evento) => setBuscarCliente(evento.target.value)}
                      placeholder="Nombre o teléfono"
                      className="pl-9"
                      autoComplete="off"
                    />
                  </div>
                </Field>

                {cargandoClientes ? (
                  <ListSkeleton rows={4} />
                ) : clientes.length === 0 ? (
                  <EmptyState
                    icon={Users}
                    title="Todavía no tenés clientes"
                    description="Registrá al cliente para poder anotarle el crédito a su nombre."
                    action={
                      <Link
                        href="/clientes"
                        className={buttonVariants({ variant: "primary" })}
                      >
                        <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                        Ir a clientes
                      </Link>
                    }
                  />
                ) : clientesFiltrados.length === 0 ? (
                  <p className="rounded-md border border-line bg-surface-2/60 px-3 py-4 text-sm text-ink-2">
                    No encontramos clientes con “{buscarCliente}”.
                  </p>
                ) : (
                  <ul className="max-h-[24rem] overflow-y-auto rounded-md border border-line">
                    {clientesFiltrados.map((clienteFila) => {
                      const activa = clienteFila.id === clienteId;
                      return (
                        <li key={clienteFila.id} className="ledger-row">
                          <button
                            type="button"
                            onClick={() => setClienteId(clienteFila.id)}
                            aria-pressed={activa}
                            className={`flex min-h-[56px] w-full items-center gap-3 px-3 py-2.5 text-left transition-colors focus-ring ${
                              activa ? "bg-accent-soft/60" : "hover:bg-surface-2/60"
                            }`}
                          >
                            <Avatar name={clienteFila.nombre} size={36} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate font-semibold text-ink">
                                {clienteFila.nombre}
                              </span>
                              <span className="block truncate text-sm text-ink-3 tabular">
                                {clienteFila.telefono
                                  ? formatPhone(clienteFila.telefono)
                                  : "Sin teléfono"}
                                {(clienteFila.total_deuda ?? 0) > 0
                                  ? ` · debe ${formatMoney(clienteFila.total_deuda ?? 0)}`
                                  : " · sin deuda"}
                              </span>
                            </span>
                            {activa ? (
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-accent text-surface">
                                <Check
                                  className="h-4 w-4"
                                  strokeWidth={2.5}
                                  aria-hidden="true"
                                />
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <p className="text-sm text-ink-3">
                  ¿Cliente nuevo?{" "}
                  <button
                    type="button"
                    onClick={() => setModalClienteAbierto(true)}
                    className="font-semibold text-accent underline-offset-4 hover:underline focus-ring"
                  >
                    Registralo acá
                  </button>{" "}
                  y elegí al cliente recién creado.
                </p>
              </div>
            </Card>
          ) : null}

          {/* Modal de Nuevo Cliente - permite crear sin salir del flujo */}
          <NuevoClienteModal
            isOpen={modalClienteAbierto}
            onClose={() => setModalClienteAbierto(false)}
            nombreInicial={nombreCompletoComprador(datosCompradorPedido)}
            telefonoInicial={datosCompradorPedido.whatsapp}
            onSuccess={(cliente) => {
              setModalClienteAbierto(false);
              clienteListoDelPedido(cliente);
            }}
          />

          {/* PASO 2 — PRODUCTOS (venta) */}
          {paso === 2 && !esPrestamo ? (
            <Card className="min-w-0">
              <div className="min-w-0 space-y-4 p-4 md:p-5">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <h2 className="min-w-0 flex-1 text-h2 text-ink">¿Qué se lleva?</h2>
                  <Badge tone="outline" className="shrink-0">
                    {items.length === 0
                      ? "Vacío"
                      : `${items.length} en la venta`}
                  </Badge>
                </div>

                {ventaEnfocada ? (
                  <div className="rounded-md border border-line bg-surface-2/40 px-3 py-3">
                    <p className="text-sm font-semibold text-ink">
                      {items[0]?.nombre ?? "Producto precargado"}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-ink-3">
                      El catálogo completo queda oculto para cargar esta venta
                      sin distracciones. Podés volver al precio de lista desde
                      el ítem de abajo.
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setBuscadorProductosAbierto(true)}
                      className="mt-2 gap-2"
                      iconLeft={<Plus aria-hidden="true" className="h-4 w-4" strokeWidth={2} />}
                    >
                      Agregar otro producto
                    </Button>
                  </div>
                ) : (
                  <>
                <Field label="Buscar producto" htmlFor="buscar-producto">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <Input
                      id="buscar-producto"
                      value={buscarProducto}
                      onChange={(evento) => setBuscarProducto(evento.target.value)}
                      placeholder="Nombre o categoría"
                      className="pl-9"
                      autoComplete="off"
                    />
                  </div>
                </Field>

                <Button
                  variant="outline"
                  fullWidth
                  onClick={abrirProductoRapido}
                  className="gap-2 border-dashed"
                >
                  <PackagePlus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Crear producto rápido
                </Button>

                {cargandoProductos ? (
                  <ListSkeleton rows={4} />
                ) : productos.length === 0 ? (
                  <EmptyState
                    icon={ShoppingBag}
                    title="El catálogo está vacío"
                    description="Creá el producto ahora mismo y seguí con la venta sin salir de acá."
                    action={
                      <Button
                        onClick={abrirProductoRapido}
                        className="gap-2"
                      >
                        <PackagePlus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                        Crear producto rápido
                      </Button>
                    }
                  />
                ) : productosFiltrados.length === 0 ? (
                  <p className="rounded-md border border-line bg-surface-2/60 px-3 py-4 text-sm text-ink-2">
                    No hay productos que coincidan con “{buscarProducto}”.
                  </p>
                ) : (
                  <div className="w-full min-w-0 overflow-hidden rounded-md border border-line">
                    <ul className="max-h-[20rem] w-full overflow-y-auto">
                    {productosFiltrados.map((producto) => {
                      const enCarrito =
                        items.find((item) => item.productoId === producto.id)?.cantidad ?? 0;
                      const sinStock = producto.stock_actual <= 0;
                      const sinMasStock = enCarrito >= producto.stock_actual;

                      return (
                        <li key={producto.id} className="ledger-row">
                          <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-3 px-3 py-2.5">
                            <div className="shrink-0">
                              <Monograma nombre={producto.nombre} size={38} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold text-ink">
                                {producto.nombre}
                              </p>
                              <p className="truncate text-sm text-ink-3 tabular">
                                {formatMoney(producto.precio_venta)} ·{" "}
                                {sinStock
                                  ? "sin stock"
                                  : `${producto.stock_actual} en stock`}
                                {producto.reservado > 0
                                  ? ` · ${producto.reservado} reservado${producto.reservado === 1 ? "" : "s"}`
                                  : ""}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                                <span className="flex min-w-0 items-start gap-1 text-ink-3">
                                  <MapPin
                                    className="mt-px h-3.5 w-3.5 shrink-0"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                  <span className="break-words">
                                    {producto.ubicacion ? (
                                      <>
                                        <span className="text-ink-3">Ubicación: </span>
                                        <span className="font-medium text-ink-2">
                                          {producto.ubicacion}
                                        </span>
                                      </>
                                    ) : (
                                      "Sin ubicación registrada"
                                    )}
                                  </span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setProductoParaUbicacion(producto)}
                                  aria-label={
                                    producto.ubicacion
                                      ? `Editar ubicación de ${producto.nombre}`
                                      : `Asignar ubicación a ${producto.nombre}`
                                  }
                                  className="focus-ring rounded-sm font-semibold text-accent underline-offset-4 hover:underline"
                                >
                                  {producto.ubicacion
                                    ? "Editar ubicación"
                                    : "Asignar ubicación"}
                                </button>
                              </div>
                            </div>
                            {enCarrito > 0 ? (
                              <Badge tone="accent" className="shrink-0 tabular">
                                {enCarrito}
                              </Badge>
                            ) : null}
                            <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:shrink-0">
                              <Button
                                size="sm"
                                variant={enCarrito > 0 ? "outline" : "primary"}
                                onClick={() => agregarProducto(producto)}
                                disabled={sinStock || sinMasStock}
                                aria-label={
                                  sinStock
                                    ? `${producto.nombre} sin stock`
                                    : sinMasStock
                                      ? `No queda más stock de ${producto.nombre}`
                                      : `Agregar ${producto.nombre}`
                                }
                                className="shrink-0 gap-1 px-2 sm:px-3"
                              >
                                <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                                Agregar
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setProductoParaReservar(producto)}
                                aria-label={`Reservar por encargo ${producto.nombre}`}
                                className="shrink-0 gap-1 px-2 sm:px-3"
                              >
                                <Clock className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                                Reservar
                              </Button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  </div>
                )}

                </>
                )}

                {reservasVigentes.length > 0 ? (
                  <div className="space-y-2 rounded-md border border-amber/40 bg-amber-soft/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-ink">
                        Reservas por encargo vigentes
                      </h3>
                      <span className="text-xs text-ink-3">
                        {reservasVigentes.length}{" "}
                        {reservasVigentes.length === 1 ? "reserva" : "reservas"}
                      </span>
                    </div>
                    <ul className="space-y-2">
                      {reservasVigentes.map((reserva) => {
                        const producto = productoPorId.get(reserva.producto_id);
                        const enVenta = reservasEnVenta.includes(reserva.id);
                        const nombre = producto?.nombre ?? "Producto no disponible";
                        return (
                          <li
                            key={reserva.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium text-ink">
                                {nombre} · {reserva.cantidad}{" "}
                                {reserva.cantidad === 1 ? "unidad" : "unidades"}
                              </p>
                              <p className="text-xs text-ink-3">
                                Vence {formatearVencimientoReserva(reserva.vence_en)}
                                {reserva.cliente_nombre
                                  ? ` · ${reserva.cliente_nombre}`
                                  : ""}
                              </p>
                              {producto?.ubicacion ? (
                                <p className="mt-0.5 flex items-start gap-1 text-xs text-ink-3">
                                  <MapPin
                                    className="mt-px h-3.5 w-3.5 shrink-0"
                                    strokeWidth={2}
                                    aria-hidden="true"
                                  />
                                  <span className="break-words">
                                    Ubicación: {producto.ubicacion}
                                  </span>
                                </p>
                              ) : null}
                            </div>
                            <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:shrink-0">
                              <Button
                                type="button"
                                size="sm"
                                variant={enVenta ? "outline" : "primary"}
                                onClick={() => usarReservaEnVenta(reserva)}
                                disabled={!producto || enVenta}
                                aria-label={`Usar la reserva de ${nombre} en esta venta`}
                              >
                                {enVenta ? "En esta venta" : "Usar en la venta"}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => void liberarReservaDesdeVenta(reserva)}
                                aria-label={`Liberar la reserva de ${nombre}`}
                              >
                                Liberar
                              </Button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}

                <div className="space-y-2">
                  <h3 className="eyebrow">En esta venta</h3>
                  {items.length === 0 ? (
                    <p className="rounded-md border border-dashed border-line px-3 py-4 text-sm text-ink-3">
                      Todavía no agregaste productos. Podés sumar varios y el plan se
                      arma con el total.
                    </p>
                  ) : (
                    <ul className="min-w-0 divide-y divide-line overflow-hidden rounded-md border border-line">
                      {items.map((item) => {
                        const producto = productoPorId.get(item.productoId);
                        const maximo = producto?.stock_actual ?? item.cantidad;
                        return (
                          <li
                            key={item.productoId}
                            className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center sm:gap-x-3"
                          >
                            <div className="col-start-1 row-start-1 min-w-0">
                              <p className="truncate font-semibold text-ink">
                                {item.nombre}
                              </p>
                              <p className="text-sm text-ink-3 tabular">
                                {formatMoney(item.precioUnitario)} c/u
                              </p>
                              {item.precioPromo != null ? (
                                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                  <span className="text-[11px] text-ink-3">
                                    Lista{" "}
                                    <span className="line-through">
                                      {formatMoney(item.precioLista ?? item.precioUnitario)}
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    aria-pressed={item.promoAplicada === true}
                                    onClick={() => alternarPrecioPromo(item.productoId)}
                                    className={
                                      item.promoAplicada
                                        ? "focus-ring rounded-full border border-danger/40 bg-danger-soft px-2 py-0.5 text-[10px] font-semibold text-danger"
                                        : "focus-ring rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-medium text-ink-2"
                                    }
                                  >
                                    {item.promoAplicada
                                      ? "Volver a precio de lista"
                                      : "Usar oferta relámpago"}
                                  </button>
                                </div>
                              ) : null}
                            </div>
                            <div className="col-span-2 row-start-2 flex min-w-0 items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1 sm:justify-end sm:gap-3">
                              <div className="flex shrink-0 items-center gap-1">
                                <Button
                                  size="icon"
                                  variant="outline"
                                  onClick={() => cambiarCantidad(item.productoId, -1)}
                                  aria-label={`Quitar una unidad de ${item.nombre}`}
                                >
                                  <Minus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                                </Button>
                                <span className="w-8 text-center font-semibold text-ink tabular">
                                  {item.cantidad}
                                </span>
                                <Button
                                  size="icon"
                                  variant="outline"
                                  onClick={() => cambiarCantidad(item.productoId, 1)}
                                  disabled={item.cantidad >= maximo}
                                  aria-label={`Agregar una unidad de ${item.nombre}`}
                                >
                                  <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                                </Button>
                              </div>
                              <span
                                className="min-w-0 flex-1 truncate text-right font-semibold text-ink tabular sm:w-24 sm:flex-none"
                                title={formatMoney(item.precioUnitario * item.cantidad)}
                              >
                                {formatMoney(item.precioUnitario * item.cantidad)}
                              </span>
                            </div>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => quitarProducto(item.productoId)}
                              aria-label={`Quitar ${item.nombre} de la venta`}
                              className="col-start-2 row-start-1 shrink-0 self-start justify-self-end sm:col-start-3 sm:self-center"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                {hayProblemaStock ? (
                  <p className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-amber">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    Alguna cantidad supera el stock disponible. Ajustala antes de seguir.
                  </p>
                ) : null}
              </div>
            </Card>
          ) : null}

          {/* PASO 2 — PRÉSTAMO */}
          {paso === 2 && esPrestamo ? (
            <Card>
              <div className="p-4 md:p-5 space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-h2 text-ink">Datos del préstamo</h2>
                  <Badge tone="outline">Sin productos</Badge>
                </div>

                <div className="flex items-start gap-2 rounded-md border border-accent/25 bg-accent-soft/40 px-3 py-2.5 text-sm text-accent">
                  <Banknote
                    className="mt-0.5 h-4 w-4 shrink-0"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                  <p>
                    Prestás dinero sin producto: no se elige catálogo ni se descuenta
                    stock.
                  </p>
                </div>

                <Field
                  label="Monto del préstamo"
                  htmlFor="prestamo-monto"
                  hint="Lo que le entregás al cliente."
                  required
                >
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-ink-3">
                      $
                    </span>
                    <Input
                      id="prestamo-monto"
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={montoPrestamo}
                      onChange={(evento) => setMontoPrestamo(evento.target.value)}
                      placeholder="0"
                      className="pl-7 text-body font-semibold"
                      autoFocus
                    />
                  </div>
                </Field>

                <Field
                  label="Tasa de interés (%)"
                  htmlFor="prestamo-tasa"
                  hint="Interés total sobre el monto. Dejá 0 si no cobrás interés."
                >
                  <Input
                    id="prestamo-tasa"
                    type="number"
                    min="0"
                    max="999"
                    step="0.1"
                    inputMode="decimal"
                    value={interes}
                    onChange={(evento) => setInteres(evento.target.value)}
                  />
                </Field>

                <div className="flex flex-wrap gap-1.5">
                  {INTERESES_RAPIDOS.map((pct) => {
                    const activo = interesNumero === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setInteres(String(pct))}
                        aria-pressed={activo}
                        className={`focus-ring min-h-[36px] rounded-sm border px-2.5 text-sm font-semibold transition-colors ${
                          activo
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-surface text-ink-2 hover:bg-surface-2"
                        }`}
                      >
                        {pct === 0 ? "Sin interés" : `${pct}%`}
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-md border border-line bg-surface-2/50 px-3 py-3">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-ink-3">Monto prestado</span>
                    <span className="font-semibold text-ink tabular">
                      {formatMoney(base)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-ink-3">
                      Interés {interesNumero > 0 ? `(${interesNumero}%)` : ""}
                    </span>
                    <span className="font-semibold text-ink tabular">
                      +{formatMoney(Math.max(0, total - base))}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-line pt-2">
                    <span className="text-sm font-semibold text-ink">Total a devolver</span>
                    <span className="amount text-h2 text-ink tabular">
                      {formatMoney(total)}
                    </span>
                  </div>
                </div>

                <p className="text-sm text-ink-3">
                  En el siguiente paso elegís frecuencia y cantidad de cuotas.
                </p>
              </div>
            </Card>
          ) : null}

          {/* PASO 3 — PLAN */}
          {paso === 3 ? (
            <Card>
              <div className="p-4 md:p-5 space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-h2 text-ink">Plan de pagos</h2>
                  <Badge tone="outline">
                    {esPrestamo ? "Préstamo" : "Venta"}
                  </Badge>
                </div>

                {/* E5: plan N×M que la clienta vio en el catálogo. */}
                {planProducto ? (
                  <div className="rounded-md border border-accent/40 bg-accent-soft/40 px-3 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">
                          Plan del producto
                        </p>
                        <p className="text-sm text-ink-2 tabular">
                          {planProducto.resumen} · total{" "}
                          {formatMoney(planProducto.total)}
                        </p>
                      </div>
                      {planActivo ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setUsarPlan(false)}
                        >
                          Quitar plan
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={aplicarPlan}
                        >
                          Usar plan del producto
                        </Button>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-ink-3">
                      {planActivo
                        ? `Se cobra el plan del catálogo: ${planProducto.resumen}.`
                        : "Aplica las cuotas y el total que vio la clienta en el catálogo."}
                    </p>
                  </div>
                ) : null}

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Monto base"
                    htmlFor="plan-base"
                    hint={
                      esPrestamo
                        ? "Monto prestado. Podés ajustarlo acá."
                        : "Suma de los productos de la venta."
                    }
                  >
                    <Input
                      id="plan-base"
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      value={esPrestamo ? montoPrestamo : base > 0 ? String(base) : ""}
                      onChange={
                        esPrestamo
                          ? (evento) => setMontoPrestamo(evento.target.value)
                          : undefined
                      }
                      readOnly={!esPrestamo}
                      placeholder="0"
                      className={!esPrestamo ? "bg-surface-2/60" : undefined}
                    />
                  </Field>

                  <Field
                    label="Interés (%)"
                    htmlFor="plan-interes"
                    hint="Se suma al total a devolver."
                  >
                    <Input
                      id="plan-interes"
                      type="number"
                      min="0"
                      max="999"
                      step="0.1"
                      inputMode="decimal"
                      value={interes}
                      onChange={(evento) => setInteres(evento.target.value)}
                      disabled={planActivo}
                    />
                  </Field>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {INTERESES_RAPIDOS.map((pct) => {
                    const activo = interesNumero === pct;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setInteres(String(pct))}
                        aria-pressed={activo}
                        disabled={planActivo}
                        className={`focus-ring min-h-[36px] rounded-sm border px-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                          activo
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-surface text-ink-2 hover:bg-surface-2"
                        }`}
                      >
                        {pct === 0 ? "Sin interés" : `${pct}%`}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md border border-line bg-surface-2/50 px-3 py-2.5">
                  <span className="text-sm text-ink-2">
                    {planActivo && planProducto ? (
                      `Plan del producto: ${planProducto.resumen}`
                    ) : (
                      <>
                        {formatMoney(base)}
                        {interesNumero > 0
                          ? ` + ${interesNumero}% de interés`
                          : " sin interés"}
                      </>
                    )}
                  </span>
                  <span className="amount text-h2 text-ink tabular">
                    {formatMoney(total)}
                  </span>
                </div>

                <div className="space-y-2">
                  <p className="eyebrow">Frecuencia de pago</p>
                  <Segmented
                    value={frecuencia}
                    onChange={(valor) => setFrecuencia(valor as FrecuenciaCuota)}
                    ariaLabel="Frecuencia de pago"
                    options={FRECUENCIAS_PLAN.map((opcion) => ({
                      value: opcion.value,
                      label: opcion.label,
                    }))}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 rounded-md border border-line bg-surface-2/50 px-3 py-3">
                  <div>
                    <p className="font-semibold text-ink">Cantidad de cuotas</p>
                    <p className="text-sm text-ink-3 tabular">
                      {planActivo && planProducto
                        ? `Plan del catálogo: ${planProducto.cantidad} cuotas de ${formatMoney(planProducto.valorCuota)}`
                        : cuotas.length > 0
                          ? `Aproximado ${formatMoney(montoCuotaReferencia)} por cuota`
                          : "Elegí el monto primero"}
                    </p>
                    {planListaConPromoContado ? (
                      <p className="mt-1 text-xs leading-snug text-ink-2">
                        La oferta relámpago es de contado. El plan mostrado
                        corresponde al precio de lista; para un plan promocional,
                        cargá cuotas en la oferta.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => setCantidadCuotas((valor) => clampCuotas(valor - 1))}
                      disabled={planActivo || cantidadCuotas <= 1}
                      aria-label="Quitar una cuota"
                    >
                      <Minus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </Button>
                    <Input
                      type="number"
                      min="1"
                      max={MAX_CUOTAS}
                      step="1"
                      inputMode="numeric"
                      value={cuotasDelPlan}
                      onChange={(evento) =>
                        setCantidadCuotas(clampCuotas(numeroDe(evento.target.value)))
                      }
                      readOnly={planActivo}
                      aria-label="Cantidad de cuotas"
                      className="h-11 w-16 px-1 text-center text-h2 font-semibold"
                    />
                    <Button
                      size="icon"
                      variant="outline"
                      onClick={() => setCantidadCuotas((valor) => clampCuotas(valor + 1))}
                      disabled={planActivo || cantidadCuotas >= MAX_CUOTAS}
                      aria-label="Agregar una cuota"
                    >
                      <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                {promoDelPlan ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2.5">
                    <p className="text-sm text-ink">
                      <span className="font-semibold">Plan de la oferta:</span>{" "}
                      {promoDelPlan.cuotasCantidad} cuotas de{" "}
                      {formatMoney(promoDelPlan.montoCuota ?? 0)}.
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={quitarPlanPromo}
                    >
                      Usar plan normal
                    </Button>
                  </div>
                ) : null}

                <div className="rounded-md border border-line px-3 py-3">
                  <label className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-ink">
                      Acordar otro valor por cuota
                    </span>
                    <input
                      type="checkbox"
                      checked={planManual}
                      onChange={(evento) => {
                        const activo = evento.target.checked;
                        setPlanManual(activo);
                        if (activo) setUsarPlan(false);
                      }}
                      className="h-4 w-4 accent-accent"
                      aria-label="Acordar otro valor por cuota"
                    />
                  </label>
                  {planManual ? (
                    <div className="mt-2 space-y-1">
                      <Field
                        label="Valor de cada cuota"
                        htmlFor="venta-monto-manual"
                      >
                        <Input
                          id="venta-monto-manual"
                          inputMode="decimal"
                          value={montoManual}
                          onChange={(evento) =>
                            setMontoManual(evento.target.value)
                          }
                          placeholder={
                            montoCuotaReferencia > 0
                              ? formatMoney(montoCuotaReferencia)
                              : "Ej. 15000"
                          }
                        />
                      </Field>
                      <p className="text-xs text-ink-3">
                        Total en cuotas: {formatMoney(total)} ·{" "}
                        {cantidadCuotas} cuota
                        {cantidadCuotas === 1 ? "" : "s"}
                      </p>
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">Saltar domingos</p>
                    <p className="text-sm text-ink-3">
                      Si una cuota cae domingo, vence el lunes.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={saltarDomingos}
                    aria-label="Saltar domingos"
                    onClick={() => setSaltarDomingos((valor) => !valor)}
                    className={`focus-ring relative h-7 w-12 shrink-0 rounded-full border transition-colors ${
                      saltarDomingos
                        ? "border-accent bg-accent"
                        : "border-line-strong bg-surface-2"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-surface shadow-paper transition-all ${
                        saltarDomingos ? "left-[1.55rem]" : "left-0.5"
                      }`}
                    />
                  </button>
                </div>

                {/* P5 (D2): atribución interna para la dueña. */}
                {esAdmin ? (
                  <Field
                    label="Atendió"
                    htmlFor="venta-atendio"
                    hint="Referencia interna de quién tomó la venta. No cambia el total ni genera comisiones."
                  >
                    <select
                      id="venta-atendio"
                      value={atendio ?? ""}
                      onChange={(evento) => setAtendio(evento.target.value || null)}
                      className="focus-ring h-11 w-full rounded-md border border-line bg-surface px-3 text-body text-ink"
                    >
                      <option value="">Sin atribuir</option>
                      {acceso?.userId &&
                      !equipo.some((miembro) => miembro.usuarioId === acceso.userId) ? (
                        <option value={acceso.userId}>Vos</option>
                      ) : null}
                      {equipo.map((miembro) => (
                        <option key={miembro.usuarioId} value={miembro.usuarioId}>
                          {miembro.nombre ?? miembro.email ?? "Miembro"}
                          {miembro.usuarioId === acceso?.userId ? " (vos)" : ""}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : null}

                {/* Resumen visual del plan */}
                <div className="rounded-lg border border-accent/25 bg-accent-soft/40 px-3 py-3">
                  <p className="eyebrow text-accent">Resumen del plan</p>
                  {cuotas.length > 0 ? (
                    <>
                      <p className="mt-1 text-body text-ink">
                        Total:{" "}
                        <span className="font-semibold tabular">
                          {formatMoney(total)}
                        </span>{" "}
                        — {cuotasDelPlan} {etiquetaCuotas} de{" "}
                        <span className="font-semibold tabular">
                          {formatMoney(montoCuotaReferencia)}
                        </span>
                        {cuotasParejas ? "" : " (aprox.)"} que vencen{" "}
                        {descripcionVencimientos}.
                      </p>
                      <p className="mt-1 text-sm text-ink-3">
                        Primer vencimiento:{" "}
                        {formatDateShort(cuotas[0].fechaVencimiento)}
                        {interesNumero > 0
                          ? ` · interés ${interesNumero}% (${formatMoney(
                              Math.max(0, total - base),
                            )})`
                          : " · sin interés"}
                        .
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-ink-3">
                      Definí el monto para ver las cuotas y los vencimientos.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="eyebrow">Cronograma previsto</p>
                    <p className="text-sm font-semibold text-ink tabular">
                      {cuotas.length} {NOMBRE_FRECUENCIA[frecuencia] ?? "cuotas"}
                    </p>
                  </div>
                  {cuotas.length === 0 ? (
                    <p className="rounded-md border border-dashed border-line px-3 py-4 text-sm text-ink-3">
                      {esPrestamo
                        ? "Ingresá el monto del préstamo para ver las fechas."
                        : "Agregá productos para ver las fechas y los montos."}
                    </p>
                  ) : (
                    <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line">
                      {cuotas.map((cuota) => (
                        <li
                          key={cuota.numeroCuota}
                          className="flex items-center justify-between gap-3 px-3 py-2.5"
                        >
                          <span className="flex items-center gap-2 text-sm text-ink-2">
                            <span className="flex h-6 w-6 items-center justify-center rounded-sm border border-line text-micro font-semibold text-ink-3 tabular">
                              {cuota.numeroCuota}
                            </span>
                            <CalendarDays
                              className="h-4 w-4 text-ink-3"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            Vence {formatDateShort(cuota.fechaVencimiento)}
                          </span>
                          <span className="font-semibold text-ink tabular">
                            {formatMoney(cuota.monto)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Card>
          ) : null}

          {/* Navegación entre pasos */}
          <div className="flex items-center justify-between gap-3">
            <Button
              variant="ghost"
              onClick={() => setPaso((valor) => Math.max(1, valor - 1))}
              disabled={paso === 1}
              className="gap-2"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Atrás
            </Button>

            {paso < 3 ? (
              <Button
                onClick={() => setPaso((valor) => valor + 1)}
                disabled={
                  paso === 1 ? !clienteId : paso === 2 ? !puedeContinuarPaso2 : true
                }
                className="gap-2"
              >
                Continuar
                <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => setPaso(1)}
                disabled={enviando}
                className="gap-2"
              >
                Volver al paso 1
              </Button>
            )}
          </div>
        </div>

        {/* Resumen pegajoso */}
        <aside className="min-w-0 space-y-3 lg:sticky lg:top-6">
          <Card className="min-w-0">
            <div className="p-4 md:p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-h2 text-ink">Resumen</h2>
                <Badge tone="outline">Paso {paso} de 3</Badge>
              </div>

              <div className="space-y-1">
                <p className="eyebrow">Cliente</p>
                {cliente ? (
                  <div className="flex items-center gap-2">
                    <Avatar name={cliente.nombre} size={28} />
                    <p className="font-semibold text-ink">{cliente.nombre}</p>
                  </div>
                ) : (
                  <p className="text-sm text-ink-3">Elegí un cliente en el paso 1.</p>
                )}
              </div>

              <div className="space-y-1">
                <p className="eyebrow">{esPrestamo ? "Préstamo" : "Productos"}</p>
                {esPrestamo ? (
                  base > 0 ? (
                    <p className="text-sm text-ink-2 tabular">
                      {formatMoney(base)} prestados
                      {interesNumero > 0 ? ` · interés ${interesNumero}%` : " · sin interés"}
                    </p>
                  ) : (
                    <p className="text-sm text-ink-3">Todavía no definiste el monto.</p>
                  )
                ) : items.length === 0 ? (
                  <p className="text-sm text-ink-3">Todavía no hay productos.</p>
                ) : (
                  <ul className="space-y-1">
                    {items.map((item) => (
                      <li
                        key={item.productoId}
                        className="flex items-baseline justify-between gap-2 text-sm"
                      >
                        <span className="min-w-0 truncate text-ink-2">
                          {item.cantidad} × {item.nombre}
                        </span>
                        <span className="shrink-0 text-ink tabular">
                          {formatMoney(item.precioUnitario * item.cantidad)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <hr className="rule" />

              <dl className="space-y-1.5 text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-ink-3">Monto base</dt>
                  <dd className="text-ink tabular">{formatMoney(base)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-ink-3">Interés</dt>
                  <dd className="text-ink tabular">
                    {interesNumero <= 0
                      ? "Sin interés"
                      : base > 0
                        ? `+${formatMoney(Math.max(0, total - base))} (${interesNumero}%)`
                        : `${interesNumero}%`}
                  </dd>
                </div>
              </dl>

              <div className="flex items-baseline justify-between gap-2 border-t border-line pt-3">
                <span className="text-sm font-semibold text-ink-2">Total</span>
                <span className="amount text-title text-ink">{formatMoney(total)}</span>
              </div>

              <div className="space-y-1">
                <p className="text-sm text-ink-3 tabular">
                  {cuotas.length > 0
                    ? `${cuotasDelPlan} ${NOMBRE_FRECUENCIA[frecuencia] ?? "cuotas"} de ${formatMoney(montoCuotaReferencia)}`
                    : "Sin cronograma todavía."}
                </p>
                {cuotas.length > 0 ? (
                  <p className="text-sm text-ink-3">
                    Vencen {descripcionVencimientos} · primera{" "}
                    {formatDateShort(cuotas[0].fechaVencimiento)}.
                  </p>
                ) : null}
              </div>

              {paso === 3 ? (
                <>
                  {!puedeConfirmar && motivoNoConfirmar ? (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/45 px-3 py-2.5 text-left text-sm text-ink"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber"
                      />
                      <span>
                        <strong>Para confirmar, falta:</strong>{" "}
                        {motivoNoConfirmar}
                      </span>
                    </div>
                  ) : null}
                  <Button
                    onClick={confirmarVenta}
                    disabled={!puedeConfirmar || enviando}
                    loading={enviando}
                    fullWidth
                    size="lg"
                  >
                    {enviando
                      ? "Registrando…"
                      : `Confirmar ${esPrestamo ? "préstamo" : "venta"} (${formatMoney(total)})`}
                  </Button>

                  <p className="text-center text-sm text-ink-3">
                    {esPrestamo
                      ? "No se descuenta stock: es un préstamo de dinero."
                      : "El stock se descuenta al confirmar."}
                  </p>
                </>
              ) : (
                <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-center text-sm text-ink-3">
                  Vas a confirmar {esPrestamo ? "el préstamo" : "la venta"} en el paso 3.
                </p>
              )}

              {hayProblemaStock ? (
                <p className="text-center text-sm font-medium text-danger">
                  Revisá el stock: hay cantidades por encima de lo disponible.
                </p>
              ) : null}
            </div>
          </Card>
        </aside>
      </div>

      <ProductoRapidoModal
        open={productoRapidoAbierto}
        onClose={() => setProductoRapidoAbierto(false)}
        onCreado={alCrearProducto}
      />

      {modalReservaEncargo}
      {sheetUbicacionProducto}

      <PlanUpgradeModal
        open={planProAbierto}
        onClose={() => setPlanProAbierto(false)}
        motivo="productos"
        nombreComercio={negocio?.nombre ?? null}
        negocioId={negocio?.id ?? null}
        planActual={
          esFounder
            ? "premium"
            : suscripcion?.plan?.codigo === "premium"
              ? "premium"
              : suscripcion?.plan?.codigo === "pro"
                ? "pro"
                : planPro
                  ? "pro"
                  : "freemium"
        }
      />

      <ReciboPreviewModal
        open={Boolean(reciboVenta)}
        recibo={reciboVenta}
        onClose={cerrarBoleta}
      />
    </div>
  );
}
