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
    <span className="pointer-events-none absolute bottom-2 right-2 rounded-full border border-[#14251f]/20 bg-[#fffaf0]/95 px-2 py-0.5 text-[0.6rem] font-bold uppercase tracking-[0.1em] text-[#5c6258]">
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
    <article className="group flex flex-col overflow-hidden rounded-[18px] border border-[#d8cebb] bg-[#fffdf7] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(20,37,31,0.08)] motion-reduce:transition-none">
      <div className="relative aspect-[4/5] overflow-hidden bg-[#f0e9db]">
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
            className="h-full w-full object-cover transition duration-500 group-hover:scale-[1.02] motion-reduce:transition-none"
            respaldoClassName="flex h-full w-full items-center justify-center font-display text-4xl text-[#2d4fe3]/25"
          />
        </button>
        <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1">
          {precios.oferta ? (
            <span className="rounded-full bg-[#2d4fe3] px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.08em] text-[#fffaf0]">
              Oferta
            </span>
          ) : null}
          {stock <= 2 ? (
            <span className="rounded-full bg-[#fffaf0] px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.08em] text-[#14251f]">
              {stock === 1 ? "Última unidad" : `Últimas ${stock}`}
            </span>
          ) : null}
        </div>
        <FotoDemo />
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <p className="text-[0.62rem] font-bold uppercase tracking-[0.14em] text-[#6c6c5f]">
          {producto.categoria}
        </p>
        <button
          type="button"
          onClick={() => onAbrir(producto)}
                  className="focus-ring mt-1 line-clamp-2 text-left font-display text-[1.05rem] font-semibold leading-[1.12] text-[#14251f] hover:underline hover:underline-offset-2 sm:text-[1.15rem]"
        >
          {producto.nombre}
        </button>
        <p className="mt-2 flex flex-wrap items-baseline gap-1.5">
          {precios.oferta ? (
            <span className="text-sm text-[#6c6c5f] line-through">
              {formatMoney(precios.contado)}
            </span>
          ) : null}
          <span className="font-display text-[1.35rem] font-semibold leading-none text-[#14251f]">
            {formatMoney(precios.contadoVigente)}
          </span>
        </p>
        {precios.resumenCuotas ? (
          <p className="mt-1 text-[0.8rem] leading-snug text-[#5c6258]">
            {precios.resumenCuotas}
          </p>
        ) : null}
        {etiquetas.length > 0 ? (
          <p className="mt-2 text-[0.62rem] font-bold uppercase tracking-[0.08em] text-[#2442b8]">
            {etiquetas.join(" · ")}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => onAgregar(producto)}
          aria-label={`Agregar ${producto.nombre} a la consulta`}
          className={cn(
            "focus-ring mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border px-3 text-sm font-bold transition-colors motion-reduce:transition-none",
            agregado
              ? "border-[#14251f] bg-[#d8f36a] text-[#14251f]"
              : "border-[#14251f]/25 bg-transparent text-[#14251f] hover:border-[#14251f] hover:bg-[#f4efe4]",
          )}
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
        </button>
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
        <div className="relative aspect-[4/5] overflow-hidden rounded-[18px] border border-[#d8cebb] bg-[#f0e9db]">
          <ImagenConRespaldo
            src={producto.imagen_url ?? ""}
            alt={producto.nombre}
            respaldo={producto.nombre.slice(0, 1)}
            className="h-full w-full object-cover"
            respaldoClassName="flex h-full w-full items-center justify-center font-display text-5xl text-[#2d4fe3]/25"
          />
          <FotoDemo />
        </div>

        <div>
          <p className="flex flex-wrap items-baseline gap-2">
            {precios.oferta ? (
              <span className="text-sm text-[#6c6c5f] line-through">
                {formatMoney(precios.contado)}
              </span>
            ) : null}
            <span className="font-display text-[2.3rem] font-semibold leading-none text-[#14251f]">
              {formatMoney(precios.contadoVigente)}
            </span>
          </p>
          {precios.resumenCuotas ? (
            <p className="mt-1 text-sm text-[#5c6258]">{precios.resumenCuotas}</p>
          ) : null}
        </div>

        {producto.descripcion ? (
          <p className="text-sm leading-[1.65] text-[#5c6258]">
            {producto.descripcion}
          </p>
        ) : null}

        {etiquetas.length > 0 ? (
          <p className="text-[0.68rem] font-bold uppercase tracking-[0.1em] text-[#2442b8]">
            {etiquetas.join(" · ")}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => onAgregar(producto)}
          className={cn(
            "focus-ring inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-bold transition-colors motion-reduce:transition-none",
            agregado
              ? "bg-[#d8f36a] text-[#14251f]"
              : "bg-[#14251f] text-[#fffaf0] hover:bg-[#1f3b31]",
          )}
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
        </button>

        <p className="text-sm text-[#5c6258]">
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
  const [filtrosMovilesAbiertos, setFiltrosMovilesAbiertos] = useState(false);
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
  const filtrosExtraActivos =
    preferencias.length + (filtro ? 1 : 0) + (categoria ? 1 : 0);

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
    <section
      aria-label="Catálogo vivo de la demo"
      className={cn("space-y-6", items.length > 0 && "pb-24")}
    >
      {/* Escenario --------------------------------------------------------- */}
      <div className="rounded-[22px] border border-[#d8cebb] bg-[#f4efe4] p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-2 text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#2442b8]">
              <CalendarDays aria-hidden="true" className="h-3.5 w-3.5" />
              Fecha simulada
            </p>
            <p className="mt-1.5 font-display text-[1.8rem] font-semibold leading-none tracking-[-0.025em] text-[#14251f]">
              {formatearFechaDemo(escenario.fechaISO)}
            </p>
            <p className="mt-1 text-sm text-[#5c6258]">{escenario.nota}</p>
          </div>
          <p className="max-w-[390px] text-sm leading-[1.55] text-[#5c6258]">
            Datos e imágenes de ejemplo: no se guarda nada y el calendario es
            simulado para mostrar cómo se ordena el catálogo en cada campaña.
          </p>
        </div>

        <div
          className="mt-4 flex gap-2 overflow-x-auto pb-1"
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
                  "focus-ring min-h-[44px] shrink-0 rounded-full border px-4 text-sm font-bold transition-colors motion-reduce:transition-none",
                  activo
                    ? "border-[#14251f] bg-[#14251f] text-[#fffaf0]"
                    : "border-[#d8cebb] bg-[#fffdf7] text-[#3f5147] hover:border-[#14251f]",
                )}
              >
                {opcion.etiqueta}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-10">
        {/* Controles ------------------------------------------------------- */}
        <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="space-y-5">
            <div>
              <label
                htmlFor="demo-busqueda"
                className="mb-1.5 block text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]"
              >
                Buscar en el catálogo
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6c6c5f]"
                />
                <input
                  id="demo-busqueda"
                  type="search"
                  value={texto}
                  onChange={(evento) => setTexto(evento.target.value)}
                  placeholder="¿Qué buscás? Ej. regalo, mamá…"
                  className="focus-ring min-h-[48px] w-full appearance-none rounded-[16px] border border-[#d8cebb] bg-[#fffdf7] py-2.5 pl-10 pr-10 text-sm text-[#14251f] placeholder:text-[#746f62] [&::-webkit-search-cancel-button]:hidden"
                />
                {texto ? (
                  <button
                    type="button"
                    onClick={() => setTexto("")}
                    aria-label="Limpiar búsqueda"
                    className="focus-ring absolute right-1.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-[#5c6258] hover:bg-[#f0e9db] hover:text-[#14251f]"
                  >
                    <X aria-hidden="true" className="h-4 w-4" />
                  </button>
                ) : null}
              </div>

              <div className="mt-2 min-h-5">
                {resultado.etiquetaIntencion ? (
                  <p
                    aria-live="polite"
                    className="inline-flex flex-wrap items-center gap-1.5 text-sm text-[#2442b8]"
                  >
                    <Tag aria-hidden="true" className="h-3.5 w-3.5" />
                    Detectamos:{" "}
                    <strong>{resultado.etiquetaIntencion}</strong> ·{" "}
                    {resultado.visibles.length} productos
                  </p>
                ) : filtrando ? (
                  <p className="text-sm text-[#5c6258]" aria-live="polite">
                    {resultado.visibles.length} de {resultado.total} productos
                  </p>
                ) : (
                  <p className="text-sm leading-[1.5] text-[#5c6258]">
                    Probá escribir una ocasión o un regalo: el catálogo se
                    ordena solo.
                  </p>
                )}
              </div>
            </div>

            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]">
                Por ocasión
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {OCASIONES_RAPIDAS.slice(0, 5).map((ocasion) => (
                  <button
                    key={ocasion.etiqueta}
                    type="button"
                    onClick={() => {
                      setTexto(ocasion.texto);
                      setCategoria(null);
                    }}
                    className="focus-ring min-h-[44px] rounded-full border border-[#d8cebb] bg-[#fffdf7] px-3 text-sm font-medium text-[#3f5147] transition-colors hover:border-[#14251f] hover:text-[#14251f] motion-reduce:transition-none"
                  >
                    {ocasion.etiqueta}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              aria-expanded={filtrosMovilesAbiertos}
              aria-controls="demo-mas-filtros"
              onClick={() => setFiltrosMovilesAbiertos((abierto) => !abierto)}
              className="focus-ring flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[14px] border border-[#d8cebb] bg-[#fffdf7] px-4 text-left text-sm font-bold text-[#14251f] transition-colors hover:border-[#14251f] lg:hidden"
            >
              <span>
                {filtrosMovilesAbiertos ? "Ocultar filtros" : "Más filtros"}
                {filtrosExtraActivos > 0
                  ? ` · ${filtrosExtraActivos} ${
                      filtrosExtraActivos === 1 ? "activo" : "activos"
                    }`
                  : ""}
              </span>
              <span
                aria-hidden="true"
                className="font-display text-[1.3rem] font-normal leading-none"
              >
                {filtrosMovilesAbiertos ? "−" : "+"}
              </span>
            </button>

            <div
              id="demo-mas-filtros"
              className={cn(
                "space-y-5",
                !filtrosMovilesAbiertos && "hidden lg:block",
              )}
            >
            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]">
                Preferencias
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PREFERENCIAS_DEMO.map((preferencia) => {
                  const activa = preferencias.includes(preferencia.id);
                  return (
                    <button
                      key={preferencia.id}
                      type="button"
                      aria-pressed={activa}
                      onClick={() => alternarPreferencia(preferencia.id)}
                      className={cn(
                        "focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors motion-reduce:transition-none",
                        activa
                          ? "border-[#14251f] bg-[#d8f36a] text-[#14251f]"
                          : "border-[#d8cebb] bg-[#fffdf7] text-[#3f5147] hover:border-[#14251f]",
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
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]">
                Filtros rápidos
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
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
                        setFiltro(
                          activo
                            ? null
                            : (opcionFiltro.valor as FiltroPromocion),
                        )
                      }
                      className={cn(
                        "focus-ring min-h-[44px] rounded-full border px-3 text-sm font-medium transition-colors motion-reduce:transition-none",
                        activo
                          ? "border-[#14251f] bg-[#14251f] text-[#fffaf0]"
                          : "border-[#d8cebb] bg-[#fffdf7] text-[#3f5147] hover:border-[#14251f]",
                        vacio && "cursor-not-allowed opacity-40",
                      )}
                    >
                      {opcionFiltro.etiqueta} ({opcionFiltro.cantidad})
                    </button>
                  );
                })}
              </div>
              {filtro ? (
                <p aria-live="polite" className="mt-2 text-sm leading-[1.55] text-[#5c6258]">
                  Filtro activo:{" "}
                  <strong className="font-semibold text-[#14251f]">
                    {FILTROS_DEMO.find((opcion) => opcion.valor === filtro)
                      ?.etiqueta ?? filtro}
                  </strong>{" "}
                  · {resultado.visibles.length} de {resultado.total}{" "}
                  productos. Tocá el filtro de nuevo para quitarlo.
                </p>
              ) : null}
            </div>

            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#6c6c5f]">
                Categorías
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCategoria(null)}
                  aria-pressed={categoria === null}
                  className={cn(
                    "focus-ring min-h-[44px] rounded-full border px-3 text-sm font-medium transition-colors motion-reduce:transition-none",
                    categoria === null
                      ? "border-[#14251f] bg-[#14251f] text-[#fffaf0]"
                      : "border-[#d8cebb] bg-[#fffdf7] text-[#3f5147] hover:border-[#14251f]",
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
                      "focus-ring min-h-[44px] rounded-full border px-3 text-sm font-medium transition-colors motion-reduce:transition-none",
                      categoria === nombre
                        ? "border-[#14251f] bg-[#14251f] text-[#fffaf0]"
                        : "border-[#d8cebb] bg-[#fffdf7] text-[#3f5147] hover:border-[#14251f]",
                    )}
                  >
                    {nombre}
                  </button>
                ))}
              </div>
            </div>

            {filtrando ? (
              <button
                type="button"
                onClick={limpiar}
                className="focus-ring inline-flex min-h-[44px] items-center rounded-full border border-[#14251f]/25 px-4 text-sm font-bold text-[#14251f] transition-colors hover:border-[#14251f] hover:bg-[#fffaf0] motion-reduce:transition-none"
              >
                Limpiar filtros
              </button>
            ) : null}
            </div>
          </div>
        </aside>

        {/* Escaparate ------------------------------------------------------ */}
        <div className="min-w-0 space-y-7">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#14251f]/15 pb-5">
            <div className="min-w-0">
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.15em] text-[#2442b8]">
                Catálogo vivo
              </p>
              <h3 className="mt-1.5 font-display text-[2.1rem] font-semibold leading-[1.02] tracking-[-0.03em] text-[#14251f] sm:text-[2.7rem]">
                {resultado.ocasion
                  ? `${resultado.ocasion.etiqueta} · ${
                      resultado.ocasion.diasRestantes === 0
                        ? "es hoy"
                        : `faltan ${resultado.ocasion.diasRestantes} ${
                            resultado.ocasion.diasRestantes === 1
                              ? "día"
                              : "días"
                          }`
                    }`
                  : `Temporada ${resultado.temporada.etiqueta}`}
              </h3>
              <p className="mt-2 max-w-[600px] text-sm leading-[1.6] text-[#5c6258]">
                {resultado.ocasion
                  ? "Los productos de la ocasión se acomodan primero; el resto sigue disponible."
                  : "Sin campaña activa, el orden rota por temporada y categoría."}
              </p>
            </div>
            <span className="shrink-0 -rotate-2 rounded-[4px] border-2 border-[#14251f] px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-[0.14em] text-[#14251f]">
              Ordenado solo
            </span>
          </div>

          {/* Promo relámpago --------------------------------------------- */}
          {promoProducto &&
          promoAplicada &&
          promoDescuento &&
          promoCuenta &&
          !promoCuenta.vencida ? (
            <div className="rounded-[22px] border-2 border-[#14251f] bg-[#d8f36a] p-4 text-[#14251f] sm:p-5">
              <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <div className="relative aspect-[16/10] overflow-hidden rounded-[16px] border border-[#14251f]/20 bg-[#fffaf0] sm:aspect-[4/5]">
                  <ImagenConRespaldo
                    src={promoProducto.imagen_url ?? ""}
                    alt={promoProducto.nombre}
                    respaldo={promoProducto.nombre.slice(0, 1)}
                    className="h-full w-full object-cover"
                    respaldoClassName="flex h-full w-full items-center justify-center font-display text-3xl text-[#2d4fe3]/25"
                  />
                  <FotoDemo />
                </div>
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-[0.66rem] font-bold uppercase tracking-[0.15em] text-[#14251f]">
                    <Flame aria-hidden="true" className="h-3.5 w-3.5" />
                    Oferta relámpago
                  </p>
                  <h3 className="mt-1.5 font-display text-[1.8rem] font-semibold leading-none tracking-[-0.02em]">
                    {promoProducto.nombre}
                  </h3>
                  <p className="mt-1.5 max-w-[520px] text-sm leading-[1.55] text-[#3b4d2a]">
                    {DEMO_PROMO.mensaje}
                  </p>
                  <p className="mt-2 flex flex-wrap items-baseline gap-2">
                    <span className="font-display text-[2rem] font-semibold leading-none tabular-nums">
                      {formatMoney(promoDescuento.promocional)}
                    </span>
                    <span className="text-sm text-[#3b4d2a] line-through">
                      {formatMoney(promoDescuento.normal)}
                    </span>
                    <span className="rounded-full bg-[#14251f] px-2 py-0.5 text-[0.68rem] font-bold text-[#d8f36a]">
                      -{promoDescuento.porcentaje}%
                    </span>
                  </p>
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-sm text-[#3b4d2a]">
                    <Clock3 aria-hidden="true" className="h-3.5 w-3.5" />
                    Termina en {promoCuenta.texto} · contador de ejemplo
                  </p>
                  <button
                    type="button"
                    onClick={() => agregar(promoAplicada)}
                    className="focus-ring mt-3 flex min-h-[44px] w-fit items-center justify-center gap-1.5 rounded-full bg-[#14251f] px-4 py-2.5 text-sm font-bold text-[#fffaf0] transition-colors hover:bg-[#1f3b31] motion-reduce:transition-none"
                  >
                    <Plus aria-hidden="true" className="h-4 w-4" />
                    Agregar a la consulta
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          <EventosCatalogo
            evento={eventoDemo}
            maxItems={4}
            productosCatalogo={productos}
            variante="editorial"
          />

          {/* Destacados -------------------------------------------------- */}
          {resultado.destacados.length > 0 ? (
            <div>
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-[1.65rem] font-semibold leading-none tracking-[-0.02em] text-[#14251f]">
                  Destacados para{" "}
                  {resultado.ocasion?.etiqueta ?? "la temporada"}
                </h3>
                <p className="text-sm text-[#5c6258]">Se ordenan solos</p>
              </div>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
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

          {/* Grilla ------------------------------------------------------ */}
          <div>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="font-display text-[1.65rem] font-semibold leading-none tracking-[-0.02em] text-[#14251f]">
                  {filtrando ? "Resultados" : "Todo el catálogo"}
                </h3>
                <p className="mt-1.5 text-sm text-[#5c6258]">
                  {resultado.visibles.length} de {resultado.total} productos
                </p>
              </div>
            </div>

            {resultado.visibles.length === 0 ? (
              <div className="rounded-[20px] border border-dashed border-[#14251f]/25 px-4 py-10 text-center">
                <p className="font-display text-[1.45rem] font-semibold text-[#14251f]">
                  No encontramos productos con ese filtro.
                </p>
                <p className="mt-1 text-sm text-[#5c6258]">
                  Probá con otra ocasión o mirá el catálogo completo.
                </p>
                <button
                  type="button"
                  onClick={limpiar}
                  className="focus-ring mt-3 inline-flex min-h-[44px] items-center rounded-full border border-[#14251f]/25 px-4 text-sm font-bold text-[#14251f] hover:border-[#14251f] hover:bg-[#f4efe4]"
                >
                  Limpiar filtros
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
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
        </div>
      </div>

      {/* Barra de consulta ------------------------------------------------ */}
      {items.length > 0 ? (
        <div className="sticky bottom-3 z-20">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border-2 border-[#14251f] bg-[#14251f] p-3 pr-4 text-[#fffaf0] shadow-[6px_6px_0_#2d4fe3]">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                <ShoppingBag aria-hidden="true" className="h-4 w-4" />
                Tu consulta · {resumen.items}{" "}
                {resumen.items === 1 ? "producto" : "productos"}
              </p>
              <p className="text-sm text-[#bfcfc3]">
                {resumen.unidades}{" "}
                {resumen.unidades === 1 ? "unidad" : "unidades"} ·{" "}
                {formatMoney(resumen.total)}
              </p>
            </div>
            <button
              type="button"
              onClick={abrirConsulta}
              className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#d8f36a] px-4 py-2 text-sm font-bold text-[#14251f] transition-colors hover:bg-[#e6fa8b] motion-reduce:transition-none"
            >
              Ver consulta
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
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
