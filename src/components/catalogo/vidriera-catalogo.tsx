"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, ChevronDown, Heart, Layers, Search, SearchX, ShoppingBag, SlidersHorizontal, Sparkles, X } from "lucide-react";

import {
  categoriasCatalogo,
  filtrarCatalogo,
  filtrarPorPromocion,
  precioCatalogo,
  productosVisibles,
  urlCatalogo,
  urlProducto,
  type FiltroPromocion,
  type NegocioCatalogo,
  type ProductoCatalogo,
} from "@/lib/catalogo";
import type { ReservaEncargo } from "@/lib/reservaEncargo";
import { todayISO } from "@/lib/format";
import { debeMostrarGrupoOcasion, ocasionActiva, agruparProductosOcasion, motivoOcasion, productosDeOcasion, TEXTO_VOLVER_CATALOGO_PRINCIPAL, textoVerTodosOcasion } from "@/lib/calendarioEstacional";
import { avisoCatalogo, priorizarCatalogo, temporadaDeFecha } from "@/lib/temporadasCatalogo";
import {
  alternarFavorito,
  guardarFavoritos,
  leerFavoritos,
} from "./carrito";
import { CarritoConsulta } from "./carrito-consulta";
import { useCarritoCatalogo } from "./useCarritoCatalogo";
import { InteresesComprador, type SeleccionIntereses } from "./intereses-comprador";
import { leerIntereses } from "./intereses";
import { guardarCatalogoCache } from "@/lib/catalogoCache";
import {
  aprendizajeVacio,
  borrarAprendizaje,
  leerAprendizaje,
  ordenarPorAfinidad,
  registrarAprendizaje,
  type AprendizajeLocal,
} from "@/lib/aprendizajeLocal";
import { filtrarPorIntencion } from "@/lib/interesesCatalogo";
import { conteosPorFiltro, filtrosVisibles, textoVacioFiltro } from "./filtros";
import { SugerenciaDiscreta } from "./sugerencia-discreta";
import { sugerenciasDe } from "./sugerencias";
import { ComboPublicoModal } from "./combo-publico";
import { CombosPublicos } from "./combos-publicos";
import { BotonSubir } from "./boton-subir";
import { BotonBuscarRapido } from "./boton-buscar-rapido";
import { CaidaFestiva } from "./caida-festiva";
import { SondeoDemanda } from "./sondeo-demanda";
import { Sheet } from "@/components/ui/sheet";
import { TiraFavoritos } from "./tira-favoritos";
import type { SondeoPublico } from "@/lib/sondeos";
import type { TesteoPublico } from "@/lib/testeosNube";
import { registrarFavoritoPublico, favoritoYaContadoEnEsteDispositivo } from "@/lib/favoritosNube";
import { contarFavoritos } from "@/lib/favoritosContador";
import { registrarBusquedaPublica } from "@/lib/radarNube";
import type { ProductoFavorito } from "@/lib/favoritosNube";
import type { ComboCatalogo } from "@/lib/combos";
import { TarjetaProducto } from "./tarjeta-producto";
import { BannerBienvenida } from "./banner-bienvenida";
import { BannerIntencionVenta } from "./banner-intencion-venta";
import { CarruselDestacados } from "./carrusel-destacados";
import { PromoRelampagoCarrusel } from "./promo-relampago-carrusel";
import { BloqueTesteo } from "./bloque-testeo";
import { ID_BUSCADOR_CATALOGO, PLACEHOLDER_BUSQUEDA_CATALOGO, SECCIONES_CATALOGO, comportamientoScroll } from "./navegacion";
import {
  aplicarPromoAProducto,
  cantidadDestacadosVisibles,
  type PromoPublica,
} from "@/lib/promoRelampago";
import { EventosCatalogo } from "@/components/catalogo/EventosCatalogo";
import { EventoCompletoModal } from "@/components/catalogo/EventoCompletoModal";
import type { EventoPromocional } from "@/lib/eventosCatalogo";
import { consultarPromosActivas } from "@/lib/promoNube";

export interface PedidoInicialCatalogo {
  items: ReadonlyArray<{ productoId: string; cantidad: number }>;
  descartados: number;
  duplicados: number;
  truncado: boolean;
  cuotas?: string | null;
  monto?: string | null;
  promo?: boolean;
  promoCuotas?: string | null;
  promoMonto?: string | null;
}

export interface VidrieraCatalogoProps {
  negocio: NegocioCatalogo;
  productos: ProductoCatalogo[];
  /**
   * Reservas por encargo locales (las aporta el wrapper cliente que lee
   * IndexedDB). Se restan del stock visible sin tocar `stock_actual` real.
   */
  reservas?: readonly ReservaEncargo[];
  /** `?ref=` de la URL: se propaga a cada ficha para la atribución. */
  referido?: string | null;
  /** Teléfono de la vendedora del `?ref=` (para el destino del WhatsApp). */
  vendedorTelefono?: string | null;
  /** Nombre de la vendedora del `?ref=` (ya saneado en el servidor). */
  vendedorNombre?: string | null;
  /** Fase 54: referencia interna cuando el link lo compartió una empleada. */
  referenciaInterna?: string | null;
  /** Fase 58: combos activos y disponibles del catálogo. */
  combos?: ComboCatalogo[];
  /** Fase 60: productos más guardados por el público. */
  favoritosTop?: ProductoFavorito[];
  /** F2: slug/id de combo a abrir desde `?combo=` al montar. */
  comboInicial?: string | null;
  /** Fase 73: link "Ver todos" de una ocasión (`?ocasion=<id>`). */
  ocasionInicial?: string | null;
  /** Vista dedicada de novedades (`?nuevos=1`); filtra por `nuevo` o `temporada`. */
  nuevosInicial?: boolean;
  /** F3b: sondeo de demanda activo (opcional). */
  sondeo?: SondeoPublico | null;
  /** Fase 69: testeo orgánico activo (opcional). */
  testeo?: TesteoPublico | null;
  /** Fase 73: promo relámpago del segundo cuadro (opcional). */
  promo?: PromoPublica | null;
  promos?: PromoPublica[];
  /** Pedido de WhatsApp (`items=` + `vender=1`): se muestra primero acá. */
  pedidoInicial?: PedidoInicialCatalogo | null;
}

/**
 * Vidriera con filtros por categoría (Fase 7) + carrito de consulta (Fase 51).
 *
 * Es el único bloque interactivo del catálogo: filtra en memoria, sin recargar
 * ni volver a pedir la RPC. La grilla es 2 columnas en celular (tipo Instagram),
 * 3 en tablet y 4 en escritorio. Los productos sin stock se descartan acá
 * además de la RPC, para que nunca quede una tarjeta vacía.
 *
 * El carrito vive en memoria (no se persiste) y los favoritos en
 * `localStorage`: el catálogo no vende ni cobra, sólo arma una consulta.
 */
export function VidrieraCatalogo({
  negocio,
  productos,
  reservas = [],
  referido,
  vendedorTelefono,
  vendedorNombre,
  referenciaInterna,
  combos = [],
  favoritosTop = [],
  comboInicial,
  ocasionInicial = null,
  nuevosInicial = false,
  sondeo,
  testeo,
  promo,
  promos = [],
  pedidoInicial = null,
}: VidrieraCatalogoProps) {
  const pedido =
    pedidoInicial && pedidoInicial.items.length > 0 ? pedidoInicial : null;
  const refsPedido = useMemo(
    () =>
      pedido
        ? pedido.items.map((item) => ({
            id: item.productoId,
            cantidad: item.cantidad,
          }))
        : null,
    [pedido],
  );
  const promosIniciales = promos.length > 0 ? promos : promo ? [promo] : [];
  const [promosActuales, setPromosActuales] =
    useState<PromoPublica[]>(promosIniciales);
  const visibles = useMemo(() => {
    const base = productosVisibles(productos, reservas);
    const porProducto = new Map(
      promosActuales.map((fila) => [fila.producto.id, fila]),
    );
    return base.map((producto) => {
      const promoActiva = porProducto.get(producto.id);
      return promoActiva
        ? aplicarPromoAProducto(producto, promoActiva)
        : producto;
    });
  }, [productos, promosActuales, reservas]);
  const categorias = useMemo(() => categoriasCatalogo(visibles), [visibles]);
  const [categoria, setCategoria] = useState<string | null>(null);
  const [filtroRapido, setFiltroRapido] = useState<FiltroPromocion | null>(
    nuevosInicial ? "novedades" : null,
  );
  const promoVisible = promosActuales.length > 0;

  // `?nuevos=1` es una vista compartible. Se actualiza con replaceState para
  // no pedir de nuevo el catálogo ni los RPC auxiliares.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (filtroRapido === "novedades") {
      url.searchParams.set("nuevos", "1");
      url.hash = "productos";
    } else {
      url.searchParams.delete("nuevos");
    }
    if (url.toString() !== window.location.href) {
      window.history.replaceState(null, "", url.toString());
    }
  }, [filtroRapido]);

  useEffect(() => {
    setPromosActuales(promos.length > 0 ? promos : promo ? [promo] : []);
  }, [promo, promos]);

  // Fase 83: la visita se registra en TemaCatalogo (cubre catálogo y ficha).

  const manejarCierrePromo = async (productoId: string) => {
    setPromosActuales((actual) =>
      actual.filter((fila) => fila.producto.id !== productoId),
    );
    const siguiente = await consultarPromosActivas(negocio.slug);
    if (siguiente.estado === "ok") {
      const vigentes = siguiente.promos.filter(
        (fila: { terminaEn: string }) => new Date(fila.terminaEn).getTime() > Date.now() + 300,
      );
      setPromosActuales(vigentes);
    }
  };
  const [busqueda, setBusqueda] = useState("");
  const [menuCategorias, setMenuCategorias] = useState(false);
  const menuCategoriasRef = useRef<HTMLDivElement>(null);
  const filtrosRef = useRef<HTMLDetailsElement>(null);

  // E3/P2: carrito compartido con la ficha (sessionStorage + rehidratación).
  const {
    items: carrito,
    resumen,
    modalidad,
    setModalidad,
    abierto: carritoAbierto,
    abrir,
    cerrar,
    agregar: agregarBase,
    restar,
    cambiarCantidad,
    quitar,
    vaciar,
    hidratado: carritoHidratado,
  } = useCarritoCatalogo(negocio.id, visibles, refsPedido);

  // Diagnóstico del pedido: qué se agregó, qué cantidad se ajustó al stock y
  // qué producto del enlace ya no está disponible. Se calcula recién cuando el
  // carrito terminó de hidratar para no mostrar un falso "no disponible".
  const diagnosticoPedido = useMemo(() => {
    if (!pedido) return null;
    const enCarrito = new Map(
      carrito.map((item) => [item.producto.id, item.cantidad]),
    );
    const faltantes: Array<{ productoId: string; cantidad: number }> = [];
    const ajustados: Array<{ productoId: string; cantidad: number }> = [];
    for (const item of pedido.items) {
      const cantidad = enCarrito.get(item.productoId);
      if (cantidad === undefined) {
        faltantes.push(item);
      } else if (cantidad !== item.cantidad) {
        ajustados.push(item);
      }
    }
    return { faltantes, ajustados };
  }, [carrito, pedido]);

  const agregar = useCallback(
    (producto: ProductoCatalogo) => {
      registrarAprendizaje("consulta", producto.id);
      registrarAprendizaje("producto", producto.id);
      const siguiente = registrarAprendizaje(
        "categoria",
        producto.categoria ?? "",
      );
      setAprendizaje(siguiente);
      agregarBase(producto);
    },
    [agregarBase],
  );

  useEffect(() => {
    setAprendizaje(leerAprendizaje());
  }, []);

  // Espejo local del catálogo para reutilizarlo en navegaciones del móvil.
  // La caché tiene TTL corto: stock y precios se refrescan al vencer.
  useEffect(() => {
    guardarCatalogoCache(negocio.slug, { negocio, productos });
  }, [negocio, productos]);
  // E4: favoritos persistidos en el dispositivo.
  const [favoritos, setFavoritos] = useState<string[]>([]);
  const [soloGuardados, setSoloGuardados] = useState(false);
  // Bloque 4: +1 optimista en el contador cuando el visitante marca el corazón.
  const [contadosLocales, setContadosLocales] = useState<Set<string>>(new Set());
  // P4: categorías elegidas en "¿Qué estás buscando?" (sólo en esta visita).
  const [categoriasInteres, setCategoriasInteres] = useState<string[]>([]);
  const [palabrasClaveInteres, setPalabrasClaveInteres] = useState<string[]>([]);
  const [etiquetaInteres, setEtiquetaInteres] = useState<string | null>(null);
  const [intencionesInteres, setIntencionesInteres] = useState<string[]>([]);
  const [aprendizaje, setAprendizaje] = useState<AprendizajeLocal>(
    aprendizajeVacio,
  );
  // P5c-bis: intereses guardados para la micro-sugerencia.
  const [interesesGuardados, setInteresesGuardados] = useState<string[]>([]);
  // Fase 58: combo abierto en el modal público.
  const [comboAbierto, setComboAbierto] = useState<ComboCatalogo | null>(null);
  const [combosAbiertos, setCombosAbiertos] = useState(false);
  const [interesesAbiertos, setInteresesAbiertos] = useState(false);
  const [ocasionFiltro, setOcasionFiltro] = useState<string | null>(
    ocasionInicial,
  );
  const [destacadoActivoId, setDestacadoActivoId] = useState<string | null>(null);
  const [eventoCompleto, setEventoCompleto] = useState<{
    evento: EventoPromocional;
    productosCatalogo: ProductoCatalogo[];
  } | null>(null);
  const router = useRouter();

  // F2: `?combo=<slug>` abre el combo directo (una sola vez, con datos listos).
  const comboInicialHecho = useRef(false);
  useEffect(() => {
    if (comboInicialHecho.current || !comboInicial || combos.length === 0) {
      return;
    }
    comboInicialHecho.current = true;
    const encontrado = combos.find(
      (fila) => fila.slug === comboInicial || fila.id === comboInicial,
    );
    if (encontrado) setComboAbierto(encontrado);
  }, [comboInicial, combos]);

  // Escuchar evento personalizado para abrir modal completo del evento
  useEffect(() => {
    const handler = (e: CustomEvent) => {
      const { evento, productosCatalogo } = e.detail;
      if (evento && productosCatalogo) {
        setEventoCompleto({ evento, productosCatalogo });
      }
    };
    window.addEventListener("evento:abrir-completo", handler as EventListener);
    return () => window.removeEventListener("evento:abrir-completo", handler as EventListener);
  }, []);

  useEffect(() => {
    setFavoritos(leerFavoritos());
    setInteresesGuardados(leerIntereses().categorias);
  }, []);

  const favoritosSet = useMemo(() => new Set(favoritos), [favoritos]);

  // Bloque 4: total público por producto (top) + +1 optimista del navegador.
  const baseFavoritos = useMemo(
    () => new Map(favoritosTop.map((fila) => [fila.producto.id, fila.favoritos])),
    [favoritosTop],
  );
  const guardadosDe = (productoId: string) =>
    contarFavoritos(
      baseFavoritos.get(productoId),
      contadosLocales.has(productoId) ? 1 : 0,
    );

  const alternar = (producto: ProductoCatalogo) => {
    const agregando = !favoritos.includes(producto.id);
    if (agregando) {
      // Fase 60: al agregar avisamos al contador público una vez por equipo.
      const yaContado = favoritoYaContadoEnEsteDispositivo(producto.id);
      void registrarFavoritoPublico(negocio.slug, producto.id);
      if (!yaContado) {
        setContadosLocales((previos) => new Set(previos).add(producto.id));
      }
    } else if (contadosLocales.has(producto.id)) {
      setContadosLocales((previos) => {
        const siguiente = new Set(previos);
        siguiente.delete(producto.id);
        return siguiente;
      });
    }
    setFavoritos((actual) => {
      const siguiente = alternarFavorito(actual, producto.id);
      guardarFavoritos(siguiente);
      return siguiente;
    });
  };

  const hoyCatalogo = todayISO();
  const contextoCatalogo = useMemo(
    () => ({
      hoyISO: hoyCatalogo,
      ocasion: ocasionActiva(hoyCatalogo),
      temporada: temporadaDeFecha(hoyCatalogo),
    }),
    [hoyCatalogo],
  );
  const ocasionSeleccionada =
    contextoCatalogo.ocasion &&
    contextoCatalogo.ocasion.id === ocasionFiltro
      ? contextoCatalogo.ocasion
      : null;
  const sinFiltroExplicito =
    !busqueda.trim() &&
    !categoria &&
    !filtroRapido &&
    !soloGuardados &&
    !ocasionSeleccionada &&
    categoriasInteres.length === 0 &&
    palabrasClaveInteres.length === 0;
  const aviso = avisoCatalogo({
    sinFiltroExplicito,
    ocasion: contextoCatalogo.ocasion,
    temporada: contextoCatalogo.temporada,
  });
  const filtroManual = Boolean(
    busqueda.trim() ||
      categoria ||
      filtroRapido ||
      soloGuardados ||
      categoriasInteres.length > 0 ||
      palabrasClaveInteres.length > 0,
  );
  const grupoOcasion = useMemo(() => {
    if (!contextoCatalogo.ocasion || !sinFiltroExplicito) return null;
    return agruparProductosOcasion(visibles, contextoCatalogo.ocasion);
  }, [visibles, contextoCatalogo.ocasion, sinFiltroExplicito]);
  const avisoVisible = aviso?.tipo === "temporada" ? aviso : null;

  const filtrados = useMemo(() => {
    const baseCatalogo = ocasionSeleccionada
      ? productosDeOcasion(visibles, ocasionSeleccionada)
      : sinFiltroExplicito
        ? priorizarCatalogo(visibles, contextoCatalogo)
        : visibles;
    const base = soloGuardados
      ? baseCatalogo.filter((producto) => favoritosSet.has(producto.id))
      : baseCatalogo;
    const porInteres = filtrarPorIntencion(base, {
      categorias: categoriasInteres,
      palabrasClave: palabrasClaveInteres,
    });
    const filtradosBase = filtrarPorPromocion(
      filtrarCatalogo(porInteres, busqueda, categoria),
      filtroRapido,
    );
    const ordenados = ordenarPorAfinidad(
      filtradosBase,
      aprendizaje,
      intencionesInteres,
    );
    if (!pedido) return ordenados;
    // Modo pedido: la vidriera se enfoca en los productos que vinieron en el
    // enlace de WhatsApp. El resto del catálogo sigue en "Ver todo el catálogo".
    const idsPedido = new Set(pedido.items.map((item) => item.productoId));
    return ordenados.filter((producto) => idsPedido.has(producto.id));
  }, [
    visibles,
    busqueda,
    categoria,
    filtroRapido,
    soloGuardados,
    favoritosSet,
    categoriasInteres,
    palabrasClaveInteres,
    sinFiltroExplicito,
    contextoCatalogo,
    ocasionSeleccionada,
    aprendizaje,
    intencionesInteres,
    pedido,
  ]);

  const productosGrupoOcasion = ocasionSeleccionada
    ? filtrados
    : grupoOcasion?.grupo ?? [];
  const productosResto = ocasionSeleccionada
    ? []
    : grupoOcasion?.resto ?? [];
  const mostrarGrupoOcasion =
    !pedido &&
    debeMostrarGrupoOcasion({
      hayFiltroManual: filtroManual,
      hayOcasion: Boolean(ocasionSeleccionada || contextoCatalogo.ocasion),
      cantidad: productosGrupoOcasion.length,
    });

  // F3a: búsqueda sin resultados (sólo texto, sin filtros de categoría/etiqueta).
  const resultadosBusqueda = useMemo(
    () => filtrarCatalogo(visibles, busqueda, null),
    [visibles, busqueda],
  );

  useEffect(() => {
    const texto = busqueda.trim();
    if (!texto || resultadosBusqueda.length > 0) return;
    const timer = window.setTimeout(() => {
      void registrarBusquedaPublica(negocio.slug, texto, 0);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [busqueda, resultadosBusqueda.length, negocio.slug]);

  // Fase 50: cuántos productos hay detrás de cada chip, para no mostrar botones
  // que llevan a una grilla vacía sin explicación.
  const conteos = useMemo(() => conteosPorFiltro(visibles), [visibles]);
  const nuevosCount =
    conteos.find((filtro) => filtro.valor === "novedades")?.cantidad ?? 0;
  const filtrosDisponibles = useMemo(
    () => filtrosVisibles(conteos, filtroRapido),
    [conteos, filtroRapido],
  );
  const vacio = textoVacioFiltro(filtroRapido);
  // P5c-bis: una sola micro-sugerencia, siempre con datos reales.
  const sugerencia = useMemo(
    () =>
      sugerenciasDe({
        productos: visibles,
        intereses: { categorias: interesesGuardados },
      }),
    [visibles, interesesGuardados],
  );

  useEffect(() => {
    if (!menuCategorias) return;

    const alTocarFuera = (evento: MouseEvent) => {
      if (
        menuCategoriasRef.current &&
        !menuCategoriasRef.current.contains(evento.target as Node)
      ) {
        setMenuCategorias(false);
      }
    };
    const alPresionarEscape = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setMenuCategorias(false);
    };

    document.addEventListener("mousedown", alTocarFuera);
    document.addEventListener("keydown", alPresionarEscape);
    return () => {
      document.removeEventListener("mousedown", alTocarFuera);
      document.removeEventListener("keydown", alPresionarEscape);
    };
  }, [menuCategorias]);

  const limpiarFiltros = () => {
    setBusqueda("");
    setCategoria(null);
    setFiltroRapido(null);
    setSoloGuardados(false);
    setCategoriasInteres([]);
    setPalabrasClaveInteres([]);
    setEtiquetaInteres(null);
    setIntencionesInteres([]);
  };

  const verNuevos = () => {
    limpiarFiltros();
    setOcasionFiltro(null);
    setFiltroRapido("novedades");
    irASeccion(SECCIONES_CATALOGO.productos);
  };

  const volverDeNuevos = () => {
    limpiarFiltros();
    setOcasionFiltro(null);
    irASeccion(SECCIONES_CATALOGO.productos);
  };

  /** Buscar o elegir categoría invalida atajos que podían dejar la grilla vacía. */
  const verTodosOcasion = () => {
    if (!contextoCatalogo.ocasion) return;
    registrarAprendizaje("ocasion", contextoCatalogo.ocasion.id);
    setOcasionFiltro(contextoCatalogo.ocasion.id);
    irASeccion(SECCIONES_CATALOGO.productos);
  };

  const verCatalogoCompleto = () => {
    setOcasionFiltro(null);
    if (typeof window !== "undefined") {
      const destino = new URL(window.location.href);
      destino.searchParams.delete("ocasion");
      window.history.replaceState({}, "", destino.toString());
    }
  };

  const cambiarBusqueda = (valor: string) => {
    const limpio = valor.trim();
    if (limpio.length >= 3) {
      setAprendizaje(registrarAprendizaje("busqueda", limpio));
    }
    setBusqueda(valor);
    setFiltroRapido(null);
    setSoloGuardados(false);
    setCategoriasInteres([]);
    setPalabrasClaveInteres([]);
    setEtiquetaInteres(null);
    setIntencionesInteres([]);
  };

  const elegirCategoria = (nombre: string | null) => {
    if (nombre) {
      setAprendizaje(registrarAprendizaje("categoria", nombre));
    }
    setCategoria(nombre);
    setFiltroRapido(null);
    setSoloGuardados(false);
    setCategoriasInteres([]);
    setPalabrasClaveInteres([]);
    setEtiquetaInteres(null);
    setIntencionesInteres([]);
    setMenuCategorias(false);
  };

  const cerrarFiltros = () => {
    if (filtrosRef.current) filtrosRef.current.open = false;
  };

  const irASeccion = (id: string) => {
    document.getElementById(id)?.scrollIntoView({
      behavior: comportamientoScroll(
        typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      ),
      block: "start",
    });
  };

  const tarjetaProducto = (
    producto: ProductoCatalogo,
    enOcasion = false,
  ) => (
    <li
      key={producto.id}
      className={
        pedido
          ? "min-w-0 rounded-2xl ring-2 ring-accent/25"
          : "min-w-0"
      }
    >
      <TarjetaProducto
        negocio={negocio}
        producto={producto}
        referido={referido}
        onAgregar={agregar}
        onRestar={(producto) => restar(producto.id)}
        onQuitar={(producto) => quitar(producto.id)}
        insigniaOcasion={
          enOcasion && (ocasionSeleccionada ?? contextoCatalogo.ocasion)
            ? {
                etiqueta: (ocasionSeleccionada ?? contextoCatalogo.ocasion)!
                  .etiqueta,
                motivo: motivoOcasion(
                  (ocasionSeleccionada ?? contextoCatalogo.ocasion)!.id,
                ),
              }
            : null
        }
        cantidadEnCarrito={
          carrito.find((item) => item.producto.id === producto.id)?.cantidad ?? 0
        }
        favorito={favoritosSet.has(producto.id)}
        guardados={guardadosDe(producto.id)}
        onFavorito={alternar}
      />
    </li>
  );

  return (
    <section
      aria-labelledby="vidriera"
      className="relative isolate mt-3 sm:mt-4"
    >
      <CaidaFestiva ocasion={contextoCatalogo.ocasion} />

      <BannerBienvenida
        negocio={negocio}
        ocasion={contextoCatalogo.ocasion}
      />

      {pedido ? (
        <section
          id="pedido-whatsapp"
          aria-labelledby="pedido-whatsapp-titulo"
          className="mt-3 rounded-2xl border border-accent/30 bg-accent-soft/25 p-3 sm:p-4"
        >
          <p className="eyebrow text-[9px]">Pedido de WhatsApp</p>
          <h2
            id="pedido-whatsapp-titulo"
            className="mt-0.5 font-display text-lg font-semibold text-ink"
          >
            Productos de tu pedido
          </h2>
          <p className="mt-0.5 text-xs text-ink-2">
            {pedido.items.length}{" "}
            {pedido.items.length === 1 ? "producto" : "productos"} en el
            pedido. Revisá el catálogo y continuá en la app de ventas.
          </p>

          {carritoHidratado && diagnosticoPedido ? (
            <div className="mt-2 space-y-1 text-xs">
              {diagnosticoPedido.ajustados.length > 0 ? (
                <p role="status" className="text-ink-2">
                  Ajustamos la cantidad de{" "}
                  {diagnosticoPedido.ajustados.length}{" "}
                  {diagnosticoPedido.ajustados.length === 1
                    ? "producto"
                    : "productos"}{" "}
                  al stock disponible.
                </p>
              ) : null}
              {diagnosticoPedido.faltantes.length > 0 ? (
                <p role="alert" className="font-medium text-danger">
                  {diagnosticoPedido.faltantes.length}{" "}
                  {diagnosticoPedido.faltantes.length === 1
                    ? "producto del pedido ya no está disponible y no se agregó."
                    : "productos del pedido ya no están disponibles y no se agregaron."}
                </p>
              ) : null}
              {pedido.descartados > 0 ||
              pedido.duplicados > 0 ||
              pedido.truncado ? (
                <p role="status" className="text-ink-2">
                  {[
                    pedido.descartados > 0
                      ? `Había ${pedido.descartados} dato${
                          pedido.descartados === 1 ? "" : "s"
                        } inválido${
                          pedido.descartados === 1 ? "" : "s"
                        } en el enlace y ${
                          pedido.descartados === 1 ? "se omitió." : "se omitieron."
                        }`
                      : null,
                    pedido.duplicados > 0
                      ? `Sumamos ${pedido.duplicados} producto${
                          pedido.duplicados === 1 ? "" : "s"
                        } repetido${
                          pedido.duplicados === 1 ? "" : "s"
                        } del enlace.`
                      : null,
                    pedido.truncado
                      ? "El enlace traía más de 20 productos; mostramos los primeros 20."
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      <div
        className={
          promoVisible
            ? "grid h-[22rem] w-full grid-cols-2 items-stretch gap-3 sm:h-[24rem] sm:max-w-2xl"
            : "flex w-full flex-col gap-3 sm:max-w-sm"
        }
      >
        <CarruselDestacados
          negocio={negocio}
          productos={visibles}
          referido={referido}
          cantidadVisible={cantidadDestacadosVisibles(promoVisible)}
          esFavorito={(producto) => favoritosSet.has(producto.id)}
          onFavorito={alternar}
          onActivoChange={setDestacadoActivoId}
        />

        {promoVisible ? (
          <PromoRelampagoCarrusel
            negocio={negocio}
            promos={promosActuales}
            referido={referido}
            onCerrar={(productoId) => void manejarCierrePromo(productoId)}
          />
        ) : null}
      </div>

      {/* Eventos promocionales (solo si hay evento vigente) */}
      <EventosCatalogo
        negocioSlug={negocio.slug}
        maxItems={4}
        productosCatalogo={visibles}
      />

      <BloqueTesteo
        negocio={negocio}
        testeo={testeo ?? null}
        excluirProductoId={destacadoActivoId}
        referido={referido}
      />

      <TiraFavoritos
        negocio={negocio}
        productos={favoritosTop}
        referido={referido}
      />

      {avisoVisible ? (
        <div className="mt-3 rounded-xl border border-line bg-surface-2/40 px-3 py-3">
          <div className="flex items-start gap-2">
            <Sparkles
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-accent"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">
                {avisoVisible.etiqueta}
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
                {avisoVisible.detalle}
              </p>
            </div>
          </div>
        </div>
      ) : null}
      {/* Accesos rápidos: separados de los filtros de productos. */}
      <div
        className="mt-3 flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Accesos rápidos"
      >
        <span className="eyebrow mr-1 text-[9px]">Explorar</span>
        {combos.length > 0 ? (
          <button
            type="button"
            onClick={() => setCombosAbiertos(true)}
            className="focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
          >
            <Layers aria-hidden="true" className="h-4 w-4 text-accent" />
            Ir a Combos
            <span className="tabular rounded-full bg-surface-2 px-1.5 text-[11px] font-semibold">
              {combos.length}
            </span>
          </button>
        ) : null}

        {nuevosCount > 0 ? (
          <button
            type="button"
            onClick={verNuevos}
            aria-pressed={filtroRapido === "novedades"}
            className={
              filtroRapido === "novedades"
                ? "focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-accent bg-accent px-2.5 text-xs font-semibold text-surface"
                : "focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-accent/40 bg-surface px-2.5 text-xs font-semibold text-accent transition hover:bg-accent-soft/50"
            }
          >
            <Sparkles aria-hidden="true" className="h-4 w-4" />
            Nuevos
            <span className="tabular rounded-full bg-surface/20 px-1.5 text-[10px] font-semibold">
              {nuevosCount}
            </span>
          </button>
        ) : null}

        <button
          type="button"
          aria-pressed={soloGuardados}
          onClick={() => {
            setSoloGuardados((valor) => !valor);
            setCategoria(null);
            setFiltroRapido(null);
            setBusqueda("");
            setCategoriasInteres([]);
            setPalabrasClaveInteres([]);
            setEtiquetaInteres(null);
            setIntencionesInteres([]);
            irASeccion(SECCIONES_CATALOGO.productos);
          }}
          className={
            soloGuardados
              ? "focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-danger bg-danger px-2.5 text-xs font-semibold text-surface"
              : "focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
          }
        >
          <Heart
            aria-hidden="true"
            className={soloGuardados ? "h-4 w-4 fill-current" : "h-4 w-4"}
          />
          Guardados
          <span className="tabular rounded-full bg-surface-2 px-1.5 text-[10px] font-semibold text-ink-3">
            {favoritos.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setInteresesAbiertos(true)}
          className="focus-ring inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
        >
          <Sparkles aria-hidden="true" className="h-4 w-4" />
          ¿Qué buscás?
        </button>
      </div>

      {/* Filtros en desplegable: no ocupan una fila permanente. */}
      {filtrosDisponibles.length > 0 ||
      favoritos.length > 0 ||
      filtroRapido ? (
        <details ref={filtrosRef} className="relative mt-3">
          <summary className="focus-ring inline-flex min-h-[40px] cursor-pointer list-none items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink [&::-webkit-details-marker]:hidden">
            <SlidersHorizontal aria-hidden="true" className="h-4 w-4" />
            Filtros
            {filtroRapido || soloGuardados ? (
              <span className="rounded-full bg-ink px-1.5 text-[10px] font-semibold text-paper">
                {(filtroRapido ? 1 : 0) + (soloGuardados ? 1 : 0)}
              </span>
            ) : null}
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
          </summary>

          <div className="absolute left-0 z-30 mt-1 w-[min(22rem,calc(100vw-2rem))] rounded-lg border border-line bg-surface p-2 shadow-sheet">
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtros de productos">
              {filtroRapido ? (
                <button
                  type="button"
                  onClick={() => {
                    setFiltroRapido(null);
                    cerrarFiltros();
                  }}
                  className="focus-ring inline-flex min-h-[36px] items-center rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2"
                >
                  Todas
                </button>
              ) : null}

              {filtrosVisibles(conteos, filtroRapido).map((filtro) => {
                const activo = filtroRapido === filtro.valor;
                return (
                  <button
                    key={filtro.etiqueta}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => {
                      setFiltroRapido(filtro.valor);
                      cerrarFiltros();
                    }}
                    className={
                      activo
                        ? "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-accent bg-accent px-2.5 text-xs font-semibold text-surface"
                        : "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                    }
                  >
                    {filtro.etiqueta}
                    {filtro.cantidad > 1 ? (
                      <span
                        aria-hidden="true"
                        className={
                          activo
                            ? "tabular rounded-full bg-surface/25 px-1.5 text-[10px] font-semibold"
                            : "tabular rounded-full bg-surface-2 px-1.5 text-[10px] font-semibold text-ink-3"
                        }
                      >
                        {filtro.cantidad}
                      </span>
                    ) : null}
                  </button>
                );
              })}

              {favoritos.length > 0 ? (
                <button
                  type="button"
                  aria-pressed={soloGuardados}
                  onClick={() => {
                    setSoloGuardados((valor) => !valor);
                    cerrarFiltros();
                  }}
                  className={
                    soloGuardados
                      ? "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-danger bg-danger px-2.5 text-xs font-semibold text-surface"
                      : "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:text-ink"
                  }
                >
                  <Heart
                    aria-hidden="true"
                    className={soloGuardados ? "h-4 w-4 fill-current" : "h-4 w-4"}
                    strokeWidth={1.9}
                  />
                  Guardados
                  <span className="tabular rounded-full bg-surface-2 px-1.5 text-[10px] font-semibold text-ink-3">
                    {favoritos.length}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </details>
      ) : null}

      <div className="mt-3 flex items-center justify-between gap-3 border-b border-line pb-1.5">
        <h2 id="vidriera" className="eyebrow">
          Vidriera
        </h2>
        <div className="flex items-center gap-2">
          <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-ink-2">
            {filtrados.length === visibles.length
              ? `${visibles.length} productos`
              : `${filtrados.length} de ${visibles.length}`}
          </p>
          {categoria || filtroRapido || soloGuardados || categoriasInteres.length > 0 || palabrasClaveInteres.length > 0 ? (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="focus-ring rounded-full px-1.5 py-0.5 text-xs font-medium text-accent hover:underline"
            >
              Limpiar
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-3 space-y-2 border-b border-line/70 pb-2">
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
          />
          <input
            id={ID_BUSCADOR_CATALOGO}
            type="search"
            value={busqueda}
            maxLength={80}
            onChange={(evento) => cambiarBusqueda(evento.target.value)}
            placeholder={PLACEHOLDER_BUSQUEDA_CATALOGO}
            aria-label="Buscar productos por nombre o categoría"
            className="focus-ring min-h-[44px] w-full rounded-full border border-line bg-surface py-2 pl-10 pr-11 text-sm text-ink shadow-sm placeholder:text-ink-3"
          />
          {busqueda ? (
            <button
              type="button"
              onClick={() => cambiarBusqueda("")}
              aria-label="Limpiar búsqueda"
              className="focus-ring absolute right-0.5 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface-2 hover:text-ink"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      <div
        ref={menuCategoriasRef}
        className="relative z-30 mt-2 w-full sm:max-w-xs"
      >
        <button
          type="button"
          onClick={() => setMenuCategorias((abierto) => !abierto)}
          aria-haspopup="listbox"
          aria-expanded={menuCategorias}
          aria-controls="menu-categorias"
          className="focus-ring flex min-h-[48px] w-full items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 text-left text-sm font-medium text-ink shadow-sm transition-colors hover:border-line-strong"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="eyebrow shrink-0 text-[9px]">Categoría</span>
            <span className="truncate">{categoria ?? "Todas las categorías"}</span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 text-ink-2 transition-transform ${
              menuCategorias ? "rotate-180" : ""
            }`}
          />
        </button>

        {menuCategorias ? (
          <div
            id="menu-categorias"
            role="listbox"
            aria-label="Todas las categorías"
            className="absolute left-0 right-0 top-[calc(100%+0.4rem)] z-40 max-h-72 overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-sheet"
          >
            <button
              type="button"
              role="option"
              aria-selected={categoria === null}
              onClick={() => elegirCategoria(null)}
              className="focus-ring flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm text-ink transition-colors hover:bg-surface-2"
            >
              Todas las categorías
              {categoria === null ? (
                <Check aria-hidden="true" className="h-4 w-4 text-accent" />
              ) : null}
            </button>

            {categorias.map((nombre) => (
              <button
                key={nombre}
                type="button"
                role="option"
                aria-selected={categoria === nombre}
                onClick={() => elegirCategoria(nombre)}
                className="focus-ring flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm text-ink transition-colors hover:bg-surface-2"
              >
                <span className="truncate">{nombre}</span>
                {categoria === nombre ? (
                  <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-accent" />
                ) : null}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {categoriasInteres.length > 0 || palabrasClaveInteres.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/40 bg-accent-soft/40 px-3 py-2 text-sm">
          <span className="min-w-0 text-ink-2">
            Mostrando lo que te interesa
            {etiquetaInteres ? `: ${etiquetaInteres}` : ""}
            {categoriasInteres.length > 0 ? (
              <span className="font-semibold text-ink">
                {" · "}
                {categoriasInteres.slice(0, 4).join(", ")}
                {categoriasInteres.length > 4
                  ? ` y ${categoriasInteres.length - 4} más`
                  : ""}
              </span>
            ) : null}
          </span>
          <button
            type="button"
            onClick={() => {
              setCategoriasInteres([]);
              setPalabrasClaveInteres([]);
              setEtiquetaInteres(null);
              setIntencionesInteres([]);
            }}
            className="focus-ring rounded-md px-2 py-1 text-sm font-semibold text-accent hover:underline"
          >
            Ver todo el catálogo
          </button>
        </div>
      ) : null}

      {mostrarGrupoOcasion ? (
        <div className="mt-3 space-y-6">
          <section
            id={SECCIONES_CATALOGO.productos}
            aria-label={`Opciones para ${(ocasionSeleccionada ?? contextoCatalogo.ocasion)?.etiqueta ?? "la ocasión"}`}
            className="scroll-mt-24 rounded-2xl border border-accent/30 bg-accent-soft/25 p-3 sm:p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="eyebrow text-[9px]">Selección de la ocasión</p>
                <h2 className="mt-0.5 font-display text-lg font-semibold text-ink">
                  {(ocasionSeleccionada ?? contextoCatalogo.ocasion)?.etiqueta}
                </h2>
                <p className="mt-0.5 text-xs text-ink-2">
                  {(ocasionSeleccionada ?? contextoCatalogo.ocasion)
                    ?.diasRestantes === 0
                    ? "Es hoy."
                    : `Faltan ${
                        (ocasionSeleccionada ?? contextoCatalogo.ocasion)
                          ?.diasRestantes ?? 0
                      } día${
                        (ocasionSeleccionada ?? contextoCatalogo.ocasion)
                          ?.diasRestantes === 1
                          ? ""
                          : "s"
                      }.`}{" "}
                  {productosGrupoOcasion.length} opci
                  {productosGrupoOcasion.length === 1 ? "ón" : "ones"} real
                  {productosGrupoOcasion.length === 1 ? "" : "es"} de este
                  catálogo.
                </p>
              </div>
              <button
                type="button"
                onClick={
                  ocasionSeleccionada
                    ? verCatalogoCompleto
                    : verTodosOcasion
                }
                className="focus-ring inline-flex shrink-0 items-center gap-1 rounded-full border border-accent/40 bg-surface px-2.5 py-1.5 text-xs font-semibold text-accent hover:bg-accent-soft/50"
              >
                {ocasionSeleccionada ? "Volver al catálogo" : "Ver todos"}
                {!ocasionSeleccionada ? (
                  <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                ) : null}
              </button>
            </div>
            <ul className="mt-3 grid grid-cols-2 gap-x-2.5 gap-y-4 md:grid-cols-3 md:gap-x-3 md:gap-y-5 xl:grid-cols-4">
              {(ocasionSeleccionada
                ? productosGrupoOcasion
                : productosGrupoOcasion.slice(0, 8)
              ).map((producto) => tarjetaProducto(producto, true))}
            </ul>
            <div className="mt-3 flex justify-center border-t border-accent/20 pt-3">
              <button
                type="button"
                onClick={
                  ocasionSeleccionada
                    ? verCatalogoCompleto
                    : verTodosOcasion
                }
                className="focus-ring inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-accent/40 bg-surface px-4 text-xs font-semibold text-accent hover:bg-accent-soft/50"
              >
                {ocasionSeleccionada ? (
                  TEXTO_VOLVER_CATALOGO_PRINCIPAL
                ) : (
                  <>
                    {textoVerTodosOcasion(
                      (ocasionSeleccionada ?? contextoCatalogo.ocasion)
                        ?.etiqueta ?? "la ocasión",
                      productosGrupoOcasion.length,
                    )}
                    <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </section>

          {productosResto.length > 0 ? (
            <section aria-labelledby="resto-catalogo">
              <h2 id="resto-catalogo" className="eyebrow">
                Resto del catálogo
              </h2>
              <p className="mt-0.5 text-xs text-ink-3">
                Todos los demás productos disponibles, sin perder nada.
              </p>
              <ul className="mt-3 grid grid-cols-2 gap-x-2.5 gap-y-4 md:grid-cols-3 md:gap-x-3 md:gap-y-5 xl:grid-cols-4">
                {productosResto.map((producto) => tarjetaProducto(producto))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : (
        <>
          {filtroRapido === "novedades" ? (
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-accent/25 bg-accent-soft/25 px-3 py-3">
              <div className="min-w-0">
                <p className="eyebrow text-[9px]">Nuevos</p>
                <h2 className="mt-0.5 font-display text-lg font-semibold text-ink">
                  Lo último y nueva temporada
                </h2>
                <p className="mt-0.5 text-xs text-ink-2">
                  {filtrados.length === 1
                    ? "1 producto elegido por la tienda."
                    : `${filtrados.length} productos elegidos por la tienda.`}
                </p>
              </div>
              <button
                type="button"
                onClick={volverDeNuevos}
                className="focus-ring inline-flex min-h-[40px] items-center gap-1 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-ink-2 hover:border-line-strong hover:text-ink"
              >
                Ver todo el catálogo
              </button>
            </div>
          ) : null}
          <ul
            id={SECCIONES_CATALOGO.productos}
            className="mt-3 grid scroll-mt-24 grid-cols-2 gap-x-2.5 gap-y-4 md:grid-cols-3 md:gap-x-3 md:gap-y-5 xl:grid-cols-4"
          >
            {filtrados.map((producto) => tarjetaProducto(producto))}
          </ul>
        </>
      )}

      {ocasionSeleccionada && !mostrarGrupoOcasion ? (
        <div className="mt-4 flex justify-center">
          <button
            type="button"
            onClick={verCatalogoCompleto}
            className="focus-ring inline-flex min-h-[44px] items-center justify-center rounded-full border border-accent/40 bg-surface px-4 text-xs font-semibold text-accent hover:bg-accent-soft/50"
          >
            {TEXTO_VOLVER_CATALOGO_PRINCIPAL}
          </button>
        </div>
      ) : null}

      {filtrados.length === 0 ? (
        <div className="mt-6 flex flex-col items-center rounded-xl border border-line bg-surface px-6 py-10 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-accent-soft text-accent">
            {soloGuardados ? (
              <Heart aria-hidden="true" className="h-7 w-7" strokeWidth={1.7} />
            ) : (
              <SearchX aria-hidden="true" className="h-7 w-7" strokeWidth={1.7} />
            )}
          </span>
          <h3 className="mt-4 font-display text-xl text-ink">
            {pedido
              ? "No encontramos productos disponibles de tu pedido"
              : soloGuardados && favoritos.length === 0 && !vacio
              ? "Todavía no guardaste productos"
              : vacio
                ? vacio.titulo
                : "No encontramos nada con esa búsqueda"}
          </h3>
          <p className="mt-1 max-w-xs text-sm text-ink-2">
            {pedido
              ? "Puede que se hayan agotado o dejado de publicar. Podés volver a ver todo el catálogo."
              : soloGuardados && favoritos.length === 0 && !vacio
              ? "Tocá el corazón de un producto para volver a encontrarlo acá."
              : vacio
                ? vacio.detalle
                : "Probá con otra palabra o quitá el filtro de categoría."}
          </p>
          {pedido ? (
            <a
              href={urlCatalogo(negocio.slug, referido)}
              className="focus-ring mt-5 inline-flex min-h-[44px] items-center justify-center rounded-md bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-ink-2"
            >
              Ver todo el catálogo
            </a>
          ) : (
            <button
              type="button"
              onClick={limpiarFiltros}
              className="focus-ring mt-5 inline-flex min-h-[44px] items-center justify-center rounded-md bg-ink px-5 text-sm font-semibold text-paper transition hover:bg-ink-2"
            >
              {soloGuardados || vacio ? "Ver todas las prendas" : "Limpiar búsqueda"}
            </button>
          )}
        </div>
      ) : null}

      {/* Sondeo al final del recorrido: no corta la grilla. */}
      <div id={SECCIONES_CATALOGO.sondeo} className="scroll-mt-24">
        {sondeo ? <SondeoDemanda sondeo={sondeo} /> : null}
      </div>

      {!pedido ? (
        <>
          <BotonSubir tieneCarrito={carrito.length > 0} />
          <BotonBuscarRapido
            tieneCarrito={carrito.length > 0}
            onBuscar={() => setInteresesAbiertos(true)}
          />
        </>
      ) : null}

      {/* E3: barra del carrito + consulta (el catálogo no vende ni cobra). */}
      {!pedido && carrito.length > 0 ? (
        <>
          <div className="h-20" aria-hidden="true" />
          <div className="fixed inset-x-3 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-2xl sm:inset-x-auto sm:left-1/2 sm:w-[min(36rem,calc(100vw-2rem))] sm:-translate-x-1/2">
          <button
            type="button"
            onClick={() => abrir()}
            className="focus-ring flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl border border-white/15 bg-ink px-4 text-paper shadow-2xl transition hover:opacity-95"
          >
            <span className="flex items-center gap-2 text-sm font-semibold">
              <ShoppingBag aria-hidden="true" className="h-5 w-5" />
              {resumen.unidades} {resumen.unidades === 1 ? "unidad" : "unidades"}
              <span className="text-paper/60">·</span>
              <span className="tabular">{precioCatalogo(resumen.total, negocio.moneda)}</span>
            </span>
            <span className="rounded-full bg-accent px-3 py-1.5 text-sm font-semibold text-surface">
              Ver consulta
            </span>
          </button>
          </div>
        </>
      ) : null}

      {/* Modo pedido: reemplaza la barra de consulta por la entrada a la app
          de ventas. El pedido son items/ref/precios públicos, nunca PII. */}
      {pedido && carritoHidratado && carrito.length > 0 ? (
        <>
          <div className="h-44" aria-hidden="true" />
          <BannerIntencionVenta
            productoId={carrito[0]?.producto.id ?? pedido.items[0]?.productoId ?? ""}
            negocioId={negocio.id}
            negocioSlug={negocio.slug}
            referido={referido}
            cuotas={pedido.cuotas ?? null}
            monto={pedido.monto ?? null}
            promo={pedido.promo === true}
            promoCuotas={pedido.promoCuotas ?? null}
            promoMonto={pedido.promoMonto ?? null}
            itemsPedido={carrito.map((item) => ({
              productoId: item.producto.id,
              cantidad: item.cantidad,
            }))}
          />
        </>
      ) : null}

      <CarritoConsulta
        open={carritoAbierto}
        onClose={cerrar}
        items={carrito}
        onCantidad={cambiarCantidad}
        onQuitar={quitar}
        onVaciar={vaciar}
        modalidad={modalidad}
        onModalidad={setModalidad}
        negocio={negocio}
        vendedorTelefono={vendedorTelefono}
        vendedorNombre={vendedorNombre}
        referenciaInterna={referenciaInterna}
        referido={referido}
      />

      {!pedido ? (
        <SugerenciaDiscreta
          sugerencia={sugerencia}
          elevada={carrito.length > 0}
          pausada={carritoAbierto}
          onNavegar={(elegida) => {
            if (elegida.productoSlug) {
              router.push(
                urlProducto(negocio.slug, elegida.productoSlug, referido),
              );
              return;
            }
            if (elegida.categoria) elegirCategoria(elegida.categoria);
          }}
        />
      ) : null}

      {comboAbierto ? (
        <ComboPublicoModal
          negocio={negocio}
          combo={comboAbierto}
          catalogo={visibles}
          referido={referido}
          vendedorTelefono={vendedorTelefono}
          vendedorNombre={vendedorNombre}
          referenciaInterna={referenciaInterna}
          onClose={() => setComboAbierto(null)}
        />
      ) : null}

      <Sheet
        open={combosAbiertos}
        onClose={() => setCombosAbiertos(false)}
        title="Combos"
        description="Productos armados con descuento. Abrí uno para ver el detalle."
      >
        <CombosPublicos
          combos={combos}
          visibles={visibles}
          onAbrir={(combo) => {
            setCombosAbiertos(false);
            setComboAbierto(combo);
          }}
        />
      </Sheet>

      <Sheet
        open={combosAbiertos}
        onClose={() => setCombosAbiertos(false)}
        title="Combos"
        description="Productos armados con descuento. Abrí uno para ver el detalle."
      >
        <CombosPublicos
          combos={combos}
          visibles={visibles}
          onAbrir={(combo) => {
            setCombosAbiertos(false);
            setComboAbierto(combo);
          }}
        />
      </Sheet>

      {eventoCompleto ? (
        <EventoCompletoModal
          open={true}
          onClose={() => setEventoCompleto(null)}
          evento={eventoCompleto.evento}
          negocio={negocio}
          productosCatalogo={eventoCompleto.productosCatalogo}
          referido={referido}
          vendedorTelefono={vendedorTelefono}
          vendedorNombre={vendedorNombre}
        />
      ) : null}

      <Sheet
        open={interesesAbiertos}
        onClose={() => setInteresesAbiertos(false)}
        title="¿Qué estás buscando?"
        description="Elegí categorías o contanos una ocasión; te mostramos ideas reales del catálogo. Se guarda sólo en este dispositivo."
      >
        <InteresesComprador
          key={interesesAbiertos ? "abierto" : "cerrado"}
          abiertoInicial
          onCerrar={() => setInteresesAbiertos(false)}
          categorias={categorias}
          productos={visibles.map((producto) => ({
            nombre: producto.nombre,
            categoria: producto.categoria,
          }))}
          onVerInteres={(seleccion: SeleccionIntereses) => {
            setCategoriasInteres(seleccion.categorias);
            setPalabrasClaveInteres(seleccion.palabrasClave);
            setEtiquetaInteres(seleccion.etiqueta);
            setIntencionesInteres(seleccion.intenciones);
            for (const categoria of seleccion.categorias) {
              setAprendizaje(registrarAprendizaje("categoria", categoria));
            }
            if (seleccion.etiqueta) {
              setAprendizaje(
                registrarAprendizaje("ocasion", seleccion.etiqueta),
              );
            }
            setSoloGuardados(false);
            setInteresesAbiertos(false);
            irASeccion(SECCIONES_CATALOGO.productos);
          }}
          onVerTodo={() => {
            setCategoriasInteres([]);
            setPalabrasClaveInteres([]);
            setEtiquetaInteres(null);
            setIntencionesInteres([]);
            setInteresesAbiertos(false);
            irASeccion(SECCIONES_CATALOGO.productos);
          }}
        />
      </Sheet>
    </section>
  );
}
