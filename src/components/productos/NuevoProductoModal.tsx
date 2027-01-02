"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  ChevronDown,
  Crop,
  LoaderCircle,
  Plus,
  Star,
  X,
} from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Sheet } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { Monograma } from "@/components/productos/Monograma";
import { construirCategorias } from "@/components/productos/categorias";
import { EditorFotoProducto } from "@/components/productos/editor-foto-producto";
import {
  actualizarProductoLocal,
  crearProductoLocal,
  useCodigosProductoSku,
  useProductos,
} from "@/hooks/useData";
import { CATEGORIAS_PRODUCTO } from "@/lib/constants";
import {
  CUOTAS_REFERENCIA,
  ETIQUETAS_PRODUCTO,
  agregarEtiquetaComercial,
  normalizarEtiquetas,
} from "@/lib/catalogo";
import { formatMoney } from "@/lib/format";
import {
  cuotaDesdeGanancia,
  gananciaCuotasDesdePlan,
  gananciaDesdePrecio,
  precioDesdeGanancia,
} from "@/lib/margenProducto";
import {
  codigoAutomatico,
  codigoEnUso,
  estadoFotoProducto,
  normalizarCodigo,
  type EstadoFoto,
} from "@/lib/producto";
import { combosConProducto } from "@/lib/combosNube";
import {
  combinarSugerenciasEtiquetas,
  etiquetasSugeridasDeProductos,
} from "@/lib/etiquetasComerciales";
import { listarEtiquetasComerciales } from "@/lib/etiquetasComercialesNube";
import {
  OCASIONES_INTERNAS,
  etiquetaOcasionInterna,
} from "@/lib/calendarioEstacional";
import {
  crearOcasionInterna,
  guardarOcasionPersonalizada,
  leerOcasionesPersonalizadas,
  tagOcasionPersonalizada,
  type OcasionInternaPersonalizada,
} from "@/lib/ocasionesInternas";
import {
  MAX_FOTOS_PRODUCTO,
  agregarFoto,
  hacerPrincipal,
  moverFoto,
  normalizarGaleria,
  quitarFoto,
} from "@/lib/galeriaProducto";
import {
  CONCURRENCIA_SUBIDA_FOTOS,
  subirFotosEnParalelo,
} from "@/lib/subidaFotos";
import {
  eliminarImagenProductoAnterior,
  subirImagenProductoProcesada,
} from "@/lib/storageProductos";
import { cargarBlobFoto } from "@/lib/fotosEdicion";
import { validarArchivoImagen } from "@/lib/imagenes";
import {
  AVISO_FOTO_VERTICAL,
  esFotoVertical,
  medirFoto,
} from "@/lib/fotosOrientacion";
import type { Producto } from "@/types/models";

interface NuevoProductoModalProps {
  open: boolean;
  onClose: () => void;
  /** Si viene un producto, el formulario edita en vez de crear. */
  producto?: Producto | null;
  onSuccess?: (producto: Producto) => void;
}

type EdicionFoto =
  | { tipo: "nueva"; archivo: File; restantes: File[] }
  | { tipo: "guardada"; indice: number; blob: Blob };

const CATEGORIA_INICIAL = CATEGORIAS_PRODUCTO[0] ?? "Ropa";

/** Tope de selección en UI; el archivo se valida además como imagen real (5 MB). */
const MAX_FOTO_BYTES = 8 * 1024 * 1024;

function numeroDe(valor: string): number {
  const limpio = valor.replace(",", ".");
  const numero = Number(limpio);
  return Number.isFinite(numero) ? numero : 0;
}

function mensajeDeError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Probá de nuevo en unos segundos.";
}

export function NuevoProductoModal({
  open,
  onClose,
  producto,
  onSuccess,
}: NuevoProductoModalProps) {
  const { toast } = useToast();
  const { negocioId, esAdmin, verPrecioCosto } = useAcceso();
  const { productos } = useProductos();
  const codigosSku = useCodigosProductoSku();
  const archivoRef = useRef<HTMLInputElement>(null);
  const esEdicion = Boolean(producto);

  const [nombre, setNombre] = useState(producto?.nombre ?? "");
  const [codigo, setCodigo] = useState(producto?.codigo ?? "");
  const [categoria, setCategoria] = useState(producto?.categoria ?? CATEGORIA_INICIAL);
  const [descripcion, setDescripcion] = useState(producto?.descripcion ?? "");
  const [costo, setCosto] = useState(
    producto ? String(producto.precio_costo) : "",
  );
  const [precioVenta, setPrecioVenta] = useState(
    producto ? String(producto.precio_venta) : "",
  );
  const [stock, setStock] = useState(
    producto ? String(producto.stock_actual) : "1",
  );
  const [combosDelProducto, setCombosDelProducto] = useState<
    Array<{ id: string; nombre: string }>
  >([]);

  useEffect(() => {
    if (!producto?.id) {
      setCombosDelProducto([]);
      return;
    }
    let activo = true;
    void combosConProducto(producto.id)
      .then((filas) => {
        if (activo) setCombosDelProducto(filas);
      })
      .catch(() => undefined);
    return () => {
      activo = false;
    };
  }, [producto?.id]);
  const [imagenes, setImagenes] = useState<string[]>(() =>
    normalizarGaleria(producto?.imagenes, producto?.imagen_url),
  );
  const imagenUrl = imagenes[0] ?? "";
  // Fase 63: semáforo interno. Manual gana; automático usa foto + timestamp.
  const [fotoEstado, setFotoEstado] = useState<EstadoFoto | null>(
    () => producto?.foto_estado ?? null,
  );
  const [fotoActualizadaEn, setFotoActualizadaEn] = useState<string | null>(
    () => producto?.foto_actualizada_en ?? null,
  );
  const estadoFoto = estadoFotoProducto({
    imagenes,
    imagen_url: imagenUrl,
    foto_estado: fotoEstado,
    foto_actualizada_en: fotoActualizadaEn,
  });

  useEffect(() => {
    setImagenes(normalizarGaleria(producto?.imagenes, producto?.imagen_url));
  }, [producto?.id]);

  useEffect(() => {
    setFotoEstado(producto?.foto_estado ?? null);
    setFotoActualizadaEn(producto?.foto_actualizada_en ?? null);
  }, [producto?.id]);

  const [variantesTexto, setVariantesTexto] = useState(
    (producto?.variantes ?? []).map((variante) => variante.color).join(", "),
  );
  const [etiquetas, setEtiquetas] = useState<string[]>(() =>
    normalizarEtiquetas(producto?.etiquetas),
  );
  const [nuevaEtiqueta, setNuevaEtiqueta] = useState("");
  const [sugerenciasCompartidas, setSugerenciasCompartidas] = useState<string[]>([]);
  const [nuevaOcasion, setNuevaOcasion] = useState("");
  const [ocasionesPersonalizadas, setOcasionesPersonalizadas] = useState<
    OcasionInternaPersonalizada[]
  >([]);
  const [categoriasAbiertas, setCategoriasAbiertas] = useState(false);
  const categoriasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOcasionesPersonalizadas(leerOcasionesPersonalizadas());
  }, []);

  useEffect(() => {
    if (!open) return;
    let activo = true;
    void listarEtiquetasComerciales()
      .then((resultado) => {
        if (activo && resultado.ok) {
          setSugerenciasCompartidas(resultado.etiquetas);
        }
      })
      .catch(() => undefined);
    return () => {
      activo = false;
    };
  }, [open]);

  useEffect(() => {
    if (!categoriasAbiertas) return;
    const alClic = (evento: MouseEvent) => {
      if (!categoriasRef.current?.contains(evento.target as Node)) {
        setCategoriasAbiertas(false);
      }
    };
    const alEscape = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setCategoriasAbiertas(false);
    };
    document.addEventListener("mousedown", alClic);
    document.addEventListener("keydown", alEscape);
    return () => {
      document.removeEventListener("mousedown", alClic);
      document.removeEventListener("keydown", alEscape);
    };
  }, [categoriasAbiertas]);
  const [precioOferta, setPrecioOferta] = useState(
    producto?.precio_oferta != null ? String(producto.precio_oferta) : "",
  );
  // Modo de cuotas: "solo-contado" | "con-cuotas"
  const [modoCuotas, setModoCuotas] = useState<"solo-contado" | "con-cuotas">(() => {
    if (producto?.cantidad_cuotas != null && producto.cantidad_cuotas > 0) {
      return "con-cuotas";
    }
    if (producto?.precio_cuotas != null && producto.precio_cuotas > 0) {
      return "con-cuotas";
    }
    return "solo-contado";
  });
  // Bloque 3: plan en cuotas obligatorio = N x $M (se exige al guardar solo en modo "con-cuotas").
  const [cantidadCuotas, setCantidadCuotas] = useState(() => {
    if (modoCuotas === "solo-contado") return "";
    if (producto?.cantidad_cuotas != null && producto.cantidad_cuotas > 0) {
      return String(producto.cantidad_cuotas);
    }
    // Fila legada (Fase 41: total sin N): se propone el plan de 6 para no
    // perder el total al editar. El usuario lo puede cambiar.
    if (producto?.precio_cuotas != null && producto.precio_cuotas > 0) {
      return String(CUOTAS_REFERENCIA);
    }
    return "";
  });
  const [montoCuota, setMontoCuota] = useState(() => {
    if (modoCuotas === "solo-contado") return "";
    if (producto?.precio_cuotas == null || producto.precio_cuotas <= 0) return "";
    const partes =
      producto.cantidad_cuotas != null && producto.cantidad_cuotas > 0
        ? producto.cantidad_cuotas
        : CUOTAS_REFERENCIA;
    return String(Math.round(producto.precio_cuotas / partes));
  });
  // Calculadora de ganancia sobre costo (sólo dueña): los % parten de los
  // valores cargados sin reescribir precio ni cuota al abrir el modal.
  const [pctContado, setPctContado] = useState(() => {
    const precioInicial = numeroDe(precioVenta);
    if (precioInicial <= 0) return "";
    const pct = gananciaDesdePrecio(numeroDe(costo), precioInicial);
    return pct === null ? "" : String(pct);
  });
  const [pctCuotas, setPctCuotas] = useState(() => {
    if (modoCuotas !== "con-cuotas") return "";
    const cantidadInicial = Math.trunc(numeroDe(cantidadCuotas));
    const montoInicial = numeroDe(montoCuota);
    if (cantidadInicial <= 0 || montoInicial <= 0) return "";
    const pct = gananciaCuotasDesdePlan(
      numeroDe(costo),
      cantidadInicial,
      montoInicial,
    );
    return pct === null ? "" : String(pct);
  });
  const [guiaTalles, setGuiaTalles] = useState(producto?.guia_talles ?? "");
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const [fotoEnEdicion, setFotoEnEdicion] = useState<EdicionFoto | null>(null);
  const [cargandoFoto, setCargandoFoto] = useState<number | null>(null);
  const subidasLoteRef = useRef(0);
  const guardadaLocalLoteRef = useRef(false);
  const avisoOrientacionLoteRef = useRef(false);
  /** Recortes confirmados del lote nuevo, en el orden en que se eligieron. */
  const recortesPendientesRef = useRef<Blob[]>([]);
  /** Si el lote anterior tuvo fallos, el reintento se completa en serie. */
  const reintentoEnSerieRef = useRef(false);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState<false | "validando" | "guardando">(false);

  const costoNumero = numeroDe(costo);
  const ventaNumero = numeroDe(precioVenta);
  const stockNumero = Math.floor(numeroDe(stock));
  // Bloque 3: plan N x $M; al guardar se validan los dos juntos (solo en modo "con-cuotas").
  const cantidadNumero = Math.trunc(numeroDe(cantidadCuotas));
  const montoNumero = numeroDe(montoCuota);
  const tienePlan =
    modoCuotas === "con-cuotas" &&
    cantidadCuotas.trim() !== "" &&
    montoCuota.trim() !== "" &&
    cantidadNumero > 0 &&
    montoNumero > 0;
  const totalCuotas = tienePlan ? cantidadNumero * montoNumero : 0;

  // Sugerencias del datalist: base fija + categorías que ya se usan + la del
  // producto que se está editando (aunque esté inactivo).
  const categorias = construirCategorias(CATEGORIAS_PRODUCTO, [
    ...productos.map((fila) => fila.categoria),
    producto?.categoria,
  ]);

  const sugerenciasEtiquetas = combinarSugerenciasEtiquetas(
    [
      ...etiquetasSugeridasDeProductos(productos),
      ...sugerenciasCompartidas,
    ],
    etiquetas,
    nuevaEtiqueta,
  );

  const margen =
    ventaNumero > 0
      ? Math.round(((ventaNumero - costoNumero) / ventaNumero) * 100)
      : 0;
  const ganancia = ventaNumero - costoNumero;
  // Fase 42: margen si cobra el plan en cuotas (mismo costo, otro total).
  const margenCuotas =
    tienePlan && totalCuotas > 0
      ? Math.round(((totalCuotas - costoNumero) / totalCuotas) * 100)
      : 0;
  // Avisos del bloque de costo: sólo existen para la dueña.
  const avisoCosto =
    verPrecioCosto && costoNumero <= 0
      ? "Sin costo cargado: la ganancia del Balance va a quedar inflada."
      : verPrecioCosto && ventaNumero > 0 && costoNumero >= ventaNumero
        ? "El costo es igual o mayor al precio de contado: no hay margen."
        : null;

  // Calculadora bidireccional: editar un % escribe precio/cuota; editar
  // precio, cuota, cantidad o costo recalcula los % mostrados. Cambiar el
  // costo no reescribe precio ni cuota (decisión confirmada).
  const porcentajeContado = (costoValor: number, precioValor: number) => {
    if (costoValor <= 0 || precioValor <= 0) return "";
    const pct = gananciaDesdePrecio(costoValor, precioValor);
    return pct === null ? "" : String(pct);
  };

  const porcentajeCuotas = (
    costoValor: number,
    cantidad: number,
    monto: number,
  ) => {
    if (costoValor <= 0 || cantidad <= 0 || monto <= 0) return "";
    const pct = gananciaCuotasDesdePlan(costoValor, cantidad, monto);
    return pct === null ? "" : String(pct);
  };

  const cambiarCosto = (valor: string) => {
    setCosto(valor);
    const nuevoCosto = numeroDe(valor);
    setPctContado(porcentajeContado(nuevoCosto, ventaNumero));
    setPctCuotas(
      modoCuotas === "con-cuotas"
        ? porcentajeCuotas(nuevoCosto, cantidadNumero, montoNumero)
        : "",
    );
  };

  const cambiarPrecioVenta = (valor: string) => {
    setPrecioVenta(valor);
    setPctContado(porcentajeContado(costoNumero, numeroDe(valor)));
  };

  const cambiarCantidadCuotas = (valor: string) => {
    setCantidadCuotas(valor);
    setPctCuotas(
      porcentajeCuotas(costoNumero, Math.trunc(numeroDe(valor)), montoNumero),
    );
  };

  const cambiarMontoCuota = (valor: string) => {
    setMontoCuota(valor);
    setPctCuotas(
      porcentajeCuotas(costoNumero, cantidadNumero, numeroDe(valor)),
    );
  };

  const cambiarGananciaContado = (valor: string) => {
    setPctContado(valor);
    if (costoNumero <= 0 || valor.trim() === "") return;
    const precio = precioDesdeGanancia(costoNumero, numeroDe(valor));
    if (precio !== null) setPrecioVenta(String(precio));
  };

  const cambiarGananciaCuotas = (valor: string) => {
    setPctCuotas(valor);
    if (valor.trim() === "") return;
    const cuota = cuotaDesdeGanancia(
      costoNumero,
      numeroDe(valor),
      cantidadNumero,
    );
    if (cuota !== null) setMontoCuota(String(cuota));
  };

  const skuNormalizado = normalizarCodigo(codigo);
  const skuDuplicado = Boolean(
    skuNormalizado &&
      codigoEnUso(codigosSku, skuNormalizado, producto?.id),
  );

  const generarSku = () => {
    setCodigo(codigoAutomatico(nombre, categoria, codigosSku));
    setError("");
  };

  const ocupado =
    guardando !== false ||
    subiendoFoto ||
    Boolean(fotoEnEdicion) ||
    cargandoFoto !== null;

  const cerrar = () => {
    if (ocupado) return;
    onClose();
  };

  const elegirFoto = () => {
    if (ocupado) return;
    archivoRef.current?.click();
  };

  const finalizarLoteFotos = () => {
    const subidas = subidasLoteRef.current;
    if (subidas > 0) {
      toast({
        title: subidas === 1 ? "Foto agregada" : `${subidas} fotos agregadas`,
        description: guardadaLocalLoteRef.current
          ? "Se guardaron localmente; se subirán cuando configures Supabase."
          : "La primera foto es la principal del catálogo.",
        tone: guardadaLocalLoteRef.current ? "info" : "success",
      });
      if (avisoOrientacionLoteRef.current) {
        toast({
          title: "Foto cuadrada u horizontal",
          description: AVISO_FOTO_VERTICAL,
          tone: "info",
        });
      }
    }
    subidasLoteRef.current = 0;
    guardadaLocalLoteRef.current = false;
    avisoOrientacionLoteRef.current = false;
  };

  const subirFoto = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivos = Array.from(evento.target.files ?? []);
    // Permite volver a elegir el mismo archivo si la primera subida falló.
    evento.target.value = "";
    if (archivos.length === 0 || ocupado) return;

    const cupo = MAX_FOTOS_PRODUCTO - imagenes.length;
    if (cupo <= 0) {
      toast({
        title: "Llegaste al máximo",
        description: `Un producto puede tener hasta ${MAX_FOTOS_PRODUCTO} fotos.`,
        tone: "error",
      });
      return;
    }

    const validos: File[] = [];
    let avisoOrientacion = false;
    let excedidos = false;

    for (const archivo of archivos) {
      if (validos.length >= cupo) {
        excedidos = true;
        break;
      }
      if (!archivo.type.startsWith("image/")) {
        toast({
          title: "Archivo no válido",
          description: "Elegí una imagen JPG, PNG o WebP.",
          tone: "error",
        });
        continue;
      }
      if (archivo.size > MAX_FOTO_BYTES) {
        toast({
          title: "La foto es muy grande",
          description: "Usá una imagen de hasta 8 MB.",
          tone: "error",
        });
        continue;
      }

      const validacion = await validarArchivoImagen(archivo);
      if (!validacion.ok) {
        toast({
          title: "Archivo no válido",
          description: validacion.error ?? "Elegí una imagen JPG, PNG o WebP válida.",
          tone: "error",
        });
        continue;
      }

      const dimensiones = await medirFoto(archivo);
      if (
        dimensiones &&
        !esFotoVertical(dimensiones.ancho, dimensiones.alto)
      ) {
        avisoOrientacion = true;
      }
      validos.push(archivo);
    }

    if (excedidos) {
      toast({
        title: "Ya tenés el máximo de fotos",
        description: `Solo agregamos las primeras ${cupo} para no superar las ${MAX_FOTOS_PRODUCTO}.`,
        tone: "info",
      });
    }
    if (validos.length === 0) return;

    subidasLoteRef.current = 0;
    guardadaLocalLoteRef.current = false;
    avisoOrientacionLoteRef.current = avisoOrientacion;
    recortesPendientesRef.current = [];
    setFotoEnEdicion({
      tipo: "nueva",
      archivo: validos[0],
      restantes: validos.slice(1),
    });
  };

  /**
   * Sube los recortes confirmados del lote con hasta 3 subidas en paralelo.
   *
   * `subirFotosEnParalelo` devuelve un resultado por foto en el orden en que
   * se eligieron: las exitosas se agregan a la galería en ese mismo orden y
   * una falla puntual no descarta a las demás. Si el lote anterior tuvo
   * fallos, el reintento se completa en serie (concurrencia 1).
   */
  const subirRecortesPendientes = async () => {
    const recortes = recortesPendientesRef.current;
    recortesPendientesRef.current = [];
    if (recortes.length === 0) return;

    setSubiendoFoto(true);
    try {
      const resultados = await subirFotosEnParalelo(
        recortes,
        (recorte) => subirImagenProductoProcesada(recorte, negocioId),
        {
          concurrencia: reintentoEnSerieRef.current
            ? 1
            : CONCURRENCIA_SUBIDA_FOTOS,
        },
      );

      const urls: string[] = [];
      let fallidas = 0;
      for (const resultado of resultados) {
        if (resultado.ok && resultado.url) {
          urls.push(resultado.url);
        } else {
          fallidas += 1;
        }
      }

      if (urls.length > 0) {
        // Mismo orden de selección, aunque las subidas terminen desordenadas.
        setImagenes((previas) =>
          urls.reduce((acumuladas, url) => agregarFoto(acumuladas, url), previas),
        );
        // Verde automático: la foto se subió/cambió desde este dispositivo.
        setFotoActualizadaEn(new Date().toISOString());
        subidasLoteRef.current += urls.length;
        if (resultados.some((resultado) => resultado.ok && resultado.local)) {
          guardadaLocalLoteRef.current = true;
        }
      }

      if (fallidas > 0) {
        reintentoEnSerieRef.current = true;
        toast({
          title:
            fallidas === 1
              ? "Una foto no se pudo subir"
              : `${fallidas} fotos no se pudieron subir`,
          description:
            urls.length > 0
              ? "Las demás quedaron en la galería. Probá de nuevo con las que faltan."
              : "Probá de nuevo en unos segundos.",
          tone: "error",
        });
      } else {
        reintentoEnSerieRef.current = false;
      }
    } finally {
      setSubiendoFoto(false);
    }
  };

  const confirmarFoto = async (recorte: Blob) => {
    if (!fotoEnEdicion) return;

    if (fotoEnEdicion.tipo === "guardada") {
      setSubiendoFoto(true);
      try {
        const subida = await subirImagenProductoProcesada(recorte, negocioId);
        if (!subida.ok || !subida.url) {
          throw new Error(subida.error ?? "Probá de nuevo en unos segundos.");
        }
        const url = subida.url;
        setImagenes((actuales) =>
          actuales.map((actual, indice) =>
            indice === fotoEnEdicion.indice ? url : actual,
          ),
        );
        setFotoActualizadaEn(new Date().toISOString());
        setFotoEnEdicion(null);
        toast({
          title: "Foto actualizada",
          description: subida.local
            ? "Se guardó localmente; se subirá cuando configures Supabase."
            : "El recorte se aplicó. Guardá el producto para publicarlo.",
          tone: subida.local ? "info" : "success",
        });
        return;
      } finally {
        setSubiendoFoto(false);
      }
    }

    // Fotos nuevas: el recorte queda pendiente hasta completar el lote. Recién
    // al confirmar la última se suben todos juntos (hasta 3 en paralelo).
    recortesPendientesRef.current.push(recorte);

    if (fotoEnEdicion.restantes.length > 0) {
      const [siguiente, ...resto] = fotoEnEdicion.restantes;
      setFotoEnEdicion({ tipo: "nueva", archivo: siguiente, restantes: resto });
      return;
    }

    await subirRecortesPendientes();
    setFotoEnEdicion(null);
    finalizarLoteFotos();
  };

  const cerrarEditorFoto = () => {
    if (subiendoFoto) return;
    const eraNueva = fotoEnEdicion?.tipo === "nueva";
    setFotoEnEdicion(null);
    if (!eraNueva) return;
    if (recortesPendientesRef.current.length > 0) {
      // Lo ya confirmado en el lote no se descarta: se sube antes de cerrar.
      void subirRecortesPendientes()
        .catch(() => undefined)
        .then(() => finalizarLoteFotos());
      return;
    }
    finalizarLoteFotos();
  };

  const ajustarFotoGuardada = async (indice: number) => {
    if (ocupado) return;
    const url = imagenes[indice];
    if (!url) return;
    setCargandoFoto(indice);
    try {
      const blob = await cargarBlobFoto(url);
      setFotoEnEdicion({ tipo: "guardada", indice, blob });
    } catch (fallo) {
      toast({
        title: "No pudimos abrir la foto",
        description: mensajeDeError(fallo),
        tone: "error",
      });
    } finally {
      setCargandoFoto(null);
    }
  };

  const agregarEtiqueta = () => {
    const siguientes = agregarEtiquetaComercial(etiquetas, nuevaEtiqueta);
    if (siguientes.length === etiquetas.length) {
      setError("Escribí una etiqueta nueva de 2 a 32 caracteres.");
      return;
    }
    setEtiquetas(siguientes);
    setNuevaEtiqueta("");
    setError("");
  };

  const agregarEtiquetaSugerida = (sugerencia: string) => {
    const siguientes = agregarEtiquetaComercial(etiquetas, sugerencia);
    if (siguientes.length === etiquetas.length) return;
    setEtiquetas(siguientes);
    setNuevaEtiqueta("");
    setError("");
  };

  const agregarOcasionPersonalizada = () => {
    const ocasion = crearOcasionInterna(nuevaOcasion);
    if (!ocasion) {
      setError("Escribí una ocasión interna de 2 a 40 caracteres.");
      return;
    }
    const tag = tagOcasionPersonalizada(ocasion);
    setEtiquetas((actuales) =>
      actuales.includes(tag) ? actuales : [...actuales, tag],
    );
    setOcasionesPersonalizadas(guardarOcasionPersonalizada(ocasion));
    setNuevaOcasion("");
    setError("");
  };

  const guardar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (ocupado) return;

    if (nombre.trim().length < 2) {
      setError("Escribí el nombre del producto.");
      return;
    }
    if (ventaNumero <= 0) {
      setError("El precio de venta tiene que ser mayor a cero.");
      return;
    }
    if (verPrecioCosto && costoNumero < 0) {
      setError("El costo no puede ser negativo.");
      return;
    }
    // Bloque 3: el plan de cuotas es obligatorio solo en modo "con-cuotas".
    if (modoCuotas === "con-cuotas") {
      const hayCantidad = cantidadCuotas.trim() !== "";
      const hayMonto = montoCuota.trim() !== "";
      if (!hayCantidad || !hayMonto) {
        setError(
          "El plan de cuotas es obligatorio: completá la cantidad de cuotas y el monto de cada cuota.",
        );
        return;
      }
      {
        const cantidadCruda = Number(cantidadCuotas.trim().replace(",", "."));
        if (
          !Number.isFinite(cantidadCruda) ||
          !Number.isInteger(cantidadCruda) ||
          cantidadCruda < 1 ||
          cantidadCruda > 48
        ) {
          setError("La cantidad de cuotas tiene que ser un entero entre 1 y 48.");
          return;
        }
        if (!(montoNumero > 0)) {
          setError("El monto por cuota tiene que ser mayor a 0.");
          return;
        }
        if (totalCuotas > 9_999_999_999) {
          setError("El total en cuotas es demasiado alto.");
          return;
        }
        if (ventaNumero > 0 && totalCuotas < ventaNumero) {
          setError("El total en cuotas no puede ser menor al precio de contado.");
          return;
        }
      }
    }
    if (stockNumero < 0) {
      setError("El stock no puede ser negativo.");
      return;
    }

    const categoriaLimpia = categoria.trim();
    if (!categoriaLimpia) {
      setError("Elegí o escribí una categoría.");
      return;
    }

    const codigoNormalizado = normalizarCodigo(codigo);
    if (!codigoNormalizado) {
      setError(
        "El código (SKU) es obligatorio. Escribilo o usá el botón Generar.",
      );
      return;
    }
    if (codigoEnUso(codigosSku, codigoNormalizado, producto?.id)) {
      setError(
        `El código ${codigoNormalizado} ya lo usa otro producto. Generá uno nuevo para guardar.`,
      );
      return;
    }

    const ofertaNumero = numeroDe(precioOferta);
    if (
      etiquetas.includes("oferta") &&
      (!precioOferta.trim() || ofertaNumero <= 0 || ofertaNumero >= ventaNumero)
    ) {
      setError("Ingresá un precio de oferta mayor a 0 y menor al precio de venta.");
      return;
    }

    setError("");
    setGuardando("validando");

    const existentesPorColor = new Map(
      (producto?.variantes ?? []).map((variante) => [
        variante.color.toLowerCase(),
        variante,
      ]),
    );
    const vistos = new Set<string>();
    const variantes = variantesTexto
      .split(",")
      .map((color) => color.trim())
      .filter((color) => {
        if (!color || color.length > 40) return false;
        const clave = color.toLowerCase();
        if (vistos.has(clave)) return false;
        vistos.add(clave);
        return true;
      })
      .slice(0, 12)
      .map((color) => ({
        color,
        imagen: existentesPorColor.get(color.toLowerCase())?.imagen ?? null,
      }));

    const datos = {
      nombre: nombre.trim(),
      categoria: categoriaLimpia,
      codigo: codigoNormalizado,
      descripcion: descripcion.trim() || null,
      variantes,
      etiquetas,
      precio_oferta: etiquetas.includes("oferta") ? ofertaNumero : null,
      guia_talles: guiaTalles.trim() || null,
      precio_costo: esAdmin
        ? costoNumero
        : (producto?.precio_costo ?? 0),
      precio_venta: ventaNumero,
      precio_cuotas: modoCuotas === "con-cuotas" ? totalCuotas : null,
      cantidad_cuotas: modoCuotas === "con-cuotas" ? cantidadNumero : null,
      stock_actual: stockNumero,
      imagen_url: imagenUrl.trim() || null,
      imagenes,
      foto_estado: fotoEstado,
      foto_actualizada_en: fotoActualizadaEn,
    };

    setGuardando("guardando");
    try {
      const guardado = producto
        ? await actualizarProductoLocal(producto.id, datos)
        : await crearProductoLocal(datos);

      toast({
        title: esEdicion ? "Producto actualizado" : "Producto agregado",
        description: `${guardado.nombre} · ${formatMoney(guardado.precio_venta)}`,
        tone: "success",
      });

      // Fase 44: si otro producto del negocio usa la MISMA foto (por ejemplo
      // una copia creada con "Duplicar"), no se borra el archivo del storage:
      // rompería la imagen del original y del catálogo público.
      const imagenCompartida = productos.some(
        (otro) =>
          otro.id !== producto?.id &&
          Boolean(producto?.imagen_url) &&
          (otro.imagen_url === producto?.imagen_url ||
            Boolean(otro.imagenes?.includes(producto!.imagen_url as string))),
      );
      const sigueEnGaleria =
        Boolean(producto?.imagen_url) &&
        imagenes.includes(producto!.imagen_url as string);

      if (
        producto?.imagen_url &&
        guardado.imagen_url &&
        guardado.imagen_url !== producto.imagen_url &&
        !sigueEnGaleria &&
        /^https?:\/\//i.test(guardado.imagen_url) &&
        !imagenCompartida
      ) {
        void eliminarImagenProductoAnterior(producto.imagen_url, negocioId);
      }

      onSuccess?.(guardado);
      onClose();
    } catch (fallo) {
      toast({
        title: "No pudimos guardar el producto",
        description: mensajeDeError(fallo),
        tone: "error",
      });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <>
    <Sheet
      open={open}
      onClose={cerrar}
      title={esEdicion ? "Editar producto" : "Nuevo producto"}
      description={
        esEdicion
          ? "Los cambios se aplican al catálogo y a las próximas ventas."
          : "Sumá lo que vendés para controlar stock y precios."
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={cerrar} disabled={ocupado}>
            Cancelar
          </Button>
          <Button
            type="submit"
            form="form-producto"
            loading={guardando !== false}
            disabled={ocupado}
          >
            {guardando === "validando"
              ? "Validando…"
              : guardando === "guardando"
                ? "Guardando…"
                : subiendoFoto
                  ? "Subiendo foto…"
                  : esEdicion
                    ? "Guardar cambios"
                    : "Agregar al catálogo"}
          </Button>
        </div>
      }
    >
      <form id="form-producto" onSubmit={guardar} className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-line bg-surface-2/50 px-3 py-3">
          {imagenUrl ? (
            <img
              src={imagenUrl}
              alt={`Foto de ${nombre || "el producto"}`}
              className="h-14 w-14 shrink-0 rounded-md border border-line object-cover"
            />
          ) : (
            <Monograma nombre={nombre || "Nuevo producto"} size={56} />
          )}

          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-sm font-medium text-ink-2">
              Fotos del producto
              <span className="ml-1 text-xs font-normal text-ink-3">
                ({imagenes.length}/{MAX_FOTOS_PRODUCTO})
              </span>
            </p>
            <p className="text-xs text-ink-3">
              La primera es la principal. Se muestran en el catálogo público y
              en la ficha. Cada foto se recorta a 4:5: podés moverla y ajustarla
              antes de guardar. Si no subís ninguna, mostramos las iniciales.
            </p>
            <p className="text-[11px] font-medium leading-snug text-amber">
              {AVISO_FOTO_VERTICAL}
            </p>
            {estadoFoto.estado === "verde" ? (
              <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
                {estadoFoto.manual ? "Verde · aprobado" : "Verde · foto al día"}
              </p>
            ) : estadoFoto.estado === "amarillo" ? (
              <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber" />
                Amarillo · foto previa para revisar
              </p>
            ) : (
              <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-danger">
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-danger" />
                Rojo · {estadoFoto.motivo === "manual" ? "revisión urgente" : "sin foto"}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={elegirFoto}
              loading={subiendoFoto}
              disabled={ocupado || imagenes.length >= MAX_FOTOS_PRODUCTO}
              iconLeft={<Camera className="h-4 w-4" />}
            >
              {imagenes.length > 0 ? "Agregar foto" : "Subir foto"}
            </Button>
            <input
              ref={archivoRef}
              type="file"
              accept="image/*"
              multiple
              onChange={(evento) => void subirFoto(evento)}
              aria-label="Subir fotos del producto"
              className="sr-only"
              tabIndex={-1}
            />
          </div>
        </div>

        {imagenes.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {imagenes.map((url, indice) => (
              <div
                key={url}
                className="group relative"
                title={indice === 0 ? "Foto principal" : "Foto de la galería"}
              >
                <img
                  src={url}
                  alt=""
                  aria-hidden="true"
                  className={
                    indice === 0
                      ? "h-20 w-20 rounded-md border border-emerald-400 object-cover ring-2 ring-emerald-200"
                      : "h-20 w-20 rounded-md border border-line object-cover"
                  }
                />
                <span className="absolute left-0 top-0 rounded-br-md rounded-tl-md bg-ink/80 px-1 py-0.5 text-[9px] font-bold text-paper">
                  {indice === 0 ? "Principal" : indice + 1}
                </span>
                {indice > 0 ? (
                  <button
                    type="button"
                    onClick={() => setImagenes(hacerPrincipal(imagenes, indice))}
                    disabled={ocupado}
                    title="Hacer principal"
                    aria-label="Hacer foto principal"
                    className="focus-ring absolute -left-1.5 -top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-sm transition hover:border-line-strong"
                  >
                    <Star className="h-3 w-3" aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    const restantes = quitarFoto(imagenes, indice);
                    setImagenes(restantes);
                    if (restantes.length === 0) {
                      setFotoActualizadaEn(null);
                      if (fotoEstado === "verde") setFotoEstado(null);
                    }
                  }}
                  disabled={ocupado}
                  title="Quitar foto"
                  aria-label="Quitar foto"
                  className="focus-ring absolute -right-1.5 -top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-sm transition hover:border-danger hover:text-danger"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-0.5 rounded-b-md bg-ink/80 p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      setImagenes((actuales) =>
                        moverFoto(actuales, indice, -1),
                      )
                    }
                    disabled={ocupado || indice === 0}
                    title="Mover a la izquierda"
                    aria-label="Mover foto a la izquierda"
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-paper transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void ajustarFotoGuardada(indice)}
                    disabled={ocupado}
                    title="Ajustar foto"
                    aria-label="Ajustar foto"
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-paper transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    {cargandoFoto === indice ? (
                      <LoaderCircle
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setImagenes((actuales) =>
                        moverFoto(actuales, indice, 1),
                      )
                    }
                    disabled={ocupado || indice === imagenes.length - 1}
                    title="Mover a la derecha"
                    aria-label="Mover foto a la derecha"
                    className="inline-flex h-6 w-6 items-center justify-center rounded text-paper transition hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : null}

        {imagenes.length >= MAX_FOTOS_PRODUCTO ? (
          <p className="text-xs font-medium text-ink-3">
            Llegaste al máximo de {MAX_FOTOS_PRODUCTO} fotos.
          </p>
        ) : null}

        <div className="rounded-md border border-line bg-surface-2/40 px-3 py-2">
          <p className="text-xs font-semibold text-ink-2">
            Semáforo de fotos (interno)
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFotoEstado(null)}
              aria-pressed={fotoEstado === null}
              className={
                fotoEstado === null
                  ? "focus-ring inline-flex items-center gap-1 rounded-full border border-accent bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent"
                  : "focus-ring inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:border-line-strong"
              }
            >
              Automático
            </button>
            <button
              type="button"
              onClick={() => setFotoEstado("rojo")}
              aria-pressed={fotoEstado === "rojo"}
              className={
                fotoEstado === "rojo"
                  ? "focus-ring inline-flex items-center gap-1 rounded-full border border-danger bg-danger-soft px-2.5 py-1 text-[11px] font-semibold text-danger"
                  : "focus-ring inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:border-line-strong"
              }
            >
              <span className="h-1.5 w-1.5 rounded-full bg-danger" aria-hidden="true" />
              Rojo
            </button>
            <button
              type="button"
              onClick={() => setFotoEstado("amarillo")}
              aria-pressed={fotoEstado === "amarillo"}
              className={
                fotoEstado === "amarillo"
                  ? "focus-ring inline-flex items-center gap-1 rounded-full border border-amber bg-amber-soft px-2.5 py-1 text-[11px] font-semibold text-amber"
                  : "focus-ring inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:border-line-strong"
              }
            >
              <span className="h-1.5 w-1.5 rounded-full bg-amber" aria-hidden="true" />
              Amarillo
            </button>
            <button
              type="button"
              onClick={() => setFotoEstado("verde")}
              disabled={imagenes.length === 0}
              title={
                imagenes.length === 0
                  ? "Subí al menos una foto para marcarlo verde"
                  : undefined
              }
              aria-pressed={fotoEstado === "verde"}
              className={
                fotoEstado === "verde"
                  ? "focus-ring inline-flex items-center gap-1 rounded-full border border-emerald-400 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"
                  : "focus-ring inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-2 hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-50"
              }
            >
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              Verde
            </button>
          </div>
          <p className="mt-1 text-[11px] text-ink-3">
            El manual gana sobre el automático. Este semáforo no se muestra en
            el catálogo público.
          </p>
        </div>

        <Field label="Nombre del producto" htmlFor="producto-nombre" required>
          <Input
            id="producto-nombre"
            value={nombre}
            onChange={(evento) => setNombre(evento.target.value)}
            placeholder="Ej. Vestido floreado talle M"
            autoComplete="off"
            required
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Código (SKU)"
            htmlFor="producto-codigo"
            hint="Obligatorio y único en tu negocio."
            required
          >
            <div className="flex gap-2">
              <Input
                id="producto-codigo"
                value={codigo}
                onChange={(evento) => setCodigo(evento.target.value)}
                placeholder="Ej. VES-001"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                required
                aria-required="true"
                className="font-mono uppercase"
              />
              {/* F3: sugiere un SKU único a partir de categoría/nombre. */}
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={generarSku}
                title="Generar un código único"
                className="shrink-0"
              >
                Generar
              </Button>
            </div>
            {skuDuplicado ? (
              <p
                role="alert"
                className="mt-2 flex flex-wrap items-center gap-2 rounded-md border border-danger/30 bg-danger-soft/40 px-2.5 py-2 text-xs text-danger"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0"
                  strokeWidth={2}
                />
                El código {skuNormalizado} ya está en uso. Generá uno nuevo
                para poder guardar.
                <button
                  type="button"
                  onClick={generarSku}
                  className="focus-ring font-semibold underline underline-offset-2"
                >
                  Generar SKU nuevo
                </button>
              </p>
            ) : null}
          </Field>

          <Field
            label="Categoría"
            htmlFor="producto-categoria"
            hint="Elegí una de la lista o escribí una nueva."
          >
            <div ref={categoriasRef} className="relative">
              <div className="flex gap-2">
                <Input
                  id="producto-categoria"
                  value={categoria}
                  onChange={(evento) => setCategoria(evento.target.value)}
                  onFocus={() => setCategoriasAbiertas(true)}
                  onKeyDown={(evento) => {
                    if (evento.key === "Escape") setCategoriasAbiertas(false);
                  }}
                  placeholder="Ej. Ropa"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={categoriasAbiertas}
                  aria-controls="categorias-producto-lista"
                  aria-autocomplete="list"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  aria-label="Mostrar todas las categorías"
                  aria-expanded={categoriasAbiertas}
                  aria-controls="categorias-producto-lista"
                  onClick={() => setCategoriasAbiertas((valor) => !valor)}
                  className="shrink-0"
                >
                  <ChevronDown
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={2}
                  />
                </Button>
              </div>
              {categoriasAbiertas ? (
                <ul
                  id="categorias-producto-lista"
                  role="listbox"
                  aria-label="Categorías disponibles"
                  className="absolute left-0 right-0 top-[calc(100%+0.35rem)] z-50 max-h-56 overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-xl"
                >
                  {categorias.map((opcion) => (
                    <li key={opcion} role="option" aria-selected={categoria === opcion}>
                      <button
                        type="button"
                        onClick={() => {
                          setCategoria(opcion);
                          setCategoriasAbiertas(false);
                        }}
                        className="focus-ring flex w-full items-center justify-between rounded-sm px-2.5 py-2 text-left text-sm text-ink hover:bg-surface-2"
                      >
                        <span className="truncate">{opcion}</span>
                        {categoria === opcion ? (
                          <span className="text-xs text-accent">Actual</span>
                        ) : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          </Field>
        </div>

        <Field
          label="Descripción para el catálogo (opcional)"
          htmlFor="producto-descripcion"
          hint="Se muestra en la ficha pública del producto. Si la dejás vacía, el catálogo usa la categoría."
        >
          <Textarea
            id="producto-descripcion"
            value={descripcion}
            onChange={(evento) => setDescripcion(evento.target.value)}
            placeholder="Ej. Vestido largo de gasa, talle M, disponible en negro y rosa."
            rows={3}
          />
        </Field>

        <Field
          label="Colores disponibles (opcional)"
          htmlFor="producto-variantes"
          hint="Separá los colores con coma. Ej. Negro, Azul, Rojo. La clienta podrá elegirlos en la ficha pública."
        >
          <Input
            id="producto-variantes"
            value={variantesTexto}
            onChange={(evento) => setVariantesTexto(evento.target.value)}
            placeholder="Negro, Azul, Rojo"
            autoComplete="off"
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Precio de contado" htmlFor="producto-venta" required>
              <Input
                id="producto-venta"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={precioVenta}
                onChange={(evento) => cambiarPrecioVenta(evento.target.value)}
                placeholder="0"
                required
              />
            </Field>
          </div>

          {/* Toggle modo de cuotas */}
          <div className="sm:col-span-2">
            <Field
              label="¿Cómo se vende?"
              htmlFor="producto-modo-cuotas"
              hint="Elegí si el producto tiene plan en cuotas o se vende solo al contado."
            >
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="producto-modo-cuotas-label">
                <label id="producto-modo-cuotas-label" className="sr-only">Modo de cuotas</label>
                <button
                  type="button"
                  role="radio"
                  aria-checked={modoCuotas === "solo-contado"}
                  aria-label="Solo de contado (sin cuotas)"
                  onClick={() => {
                    setModoCuotas("solo-contado");
                    setCantidadCuotas("");
                    setMontoCuota("");
                    setPctCuotas("");
                  }}
                  className={
                    modoCuotas === "solo-contado"
                      ? "focus-ring inline-flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3 py-2 text-sm font-semibold text-accent"
                      : "focus-ring inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-2 hover:border-line-strong"
                  }
                >
                  <span
                    className={
                      modoCuotas === "solo-contado"
                        ? "h-3 w-3 shrink-0 rounded-full border border-accent bg-accent"
                        : "h-3 w-3 shrink-0 rounded-full border border-line-strong"
                    }
                    aria-hidden="true"
                  />
                  Solo de contado
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={modoCuotas === "con-cuotas"}
                  aria-label="Contado + cuotas"
                  onClick={() => {
                    setModoCuotas("con-cuotas");
                    setPctCuotas(
                      porcentajeCuotas(
                        costoNumero,
                        cantidadNumero,
                        montoNumero,
                      ),
                    );
                  }}
                  className={
                    modoCuotas === "con-cuotas"
                      ? "focus-ring inline-flex items-center gap-2 rounded-full border border-accent bg-accent-soft px-3 py-2 text-sm font-semibold text-accent"
                      : "focus-ring inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-2 hover:border-line-strong"
                  }
                >
                  <span
                    className={
                      modoCuotas === "con-cuotas"
                        ? "h-3 w-3 shrink-0 rounded-full border border-accent bg-accent"
                        : "h-3 w-3 shrink-0 rounded-full border border-line-strong"
                    }
                    aria-hidden="true"
                  />
                  Contado + cuotas
                </button>
              </div>
            </Field>
          </div>

          {modoCuotas === "con-cuotas" ? (
            <>
              <Field
                label="Cantidad de cuotas"
                htmlFor="producto-cuotas-n"
                hint="Ej. 3. Obligatorio en este modo."
              >
                <Input
                  id="producto-cuotas-n"
                  type="number"
                  min="1"
                  max="48"
                  step="1"
                  inputMode="numeric"
                  value={cantidadCuotas}
                  onChange={(evento) => cambiarCantidadCuotas(evento.target.value)}
                  placeholder="3"
                  required
                />
              </Field>

              <Field
                label="Monto por cuota"
                htmlFor="producto-cuotas-monto"
                hint="Lo que paga la clienta en cada cuota. Obligatorio en este modo."
              >
                <Input
                  id="producto-cuotas-monto"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={montoCuota}
                  onChange={(evento) => cambiarMontoCuota(evento.target.value)}
                  placeholder="0"
                  required
                />
              </Field>
            </>
          ) : (
            <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink">
              <strong>Solo de contado:</strong> no se guarda plan en cuotas. La clienta verá
              solo el precio de contado en el catálogo, carrito y WhatsApp.
            </p>
          )}

          {modoCuotas === "con-cuotas" && tienePlan ? (
            <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink-2 tabular">
              {cantidadNumero} x {formatMoney(montoNumero)} · Total{" "}
              {formatMoney(totalCuotas)}
            </p>
          ) : null}

        </div>

        {/* Bloque exclusivo de la dueña: alimenta el Balance. */}
        {verPrecioCosto ? (
          <div className="space-y-3 rounded-lg border border-line bg-surface-2/40 p-3">
            <div>
              <p className="text-sm font-semibold text-ink">Precio de costo</p>
              <p className="mt-0.5 text-xs text-ink-3">
                {esAdmin
                  ? "Sólo lo ves vos. Con este dato el Balance calcula costo del stock y ganancia real."
                  : "La dueña te habilitó la lectura del costo. Es sólo lectura: no podés editarlo."}
              </p>
            </div>

            <Field
              label="Costo por unidad"
              htmlFor="producto-costo"
              hint="Dejalo en 0 si todavía no lo sabés."
            >
              <Input
                id="producto-costo"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={costo}
                onChange={(evento) => cambiarCosto(evento.target.value)}
                placeholder="0"
                readOnly={!esAdmin}
                aria-readonly={!esAdmin}
              />
            </Field>

            {avisoCosto ? (
              <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-xs text-ink">
                {avisoCosto}
              </p>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Ganancia contado (% sobre costo)"
                htmlFor="producto-ganancia-contado"
                hint={
                  costoNumero > 0
                    ? "Escribí el % y se actualiza el precio de contado."
                    : "Cargá el costo para calcular por porcentaje."
                }
                className={
                  modoCuotas === "con-cuotas" ? undefined : "sm:col-span-2"
                }
              >
                <Input
                  id="producto-ganancia-contado"
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={pctContado}
                  onChange={(evento) =>
                    cambiarGananciaContado(evento.target.value)
                  }
                  placeholder="0"
                  disabled={costoNumero <= 0}
                />
              </Field>

              {modoCuotas === "con-cuotas" ? (
                <Field
                  label="Ganancia cuotas (% sobre costo)"
                  htmlFor="producto-ganancia-cuotas"
                  hint={
                    costoNumero > 0 && cantidadNumero > 0
                      ? "Escribí el % y se actualiza el monto de cada cuota."
                      : "Cargá costo y cantidad de cuotas para calcular."
                  }
                >
                  <Input
                    id="producto-ganancia-cuotas"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={pctCuotas}
                    onChange={(evento) =>
                      cambiarGananciaCuotas(evento.target.value)
                    }
                    placeholder="0"
                    disabled={costoNumero <= 0 || cantidadNumero <= 0}
                  />
                </Field>
              ) : null}
            </div>

            {ventaNumero > 0 ? (
              <p className="text-sm text-ink-2 tabular">
                Margen sobre venta:{" "}
                <span className="font-semibold text-ink">{margen}%</span> ·{" "}
                {formatMoney(ganancia)} de ganancia por unidad
                {tienePlan ? (
                  <>
                    {" "}
                    · en cuotas{" "}
                    <span className="font-semibold text-ink">
                      {margenCuotas}%
                    </span>
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-3 rounded-lg border border-line p-3">
          <div>
            <p className="text-sm font-semibold text-ink">Etiquetas comerciales</p>
            <p className="mt-0.5 text-xs text-ink-3">
              Se muestran como sellos sobre la foto del catálogo público.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["nuevo", "Nuevo"],
                ["oferta", "Oferta"],
                ["temporada", "Nueva Temporada"],
                ["mas_vendido", "El más vendido"],
              ] as const
            ).map(([valor, label]) => {
              const activa = etiquetas.includes(valor);
              return (
                <button
                  key={valor}
                  type="button"
                  aria-pressed={activa}
                  onClick={() =>
                    setEtiquetas((actuales) =>
                      activa
                        ? actuales.filter((etiqueta) => etiqueta !== valor)
                        : [...actuales, valor],
                    )
                  }
                  className={
                    activa
                      ? "focus-ring rounded-full border border-accent bg-accent-soft px-3 py-2 text-sm font-semibold text-accent"
                      : "focus-ring rounded-full border border-line bg-surface px-3 py-2 text-sm font-medium text-ink-2 hover:border-line-strong"
                  }
                >
                  {label}
                </button>
              );
            })}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-ink-2">
              Etiquetas personalizadas
            </p>
            <div className="flex gap-2">
              <Input
                value={nuevaEtiqueta}
                onChange={(evento) => setNuevaEtiqueta(evento.target.value)}
                onKeyDown={(evento) => {
                  if (evento.key === "Enter") {
                    evento.preventDefault();
                    agregarEtiqueta();
                  }
                }}
                maxLength={32}
                placeholder="Ej. edición limitada"
                autoComplete="off"
                aria-label="Nueva etiqueta comercial"
              />
              <Button
                type="button"
                variant="outline"
                onClick={agregarEtiqueta}
                className="shrink-0"
              >
                Agregar
              </Button>
            </div>
            {etiquetas.some(
              (etiqueta) =>
                !(ETIQUETAS_PRODUCTO as readonly string[]).includes(etiqueta) &&
                !etiqueta.startsWith("ocasion:"),
            ) ? (
              <div className="flex flex-wrap gap-1.5">
                {etiquetas
                  .filter(
                    (etiqueta) =>
                      !(ETIQUETAS_PRODUCTO as readonly string[]).includes(
                        etiqueta,
                      ) && !etiqueta.startsWith("ocasion:"),
                  )
                  .map((etiqueta) => (
                    <span
                      key={etiqueta}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-1 text-xs font-medium text-ink-2"
                    >
                      {etiqueta}
                      <button
                        type="button"
                        onClick={() =>
                          setEtiquetas((actuales) =>
                            actuales.filter((fila) => fila !== etiqueta),
                          )
                        }
                        aria-label={`Quitar etiqueta ${etiqueta}`}
                        className="focus-ring rounded-full text-ink-3 hover:text-danger"
                      >
                        <X aria-hidden="true" className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
              </div>
            ) : null}
            {sugerenciasEtiquetas.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-ink-2">
                  Sugerencias compartidas
                </p>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label="Sugerencias de etiquetas compartidas"
                >
                  {sugerenciasEtiquetas.slice(0, 12).map((sugerencia) => (
                    <button
                      key={sugerencia}
                      type="button"
                      onClick={() => agregarEtiquetaSugerida(sugerencia)}
                      aria-label={`Agregar etiqueta ${sugerencia}`}
                      className="focus-ring inline-flex items-center gap-1 rounded-full border border-dashed border-line-strong bg-surface px-2 py-1 text-xs font-medium text-ink-2 transition hover:border-accent hover:text-accent"
                    >
                      <Plus aria-hidden="true" className="h-3 w-3" />
                      {sugerencia}
                    </button>
                  ))}
                </div>
                {sugerenciasEtiquetas.length > 12 ? (
                  <p className="text-[11px] text-ink-3">
                    Escribí arriba para filtrar entre todas las sugerencias.
                  </p>
                ) : null}
              </div>
            ) : null}
            <p className="text-xs text-ink-3">
              Se guardan y se muestran como sello en el catálogo y en destacados.
              Las sugerencias se comparten entre negocios.
            </p>
          </div>
          <div className="space-y-3 rounded-lg border border-line bg-surface-2/30 p-3">
            <div>
              <p className="text-sm font-semibold text-ink">Ocasiones internas</p>
              <p className="mt-0.5 text-xs text-ink-3">
                No se muestran como etiqueta en la foto. Si marcás una o más,
                el producto entra sólo en esas ocasiones y se excluye de las
                demás. Sin marcas, se usa el criterio automático.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                ...OCASIONES_INTERNAS,
                ...ocasionesPersonalizadas,
              ].map((ocasion) => {
                const valor = etiquetaOcasionInterna(ocasion.id);
                const activa = etiquetas.includes(valor);
                return (
                  <button
                    key={ocasion.id}
                    type="button"
                    aria-pressed={activa}
                    onClick={() =>
                      setEtiquetas((actuales) =>
                        activa
                          ? actuales.filter((etiqueta) => etiqueta !== valor)
                          : [...actuales, valor],
                      )
                    }
                    className={
                      activa
                        ? "focus-ring rounded-full border border-amber/50 bg-amber-soft px-3 py-1.5 text-xs font-semibold text-ink"
                        : "focus-ring rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-2 hover:border-line-strong"
                    }
                  >
                    {ocasion.etiqueta}
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <Input
                value={nuevaOcasion}
                onChange={(evento) => setNuevaOcasion(evento.target.value)}
                onKeyDown={(evento) => {
                  if (evento.key === "Enter") {
                    evento.preventDefault();
                    agregarOcasionPersonalizada();
                  }
                }}
                maxLength={40}
                placeholder="+ Nueva ocasión interna"
                aria-label="Nueva ocasión interna"
              />
              <Button
                type="button"
                variant="outline"
                onClick={agregarOcasionPersonalizada}
                className="shrink-0"
              >
                Crear
              </Button>
            </div>
          </div>

          {etiquetas.includes("oferta") ? (
            <Field label="Precio de oferta" htmlFor="producto-oferta" required>
              <Input
                id="producto-oferta"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={precioOferta}
                onChange={(evento) => setPrecioOferta(evento.target.value)}
                placeholder="0"
              />
            </Field>
          ) : null}
        </div>

        <Field
          label="Guía de talles (opcional)"
          htmlFor="producto-guia-talles"
          hint="Se muestra en la ficha pública. Ej. S: 80cm, M: 85cm, L: 90cm."
        >
          <Textarea
            id="producto-guia-talles"
            value={guiaTalles}
            onChange={(evento) => setGuiaTalles(evento.target.value)}
            placeholder="S: 80cm, M: 85cm, L: 90cm..."
            rows={3}
          />
        </Field>

        <Field label="Stock actual" htmlFor="producto-stock">
          <Input
            id="producto-stock"
            type="number"
            min="0"
            step="1"
            inputMode="numeric"
            value={stock}
            onChange={(evento) => setStock(evento.target.value)}
          />
        </Field>

        {combosDelProducto.length > 0 ? (
          <p className="flex items-start gap-1.5 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-amber">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Este producto está en {combosDelProducto.length} combo
              {combosDelProducto.length === 1 ? "" : "s"} (
              {combosDelProducto.map((combo) => combo.nombre).join(", ")}). Si lo
              dejás sin stock u oculto, esos combos pueden dejar de publicarse.
            </span>
          </p>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-md border border-danger/40 bg-danger-soft/50 px-3 py-2 text-sm text-danger"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0"
              strokeWidth={2}
              aria-hidden="true"
            />
            {error}
          </p>
        ) : null}
      </form>
    </Sheet>
    <EditorFotoProducto
      open={Boolean(fotoEnEdicion)}
      origen={
        fotoEnEdicion
          ? fotoEnEdicion.tipo === "nueva"
            ? fotoEnEdicion.archivo
            : fotoEnEdicion.blob
          : null
      }
      titulo={
        fotoEnEdicion?.tipo === "guardada"
          ? "Ajustar foto guardada"
          : "Ajustar nueva foto"
      }
      onClose={cerrarEditorFoto}
      onConfirm={confirmarFoto}
    />
    </>
  );
}
