"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  Flame,
  Gift,
  Plus,
  Search,
  ShoppingBag,
  Tag,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ImagenConRespaldo } from "@/components/catalogo/imagen-con-respaldo";
import {
  agregarAlCarrito,
  ajustarCantidad,
  quitarDelCarrito,
  resumenCarrito,
  type ItemCarrito,
  type ModalidadCarrito,
} from "@/components/catalogo/carrito";
import { EventosCatalogo } from "@/components/catalogo/EventosCatalogo";
import { OCASIONES_RAPIDAS } from "@/lib/interesesCatalogo";
import {
  preciosProducto,
  type FiltroPromocion,
  type ProductoCatalogo,
} from "@/lib/catalogo";
import {
  catalogoDemo,
  escenarioPorId,
  escenariosDemo,
  FILTROS_DEMO,
  finPromoDemo,
  formatearFechaDemo,
  inicioRelojDemo,
  PREFERENCIAS_DEMO,
  productosDemo,
  type EscenarioId,
} from "@/lib/demoCatalogo";
import { DEMO_PROMO } from "@/lib/demoData";
import { eventoPublicoDemo } from "@/lib/demoEvento";
import { formatMoney, todayISO } from "@/lib/format";

import {
  aplicarPromoAProducto,
  calcularDescuentoPromo,
  cuentaRegresiva,
} from "@/lib/promoRelampago";
import { cn } from "@/lib/utils";
import { DemoConsulta, type DestinatarioDemo } from "./demo-consulta";

function FotoDemo() {
  return (
    <span className="pointer-events-none absolute right-2 top-2 rounded-full border border-line bg-surface/95 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-2">
      Foto demo
    </span>
  );
}

function TarjetaDemo({
  producto,
  onAgregar,
  onAbrir,
  agregado,
}: {
  producto: ProductoCatalogo;
  onAgregar: (producto: ProductoCatalogo) => void;
  onAbrir: (producto: ProductoCatalogo) => void;
  agregado: boolean;
}) {
  const precios = preciosProducto(producto);
  const etiquetas = (producto.etiquetas ?? [])
    .filter((etiqueta) => !etiqueta.startsWith("ocasion:"))
    .slice(0, 2);
  const stock = Math.max(0, Math.trunc(Number(producto.stock_actual) || 0));

  return (
    <article className="neu-raised group flex flex-col overflow-hidden rounded-lg border border-line bg-surface">
      <div className="relative aspect-[4/5] overflow-hidden bg-surface-2">
        <button
          type="button"
          onClick={() => onAbrir(producto)}
          aria-label={`Ver detalle de ${producto.nombre}`}
          className="focus-ring block h-full w-full"
        >
          <ImagenConRespaldo
            src={producto.imagen_url ?? ""}
            alt={producto.nombre}
            respaldo={producto.nombre.slice(0, 1)}
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02]"
            respaldoClassName="flex h-full w-full items-center justify-center font-display text-4xl text-accent/30"
          />
        </button>
        <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1">
          {precios.oferta ? <Badge tone="amber">Oferta</Badge> : null}
          {stock <= 2 ? (
            <Badge tone="neutral">
              {stock === 1 ? "Última unidad" : `Últimas ${stock}`}
            </Badge>
          ) : null}
        </div>
        <FotoDemo />
      </div>

      <div className="flex flex-1 flex-col gap-1 p-2.5">
        <p className="text-[10px] uppercase tracking-[0.12em] text-ink-2">
          {producto.categoria}
        </p>
        <button
          type="button"
          onClick={() => onAbrir(producto)}
          className="focus-ring line-clamp-2 text-left text-sm font-medium leading-snug text-ink hover:underline hover:underline-offset-2"
        >
          {producto.nombre}
        </button>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
          {precios.oferta ? (
            <span className="text-xs text-ink-2 line-through">
              {formatMoney(precios.contado)}
            </span>
          ) : null}
          <span className="font-display text-lg text-ink">
            {formatMoney(precios.contadoVigente)}
          </span>
        </p>
        {precios.resumenCuotas ? (
          <p className="text-xs text-ink-2">{precios.resumenCuotas}</p>
        ) : null}
        {etiquetas.length > 0 ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {etiquetas.map((etiqueta) => (
              <Badge key={etiqueta} tone="outline">
                {etiqueta}
              </Badge>
            ))}
          </div>
        ) : null}

        <Button
          type="button"
          variant={agregado ? "success" : "secondary"}
          size="sm"
          onClick={() => onAgregar(producto)}
          className="mt-auto w-full gap-1.5"
          aria-label={`Agregar ${producto.nombre} a la consulta`}
        >
          {agregado ? (
            <>
              <Check aria-hidden="true" className="h-4 w-4" />
              Agregado
            </>
          ) : (
            <>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Agregar
            </>
          )}
        </Button>
      </div>
    </article>
  );
}

/**
 * Vista rápida de un producto de ejemplo. No navega a rutas privadas ni
 * escribe nada: muestra la ficha y permite sumarlo a la consulta.
 */
function DetalleDemo({
  producto,
  onClose,
  onAgregar,
  agregado,
}: {
  producto: ProductoCatalogo | null;
  onClose: () => void;
  onAgregar: (producto: ProductoCatalogo) => void;
  agregado: boolean;
}) {
  if (!producto) return null;
  const precios = preciosProducto(producto);
  const etiquetas = (producto.etiquetas ?? []).filter(
    (etiqueta) => !etiqueta.startsWith("ocasion:"),
  );

  return (
    <Sheet
      open
      onClose={onClose}
      title={producto.nombre}
      description={`${producto.categoria ?? "Producto"} · ${producto.codigo ?? ""}`}
      size="md"
    >
      <div className="space-y-4">
        <div className="relative aspect-[4/5] overflow-hidden rounded-lg border border-line bg-surface-2">
          <ImagenConRespaldo
            src={producto.imagen_url ?? ""}
            alt={producto.nombre}
            respaldo={producto.nombre.slice(0, 1)}
            className="h-full w-full object-cover"
            respaldoClassName="flex h-full w-full items-center justify-center font-display text-5xl text-accent/30"
          />
          <FotoDemo />
        </div>

        <div>
          <p className="flex flex-wrap items-baseline gap-2">
            {precios.oferta ? (
              <span className="text-sm text-ink-2 line-through">
                {formatMoney(precios.contado)}
              </span>
            ) : null}
            <span className="font-display text-3xl text-ink">
              {formatMoney(precios.contadoVigente)}
            </span>
          </p>
          {precios.resumenCuotas ? (
            <p className="text-sm text-ink-2">{precios.resumenCuotas}</p>
          ) : null}
        </div>

        {producto.descripcion ? (
          <p className="text-sm leading-relaxed text-ink-2">
            {producto.descripcion}
          </p>
        ) : null}

        {etiquetas.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {etiquetas.map((etiqueta) => (
              <Badge key={etiqueta} tone="outline">
                {etiqueta}
              </Badge>
            ))}
          </div>
        ) : null}

        <Button
          type="button"
          variant={agregado ? "success" : "primary"}
          onClick={() => onAgregar(producto)}
          className="w-full gap-2"
        >
          {agregado ? (
            <>
              <Check aria-hidden="true" className="h-4 w-4" />
              Agregado a tu consulta
            </>
          ) : (
            <>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Agregar a tu consulta
            </>
          )}
        </Button>

        <p className="text-xs text-ink-2">
          Vista de ejemplo: no se cobra ni se reserva stock.
        </p>
      </div>
    </Sheet>
  );
}

interface DemoCatalogoProps {
  demoPublicado?: {
    productos: ProductoCatalogo[];
    /** `promo.evento` (Fase 91): configuración del bloque promocional. */
    promo?: unknown;
    negocio?: {
      nombre_negocio: string;
      slug: string;
      telefono: string | null;
      logo_url: string | null;
      tema_catalogo?: string | null;
      modo_catalogo?: "dia" | "noche" | null;
      instagram_url?: string | null;
      envios_texto?: string | null;
    };
  } | null;
}

/**
 * Catálogo vivo de la demo.
 *
 * Todo el estado vive en memoria: escenario (fecha simulada), filtros,
 * preferencias, carrito y consulta. No escribe en Supabase, IndexedDB ni
 * `localStorage`; el mensaje de WhatsApp se muestra y se copia, nunca se envía.
 * 
 * Si se pasa `demoPublicado`, usa esos datos (versión publicada por Superadmin).
 * Si no, usa los datos hardcodeados de `demoData` (fallback graceful).
 */
export function DemoCatalogo({ demoPublicado }: DemoCatalogoProps) {
  const hoyISO = todayISO();
  const [escenarioId, setEscenarioId] = useState<EscenarioId>("navidad");
  const escenarios = useMemo(() => escenariosDemo(hoyISO), [hoyISO]);
  const escenario = useMemo(
    () => escenarioPorId(escenarioId, hoyISO),
    [escenarioId, hoyISO],
  );
  
  // Usar productos publicados si existen, sino fallback a demoData
  const productos = useMemo(() => {
    if (demoPublicado?.productos?.length) {
      // Mapear campos del API al tipo ProductoCatalogo
      return demoPublicado.productos.map((p) => ({
        ...p,
        variantes: undefined, // API no trae variantes
        precio_cuotas: p.precio_cuotas ?? null,
        cantidad_cuotas: p.cantidad_cuotas ?? null,
        precio_oferta: p.precio_oferta ?? null,
        promo_cuotas: p.promo_cuotas ?? null,
        promo_monto: p.promo_monto ?? null,
        etiquetas: p.etiquetas ?? [],
        codigo: p.codigo ?? null,
        slug: p.slug ?? null,
        guia_talles: p.guia_talles ?? null,
        oculto: p.oculto ?? false,
        oculto_hasta: p.oculto_hasta ?? null,
      })) as ProductoCatalogo[];
    }
    return productosDemo();
  }, [demoPublicado]);

  /**
   * Evento promocional del bloque (Fase 91).
   *
   * Sale de `promo.evento` del publicado; si no hay, se deriva del catálogo
   * vigente. Nunca apunta a un producto inexistente: los IDs huérfanos se
   * podan acá y, además, el bloque descarta lo que no encuentra.
   */
  const eventoDemo = useMemo(
    () =>
      eventoPublicoDemo(
        demoPublicado ? { promo: demoPublicado.promo, productos } : null,
        hoyISO,
      ),
    [demoPublicado, productos, hoyISO],
  );

  const [texto, setTexto] = useState("");
  const [categoria, setCategoria] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<FiltroPromocion | null>(null);
  const [preferencias, setPreferencias] = useState<string[]>([]);

  const resultado = useMemo(
    () =>
      catalogoDemo({
        escenario,
        texto,
        categoria,
        filtro,
        preferencias,
        productos,
      }),
    [escenario, texto, categoria, filtro, preferencias, productos],
  );

  const [items, setItems] = useState<ItemCarrito[]>([]);
  const [modalidad, setModalidad] = useState<ModalidadCarrito>("contado");
  const [abierto, setAbierto] = useState(false);
  const [consulta, setConsulta] = useState("");
  const [destinatario, setDestinatario] =
    useState<DestinatarioDemo>("duena");
  const [agregado, setAgregado] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<ProductoCatalogo | null>(null);
  const resumen = resumenCarrito(items, modalidad);

  // Reloj simulado: arranca al mediodía del escenario y avanza con la sesión.
  const [ahora, setAhora] = useState(() => inicioRelojDemo(escenario));
  useEffect(() => {
    const inicio = inicioRelojDemo(escenario);
    const arranque = Date.now();
    setAhora(inicio);
    const timer = window.setInterval(
      () => setAhora(inicio + (Date.now() - arranque)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [escenario]);

  const promoProducto = useMemo(
    () => productos.find((producto) => producto.id === DEMO_PROMO.productoId),
    [productos],
  );
  const promoDescuento = useMemo(
    () =>
      promoProducto
        ? calcularDescuentoPromo(
            promoProducto.precio_venta,
            DEMO_PROMO.descuentoPorcentaje,
          )
        : null,
    [promoProducto],
  );
  const promoAplicada = useMemo(() => {
    if (!promoProducto) return null;
    return aplicarPromoAProducto(promoProducto, {
      precioPromocional: null,
      descuentoPorcentaje: DEMO_PROMO.descuentoPorcentaje,
      cuotasCantidad: null,
      montoCuota: null,
    });
  }, [promoProducto]);
  const promoCuenta = useMemo(
    () =>
      promoProducto
        ? cuentaRegresiva(finPromoDemo(escenario), ahora)
        : null,
    [promoProducto, escenario, ahora],
  );

  const filtrando =
    Boolean(texto.trim()) ||
    Boolean(categoria) ||
    Boolean(filtro) ||
    preferencias.length > 0;

  function cambiarEscenario(id: EscenarioId) {
    setEscenarioId(id);
    setTexto("");
    setCategoria(null);
    setFiltro(null);
    setPreferencias([]);
  }

  function alternarPreferencia(id: string) {
    setPreferencias((actual) =>
      actual.includes(id)
        ? actual.filter((valor) => valor !== id)
        : [...actual, id],
    );
  }

  function agregar(producto: ProductoCatalogo) {
    setItems((actual) => agregarAlCarrito(actual, producto));
    setAgregado(producto.id);
    window.setTimeout(() => {
      setAgregado((actual) => (actual === producto.id ? null : actual));
    }, 1400);
  }

  function limpiar() {
    setTexto("");
    setCategoria(null);
    setFiltro(null);
    setPreferencias([]);
  }

  function abrirConsulta() {
    if (items.length === 0) return;
    if (!consulta.trim()) {
      setConsulta("¿Me lo reservás para el sábado? ¿Tenés stock?");
    }
    setAbierto(true);
  }

  return (
    <section aria-label="Catálogo vivo de la demo" className="space-y-4">
      {/* Escenario --------------------------------------------------------- */}
      <div className="neu-flat rounded-lg border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-2">
            <CalendarDays aria-hidden="true" className="h-3.5 w-3.5" />
            Fecha simulada
          </p>
          <p className="text-xs text-ink-2">
            {formatearFechaDemo(escenario.fechaISO)} · {escenario.nota}
          </p>
        </div>

        <div
          className="mt-2 flex gap-1.5 overflow-x-auto pb-1"
          role="group"
          aria-label="Elegir escenario de la demo"
        >
          {escenarios.map((opcion) => {
            const activo = opcion.id === escenarioId;
            return (
              <button
                key={opcion.id}
                type="button"
                aria-pressed={activo}
                onClick={() => cambiarEscenario(opcion.id)}
                className={cn(
                  "focus-ring min-h-[40px] shrink-0 rounded-full border px-3 text-xs font-medium transition",
                  activo
                    ? "border-ink bg-ink text-paper"
                    : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink",
                )}
              >
                {opcion.etiqueta}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] leading-snug text-ink-2">
          Datos e imágenes de ejemplo: no se guarda nada y el calendario es
          simulado para mostrar cómo se ordena el catálogo en cada campaña.
        </p>
      </div>

      {/* Ocasión ----------------------------------------------------------- */}
      <div className="rounded-xl border border-accent/20 bg-accent-soft/35 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">
              Catálogo vivo
            </p>
            <h3 className="mt-1 font-display text-xl leading-tight text-ink">
              {resultado.ocasion
                ? `${resultado.ocasion.etiqueta} · ${
                    resultado.ocasion.diasRestantes === 0
                      ? "es hoy"
                      : `faltan ${resultado.ocasion.diasRestantes} ${
                          resultado.ocasion.diasRestantes === 1 ? "día" : "días"
                        }`
                  }`
                : `Temporada ${resultado.temporada.etiqueta}`}
            </h3>
            <p className="mt-1 max-w-prose text-sm text-ink-2">
              {resultado.ocasion
                ? "Los productos de la ocasión se acomodan primero; el resto sigue disponible."
                : "Sin campaña activa, el orden rota por temporada y categoría."}
            </p>
          </div>
          <Badge stamp tone="accent" tilt className="shrink-0">
            Ordenado solo
          </Badge>
        </div>
      </div>

      {/* Promo relámpago --------------------------------------------------- */}
      {promoProducto && promoAplicada && promoDescuento && promoCuenta && !promoCuenta.vencida ? (
        <div className="overflow-hidden rounded-xl border border-amber/40 bg-surface">
          <div className="grid gap-3 p-3 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:p-4">
            <div className="relative aspect-[16/10] overflow-hidden rounded-lg border border-line bg-surface-2 sm:aspect-[4/5]">
              <ImagenConRespaldo
                src={promoProducto.imagen_url ?? ""}
                alt={promoProducto.nombre}
                respaldo={promoProducto.nombre.slice(0, 1)}
                className="h-full w-full object-cover"
                respaldoClassName="flex h-full w-full items-center justify-center font-display text-3xl text-accent/30"
              />
              <FotoDemo />
            </div>
            <div className="min-w-0">
              <Badge tone="amber" className="gap-1">
                <Flame aria-hidden="true" className="h-3 w-3" />
                Oferta relámpago
              </Badge>
              <h3 className="mt-1.5 font-display text-lg text-ink">
                {promoProducto.nombre}
              </h3>
              <p className="text-sm text-ink-2">{DEMO_PROMO.mensaje}</p>
              <p className="mt-1.5 flex flex-wrap items-baseline gap-2">
                <span className="font-display text-2xl text-ink">
                  {formatMoney(promoDescuento.promocional)}
                </span>
                <span className="text-sm text-ink-2 line-through">
                  {formatMoney(promoDescuento.normal)}
                </span>
                <Badge tone="accent">-{promoDescuento.porcentaje}%</Badge>
              </p>
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-2">
                <Clock3 aria-hidden="true" className="h-3.5 w-3.5" />
                Termina en {promoCuenta.texto} · contador de ejemplo
              </p>
              <Button
                type="button"
                size="sm"
                onClick={() => agregar(promoAplicada)}
                className="mt-2.5 gap-1.5"
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                Agregar a la consulta
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Eventos Promocionales (solo si hay evento vigente) --------------
          El evento sale del borrador (`promo.evento`) o se deriva del
          catálogo; el bloque recibe la lista COMPLETA para no perder ítems
          por el filtro de escenario o la búsqueda. */}
      <EventosCatalogo
        evento={eventoDemo}
        maxItems={4}
        productosCatalogo={productos}
      />

      {/* Búsqueda por intención ------------------------------------------- */}
      <div>
        <div className="relative">
          <label htmlFor="demo-busqueda" className="sr-only">
            Buscar por intención u ocasión
          </label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-2"
          />
          <input
            id="demo-busqueda"
            type="search"
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            placeholder="¿Qué buscás? Ej. regalo para mamá, algo para la casa…"
            className="focus-ring neu-inset min-h-[44px] w-full rounded-full border border-line bg-surface py-2.5 pl-10 pr-10 text-sm text-ink placeholder:text-ink-3"
          />
          {texto ? (
            <button
              type="button"
              onClick={() => setTexto("")}
              aria-label="Limpiar búsqueda"
              className="focus-ring absolute right-2 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <div className="mt-2 min-h-5">
          {resultado.etiquetaIntencion ? (
            <p
              aria-live="polite"
              className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs text-accent"
            >
              <Tag aria-hidden="true" className="h-3.5 w-3.5" />
              Detectamos: <strong>{resultado.etiquetaIntencion}</strong> ·{" "}
              {resultado.visibles.length} productos
            </p>
          ) : filtrando ? (
            <p className="text-xs text-ink-2" aria-live="polite">
              {resultado.visibles.length} de {resultado.total} productos
            </p>
          ) : (
            <p className="text-xs text-ink-2">
              Probá escribir una ocasión o un regalo: el catálogo se ordena
              solo.
            </p>
          )}
        </div>

        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">
          {OCASIONES_RAPIDAS.slice(0, 5).map((ocasion) => (
            <button
              key={ocasion.etiqueta}
              type="button"
              onClick={() => {
                setTexto(ocasion.texto);
                setCategoria(null);
              }}
              className="focus-ring neu-flat min-h-[36px] shrink-0 rounded-full border border-line bg-surface px-3 text-xs text-ink-2 hover:border-line-strong hover:text-ink"
            >
              {ocasion.etiqueta}
            </button>
          ))}
        </div>
      </div>

      {/* Preferencias + filtros ------------------------------------------- */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2">
            Preferencias
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {PREFERENCIAS_DEMO.map((preferencia) => {
              const activa = preferencias.includes(preferencia.id);
              return (
                <button
                  key={preferencia.id}
                  type="button"
                  aria-pressed={activa}
                  onClick={() => alternarPreferencia(preferencia.id)}
                  className={cn(
                    "focus-ring neu-flat inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs",
                    activa
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-surface text-ink-2 hover:border-line-strong",
                  )}
                >
                  <Gift aria-hidden="true" className="h-3.5 w-3.5" />
                  {preferencia.etiqueta}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2">
            Filtros rápidos
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {resultado.conteos.map((opcionFiltro) => {
              const activo = filtro === opcionFiltro.valor;
              const vacio = opcionFiltro.cantidad === 0 && !activo;
              return (
                <button
                  key={opcionFiltro.etiqueta}
                  type="button"
                  aria-pressed={activo}
                  disabled={vacio}
                  onClick={() =>
                    setFiltro(activo ? null : (opcionFiltro.valor as FiltroPromocion))
                  }
                  className={cn(
                    "focus-ring neu-flat min-h-[36px] rounded-full border px-3 text-xs",
                    activo
                      ? "border-ink bg-ink text-paper"
                      : "border-line bg-surface text-ink-2 hover:border-line-strong",
                    vacio && "cursor-not-allowed opacity-40",
                  )}
                >
                  {opcionFiltro.etiqueta} ({opcionFiltro.cantidad})
                </button>
              );
            })}
          </div>
          {filtro ? (
            <p
              aria-live="polite"
              className="mt-2 text-xs text-ink-2"
            >
              Filtro activo:{" "}
              <strong className="font-semibold text-ink">
                {FILTROS_DEMO.find((opcion) => opcion.valor === filtro)
                  ?.etiqueta ?? filtro}
              </strong>{" "}
              · {resultado.visibles.length} de {resultado.total} productos.
              Tocá el filtro de nuevo para quitarlo.
            </p>
          ) : null}
        </div>
      </div>

      {/* Categorías -------------------------------------------------------- */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setCategoria(null)}
          aria-pressed={categoria === null}
          className={cn(
            "focus-ring neu-flat min-h-[36px] shrink-0 rounded-full border px-3 text-xs",
            categoria === null
              ? "border-ink bg-ink text-paper"
              : "border-line bg-surface text-ink-2 hover:border-line-strong",
          )}
        >
          Todas
        </button>
        {resultado.categorias.map((nombre) => (
          <button
            key={nombre}
            type="button"
            onClick={() => setCategoria(nombre)}
            aria-pressed={categoria === nombre}
            className={cn(
              "focus-ring neu-flat min-h-[36px] shrink-0 rounded-full border px-3 text-xs",
              categoria === nombre
                ? "border-ink bg-ink text-paper"
                : "border-line bg-surface text-ink-2 hover:border-line-strong",
            )}
          >
            {nombre}
          </button>
        ))}
      </div>

      {/* Destacados -------------------------------------------------------- */}
      {resultado.destacados.length > 0 ? (
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-display text-lg text-ink">
              Destacados para {resultado.ocasion?.etiqueta ?? "la temporada"}
            </h3>
            <p className="text-xs text-ink-2">Se ordenan solos</p>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {resultado.destacados.map((producto) => (
              <TarjetaDemo
                key={producto.id}
                producto={producto}
                onAgregar={agregar}
                onAbrir={setDetalle}
                agregado={agregado === producto.id}
              />
            ))}
          </div>
        </div>
      ) : null}

      {/* Grilla ------------------------------------------------------------ */}
      <div>
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-display text-lg text-ink">
            {filtrando ? "Resultados" : "Todo el catálogo"}
          </h3>
          <p className="text-xs text-ink-2">
            {resultado.visibles.length} de {resultado.total}
          </p>
        </div>

        {resultado.visibles.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-line px-4 py-8 text-center">
            <p className="font-semibold text-ink">
              No encontramos productos con ese filtro.
            </p>
            <p className="mt-1 text-sm text-ink-2">
              Probá con otra ocasión o mirá el catálogo completo.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={limpiar}
              className="mt-3"
            >
              Limpiar filtros
            </Button>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {resultado.visibles.map((producto) => (
              <TarjetaDemo
                key={producto.id}
                producto={producto}
                onAgregar={agregar}
                onAbrir={setDetalle}
                agregado={agregado === producto.id}
              />
            ))}
          </div>
        )}
      </div>

      {/* Barra de consulta ------------------------------------------------- */}
      {items.length > 0 ? (
        <div className="sticky bottom-3 z-20">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-ink p-3 text-paper shadow-sheet">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <ShoppingBag aria-hidden="true" className="h-4 w-4" />
                Tu consulta · {resumen.items}{" "}
                {resumen.items === 1 ? "producto" : "productos"}
              </p>
              <p className="text-xs text-paper/70">
                {resumen.unidades}{" "}
                {resumen.unidades === 1 ? "unidad" : "unidades"} ·{" "}
                {formatMoney(resumen.total)}
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              onClick={abrirConsulta}
              className="gap-1.5"
            >
              Ver consulta
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : null}

      <DemoConsulta
        open={abierto}
        onClose={() => setAbierto(false)}
        escenario={escenario}
        items={items}
        onCantidad={(productoId, cantidad) =>
          setItems((actual) => ajustarCantidad(actual, productoId, cantidad))
        }
        onQuitar={(productoId) =>
          setItems((actual) => quitarDelCarrito(actual, productoId))
        }
        onVaciar={() => setItems([])}
        modalidad={modalidad}
        onModalidad={setModalidad}
        consulta={consulta}
        onConsulta={setConsulta}
        destinatario={destinatario}
        onDestinatario={setDestinatario}
      />

      <DetalleDemo
        producto={detalle}
        onClose={() => setDetalle(null)}
        onAgregar={agregar}
        agregado={detalle ? agregado === detalle.id : false}
      />
    </section>
  );
}
