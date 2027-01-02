"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Globe,
  ImageOff,
  LoaderCircle,
  Lock,
  MapPin,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Trash2,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { ListSkeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { Monograma } from "@/components/productos/Monograma";
import { construirCategorias } from "@/components/productos/categorias";
import { NuevoProductoModal } from "@/components/productos/NuevoProductoModal";
import { textoResumenCatalogo } from "@/components/productos/resumenCatalogo";
import { ImportExportProductos } from "@/components/productos/import-export-productos";
import { MasAcciones } from "@/components/productos/mas-acciones";
import { ReemplazarFotoProducto } from "@/components/productos/reemplazar-foto-producto";
import { OcultarProductoModal } from "@/components/productos/ocultar-producto";
import { RevisarCatalogo } from "@/components/productos/revisar-catalogo";
import { PromoRelampagoEditor } from "@/components/productos/promo-relampago-editor";
import { UbicacionProductoSheet } from "@/components/ventas/ubicacion-producto-sheet";
import { PlanUpgradeModal } from "@/components/suscripcion/PlanProModal";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { usePerfilCompleto } from "@/hooks/usePerfilCompleto";
import {
  limiteProductosDeSuscripcion,
  limiteProductosFallback,
  puedeAgregarProducto,
  textoUsoProductos,
} from "@/lib/planPro";
import {
  actualizarVisibilidadProducto,
  crearProductoLocal,
  eliminarProductoLocal,
  eliminarProductosLocal,
  restaurarProductoLocal,
  useProductos,
  useProductosPapelera,
  vaciarPapeleraLocal,
} from "@/hooks/useData";
import { sincronizarAhora } from "@/db/syncEngine";
import { CATEGORIAS_PRODUCTO } from "@/lib/constants";
import {
  construirCopiaProducto,
  estadoVisibilidad,
  etiquetaVisibilidad,
  filtrarProductosPorVista,
  type VistaCatalogoProductos,
} from "@/lib/producto";
import {
  costoFaltante,
  textoActualizacion,
  tituloActualizacion,
} from "@/lib/productoIndicadores";
import {
  estadoFotoProducto,
  filtrarProductosPorFoto,
  problemasProducto,
} from "@/lib/producto";
import { combosConProducto } from "@/lib/combosNube";
import {
  compararCategoriaNombre,
  linkWhatsappCompartir,
  mensajeCompartirProducto,
  preciosProducto,
  referidoParaCompartir,
  urlAbsoluta,
  urlCatalogo,
  urlProducto,
} from "@/lib/catalogo";
import { formatMoney } from "@/lib/format";
import { AVISO_FOTO_VERTICAL } from "@/lib/fotosOrientacion";
import { cn } from "@/lib/utils";
import type { Producto } from "@/types/models";

const TODAS = "Todas";
type OrdenProductos = "categoria" | "nombre";

function margenPorcentual(producto: Producto): number {
  if (producto.precio_venta <= 0) return 0;
  return Math.round(
    ((producto.precio_venta - producto.precio_costo) / producto.precio_venta) * 100,
  );
}

function tonoStock(producto: Producto): "danger" | "amber" | "neutral" {
  if (producto.stock_actual <= 0) return "danger";
  if (producto.stock_actual <= 3) return "amber";
  return "neutral";
}

function textoStock(producto: Producto): string {
  if (producto.stock_actual <= 0) return "Sin stock";
  if (producto.stock_actual <= 3) return `Quedan ${producto.stock_actual}`;
  return `${producto.stock_actual} en stock`;
}

export default function ProductosPage() {
  const { productos, isLoading, lowStockCount, valorVentaInventario } = useProductos();
  // La revendedora consulta precios: no edita el catálogo ni ve el costo.
  // El link público y el compartir por WhatsApp son para los tres roles.
  const {
    acceso,
    editarProductos,
    esAdmin,
    esGestorCatalogo,
    verPrecioCosto,
    negocio,
    slug,
    planPro,
    planCodigo,
  } = useAcceso();
  const { suscripcion } = useSuscripcion();
  const planActual = suscripcion?.plan ?? null;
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
  const nombrePlan = esFounder
    ? "Founder"
    : planActual?.nombre ??
      (planCodigo === "premium"
        ? "Premium"
        : planCodigo === "pro" || planPro
          ? "Pro"
          : "Freemium");
  const { toast } = useToast();
  // P5b: empleadas y revendedoras comparten sólo con el perfil completo.
  const router = useRouter();
  const { completo: perfilOk, textoFalta } = usePerfilCompleto();
  const compartirBloqueado = !esAdmin && !perfilOk;

  const exigirPerfil = (): boolean => {
    if (esAdmin || perfilOk) return true;
    toast({
      title: "Completá tu perfil para compartir",
      description: textoFalta,
      tone: "error",
    });
    router.push("/perfil");
    return false;
  };

  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState(TODAS);
  const [orden, setOrden] = useState<OrdenProductos>("categoria");
  const [soloStockBajo, setSoloStockBajo] = useState(false);
  // Editor interno: mostrar sólo los que todavía no tienen foto.
  const [soloSinFoto, setSoloSinFoto] = useState(false);
  // Fase 63: revisar todo lo que no está en verde (rojo + amarillo).
  const [soloRevisarFotos, setSoloRevisarFotos] = useState(false);
  const [vistaCatalogo, setVistaCatalogo] =
    useState<VistaCatalogoProductos>("publicados");
  const [seleccionados, setSeleccionados] = useState<Set<string>>(
    () => new Set(),
  );
  const [loteAEliminar, setLoteAEliminar] = useState<Producto[] | null>(null);
  const [eliminandoLote, setEliminandoLote] = useState(false);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [aperturas, setAperturas] = useState(0);
  const [enEdicion, setEnEdicion] = useState<Producto | null>(null);
  const [aEliminar, setAEliminar] = useState<Producto | null>(null);
  /** Fase 56: producto al que se le está cambiando la visibilidad. */
  const [aOcultar, setAOcultar] = useState<Producto | null>(null);
  /** R4-B3: producto cuya ubicación/almacén se está editando. */
  const [productoParaUbicacion, setProductoParaUbicacion] =
    useState<Producto | null>(null);
  const [eliminando, setEliminando] = useState(false);
  /** Producto cuya copia se está creando (spinner en su tarjeta). */
  const [duplicandoId, setDuplicandoId] = useState<string | null>(null);
  /** Modal de conversión al Plan Pro (tope de 30 productos). */
  const [planProAbierto, setPlanProAbierto] = useState(false);
  /** Vista de papelera (solo dueña/admin). */
  const [vistaPapelera, setVistaPapelera] = useState(false);
  const [restaurandoId, setRestaurandoId] = useState<string | null>(null);
  const [vaciarPapeleraAbierto, setVaciarPapeleraAbierto] = useState(false);
  const [vaciandoPapelera, setVaciandoPapelera] = useState(false);
  const {
    productos: productosPapelera,
    isLoading: cargandoPapelera,
  } = useProductosPapelera();

  const categorias = useMemo(() => {
    return construirCategorias(
      CATEGORIAS_PRODUCTO,
      productos.map((producto) => producto.categoria),
    );
  }, [productos]);

  const productosOcultos = useMemo(
    () => filtrarProductosPorVista(productos, "ocultos"),
    [productos],
  );
  const productosPublicadosCount = productos.length - productosOcultos.length;

  const filtrados = useMemo(() => {
    const termino = busqueda.trim().toLowerCase();
    return filtrarProductosPorVista(productos, vistaCatalogo)
      .filter((producto) => {
        const coincideTexto =
          !termino ||
          producto.nombre.toLowerCase().includes(termino) ||
          producto.categoria.toLowerCase().includes(termino);
        const coincideCategoria = categoria === TODAS || producto.categoria === categoria;
        const coincideStock = !soloStockBajo || producto.stock_actual <= 3;
        const estadoFoto = estadoFotoProducto(producto).estado;
        const coincideFoto = !soloSinFoto || estadoFoto === "rojo";
        const coincideRevision = !soloRevisarFotos || estadoFoto !== "verde";
        return (
          coincideTexto &&
          coincideCategoria &&
          coincideStock &&
          coincideFoto &&
          coincideRevision
        );
      })
      .sort((a, b) => {
        if (orden === "categoria") return compararCategoriaNombre(a, b);
        return a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" });
      });
  }, [
    productos,
    vistaCatalogo,
    busqueda,
    categoria,
    orden,
    soloStockBajo,
    soloSinFoto,
    soloRevisarFotos,
  ]);

  // La selección pertenece al listado actual: al cambiar búsqueda, filtros o
  // vista se limpia para no dar de baja productos que ya no se están mirando.
  useEffect(() => {
    setSeleccionados(new Set());
  }, [
    busqueda,
    categoria,
    orden,
    soloStockBajo,
    soloSinFoto,
    soloRevisarFotos,
    vistaCatalogo,
  ]);

  useEffect(() => {
    setSeleccionados((previos) => {
      if (previos.size === 0) return previos;
      const ids = new Set(filtrados.map((producto) => producto.id));
      const siguiente = new Set(
        [...previos].filter((id) => ids.has(id)),
      );
      return siguiente.size === previos.size ? previos : siguiente;
    });
  }, [filtrados]);

  const todosSeleccionados =
    filtrados.length > 0 &&
    filtrados.every((producto) => seleccionados.has(producto.id));

  const abrirNuevo = () => {
    // Defensa en profundidad: la UI ya oculta el botón, pero un handler
    // disparado por error tampoco debe abrir el formulario de alta.
    if (!editarProductos) return;
    // Plan Gratis: el alta número 31 se frena y se ofrece el Plan Pro.
    if (!puedeAgregarProducto(limiteProductos, productos.length)) {
      setPlanProAbierto(true);
      return;
    }
    setEnEdicion(null);
    setAperturas((valor) => valor + 1);
    setModalAbierto(true);
  };

  const abrirEdicion = (producto: Producto) => {
    if (!editarProductos) return;
    setEnEdicion(producto);
    setAperturas((valor) => valor + 1);
    setModalAbierto(true);
  };

  const [revisarAbierto, setRevisarAbierto] = useState(false);
  const [combosDelProducto, setCombosDelProducto] = useState<
    Array<{ id: string; nombre: string }>
  >([]);
  const deepLinkHecho = useRef(false);

  // 3.5: deep link `/productos?editar=<id>` (atajo de 1 clic).
  useEffect(() => {
    if (deepLinkHecho.current || !editarProductos || productos.length === 0) {
      return;
    }
    deepLinkHecho.current = true;
    const id = new URLSearchParams(window.location.search).get("editar");
    if (!id) return;
    const producto = productos.find((fila) => fila.id === id);
    if (producto) abrirEdicion(producto);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productos, editarProductos]);

  // 3.4: avisar si el producto pertenece a combos antes de darlo de baja.
  const pedirEliminar = async (producto: Producto) => {
    if (!esAdmin) return;
    setAEliminar(producto);
    setCombosDelProducto([]);
    const combos = await combosConProducto(producto.id).catch(() => []);
    setCombosDelProducto(combos);
  };

  const problemasCatalogo = useMemo(
    () => productos.filter((producto) => problemasProducto(producto).length > 0).length,
    [productos],
  );
  const sinFotoCount = useMemo(
    () => filtrarProductosPorFoto(productos, "sin_foto").length,
    [productos],
  );
  const revisarCount = useMemo(
    () => filtrarProductosPorFoto(productos, "revisar").length,
    [productos],
  );

  /**
   * Duplica un producto en un solo clic (Fase 44).
   *
   * La copia nace **sin SKU** (para no chocar con `idx_productos_codigo_negocio`
   * ni con el slug único del servidor) y con **stock 0** (una copia no es
   * inventario). El costo se copia sólo para la dueña; para la empleada va en 0
   * y el trigger F19 lo vuelve a forzar del lado del servidor.
   */
  const duplicarProducto = async (producto: Producto) => {
    if (!editarProductos || duplicandoId) return;
    if (!puedeAgregarProducto(limiteProductos, productos.length)) {
      setPlanProAbierto(true);
      return;
    }
    setDuplicandoId(producto.id);
    try {
      const datos = construirCopiaProducto(producto, productos, {
        esAdmin,
        // F3: la copia nace con un SKU único (CALZ-002, …) sin pisar el original.
        conCodigo: true,
      });
      const copia = await crearProductoLocal(datos);
      toast({
        title: "Copia creada",
        description: `${copia.nombre}. Revisá el stock y cargale un SKU si lo necesitás.`,
        tone: "success",
      });
    } catch (fallo) {
      toast({
        title: "No pudimos duplicar el producto",
        description:
          fallo instanceof Error ? fallo.message : "Probá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setDuplicandoId(null);
    }
  };

  // Fase 56: ocultar/mostrar en el catálogo sin borrar ni tocar stock.
  const guardarVisibilidad = async (oculto: boolean, hasta: string | null) => {
    if (!aOcultar) return;
    const objetivo = aOcultar;
    try {
      await actualizarVisibilidadProducto(objetivo.id, oculto, hasta);
      toast({
        title: oculto ? "Producto oculto" : "Producto visible",
        description: oculto
          ? hasta
            ? `Vuelve al catálogo el ${hasta.split("-").reverse().join("/")}.`
            : "No aparece en el catálogo hasta que lo muestres."
          : "Ya se muestra en el catálogo público.",
        tone: "success",
      });
      setAOcultar(null);
    } catch (fallo) {
      toast({
        title: "No pudimos cambiar la visibilidad",
        description:
          fallo instanceof Error ? fallo.message : "Probá de nuevo en unos segundos.",
        tone: "error",
      });
      throw fallo;
    }
  };

  // Fase 51 / E2: revendedoras y empleadas comparten con su propio `?ref=`
  // (atribución de contacto). Plan Gratis: el ?ref= es parte del Plan Pro.
  const referidoPropio =
    (esFounder || (planActual ? planActual.codigo !== "freemium" : planPro))
      ? referidoParaCompartir(acceso?.rol, acceso?.userId)
      : null;

  const urlCatalogoAbsoluta = (): string | null => {
    if (!slug) return null;
    const siteUrl =
      process.env.NEXT_PUBLIC_SITE_URL ??
      "https://gaducontrol.vercel.app";
    const ruta = urlCatalogo(slug);
    return urlAbsoluta(
      referidoPropio
        ? `${ruta}?ref=${encodeURIComponent(referidoPropio)}`
        : ruta,
      siteUrl,
    );
  };

  const compartirCatalogo = async () => {
    if (!exigirPerfil()) return;
    const url = urlCatalogoAbsoluta();
    if (!url) {
      toast({
        title: "Todavía no hay link público",
        description:
          "Aplicá el SQL de la Fase 2.1 en Supabase y volvé a abrir la app.",
        tone: "info",
      });
      return;
    }

    try {
      await navigator.clipboard.writeText(url);
      toast({
        title: "Link del catálogo copiado",
        description: url,
        tone: "success",
      });
    } catch {
      toast({
        title: "No pudimos copiar el link",
        description: url,
        tone: "error",
      });
    }
  };

  const compartirCatalogoWhatsApp = () => {
    if (!exigirPerfil()) return;
    const url = urlCatalogoAbsoluta();
    if (!url) {
      toast({
        title: "Todavía no hay link público",
        description:
          "Aplicá el SQL de la Fase 2.1 en Supabase y volvé a abrir la app.",
        tone: "info",
      });
      return;
    }

    const texto = `¡Hola! Mirá mi catálogo online: ${url}`;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(texto)}`,
      "_blank",
      "noopener,noreferrer",
    );
  };

  const abrirCatalogoPublico = () => {
    if (!slug) {
      toast({
        title: "Todavía no hay link público",
        description:
          "Aplicá el SQL de la Fase 2.1 en Supabase y volvé a abrir la app. Después el link se genera solo.",
        tone: "info",
      });
      return;
    }

    const siteUrl =
      process.env.NEXT_PUBLIC_SITE_URL ??
      "https://gaducontrol.vercel.app";
    window.open(
      urlAbsoluta(
        referidoPropio
          ? `${urlCatalogo(slug)}?ref=${encodeURIComponent(referidoPropio)}`
          : urlCatalogo(slug),
        siteUrl,
      ),
      "_blank",
      "noopener,noreferrer",
    );
  };

  /**
   * Comparte un producto por WhatsApp con el link de su ficha pública.
   *
   * Los agotados no se comparten: el catálogo público no muestra productos sin
   * stock. Si falta el slug (Fase 2.1 sin aplicar), avisamos sin abrir nada.
   */
  const compartirProducto = (producto: Producto) => {
    if (!exigirPerfil()) return;
    if (producto.stock_actual <= 0) {
      // (D7) Antes era un `return` mudo: la revendedora tocaba y "no pasaba nada".
      toast({
        title: "Ese producto está agotado",
        description:
          "No se comparte porque el catálogo público no muestra productos sin stock.",
        tone: "info",
      });
      return;
    }

    if (!slug) {
      toast({
        title: "Todavía no hay link público",
        description:
          "El producto se comparte desde el catálogo público. Aplicá el SQL de la Fase 2.1 en Supabase.",
        tone: "info",
      });
      return;
    }

    // B1b: sin plan de cuotas completo no se comparte desde el panel.
    if (
      problemasProducto(producto).some(
        (problema) =>
          problema.clave === "sin_cuotas" ||
          problema.clave === "cuotas_invalidas",
      )
    ) {
      toast({
        title: "Falta el plan de cuotas",
        description:
          "Completá cantidad de cuotas y monto por cuota antes de compartir. Podés hacerlo con Editar.",
        tone: "error",
      });
      return;
    }

    // (D7) La ficha pública resuelve por slug o por UUID (con redirect), así que
    // el link funciona en los dos casos. Si tampoco hay id, no hay link posible.
    const segmentoProducto = producto.slug?.trim() || producto.id?.trim();
    if (!segmentoProducto) {
      toast({
        title: "No pudimos armar el link de este producto",
        description: "Falta el identificador del producto. Recargá la lista.",
        tone: "error",
      });
      return;
    }

    const url = urlAbsoluta(
      urlProducto(slug, segmentoProducto, referidoPropio),
      window.location.origin,
    );
    const texto = mensajeCompartirProducto(
      producto.nombre,
      producto.precio_venta,
      url,
      preciosProducto(producto).resumenCuotas,
    );
    // Fase 51 / E2: abrimos sin `noopener` para poder detectar el bloqueo de
    // popups (con `noopener` el navegador devuelve null SIEMPRE) y anulamos el
    // opener a mano para mantener la seguridad.
    const ventana = window.open(linkWhatsappCompartir(texto), "_blank");
    if (ventana) {
      try {
        ventana.opener = null;
      } catch {
        /* algunos navegadores lo bloquean: no es crítico */
      }
      return;
    }
    toast({
      title: "El navegador bloqueó WhatsApp",
      description:
        "Habilitá las ventanas emergentes para este sitio y volvé a intentar.",
      tone: "info",
    });
  };

  const cerrarModal = () => {
    setModalAbierto(false);
    setEnEdicion(null);
  };

  const confirmarEliminacion = async () => {
    if (!aEliminar || !esAdmin) return;
    setEliminando(true);
    try {
      await eliminarProductoLocal(aEliminar.id);
      toast({
        title: "Producto dado de baja",
        description: `${aEliminar.nombre} ya no aparece en el catálogo.`,
        tone: "success",
      });
      setAEliminar(null);
    } catch {
      toast({
        title: "No pudimos dar de baja el producto",
        description: "Probá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setEliminando(false);
    }
  };

  const toggleSeleccion = (productoId: string) => {
    setSeleccionados((previos) => {
      const siguiente = new Set(previos);
      if (siguiente.has(productoId)) siguiente.delete(productoId);
      else siguiente.add(productoId);
      return siguiente;
    });
  };

  const seleccionarTodos = () => {
    if (todosSeleccionados) {
      setSeleccionados(new Set());
      return;
    }
    setSeleccionados(new Set(filtrados.map((producto) => producto.id)));
  };

  const pedirEliminarLote = () => {
    if (!esAdmin) return;
    const lote = filtrados.filter((producto) =>
      seleccionados.has(producto.id),
    );
    if (lote.length === 0) return;
    setLoteAEliminar(lote);
  };

  const confirmarEliminacionLote = async () => {
    if (!esAdmin || !loteAEliminar || loteAEliminar.length === 0) return;
    setEliminandoLote(true);
    try {
      const bajas = await eliminarProductosLocal(
        loteAEliminar.map((producto) => producto.id),
      );
      toast({
        title: "Productos dados de baja",
        description: `${bajas} producto${bajas === 1 ? "" : "s"} pasaron a la papelera. Las ventas y el historial quedan intactos.`,
        tone: "success",
      });
      setSeleccionados(new Set());
      setLoteAEliminar(null);
    } catch (fallo) {
      toast({
        title: "No pudimos dar de baja los productos",
        description:
          fallo instanceof Error
            ? fallo.message
            : "Probá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setEliminandoLote(false);
    }
  };

  const republicarProducto = async (producto: Producto) => {
    if (!esAdmin || restaurandoId) return;
    setRestaurandoId(producto.id);
    try {
      await restaurarProductoLocal(producto.id, limiteProductos);
      toast({
        title: "Producto republicado",
        description: `${producto.nombre} volvió al catálogo.`,
        tone: "success",
      });
    } catch (fallo) {
      toast({
        title: "No pudimos republicar el producto",
        description:
          fallo instanceof Error
            ? fallo.message
            : "Probá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setRestaurandoId(null);
    }
  };

  const confirmarVaciarPapelera = async () => {
    if (!esAdmin || vaciandoPapelera) return;
    setVaciandoPapelera(true);
    try {
      const cantidad = await vaciarPapeleraLocal();
      toast({
        title: cantidad > 0 ? "Papelera vaciada" : "La papelera ya estaba vacía",
        description:
          cantidad > 0
            ? `${cantidad} producto${cantidad === 1 ? "" : "s"} eliminado${cantidad === 1 ? "" : "s"} definitivamente. Las ventas y el historial quedan intactos.`
            : "No había productos para eliminar.",
        tone: "success",
      });
      setVaciarPapeleraAbierto(false);
      setSeleccionados(new Set());
    } catch (fallo) {
      toast({
        title: "No pudimos vaciar la papelera",
        description:
          fallo instanceof Error
            ? fallo.message
            : "Probá de nuevo en unos segundos.",
        tone: "error",
      });
    } finally {
      setVaciandoPapelera(false);
    }
  };

  if (!negocio.modulos.catalogo) {
    return (
      <div className="space-y-6 pb-8">
        <PageHeader eyebrow="Catálogo" title="Módulo desactivado" />
        <Card className="p-8 text-center">
          <Package aria-hidden="true" className="mx-auto h-8 w-8 text-ink-3" />
          <h2 className="mt-3 font-display text-2xl text-ink">Catálogo desactivado</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">
            La dueña desactivó este módulo desde el panel de Superadmin. Los datos
            siguen guardados y podés reactivarlo cuando quieras.
          </p>
        </Card>
      </div>
    );
  }

  if (vistaPapelera && esAdmin) {
    return (
      <div className="space-y-6 pb-8">
        <PageHeader
          eyebrow="Catálogo"
          title="Papelera"
          subtitle="Productos dados de baja. No aparecen en el catálogo ni ocupan el tope del plan; podés republicarlos cuando tengas lugar."
          action={
            <>
              {productosPapelera.length > 0 ? (
                <Button
                  variant="danger"
                  onClick={() => setVaciarPapeleraAbierto(true)}
                  disabled={vaciandoPapelera}
                  iconLeft={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                >
                  Vaciar papelera
                </Button>
              ) : null}
              <Button
                variant="outline"
                onClick={() => setVistaPapelera(false)}
                iconLeft={<Package className="h-4 w-4" aria-hidden="true" />}
              >
                Volver a productos
              </Button>
            </>
          }
        />

        {cargandoPapelera ? (
          <ListSkeleton rows={4} />
        ) : productosPapelera.length === 0 ? (
          <EmptyState
            icon={Package}
            title="La papelera está vacía"
            description="Los productos que des de baja van a aparecer acá para poder recuperarlos."
          />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {productosPapelera.map((producto) => (
              <li key={producto.id} className="min-w-0">
                <Card className="h-full">
                  <div className="flex h-full flex-col gap-3 p-4 md:p-5">
                    <div className="flex items-start gap-3">
                      {(producto.imagen_url ?? producto.imagenes?.[0]) ? (
                        <img
                          src={(producto.imagen_url ?? producto.imagenes?.[0]) as string}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          className="h-11 w-11 shrink-0 rounded-md border border-line object-cover"
                        />
                      ) : (
                        <Monograma nombre={producto.nombre} size={44} />
                      )}
                      <div className="min-w-0 flex-1">
                        <h2 className="line-clamp-2 font-semibold leading-snug text-ink">
                          {producto.nombre}
                        </h2>
                        <p className="truncate text-sm text-ink-3">
                          {producto.categoria}
                          {producto.codigo ? (
                            <span className="ml-1.5 font-mono text-xs text-ink-3">
                              · {producto.codigo}
                            </span>
                          ) : null}
                        </p>
                        <Badge tone="neutral" className="mt-2">
                          Dado de baja
                        </Badge>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
                      <span className="min-w-0">
                        <span className="amount text-[1.35rem] text-ink">
                          {formatMoney(producto.precio_venta)}
                        </span>
                        <span className="ml-2 text-xs text-ink-3">
                          Stock {producto.stock_actual}
                        </span>
                      </span>
                      <Button
                        size="sm"
                        onClick={() => void republicarProducto(producto)}
                        loading={restaurandoId === producto.id}
                        disabled={Boolean(restaurandoId)}
                        iconLeft={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Republicar
                      </Button>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
        <ConfirmDialog
          open={vaciarPapeleraAbierto}
          title="¿Vaciar la papelera?"
          description={`Se eliminarán definitivamente ${productosPapelera.length} producto${productosPapelera.length === 1 ? "" : "s"}. Esta acción no se puede deshacer. Las ventas y su historial se conservan, pero se perderán combos, favoritos, testeos, promociones, eventos, tráfico y tenencia que apunten a esos productos.`}
          confirmLabel="Vaciar papelera"
          cancelLabel="Cancelar"
          tone="danger"
          loading={vaciandoPapelera}
          onConfirm={confirmarVaciarPapelera}
          onClose={() => {
            if (!vaciandoPapelera) setVaciarPapeleraAbierto(false);
          }}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-8">
      <header className="mb-6 flex w-full flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Catálogo</p>
          <h1 className="mt-1 whitespace-nowrap text-3xl font-semibold text-ink">
            Productos y stock
          </h1>
          <p className="mt-1 text-sm text-ink-3">
            {isLoading
              ? "Cargando el catálogo…"
              : textoResumenCatalogo({
                  cantidad: productos.length,
                  valorVenta: valorVentaInventario,
                  // La valuación del inventario a precio de venta es de la dueña.
                  esAdmin,
                })}
          </p>
          {!isLoading ? (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <span
                className={
                  nombrePlan.toLowerCase() !== "freemium"
                    ? "font-medium text-accent"
                    : productos.length >= limiteProductos
                      ? "font-semibold text-amber"
                      : ""
                }
              >
                {textoUsoProductos(limiteProductos, productos.length, nombrePlan)}
              </span>
              {!esFounder && nombrePlan.toLowerCase() !== "premium" ? (
                <button
                  type="button"
                  onClick={() => setPlanProAbierto(true)}
                  className="focus-ring rounded-sm font-semibold text-accent underline-offset-4 hover:underline"
                >
                  Mejorar plan
                </button>
              ) : null}
            </p>
          ) : null}
        </div>

        <div className="flex w-full flex-col gap-2 md:w-auto md:flex-row md:items-center">
          {editarProductos ? (
            <>
              {!isLoading ? (
                <Button
                  variant="outline"
                  onClick={() => setRevisarAbierto(true)}
                  className="w-full justify-center gap-2 md:w-auto"
                  iconLeft={
                    <AlertTriangle
                      className="h-4 w-4 text-amber"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  }
                >
                  Revisar catálogo ({problemasCatalogo})
                </Button>
              ) : null}
              {!esGestorCatalogo ? (
                <Link
                  href="/combos"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "md" }),
                    "w-full justify-center gap-2 md:w-auto",
                  )}
                >
                  <Package className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Combos
                </Link>
              ) : null}
              <Button
                onClick={abrirNuevo}
                className="w-full justify-center gap-2 md:w-auto"
              >
                <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Nuevo producto
              </Button>
            </>
          ) : null}

          {esAdmin ? (
            <Button
              variant="outline"
              onClick={() => setVistaPapelera(true)}
              className="w-full justify-center gap-2 md:w-auto"
              iconLeft={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
            >
              Papelera{productosPapelera.length > 0 ? ` (${productosPapelera.length})` : ""}
            </Button>
          ) : null}

          <MasAcciones>
            {esAdmin ? (
              <ImportExportProductos
                productos={productos}
                negocioId={negocio.id}
                userId={acceso?.userId ?? null}
                enMenu
                esAdmin={esAdmin}
                onImported={() => {
                  // Refresco determinista: sube lo pendiente y vuelve a bajar
                  // el catálogo para que la lista y el inventario queden al día.
                  void sincronizarAhora();
                }}
              />
            ) : null}
            <button
              type="button"
              role="menuitem"
              onClick={() => void compartirCatalogo()}
              className="focus-ring flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm text-ink transition-colors hover:bg-surface-2"
            >
              {compartirBloqueado ? (
                <Lock className="h-4 w-4 shrink-0 text-amber" strokeWidth={2} aria-hidden="true" />
              ) : (
                <Share2 className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              )}
              Compartir catálogo
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={compartirCatalogoWhatsApp}
              className="focus-ring flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm text-ink transition-colors hover:bg-surface-2"
            >
              {compartirBloqueado ? (
                <Lock className="h-4 w-4 shrink-0 text-amber" strokeWidth={2} aria-hidden="true" />
              ) : (
                <MessageCircle className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              )}
              Enviar por WhatsApp
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={abrirCatalogoPublico}
              className="focus-ring flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm text-ink transition-colors hover:bg-surface-2"
            >
              <Globe className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden="true" />
              Catálogo público
            </button>
          </MasAcciones>
        </div>
      </header>

      <p className="rounded-md border border-line bg-surface-2/40 px-3 py-2 text-xs leading-snug text-ink-2">
        {AVISO_FOTO_VERTICAL}
      </p>

      {esAdmin && negocio.id ? (
        <PromoRelampagoEditor
          negocioId={negocio.id}
          productos={productos}
          esAdmin={esAdmin}
        />
      ) : null}

      {!isLoading && lowStockCount > 0 ? (
        <div className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/60 px-3 py-2.5 text-sm text-amber">
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            strokeWidth={2}
            aria-hidden="true"
          />
          <p className="flex-1">
            {lowStockCount === 1
              ? "Hay 1 producto con stock bajo."
              : `Hay ${lowStockCount} productos con stock bajo.`}{" "}
            <button
              type="button"
              onClick={() => setSoloStockBajo((valor) => !valor)}
              className="font-semibold underline underline-offset-4 focus-ring"
            >
              {soloStockBajo ? "Ver todo el catálogo" : "Ver solo esos"}
            </button>
          </p>
        </div>
      ) : null}

      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Vista de productos"
            className="flex flex-wrap gap-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={vistaCatalogo === "publicados"}
              onClick={() => setVistaCatalogo("publicados")}
              className={cn(
                "focus-ring min-h-[36px] rounded-sm border px-3 py-1.5 text-sm font-semibold transition-colors",
                vistaCatalogo === "publicados"
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-surface text-ink-2 hover:bg-surface-2",
              )}
            >
              Publicados ({productosPublicadosCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={vistaCatalogo === "ocultos"}
              onClick={() => setVistaCatalogo("ocultos")}
              className={cn(
                "focus-ring min-h-[36px] gap-1.5 rounded-sm border px-3 py-1.5 text-sm font-semibold transition-colors",
                vistaCatalogo === "ocultos"
                  ? "border-ink bg-ink text-paper"
                  : "border-line bg-surface text-ink-2 hover:bg-surface-2",
              )}
            >
              <EyeOff aria-hidden="true" className="mr-1.5 inline h-3.5 w-3.5" />
              Ocultos ({productosOcultos.length})
            </button>
          </div>

          {esAdmin && filtrados.length > 0 ? (
            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-xs font-semibold text-ink-2">
              <input
                type="checkbox"
                checked={todosSeleccionados}
                onChange={seleccionarTodos}
                className="h-4 w-4 accent-accent"
              />
              Seleccionar todos ({filtrados.length})
            </label>
          ) : null}
        </div>

        {esAdmin && seleccionados.size > 0 ? (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface-2/60 px-3 py-2"
          >
            <p className="text-sm font-semibold text-ink">
              {seleccionados.size} producto{seleccionados.size === 1 ? "" : "s"} seleccionado{seleccionados.size === 1 ? "" : "s"}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSeleccionados(new Set())}
              >
                Limpiar selección
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={pedirEliminarLote}
                iconLeft={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Dar de baja seleccionados
              </Button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Field label="Buscar en el catálogo" htmlFor="buscar-producto">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <Input
                  id="buscar-producto"
                  value={busqueda}
                  onChange={(evento) => setBusqueda(evento.target.value)}
                  placeholder="Nombre o categoría"
                  className="pl-9"
                  autoComplete="off"
                />
              </div>
            </Field>
          </div>

          <div className="w-full sm:w-56">
            <Field label="Ordenar por" htmlFor="orden-productos">
              <div className="relative">
                <select
                  id="orden-productos"
                  value={orden}
                  onChange={(evento) =>
                    setOrden(evento.target.value as OrdenProductos)
                  }
                  aria-label="Ordenar productos"
                  className="focus-ring h-11 w-full appearance-none rounded-md border border-line bg-surface pl-3 pr-9 text-body text-ink transition-colors hover:border-line-strong"
                >
                  <option value="categoria">Categoría</option>
                  <option value="nombre">Nombre (A-Z)</option>
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                />
              </div>
            </Field>
          </div>
        </div>

        <div
          className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1"
          role="group"
          aria-label="Filtrar por categoría"
        >
          {[TODAS, ...categorias].map((opcion) => {
            const activa = categoria === opcion;
            return (
              <button
                key={opcion}
                type="button"
                onClick={() => setCategoria(opcion)}
                aria-pressed={activa}
                className={`focus-ring min-h-[36px] shrink-0 whitespace-nowrap rounded-sm border px-3 py-1.5 text-sm font-semibold transition-colors ${
                  activa
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-line bg-surface text-ink-2 hover:bg-surface-2"
                }`}
              >
                {opcion}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={soloSinFoto}
            onClick={() => {
              setSoloSinFoto((valor) => !valor);
              setSoloRevisarFotos(false);
            }}
            title="Productos en rojo: sin foto o marcados para revisión urgente"
            className={
              soloSinFoto
                ? "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-danger bg-danger-soft px-3 py-1.5 text-sm font-semibold text-danger"
                : "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-ink-2 transition hover:bg-surface-2"
            }
          >
            <ImageOff className="h-4 w-4" aria-hidden="true" />
            Faltan fotos
            <span
              aria-hidden="true"
              className={
                soloSinFoto
                  ? "tabular rounded-full bg-danger/10 px-1.5 text-[11px] font-semibold"
                  : "tabular rounded-full bg-surface-2 px-1.5 text-[11px] font-semibold text-ink-3"
              }
            >
              {sinFotoCount}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={soloRevisarFotos}
            onClick={() => {
              setSoloRevisarFotos((valor) => !valor);
              setSoloSinFoto(false);
            }}
            title="Rojos y amarillos: fotos para revisar (no verdes)"
            className={
              soloRevisarFotos
                ? "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-amber bg-amber-soft px-3 py-1.5 text-sm font-semibold text-amber"
                : "focus-ring inline-flex min-h-[36px] items-center gap-1.5 rounded-sm border border-line bg-surface px-3 py-1.5 text-sm font-semibold text-ink-2 transition hover:bg-surface-2"
            }
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            Revisar fotos
            <span
              aria-hidden="true"
              className={
                soloRevisarFotos
                  ? "tabular rounded-full bg-amber/20 px-1.5 text-[11px] font-semibold"
                  : "tabular rounded-full bg-surface-2 px-1.5 text-[11px] font-semibold text-ink-3"
              }
            >
              {revisarCount}
            </span>
          </button>
          {soloSinFoto || soloRevisarFotos ? (
            <button
              type="button"
              onClick={() => {
                setSoloSinFoto(false);
                setSoloRevisarFotos(false);
              }}
              className="focus-ring rounded-sm px-2 py-1 text-xs font-semibold text-accent hover:underline"
            >
              Ver todos
            </button>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : filtrados.length === 0 ? (
        productos.length === 0 ? (
          <EmptyState
            icon={Package}
            title="Todavía no cargaste productos"
            description={esAdmin ? "Cargá lo que vendés para controlar stock, costo y margen de cada venta." : "Cargá lo que vendés para controlar stock y precios."}
            action={
              editarProductos ? (
                <Button onClick={abrirNuevo} className="gap-2">
                  <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Cargar primer producto
                </Button>
              ) : undefined
            }
          />
        ) : vistaCatalogo === "ocultos" && productosOcultos.length === 0 ? (
          <EmptyState
            icon={EyeOff}
            title="No hay productos ocultos"
            description="Los productos que ocultes del catálogo público van a aparecer acá para poder mostrarlos de nuevo."
            action={
              <Button
                variant="outline"
                onClick={() => setVistaCatalogo("publicados")}
              >
                Ver publicados
              </Button>
            }
          />
        ) : vistaCatalogo === "publicados" && productosPublicadosCount === 0 ? (
          <EmptyState
            icon={EyeOff}
            title="No hay productos publicados"
            description="Todos los productos activos están ocultos del catálogo público. Podés mostrarlos desde la vista Ocultos."
            action={
              <Button
                variant="outline"
                onClick={() => setVistaCatalogo("ocultos")}
              >
                Ver ocultos
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Search}
            title="Ningún producto coincide"
            description="Probá con otro nombre, cambiá la categoría o mirá todo el catálogo."
            action={
              <Button
                variant="outline"
                onClick={() => {
                  setBusqueda("");
                  setCategoria(TODAS);
                  setSoloStockBajo(false);
                  setSoloSinFoto(false);
                  setSoloRevisarFotos(false);
                }}
              >
                Limpiar filtros
              </Button>
            }
          />
        )
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtrados.map((producto) => {
            const margen = verPrecioCosto ? margenPorcentual(producto) : 0;
            const ganancia = verPrecioCosto
              ? producto.precio_venta - producto.precio_costo
              : 0;
            const etiquetas = producto.etiquetas ?? [];
            const oferta =
              producto.precio_oferta != null &&
              producto.precio_oferta > 0 &&
              producto.precio_oferta < producto.precio_venta
                ? producto.precio_oferta
                : null;
            // Fase 42: plan propio del producto (N x $M) o el total si es legado.
            const { resumenCuotas } = preciosProducto(producto);
            // Fase 56: visibilidad pública (oculto / oculto hasta / visible).
            const visibilidad = estadoVisibilidad(producto);
            const esOculto = visibilidad === "oculto";
            const estadoFoto = estadoFotoProducto(producto);
            const etiquetaOculto = esOculto
              ? etiquetaVisibilidad(producto)
              : null;
            const sinCosto = costoFaltante(producto, verPrecioCosto);
            const actualizacion = textoActualizacion(producto);
            const tituloFechaActualizacion = tituloActualizacion(producto);
            const ubicacion =
              typeof producto.ubicacion === "string"
                ? producto.ubicacion.trim()
                : "";
            const tieneUbicacion = ubicacion.length > 0;

            return (
              <li key={producto.id} className="min-w-0">
                <Card
                  className={cn(
                    "h-full",
                    esOculto && "border-dashed bg-surface-2/40",
                    sinCosto && "border-amber/60 bg-amber-soft/20",
                  )}
                >
                  <div className="p-4 md:p-5 flex h-full flex-col gap-3">
                    <div className="flex items-start gap-3">
                      {esAdmin ? (
                        <input
                          type="checkbox"
                          checked={seleccionados.has(producto.id)}
                          onChange={() => toggleSeleccion(producto.id)}
                          aria-label={`Seleccionar ${producto.nombre}`}
                          className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-accent"
                        />
                      ) : null}
                      {(producto.imagen_url ?? producto.imagenes?.[0]) ? (
                        <img
                          src={
                            (producto.imagen_url ??
                              producto.imagenes?.[0]) as string
                          }
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          className="h-11 w-11 shrink-0 rounded-md border border-line object-cover"
                        />
                      ) : (
                        <Monograma nombre={producto.nombre} size={44} />
                      )}
                      <div className="min-w-0 flex-1">
                        <h2 className="line-clamp-2 font-semibold leading-snug text-ink">
                          {producto.nombre}
                        </h2>
                        <p className="truncate text-sm text-ink-3">
                          {producto.categoria}
                          {producto.codigo ? (
                            <span className="ml-1.5 font-mono text-xs text-ink-3">
                              · {producto.codigo}
                            </span>
                          ) : null}
                        </p>
                        {estadoFoto.estado === "verde" ? (
                          <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 rounded-full bg-emerald-500"
                            />
                            {estadoFoto.manual ? "Verde · aprobado" : "Verde · foto al día"}
                          </p>
                        ) : estadoFoto.estado === "amarillo" ? (
                          <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-amber">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 rounded-full bg-amber"
                            />
                            Amarillo · foto previa
                          </p>
                        ) : (
                          <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-danger">
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 rounded-full bg-danger"
                            />
                            Rojo ·{" "}
                            {estadoFoto.motivo === "manual"
                              ? "revisión urgente"
                              : "sin foto"}
                          </p>
                        )}
                        {etiquetaOculto ? (
                          <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-ink px-2 py-0.5 text-[10px] font-semibold text-paper">
                            <EyeOff
                              className="h-3 w-3"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                            {etiquetaOculto}
                          </p>
                        ) : null}
                        {sinCosto ? (
                          <p className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber/40 bg-amber-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber">
                              <AlertTriangle
                                className="h-3 w-3"
                                strokeWidth={2}
                                aria-hidden="true"
                              />
                              Sin costo
                            </span>
                            <span className="text-[10px] font-medium text-amber">
                              Cargá el costo para ver margen.
                            </span>
                          </p>
                        ) : null}
                        <p
                          className="mt-1 text-[10px] text-ink-3"
                          title={tituloFechaActualizacion}
                        >
                          {actualizacion}
                        </p>
                        {etiquetas.length > 0 || oferta ? (
                          <div className="flex flex-wrap gap-1">
                            {etiquetas.includes("nuevo") ? (
                              <span className="rounded-full bg-accent px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-surface">
                                Nuevo
                              </span>
                            ) : null}
                            {oferta ? (
                              <span className="rounded-full bg-danger px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-surface">
                                Oferta
                              </span>
                            ) : null}
                            {etiquetas.includes("temporada") ? (
                              <span className="rounded-full bg-[#1E4E79] px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
                                Temporada
                              </span>
                            ) : null}
                            {etiquetas.includes("mas_vendido") ? (
                              <span className="rounded-full bg-amber px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-ink">
                                🔥 Más vendido
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <span className="min-w-0">
                        {oferta ? (
                          <span className="mr-1.5 text-xs text-ink-3 tabular line-through">
                            {formatMoney(producto.precio_venta)}
                          </span>
                        ) : null}
                        <span
                          className={
                            oferta
                              ? "amount text-[1.35rem] text-danger"
                              : "amount text-[1.35rem] text-ink"
                          }
                        >
                          {formatMoney(oferta ?? producto.precio_venta)}
                        </span>
                      </span>
                      <Badge tone={tonoStock(producto)} className="tabular">
                        {textoStock(producto)}
                      </Badge>
                    </div>

                    {resumenCuotas ? (
                      <p className="text-xs text-ink-2 tabular">
                        En cuotas: {resumenCuotas}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="flex min-w-0 items-start gap-1 text-ink-3">
                        <MapPin
                          className="mt-px h-3.5 w-3.5 shrink-0"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        <span className="break-words">
                          {tieneUbicacion ? (
                            <>
                              <span className="text-ink-3">Ubicación: </span>
                              <span className="font-medium text-ink-2">
                                {ubicacion}
                              </span>
                            </>
                          ) : (
                            "Sin ubicación registrada"
                          )}
                        </span>
                      </span>
                      {editarProductos ? (
                        <button
                          type="button"
                          onClick={() => setProductoParaUbicacion(producto)}
                          aria-label={
                            tieneUbicacion
                              ? `Editar ubicación de ${producto.nombre}`
                              : `Asignar ubicación a ${producto.nombre}`
                          }
                          className="focus-ring rounded-sm font-semibold text-accent underline-offset-4 hover:underline"
                        >
                          {tieneUbicacion
                            ? "Editar ubicación"
                            : "Asignar ubicación"}
                        </button>
                      ) : null}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
                      {!verPrecioCosto ? (
                        <p className="min-w-0 truncate text-sm text-ink-2">
                          Contado · stock {producto.stock_actual}
                        </p>
                      ) : (
                        <p
                          className="min-w-0 truncate text-sm text-ink-2 tabular"
                          title={`Costo ${formatMoney(producto.precio_costo)} · margen ${margen}% · ${formatMoney(ganancia)} por unidad`}
                        >
                          Costo {formatMoney(producto.precio_costo)} · margen{" "}
                          <span
                            className={
                              margen >= 30
                                ? "font-semibold text-accent"
                                : "font-semibold text-ink"
                            }
                          >
                            {margen}%
                          </span>
                        </p>
                      )}
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => compartirProducto(producto)}
                          aria-label={
                            compartirBloqueado
                              ? "Completá tu perfil para compartir"
                              : producto.stock_actual > 0
                                ? `Compartir ${producto.nombre} por WhatsApp`
                                : `No se puede compartir ${producto.nombre}: está agotado`
                          }
                          title={
                            compartirBloqueado
                              ? "Completá tu perfil para compartir"
                              : producto.stock_actual > 0
                                ? "Compartir por WhatsApp"
                                : "Agotado: no se comparte en el catálogo"
                          }
                        >
                          {compartirBloqueado ? (
                            <Lock
                              className="h-4 w-4 text-amber"
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          ) : (
                            <MessageCircle
                              className={
                                producto.stock_actual > 0
                                  ? "h-4 w-4"
                                  : "h-4 w-4 text-ink-3"
                              }
                              strokeWidth={1.75}
                              aria-hidden="true"
                            />
                          )}
                        </Button>
                        {editarProductos ? (
                          <>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => setAOcultar(producto)}
                              aria-label={
                                visibilidad === "oculto"
                                  ? `Mostrar ${producto.nombre} en el catálogo`
                                  : `Ocultar ${producto.nombre} del catálogo`
                              }
                              title={
                                visibilidad === "oculto"
                                  ? "Mostrar en el catálogo"
                                  : "Ocultar del catálogo"
                              }
                            >
                              {visibilidad === "oculto" ? (
                                <EyeOff
                                  className="h-4 w-4"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Eye
                                  className="h-4 w-4"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              )}
                            </Button>
                            <ReemplazarFotoProducto
                              producto={producto}
                              negocioId={negocio.id}
                            />
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => void duplicarProducto(producto)}
                              disabled={duplicandoId === producto.id}
                              aria-label={`Duplicar ${producto.nombre}`}
                              title="Duplicar producto"
                            >
                              {duplicandoId === producto.id ? (
                                <LoaderCircle
                                  className="h-4 w-4 animate-spin"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              ) : (
                                <Copy
                                  className="h-4 w-4"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              )}
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => abrirEdicion(producto)}
                              aria-label={`Editar ${producto.nombre}`}
                            >
                              <Pencil
                                className="h-4 w-4"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            </Button>
                            {esAdmin ? (
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => void pedirEliminar(producto)}
                                aria-label={`Dar de baja ${producto.nombre}`}
                              >
                                <Trash2
                                  className="h-4 w-4"
                                  strokeWidth={1.75}
                                  aria-hidden="true"
                                />
                              </Button>
                            ) : null}
                          </>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      {editarProductos ? (
        <NuevoProductoModal
          key={`producto-modal-${aperturas}`}
          open={modalAbierto}
          producto={enEdicion}
          onClose={cerrarModal}
        />
      ) : null}

      {editarProductos ? (
        <UbicacionProductoSheet
          open={productoParaUbicacion !== null}
          onClose={() => setProductoParaUbicacion(null)}
          producto={productoParaUbicacion}
        />
      ) : null}

      <PlanUpgradeModal
        open={planProAbierto}
        onClose={() => setPlanProAbierto(false)}
        motivo="productos"
        nombreComercio={negocio.nombre}
        negocioId={negocio.id}
        planActual={
          esFounder
            ? "premium"
            : planActual?.codigo === "premium"
              ? "premium"
              : planActual?.codigo === "pro"
                ? "pro"
                : planPro
                  ? "pro"
                  : "freemium"
        }
      />

      <OcultarProductoModal
        producto={aOcultar}
        onClose={() => setAOcultar(null)}
        onGuardar={guardarVisibilidad}
      />

      {editarProductos ? (
        <RevisarCatalogo
          open={revisarAbierto}
          onClose={() => setRevisarAbierto(false)}
          productos={productos}
          negocioId={negocio.id}
          onEditar={(producto) => {
            setRevisarAbierto(false);
            abrirEdicion(producto);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(aEliminar)}
        title="¿Dar de baja el producto?"
        description={
          aEliminar
            ? `${aEliminar.nombre} deja de aparecer en el catálogo y no se puede vender. Las ventas ya registradas quedan intactas.${
                combosDelProducto.length > 0
                  ? ` Está en ${combosDelProducto.length} combo${
                      combosDelProducto.length === 1 ? "" : "s"
                    } (${combosDelProducto
                      .map((combo) => combo.nombre)
                      .join(", ")}); al darlo de baja se quitará de ellos y pueden dejar de mostrarse.`
                  : ""
              }`
            : ""
        }
        confirmLabel="Dar de baja"
        cancelLabel="Cancelar"
        tone="danger"
        loading={eliminando}
        onConfirm={confirmarEliminacion}
        onClose={() => {
          if (!eliminando) setAEliminar(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(loteAEliminar)}
        title="¿Dar de baja los productos seleccionados?"
        description={
          loteAEliminar
            ? `${loteAEliminar.length} producto${loteAEliminar.length === 1 ? "" : "s"} dejarán de aparecer en el catálogo y pasarán a la papelera. Las ventas y el historial quedan intactos. Los combos que los usen pueden dejar de mostrarse.`
            : ""
        }
        confirmLabel="Dar de baja seleccionados"
        cancelLabel="Cancelar"
        tone="danger"
        loading={eliminandoLote}
        onConfirm={confirmarEliminacionLote}
        onClose={() => {
          if (!eliminandoLote) setLoteAEliminar(null);
        }}
      />
    </div>
  );
}
