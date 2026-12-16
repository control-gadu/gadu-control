"use client";

import { useCallback, useEffect, useMemo, useState, useRef, type ChangeEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CalendarDays,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Globe2,
  ImagePlus,
  LoaderCircle,
  Lock,
  MapPin,
  MessageCircle,
  Moon,
  Plus,
  Rocket,
  Save,
  Sparkles,
  Sun,
  Trash2,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { ListSkeleton } from "@/components/ui/skeleton";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { PlanUpgradeModal } from "@/components/suscripcion/PlanProModal";
import { CodigoQr } from "@/components/landing/codigo-qr";
import { LandingPublicaView } from "@/components/landing/landing-publica-view";
import { MiPaginaCargando } from "@/components/landing/mi-pagina-cargando";
import { PortadaEditor } from "@/components/landing/portada-editor";
import { VideoLanding } from "@/components/landing/video-landing";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import { useProductos } from "@/hooks/useData";
import {
  ATAJOS_HORARIO,
  DIAS_HORARIO,
  EXTRAS_HORARIO,
  HORAS_HORARIO,
  LANDING_MAX_COMENTARIOS,
  LANDING_MAX_DESTACADOS,
  LANDING_MAX_FAQ,
  LANDING_MAX_GALERIA,
  LANDING_VACIA,
  agregarHorario,
  agregarEstadoHorario,
  agregarTurnoHorario,
  aplicarAtajoHorario,
  debeMostrarAvisoNoPublicada,
  esHostTurnosConocido,
  normalizarLandingConfig,
  resumenHorarios,
  urlReservasLanding,
  urlVideoLanding,
  type ComentarioLanding,
  type GaleriaLandingItem,
  type LandingConfig,
  type LandingPublica,
  type PreguntaFrecuenteLanding,
  type ProductoLanding,
} from "@/lib/landing";
import {
  eliminarImagenLandingAnterior,
  subirImagenLanding,
} from "@/lib/imagenLanding";
import {
  consultarLandingPropia,
  guardarMiLanding,
} from "@/lib/landingNube";
import {
  avisoTurnosYaVisto,
  leerPuente,
  limpiarPuenteTodo,
  marcarAvisoTurnosVisto,
} from "@/lib/puenteTurnos";
import { MARCA, urlLandingComercio } from "@/lib/marca";
import { normalizarOrigenGadu, urlTurnosDesdeControl } from "@/lib/turnosContexto";
import {
  DISENOS_LANDING,
  OPCIONES_DISENO_LANDING,
  OPCIONES_TEMA_LANDING,
  TEMAS_LANDING,
  VARIANTES_TEMA_LANDING,
  disenosPermitidos,
  etiquetaVarianteTema,
  muestraTemaLanding,
  normalizarTemaVariante,
  temasPermitidos,
  type TemaLanding,
} from "@/lib/landingTemas";
import {
  DISENOS_LANDING_PRO,
  TEMAS_LANDING_PRO,
} from "@/lib/planesComerciales";
import { cn } from "@/lib/utils";

/**
 * Backoffice "Mi Página Web".
 *
 * Todos los comercios (también Plan Gratis) editan su landing y ven la vista
 * previa en vivo. Publicar la URL pública queda bloqueado hasta activar el Plan
 * Pro; el servidor vuelve a validarlo en `guardar_mi_landing`.
 */
export default function MiPaginaPage() {
  const {
    esAdmin,
    negocio,
    slug,
    planPro,
    planCodigo: planCodigoAcceso,
    telefono,
    cargando: cargandoAcceso,
  } = useAcceso();
  const { suscripcion, cargando: cargandoSuscripcion } = useSuscripcion();
  const { productos, isLoading: cargandoProductos } = useProductos();
  const { toast } = useToast();

  const plan = suscripcion?.plan ?? null;
  const esFounder =
    suscripcion?.esLifetime === true || suscripcion?.limitesIlimitados === true;
  const esPruebaPro = suscripcion?.esPruebaPro === true;
  const planCodigo =
    esFounder
      ? "premium"
      : esPruebaPro
        ? "pro"
        : plan?.codigo === "premium"
          ? "premium"
          : plan?.codigo === "pro"
            ? "pro"
            : planPro
              ? "pro"
              : "freemium";
  const nombrePlan = esFounder
    ? "Founder"
    : esPruebaPro
      ? "Pro (prueba)"
      : plan?.nombre ?? (planPro ? "Pro" : "Freemium");
  const liberaLanding = esFounder
    || esPruebaPro
    || plan?.liberaLanding === true
    || (!suscripcion && planPro);
  const temasFallback =
    planCodigoAcceso === "premium"
      ? TEMAS_LANDING
      : planCodigoAcceso === "pro" || planPro
        ? TEMAS_LANDING_PRO
        : null;
  const disenosFallback =
    planCodigoAcceso === "premium"
      ? DISENOS_LANDING
      : planCodigoAcceso === "pro" || planPro
        ? DISENOS_LANDING_PRO
        : null;
  const planParaTemas = useMemo(
    () =>
      plan && (plan.temasLanding?.length ?? 0) > 0
        ? plan
        : temasFallback
          ? { temasLanding: temasFallback }
          : null,
    [plan, temasFallback],
  );
  const planParaDisenos = useMemo(
    () =>
      plan && (plan.disenosLanding?.length ?? 0) > 0
        ? plan
        : disenosFallback
          ? { disenosLanding: disenosFallback }
          : null,
    [plan, disenosFallback],
  );
  const temasDisponibles = useMemo(
    () => temasPermitidos(planParaTemas, esFounder),
    [esFounder, planParaTemas],
  );
  const disenosDisponibles = useMemo(
    () => disenosPermitidos(planParaDisenos, esFounder),
    [disenosFallback, esFounder, planParaDisenos],
  );

  const [config, setConfig] = useState<LandingConfig>({
    ...LANDING_VACIA,
  });
  const videoValido = urlVideoLanding(config.videoUrl);
  /** Fase 109: link de reservas de GADU Turnos (sólo https público). */
  const urlTurnosValido = urlReservasLanding(config.urlTurnos);
  const urlTurnosFueraDeGadu =
    Boolean(urlTurnosValido) && !esHostTurnosConocido(urlTurnosValido);
  const errorUrlTurnos =
    config.urlTurnos.trim() && !urlTurnosValido
      ? "El link tiene que empezar con https:// y ser una dirección pública válida."
      : undefined;
  const urlVolverTurnos = urlTurnosDesdeControl(
    urlTurnosValido || MARCA.turnosUrl,
  );
  const [publicada, setPublicada] = useState(false);
  const [cargando, setCargando] = useState(true);
  const cargandoEstado =
    cargando || cargandoAcceso || cargandoSuscripcion;
  /** La preview necesita la config y los productos; no se muestra a medias. */
  const vistaPreviaLista = !cargandoEstado && !cargandoProductos;
  const mostrarAvisoNoPublicada =
    !cargandoEstado &&
    debeMostrarAvisoNoPublicada({
      liberaLanding,
      publicada,
    });
  const [guardando, setGuardando] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [sinSql, setSinSql] = useState(false);
  const [error, setError] = useState("");
  const [planProAbierto, setPlanProAbierto] = useState(false);
  const [verPreview, setVerPreview] = useState(false);
  const [copiado, setCopiado] = useState(false);
  /** Fase 109: aviso "viniste de GADU Turnos" (una vez por sesión). */
  const [avisoTurnos, setAvisoTurnos] = useState(false);
  /** `?origen=turnos` aunque no haya puente de prellenado. */
  const [origenTurnos, setOrigenTurnos] = useState(false);
  /** Configuración original cargada del servidor para detectar cambios. */
  const [configOriginal, setConfigOriginal] = useState<LandingConfig | null>(null);
  const portadasPendientes = useRef<string[]>([]);
  const [subiendoGaleria, setSubiendoGaleria] = useState<number | null>(null);
  const [busquedaDestacados, setBusquedaDestacados] = useState("");
  const [visiblesDestacados, setVisiblesDestacados] = useState(40);
  const [sugerenciasDireccion, setSugerenciasDireccion] = useState<string[]>([]);
  const [buscandoDireccion, setBuscandoDireccion] = useState(false);
  const [mensajeDireccion, setMensajeDireccion] = useState("");
  const [direccionFocus, setDireccionFocus] = useState(false);
  const [horarioDia, setHorarioDia] = useState("Lun a Vie");
  const [horarioApertura, setHorarioApertura] = useState("09:00");
  const [horarioCierre, setHorarioCierre] = useState("13:00");
  const [errorHorario, setErrorHorario] = useState("");

  /** Indica si hay cambios sin guardar comparando config vs configOriginal. */
  const hayCambios = useMemo(() => {
    if (!configOriginal) return false;
    return JSON.stringify(config) !== JSON.stringify(configOriginal);
  }, [config, configOriginal]);

  const nombreComercio = negocio.nombre ?? null;

  useEffect(() => {
    let activo = true;
    (async () => {
      const resultado = await consultarLandingPropia();
      if (!activo) return;

      if (!resultado.ok) {
        if (resultado.motivo === "sin_sql") {
          setSinSql(true);
          // Sin SQL igual mostramos la vista previa con lo que ya existe.
          setConfig((actual) => ({
            ...actual,
            modo: negocio.modoCatalogo ?? "dia",
            logoUrl: actual.logoUrl || negocio.logoUrl || "",
            whatsapp: actual.whatsapp || telefono || "",
          }));
          setCargando(false);
          return;
        }
        setError(resultado.error ?? "No pudimos cargar tu página web.");
        setCargando(false);
        return;
      }

      setPublicada(resultado.publicada === true);
      const configInicial = {
        ...(resultado.config ?? LANDING_VACIA),
        logoUrl: resultado.logoUrl || resultado.config?.logoUrl || negocio.logoUrl || "",
        whatsapp: resultado.config?.whatsapp || telefono || "",
      };
      setConfig(configInicial);
      setConfigOriginal(configInicial);
      setCargando(false);
    })();

    return () => {
      activo = false;
    };
  }, [negocio.logoUrl, telefono]);

  /**
   * Fase 109: si la persona llegó desde GADU Turnos pidiendo la landing y
   * todavía no conectó su agenda, se lo recordamos una vez por sesión.
   *
   * No consulta nada: lee el puente local que dejó `/login`. Se apaga solo al
   * guardar el link o al tocar "Descartar" (que además borra el puente).
   */
  useEffect(() => {
    if (cargando || !esAdmin) return;
    if (config.urlTurnos.trim()) {
      setAvisoTurnos(false);
      // La agenda ya está conectada: no hay nada que prellenar ni recordar.
      limpiarPuenteTodo();
      return;
    }
    const puente = leerPuente();
    if (!puente || puente.modulo !== "landing") return;
    if (avisoTurnosYaVisto()) return;
    marcarAvisoTurnosVisto();
    setAvisoTurnos(true);
  }, [cargando, esAdmin, config.urlTurnos]);

  useEffect(() => {
    try {
      setOrigenTurnos(
        normalizarOrigenGadu(
          new URLSearchParams(window.location.search).get("origen"),
        ) === "turnos",
      );
    } catch {
      /* query inválido: sin contexto */
    }
  }, []);

  useEffect(() => {
    const termino = config.direccion.trim();
    if (termino.length < 4) {
      setSugerenciasDireccion([]);
      setMensajeDireccion("");
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setBuscandoDireccion(true);
      setMensajeDireccion("");
      try {
        const respuesta = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=ar&accept-language=es&q=${encodeURIComponent(
            termino,
          )}`,
          {
            signal: controller.signal,
            headers: { Accept: "application/json" },
          },
        );
        if (!respuesta.ok) throw new Error("geocoder");
        const data: unknown = await respuesta.json();
        const filas = Array.isArray(data) ? data : [];
        const items = filas
          .map((fila) => {
            if (!fila || typeof fila !== "object") return "";
            const display = (fila as { display_name?: unknown }).display_name;
            return typeof display === "string" ? display.trim() : "";
          })
          .filter(Boolean)
          .slice(0, 5);
        setSugerenciasDireccion(items);
        if (items.length === 0) {
          setMensajeDireccion(
            "Sin sugerencias. Podés escribir la dirección completa igual.",
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setSugerenciasDireccion([]);
          setMensajeDireccion(
            "No pudimos buscar sugerencias. Escribí la dirección completa.",
          );
        }
      } finally {
        if (!controller.signal.aborted) setBuscandoDireccion(false);
      }
    }, 500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [config.direccion]);

  const cambiar = <K extends keyof LandingConfig>(
    clave: K,
    valor: LandingConfig[K],
  ) => {
    setConfig((actual) => ({ ...actual, [clave]: valor }));
  };

  const cambiarComentario = (
    indice: number,
    parcial: Partial<ComentarioLanding>,
  ) => {
    setConfig((actual) => ({
      ...actual,
      comentarios: actual.comentarios.map((comentario, i) =>
        i === indice ? { ...comentario, ...parcial } : comentario,
      ),
    }));
  };

  const agregarComentario = () => {
    setConfig((actual) =>
      actual.comentarios.length >= LANDING_MAX_COMENTARIOS
        ? actual
        : {
            ...actual,
            comentarios: [
              ...actual.comentarios,
              { nombre: "", texto: "", estrellas: 5 },
            ],
          },
    );
  };

  const quitarComentario = (indice: number) => {
    setConfig((actual) => ({
      ...actual,
      comentarios: actual.comentarios.filter((_, i) => i !== indice),
    }));
  };

  const cambiarGaleria = (
    indice: number,
    parcial: Partial<GaleriaLandingItem>,
  ) => {
    setConfig((actual) => ({
      ...actual,
      galeria: actual.galeria.map((item, i) =>
        i === indice ? { ...item, ...parcial } : item,
      ),
    }));
  };

  const agregarGaleria = () => {
    setConfig((actual) =>
      actual.galeria.length >= LANDING_MAX_GALERIA
        ? actual
        : {
            ...actual,
            mostrarGaleria: true,
            galeria: [
              ...actual.galeria,
              {
                id:
                  typeof crypto !== "undefined" && "randomUUID" in crypto
                    ? crypto.randomUUID()
                    : `galeria-${Date.now()}`,
                titulo: "",
                descripcion: "",
                imagenUrl: "",
              },
            ],
          },
    );
  };

  const quitarGaleria = (indice: number) => {
    const anterior = config.galeria[indice]?.imagenUrl;
    setConfig((actual) => ({
      ...actual,
      galeria: actual.galeria.filter((_, i) => i !== indice),
    }));
    if (anterior) void eliminarImagenLandingAnterior(anterior, negocio.id);
  };

  const cambiarFaq = (
    indice: number,
    parcial: Partial<PreguntaFrecuenteLanding>,
  ) => {
    setConfig((actual) => ({
      ...actual,
      preguntasFrecuentes: actual.preguntasFrecuentes.map((item, i) =>
        i === indice ? { ...item, ...parcial } : item,
      ),
    }));
  };

  const agregarFaq = () => {
    setConfig((actual) =>
      actual.preguntasFrecuentes.length >= LANDING_MAX_FAQ
        ? actual
        : {
            ...actual,
            preguntasFrecuentes: [
              ...actual.preguntasFrecuentes,
              { pregunta: "", respuesta: "" },
            ],
          },
    );
  };

  const quitarFaq = (indice: number) => {
    setConfig((actual) => ({
      ...actual,
      preguntasFrecuentes: actual.preguntasFrecuentes.filter(
        (_, i) => i !== indice,
      ),
    }));
  };

  const subirGaleria = async (
    indice: number,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const archivo = event.target.files?.[0];
    event.target.value = "";
    if (!archivo) return;

    setSubiendoGaleria(indice);
    try {
      const anterior = config.galeria[indice]?.imagenUrl;
      const subida = await subirImagenLanding(archivo, negocio.id);
      if (!subida.ok || !subida.url) {
        throw new Error(subida.error ?? "No pudimos subir la foto.");
      }
      cambiarGaleria(indice, { imagenUrl: subida.url });
      cambiar("mostrarGaleria", true);
      if (!subida.local && anterior && anterior !== subida.url) {
        void eliminarImagenLandingAnterior(anterior, negocio.id);
      }
      toast({
        title: "Foto agregada",
        description: "Guardá los cambios para publicarla.",
        tone: "success",
      });
    } catch (fallo) {
      toast({
        title: "No pudimos subir la foto",
        description:
          fallo instanceof Error ? fallo.message : "Probá con otra imagen.",
        tone: "error",
      });
    } finally {
      setSubiendoGaleria(null);
    }
  };

  const cambiarPortada = (
    clave: "portadaUrl" | "portadaMovilUrl",
    url: string,
  ) => {
    const anterior = config[clave];
    if (
      anterior &&
      anterior !== url &&
      /^https?:\/\//i.test(anterior) &&
      !portadasPendientes.current.includes(anterior)
    ) {
      portadasPendientes.current.push(anterior);
    }
    // Si la persona vuelve a elegir una imagen que estaba pendiente de borrar,
    // no la eliminamos al guardar.
    portadasPendientes.current = portadasPendientes.current.filter(
      (item) => item !== url,
    );
    setConfig((actual) => ({ ...actual, [clave]: url }));
  };

  const alternarDestacado = (id: string) => {
    setConfig((actual) => {
      const yaEsta = actual.destacados.includes(id);
      if (yaEsta) {
        return {
          ...actual,
          destacados: actual.destacados.filter((item) => item !== id),
        };
      }
      if (actual.destacados.length >= LANDING_MAX_DESTACADOS) return actual;
      return { ...actual, destacados: [...actual.destacados, id] };
    });
  };

  /** Tema/diseño válidos para el plan actual (cae al primero permitido). */
  /** Tema/diseño elegidos: se muestran tal cual para no pisar la selección. */
  const configEfectiva = useMemo<LandingConfig>(
    () => ({
      ...config,
      temaVariante: normalizarTemaVariante(config.temaVariante),
    }),
    [config],
  );
  const modoLanding = configEfectiva.modo;
  const temaSeleccionadoPermitido = (
    temasDisponibles as readonly string[]
  ).includes(configEfectiva.tema);
  const disenoSeleccionadoPermitido = (
    disenosDisponibles as readonly string[]
  ).includes(configEfectiva.diseno);
  const seleccionNoPermitida =
    !temaSeleccionadoPermitido || !disenoSeleccionadoPermitido;

  /**
   * El primer click elige un tema; volver a tocar el tema activo rota sus
   * variantes armónicas (Original → Suave → Profunda).
   */
  const elegirTema = (tema: TemaLanding) => {
    if (configEfectiva.tema === tema) {
      cambiar(
        "temaVariante",
        (configEfectiva.temaVariante + 1) % VARIANTES_TEMA_LANDING,
      );
      return;
    }
    setConfig((actual) => ({ ...actual, tema, temaVariante: 0 }));
  };

  const productosLanding = useMemo<ProductoLanding[]>(() => {
    const porId = new Map(productos.map((producto) => [producto.id, producto]));
    return config.destacados
      .map((id) => porId.get(id))
      .filter((producto): producto is (typeof productos)[number] =>
        Boolean(producto),
      )
      .map((producto) => ({
        id: producto.id,
        nombre: producto.nombre,
        slug: producto.slug ?? null,
        categoria: producto.categoria ?? null,
        descripcion: producto.descripcion ?? null,
        precio_venta: producto.precio_venta,
        precio_oferta: producto.precio_oferta ?? null,
        precio_cuotas: producto.precio_cuotas ?? null,
        cantidad_cuotas: producto.cantidad_cuotas ?? null,
        imagen_url: producto.imagen_url ?? null,
      }));
  }, [config.destacados, productos]);

  const vistaPrevia = useMemo<LandingPublica>(
    () => ({
      ...normalizarLandingConfig(configEfectiva),
      negocioId: negocio.id ?? "",
      nombreNegocio: nombreComercio ?? "Mi comercio",
      slug: slug ?? "mi-comercio",
      telefono,
      instagramUrl: negocio.instagramUrl,
      catalogoUrl: slug ? `/catalogo/${slug}` : "/catalogo",
      productos: productosLanding,
    }),
    [
      configEfectiva,
      negocio.id,
      negocio.instagramUrl,
      nombreComercio,
      productosLanding,
      slug,
      telefono,
    ],
  );

  const urlPublica = slug ? urlLandingComercio(slug) : null;

  const productosFiltrados = useMemo(() => {
    const termino = busquedaDestacados.trim().toLowerCase();
    if (!termino) return productos;
    return productos.filter((producto) =>
      `${producto.nombre} ${producto.categoria ?? ""}`
        .toLowerCase()
        .includes(termino),
    );
  }, [busquedaDestacados, productos]);

  const productosVisibles = productosFiltrados.slice(0, visiblesDestacados);

  const guardar = useCallback(
    async (publicar: boolean) => {
      if (seleccionNoPermitida) {
        toast({
          title: "Elegí un tema y un diseño permitidos",
          description:
            "La selección actual no está incluida en tu plan. Cambiala antes de guardar; no la reemplazamos automáticamente.",
          tone: "error",
        });
        return;
      }
      // Fase 109: el link de reservas es una integración; no lo guardamos a
      // medias ni lo descartamos en silencio si no es https público.
      if (configEfectiva.urlTurnos.trim() && !urlReservasLanding(configEfectiva.urlTurnos)) {
        toast({
          title: "Revisá el link de reservas",
          description:
            "Tiene que empezar con https:// y ser una dirección pública (sin localhost ni IPs privadas).",
          tone: "error",
        });
        return;
      }
      if (publicar) setPublicando(true);
      else setGuardando(true);

      try {
        const resultado = await guardarMiLanding(configEfectiva, publicar);
        if (!resultado.ok) {
          if (
            resultado.motivo === "plan_pro_requerido" ||
            resultado.motivo === "plan_requerido"
          ) {
            setPlanProAbierto(true);
            return;
          }
          if (
            resultado.motivo === "tema_no_permitido" ||
            resultado.motivo === "diseno_no_permitido"
          ) {
            toast({
              title: "Ese tema no está en tu plan",
              description:
                "Elegí un tema o diseño permitido. Los planes pagos y Founder tienen más opciones.",
              tone: "error",
            });
            return;
          }
          if (resultado.motivo === "url_invalida") {
            toast({
              title: "Revisá el link de reservas",
              description:
                "El servidor no aceptó el link: tiene que empezar con https:// y ser una dirección pública.",
              tone: "error",
            });
            return;
          }
          toast({
            title: "No pudimos guardar la página",
            description:
              resultado.motivo === "sin_sql"
                ? "Falta aplicar el SQL de la landing en Supabase."
                : (resultado.error ?? "Probá de nuevo en unos segundos."),
            tone: "error",
          });
          return;
        }

        setPublicada(resultado.publicada === true);
        // Actualizar configOriginal para reflejar que los cambios están guardados.
        setConfigOriginal(configEfectiva);
        // El link de reservas ya quedó conectado: el puente de Turnos sobra.
        if (configEfectiva.urlTurnos) {
          setAvisoTurnos(false);
          limpiarPuenteTodo();
        }
        const porBorrar = portadasPendientes.current.splice(0);
        const portadasActivas = new Set(
          [configEfectiva.portadaUrl, configEfectiva.portadaMovilUrl].filter(
            Boolean,
          ),
        );
        if (porBorrar.length > 0) {
          await Promise.all(
            porBorrar
              .filter((url) => !portadasActivas.has(url))
              .map((url) =>
                eliminarImagenLandingAnterior(url, negocio.id),
              ),
          );
        }
        toast({
          title: publicar ? "¡Página publicada!" : "Cambios guardados",
          description: publicar
            ? "Tu landing ya está online. Compartí el link o el QR."
            : "La vista previa quedó actualizada.",
          tone: "success",
        });
      } finally {
        setGuardando(false);
        setPublicando(false);
      }
    },
    [configEfectiva, negocio.id, seleccionNoPermitida, toast],
  );

  const alPublicar = () => {
    if (!liberaLanding) {
      setPlanProAbierto(true);
      return;
    }
    if (!slug) {
      toast({
        title: "Todavía no hay link público",
        description:
          "Tu comercio necesita un slug de catálogo. Aplicá las migraciones y volvé a abrir la app.",
        tone: "info",
      });
      return;
    }
    void guardar(true);
  };

  const copiarLink = async () => {
    if (!urlPublica) return;
    try {
      await navigator.clipboard.writeText(urlPublica);
      setCopiado(true);
      toast({ title: "Link copiado", tone: "success" });
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      toast({
        title: "No pudimos copiar el link",
        description: "Copialo a mano desde el cuadro de arriba.",
        tone: "error",
      });
    }
  };

  /** Fase 109: descarta el recordatorio y el puente de GADU Turnos. */
  const descartarAvisoTurnos = () => {
    setAvisoTurnos(false);
    setOrigenTurnos(false);
    limpiarPuenteTodo();
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("origen");
      window.history.replaceState({}, "", url.toString());
    } catch {
      /* query inválido */
    }
  };

  if (cargandoAcceso) {
    return <MiPaginaCargando />;
  }

  if (!esAdmin) {
    return (
      <div className="space-y-5">
        <PageHeader eyebrow="Mi Página Web" title="Solo la dueña" />
        <Card className="p-8 text-center">
          <Lock className="mx-auto h-8 w-8 text-ink-3" aria-hidden="true" />
          <h2 className="mt-3 font-display text-2xl text-ink">
            Esta sección es de la dueña
          </h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">
            La página web del comercio la edita la cuenta dueña del negocio.
          </p>
          <Link
            href="/"
            className={cn(buttonVariants({ variant: "outline" }), "mt-4")}
          >
            Volver al inicio
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        backHref="/cuenta"
        eyebrow="Mi Página Web"
        title="Tu página web oficial"
        subtitle="Editá portada, descripción, horarios, contacto y productos destacados. La vista previa se actualiza en vivo."
        action={
          <div className="flex flex-wrap gap-2">
            {urlVolverTurnos ? (
              <a
                href={urlVolverTurnos}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  buttonVariants({ variant: "outline", size: "sm" }),
                  "gap-1.5",
                )}
              >
                Volver a GADU Turnos
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            ) : null}
            <Link
              href="/mi-pagina/nuevos"
              className={cn(
                buttonVariants({ variant: "outline", size: "sm" }),
                "gap-1.5",
              )}
            >
              <Sparkles aria-hidden="true" className="h-4 w-4" />
              Elegir Nuevos
            </Link>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setVerPreview(true)}
              disabled={!vistaPreviaLista}
              iconLeft={<Eye className="h-4 w-4" />}
            >
              Vista previa
            </Button>
            <Button
              variant="outline"
              onClick={() => void guardar(false)}
              loading={guardando}
              iconLeft={<Save className="h-4 w-4" />}
              disabled={cargandoEstado || sinSql || !hayCambios}
            >
              {hayCambios ? "Guardar cambios" : "Sin cambios"}
            </Button>
            <Button
              onClick={alPublicar}
              loading={publicando}
              disabled={cargandoEstado || sinSql}
              iconLeft={
                liberaLanding ? (
                  <Rocket className="h-4 w-4" />
                ) : (
                  <Lock className="h-4 w-4" />
                )
              }
            >
              {publicada ? "Actualizar publicación" : "Publicar mi Página Web"}
            </Button>
          </div>
        }
      />

      {sinSql ? (
        <p className="flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-amber">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Falta aplicar <code>supabase/sql/fase97-plan-pro-landing.sql</code>{" "}
            y <code>fase98-planes-freemium-pro-premium.sql</code> en Supabase.
            Mientras tanto podés ver la vista previa, pero no guardar.
          </span>
        </p>
      ) : null}

      {error ? (
        <p className="rounded-md border border-danger/40 bg-danger-soft/50 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}

      {avisoTurnos || origenTurnos ? (
        <Card tone="accent">
          <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-accent/30 bg-surface/70 text-accent">
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-ink">Viniste de GADU Turnos</p>
                <p className="mt-0.5 text-sm text-ink-2">
                  {config.urlTurnos.trim()
                    ? "Tu agenda ya está vinculada. Podés volver cuando quieras."
                    : "Pegá el link de tu agenda en “Reservas de GADU Turnos” (abajo) para que tus clientas lo vean como botón “Reservar turno” en tu página."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {urlVolverTurnos ? (
                <a
                  href={urlVolverTurnos}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "gap-1.5",
                  )}
                >
                  Volver a GADU Turnos
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={descartarAvisoTurnos}
              >
                Descartar
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {/* Estado de publicación */}
      <Card>
        <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:justify-between md:p-5">
          <div className="flex items-start gap-3">
            <span
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                publicada
                  ? "bg-accent-soft text-accent"
                  : "bg-surface-2 text-ink-3",
              )}
            >
              {publicada ? (
                <Globe2 className="h-5 w-5" aria-hidden="true" />
              ) : cargandoEstado ? (
                <LoaderCircle
                  className="h-5 w-5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Lock className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-h2 text-ink">
                  {cargandoEstado
                    ? "Cargando estado…"
                    : publicada
                      ? "Página publicada"
                      : "Publicación bloqueada"}
                </h2>
                <Badge tone={liberaLanding ? "accent" : "neutral"}>
                  {cargandoEstado ? "Cargando" : `Plan ${nombrePlan}`}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-ink-2">
                {cargandoEstado
                  ? "Estamos leyendo tu plan y el estado de tu página."
                  : publicada
                    ? "Tu página está online y lista para compartir."
                    : liberaLanding
                      ? "Guardá los cambios y tocá “Publicar” para dejar tu página online."
                      : "En Freemium podés editar y ver la vista previa. Para publicar tu página oficial pasá a Pro o Premium."}
              </p>
            </div>
          </div>

          {!cargandoEstado && publicada && urlPublica ? (
            <div className="w-full space-y-2 md:max-w-md">
              <div className="flex items-center gap-2 rounded-md border border-line bg-surface-2/60 px-3 py-2">
                <Globe2 className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <code className="min-w-0 flex-1 truncate text-sm text-ink-2">
                  {urlPublica}
                </code>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void copiarLink()}
                  iconLeft={
                    copiado ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )
                  }
                >
                  {copiado ? "Copiado" : "Copiar"}
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={urlPublica}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "gap-1.5",
                  )}
                >
                  Ver página
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
                {!esFounder ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setPlanProAbierto(true)}
                  >
                    Ver planes
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] lg:items-start">
        {/* Editor */}
        <Card className="order-1 min-w-0">
          <div className="space-y-5 p-4 md:p-5">
            <div>
              <p className="eyebrow">Contenido</p>
              <h2 className="mt-1 text-h2 text-ink">Datos de tu página</h2>
            </div>

            {cargando ? (
              <ListSkeleton rows={4} />
            ) : (
              <>
                <div className="space-y-2">
                  <p className="text-sm font-medium text-ink-2">Portada</p>
                  <p className="text-xs text-ink-3">
                    Subí una imagen distinta para PC y otra para móvil. Si falta
                    la móvil se usa la de PC. Podés ajustar el encuadre antes de
                    guardar.
                  </p>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <PortadaEditor
                      tipo="pc"
                      actual={config.portadaUrl}
                      negocioId={negocio.id}
                      onCambiar={(url) => cambiarPortada("portadaUrl", url)}
                    />
                    <PortadaEditor
                      tipo="movil"
                      actual={config.portadaMovilUrl}
                      negocioId={negocio.id}
                      onCambiar={(url) =>
                        cambiarPortada("portadaMovilUrl", url)
                      }
                    />
                  </div>
                  {config.portadaUrl.startsWith("data:image/") ? (
                    <p className="text-xs text-ink-3">
                      La portada está cargada desde el dispositivo. Volvé a
                      subirla para guardarla como URL pública.
                    </p>
                  ) : null}
                </div>

                <Field
                  label="Video de YouTube (opcional)"
                  htmlFor="landing-video"
                  hint="Pegá un enlace de YouTube (watch, youtu.be, Shorts o embed). Se reproduce en silencio y con carga diferida."
                >
                  <div className="space-y-2">
                    <Input
                      id="landing-video"
                      value={config.videoUrl}
                      onChange={(e) => cambiar("videoUrl", e.target.value)}
                      maxLength={1000}
                      inputMode="url"
                      autoComplete="off"
                      placeholder="https://www.youtube.com/watch?v=…"
                    />
                    {config.videoUrl.trim() && !videoValido ? (
                      <p role="alert" className="text-xs font-medium text-danger">
                        El enlace no es un video válido de YouTube.
                      </p>
                    ) : null}
                    {videoValido ? (
                      <div className="overflow-hidden rounded-md border border-line">
                        <VideoLanding
                          videoUrl={config.videoUrl}
                          titulo={`Vista previa del video de ${nombreComercio ?? "tu comercio"}`}
                        />
                      </div>
                    ) : null}
                  </div>
                </Field>

                <div className="rounded-md border border-line bg-surface-2/40 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {config.logoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={config.logoUrl}
                          alt="Logo heredado del negocio"
                          className="h-12 w-12 shrink-0 rounded-md border border-line bg-surface object-cover"
                        />
                      ) : (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-accent">
                          <Globe2 className="h-5 w-5" aria-hidden="true" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-ink">
                          Logo del negocio
                        </p>
                        <p className="mt-0.5 text-sm text-ink-2">
                          Se hereda de la configuración del negocio. Para
                          cambiarlo, editá el logo en tu perfil.
                        </p>
                        <Link
                          href="/perfil"
                          className="focus-ring mt-1 inline-block text-sm font-semibold text-accent underline-offset-4 hover:underline"
                        >
                          Ir a Mi perfil
                        </Link>
                      </div>
                    </div>
                    <Badge tone="neutral">
                      <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                      Protegido
                    </Badge>
                  </div>
                </div>

                <Field
                  label="Descripción"
                  htmlFor="landing-descripcion"
                  hint="Contá qué vendés y qué te hace distinto."
                >
                  <Textarea
                    id="landing-descripcion"
                    value={config.descripcion}
                    onChange={(e) => cambiar("descripcion", e.target.value)}
                    maxLength={600}
                    placeholder="Ej.: Ropa y accesorios con atención personalizada en Alta Gracia."
                  />
                </Field>

                <div className="space-y-4 rounded-md border border-line bg-surface-2/30 p-3">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-ink-2">
                        Tema de la página
                      </p>
                      <p className="text-xs text-ink-3">
                        Tu plan {nombrePlan} permite {temasDisponibles.length}{" "}
                        {temasDisponibles.length === 1 ? "tema" : "temas"} y{" "}
                        {disenosDisponibles.length}{" "}
                        {disenosDisponibles.length === 1
                          ? "diseño"
                          : "diseños"}.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        role="group"
                        aria-label="Previsualizar landing en día o noche"
                        className="flex items-center gap-0.5 rounded-full border border-line bg-surface p-0.5"
                      >
                        <button
                          type="button"
                          aria-pressed={modoLanding === "dia"}
                          onClick={() => cambiar("modo", "dia")}
                          className={cn(
                            "focus-ring inline-flex min-h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-colors",
                            modoLanding === "dia"
                              ? "bg-accent text-surface"
                              : "text-ink-2 hover:bg-surface-2",
                          )}
                        >
                          <Sun className="h-3 w-3" aria-hidden="true" />
                          Día
                        </button>
                        <button
                          type="button"
                          aria-pressed={modoLanding === "noche"}
                          onClick={() => cambiar("modo", "noche")}
                          className={cn(
                            "focus-ring inline-flex min-h-7 items-center gap-1 rounded-full px-2 text-[11px] font-semibold transition-colors",
                            modoLanding === "noche"
                              ? "bg-accent text-surface"
                              : "text-ink-2 hover:bg-surface-2",
                          )}
                        >
                          <Moon className="h-3 w-3" aria-hidden="true" />
                          Noche
                        </button>
                      </div>
                      <Badge tone="neutral">{nombrePlan}</Badge>
                    </div>
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Tema de la landing"
                    className="grid grid-cols-3 gap-2 sm:grid-cols-4"
                  >
                    {OPCIONES_TEMA_LANDING.filter((opcion) =>
                      temasDisponibles.includes(opcion.id),
                    ).map((opcion) => {
                      const activo = opcion.id === configEfectiva.tema;
                      const varianteActiva = activo
                        ? configEfectiva.temaVariante
                        : 0;
                      const muestra = muestraTemaLanding(
                        opcion.id,
                        modoLanding,
                        varianteActiva,
                      );
                      const etiquetaVariante = etiquetaVarianteTema(varianteActiva);
                      return (
                        <button
                          key={opcion.id}
                          type="button"
                          role="radio"
                          aria-checked={activo}
                          aria-label={
                            activo
                              ? `${opcion.label}, variante ${etiquetaVariante}. Volver a tocar para cambiarla.`
                              : `Elegir tema ${opcion.label}`
                          }
                          onClick={() => elegirTema(opcion.id)}
                          title={
                            activo
                              ? `${opcion.label} · ${etiquetaVariante} · ${modoLanding}`
                              : `${opcion.label} · ${modoLanding}`
                          }
                          className={cn(
                            "focus-ring flex flex-col gap-1.5 rounded-md border px-2 py-2 text-left text-xs font-medium transition-colors",
                            activo
                              ? "border-accent bg-accent-soft/60 text-accent"
                              : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className="flex h-5 w-full overflow-hidden rounded-sm border border-black/10"
                          >
                            <span
                              className="flex-1"
                              style={{
                                backgroundColor: `rgb(${muestra.paper})`,
                              }}
                            />
                            <span
                              className="w-1/3"
                              style={{
                                backgroundColor: `rgb(${muestra.surface})`,
                              }}
                            />
                            <span
                              className="w-1/4"
                              style={{
                                backgroundColor: `rgb(${muestra.accent})`,
                              }}
                            />
                            <span
                              className="w-1/5"
                              style={{
                                backgroundColor: `rgb(${muestra.ink})`,
                              }}
                            />
                          </span>
                          <span className="truncate">{opcion.label}</span>
                          {activo ? (
                            <span className="flex items-center gap-1 text-[10px] font-normal text-ink-3">
                              <span className="flex items-center gap-0.5">
                                {Array.from({
                                  length: VARIANTES_TEMA_LANDING,
                                }).map((_, indice) => (
                                  <span
                                    key={indice}
                                    className={cn(
                                      "h-1.5 w-1.5 rounded-full",
                                      indice === varianteActiva
                                        ? "bg-accent"
                                        : "bg-line-strong",
                                    )}
                                  />
                                ))}
                              </span>
                              <span>{etiquetaVariante}</span>
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="radiogroup"
                    aria-label="Diseño de la landing"
                    className="grid grid-cols-2 gap-2"
                  >
                    {OPCIONES_DISENO_LANDING.filter((opcion) =>
                      disenosDisponibles.includes(opcion.id),
                    ).map((opcion) => {
                      const activo = opcion.id === configEfectiva.diseno;
                      return (
                        <button
                          key={opcion.id}
                          type="button"
                          role="radio"
                          aria-checked={activo}
                          onClick={() => cambiar("diseno", opcion.id)}
                          title={opcion.description}
                          className={cn(
                            "focus-ring rounded-md border px-2 py-2 text-left text-xs transition-colors",
                            activo
                              ? "border-accent bg-accent-soft/60 text-accent"
                              : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                          )}
                        >
                          <span className="block font-semibold">
                            {opcion.label}
                          </span>
                          <span className="block text-[11px] text-ink-3">
                            {opcion.description}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {seleccionNoPermitida ? (
                    <p
                      role="alert"
                      className="text-sm font-medium text-danger"
                    >
                      El tema o diseño elegido no está incluido en tu plan
                      actual. Elegí una opción permitida antes de guardar; no
                      reemplazamos tu selección automáticamente.
                    </p>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Horarios"
                    htmlFor="landing-horarios"
                    hint="Mañana/tarde, 24 hs, cerrado, sábados, domingos o feriados. Después podés editarlo a mano."
                  >
                    <div className="space-y-2">
                      <Input
                        id="landing-horarios"
                        value={config.horarios}
                        onChange={(e) => cambiar("horarios", e.target.value)}
                        maxLength={300}
                        placeholder="Lun a Vie · 09:00–13:00 y 16:00–20:00"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {ATAJOS_HORARIO.map((atajo) => (
                          <button
                            key={atajo.id}
                            type="button"
                            onClick={() =>
                              cambiar(
                                "horarios",
                                aplicarAtajoHorario(config.horarios, atajo.id),
                              )
                            }
                            className="focus-ring min-h-8 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
                          >
                            {atajo.label}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-ink-3">Sumar:</span>
                        {EXTRAS_HORARIO.map((extra) => (
                          <button
                            key={extra.label}
                            type="button"
                            onClick={() =>
                              cambiar(
                                "horarios",
                                agregarHorario(config.horarios, extra.texto),
                              )
                            }
                            className="focus-ring min-h-8 rounded-full border border-dashed border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
                          >
                            {extra.label}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2 rounded-md border border-line bg-surface p-2.5">
                        <p className="text-xs font-semibold text-ink">
                          Armar con horas exactas
                        </p>
                        <div className="grid gap-2 sm:grid-cols-3">
                          <select
                            value={horarioDia}
                            onChange={(e) => setHorarioDia(e.target.value)}
                            aria-label="Día del horario"
                            className="focus-ring h-10 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink"
                          >
                            {DIAS_HORARIO.map((dia) => (
                              <option key={dia} value={dia}>
                                {dia}
                              </option>
                            ))}
                          </select>
                          <select
                            value={horarioApertura}
                            onChange={(e) => setHorarioApertura(e.target.value)}
                            aria-label="Hora de apertura"
                            className="focus-ring h-10 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink"
                          >
                            {HORAS_HORARIO.map((hora) => (
                              <option key={`a-${hora}`} value={hora}>
                                Apertura {hora}
                              </option>
                            ))}
                          </select>
                          <select
                            value={horarioCierre}
                            onChange={(e) => setHorarioCierre(e.target.value)}
                            aria-label="Hora de cierre"
                            className="focus-ring h-10 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink"
                          >
                            {HORAS_HORARIO.map((hora) => (
                              <option key={`c-${hora}`} value={hora}>
                                Cierre {hora}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              if (horarioApertura >= horarioCierre) {
                                setErrorHorario(
                                  "La apertura tiene que ser anterior al cierre.",
                                );
                                return;
                              }
                              setErrorHorario("");
                              cambiar(
                                "horarios",
                                agregarTurnoHorario(
                                  config.horarios,
                                  horarioDia,
                                  horarioApertura,
                                  horarioCierre,
                                ),
                              );
                            }}
                          >
                            Agregar turno
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setErrorHorario("");
                              cambiar(
                                "horarios",
                                agregarEstadoHorario(
                                  config.horarios,
                                  horarioDia,
                                  "Cerrado",
                                ),
                              );
                            }}
                          >
                            Día cerrado
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setErrorHorario("");
                              cambiar(
                                "horarios",
                                agregarEstadoHorario(
                                  config.horarios,
                                  horarioDia,
                                  "24 hs",
                                ),
                              );
                            }}
                          >
                            24 hs
                          </Button>
                        </div>
                        {errorHorario ? (
                          <p role="alert" className="text-xs font-medium text-danger">
                            {errorHorario}
                          </p>
                        ) : null}
                        <p className="text-[11px] text-ink-3">
                          Se suma al texto. Podés agregar un segundo turno para
                          el mismo día (mañana y tarde).
                        </p>
                      </div>

                      {config.horarios ? (
                        <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-xs leading-relaxed text-ink-2">
                          <strong className="text-ink">Resumen:</strong>{" "}
                          <span className="whitespace-pre-line">
                            {resumenHorarios(config.horarios)}
                          </span>
                        </p>
                      ) : null}
                    </div>
                  </Field>
                  <Field
                    label="WhatsApp"
                    htmlFor="landing-whatsapp"
                    hint="Con código de área."
                  >
                    <Input
                      id="landing-whatsapp"
                      value={config.whatsapp}
                      onChange={(e) => cambiar("whatsapp", e.target.value)}
                      maxLength={40}
                      placeholder="351 555-4444"
                      inputMode="tel"
                    />
                  </Field>
                </div>

                <Field
                  label="Reservas de GADU Turnos (opcional)"
                  htmlFor="landing-turnos"
                  hint="Pegá el link público de tu agenda de GADU Turnos. En tu página publicada aparece como el botón principal “Reservar turno”. Si lo dejás vacío, tus clientas te escriben por WhatsApp como siempre."
                  error={errorUrlTurnos}
                >
                  <Input
                    id="landing-turnos"
                    value={config.urlTurnos}
                    onChange={(e) => cambiar("urlTurnos", e.target.value)}
                    maxLength={500}
                    inputMode="url"
                    autoComplete="off"
                    placeholder="https://gaduturnos.vercel.app/mi-negocio"
                    aria-invalid={errorUrlTurnos ? true : undefined}
                  />
                  {urlTurnosFueraDeGadu ? (
                    <p
                      role="status"
                      className="mt-1 text-xs font-medium text-amber"
                    >
                      Este link no parece ser de GADU Turnos. Si usás un dominio
                      propio, verificá que sea el correcto antes de publicarlo.
                    </p>
                  ) : null}
                </Field>

                <Field
                  label="Dirección"
                  htmlFor="landing-direccion"
                  hint="Ej: Av. Siempreviva 742. Escribí y elegí una sugerencia o completala a mano. Con la dirección o el link de Maps mostramos un mapa integrado en tu página; al tocarlo se abre Google Maps."
                >
                  <div className="relative">
                    <Input
                      id="landing-direccion"
                      value={config.direccion}
                      onChange={(e) => cambiar("direccion", e.target.value)}
                      maxLength={300}
                      placeholder="Ej: Av. Siempreviva 742"
                      autoComplete="street-address"
                      aria-autocomplete="list"
                      aria-expanded={
                        direccionFocus && sugerenciasDireccion.length > 0
                      }
                      aria-controls="sugerencias-direccion"
                      onFocus={() => setDireccionFocus(true)}
                      onBlur={() => {
                        window.setTimeout(
                          () => setDireccionFocus(false),
                          150,
                        );
                      }}
                    />
                    {direccionFocus && buscandoDireccion ? (
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3">
                        <LoaderCircle
                          className="h-4 w-4 animate-spin"
                          aria-label="Buscando direcciones"
                        />
                      </span>
                    ) : null}

                    {direccionFocus && sugerenciasDireccion.length > 0 ? (
                      <ul
                        id="sugerencias-direccion"
                        role="listbox"
                        aria-label="Sugerencias de dirección"
                        className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-56 overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-sheet"
                      >
                        {sugerenciasDireccion.map((sugerencia) => (
                          <li key={sugerencia}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={false}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                cambiar("direccion", sugerencia);
                                setSugerenciasDireccion([]);
                                setMensajeDireccion("");
                                setDireccionFocus(false);
                              }}
                              className="flex w-full items-start gap-2 rounded px-2.5 py-2 text-left text-sm text-ink-2 hover:bg-surface-2"
                            >
                              <MapPin
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent"
                                aria-hidden="true"
                              />
                              <span className="min-w-0 break-words">
                                {sugerencia}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {direccionFocus && mensajeDireccion ? (
                      <p className="mt-1 text-xs text-ink-3">
                        {mensajeDireccion}
                      </p>
                    ) : null}
                  </div>
                </Field>

                <Field
                  label="Formas de pago"
                  htmlFor="landing-formas-pago"
                  hint="Ej: Efectivo, transferencia y tarjetas. Opcional."
                >
                  <Input
                    id="landing-formas-pago"
                    value={config.formasPago}
                    onChange={(e) => cambiar("formasPago", e.target.value)}
                    maxLength={200}
                    placeholder="Efectivo, transferencia, tarjetas"
                  />
                </Field>

                <Field
                  label="Envíos a domicilio"
                  htmlFor="landing-envios"
                  hint="Ej: Envíos en la ciudad; coordinar zona y costo. Opcional."
                >
                  <Input
                    id="landing-envios"
                    value={config.envios}
                    onChange={(e) => cambiar("envios", e.target.value)}
                    maxLength={200}
                    placeholder="Envíos a domicilio en la zona"
                  />
                </Field>

                <Field
                  label="Link del mapa (opcional)"
                  htmlFor="landing-mapa"
                  hint="Pegá el link directo de Google Maps. Si lo dejás vacío, usamos la dirección para el mapa integrado y para abrir Google Maps. No es el enlace de reseñas."
                >
                  <Input
                    id="landing-mapa"
                    value={config.mapaUrl}
                    onChange={(e) => cambiar("mapaUrl", e.target.value)}
                    inputMode="url"
                    placeholder="https://maps.google.com/…"
                  />
                </Field>

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label="Instagram" htmlFor="landing-instagram">
                    <Input
                      id="landing-instagram"
                      value={config.instagram}
                      onChange={(e) => cambiar("instagram", e.target.value)}
                      placeholder="@mi.comercio"
                    />
                  </Field>
                  <Field
                    label="Facebook"
                    htmlFor="landing-facebook"
                    hint="Pegá el enlace completo o tu usuario; se normaliza a facebook.com."
                  >
                    <Input
                      id="landing-facebook"
                      value={config.facebook}
                      onChange={(e) => cambiar("facebook", e.target.value)}
                      placeholder="mi.comercio o https://www.facebook.com/..."
                    />
                  </Field>
                  <Field
                    label="TikTok"
                    htmlFor="landing-tiktok"
                    hint="Podés pegar @usuario o el enlace completo."
                  >
                    <Input
                      id="landing-tiktok"
                      value={config.tiktok}
                      onChange={(e) => cambiar("tiktok", e.target.value)}
                      placeholder="@mi.comercio"
                    />
                  </Field>
                </div>

                <div className="space-y-3 rounded-md border border-line bg-surface-2/30 p-3">
                  <label className="flex items-start gap-2 text-sm text-ink-2">
                    <input
                      type="checkbox"
                      checked={config.mostrarResenas}
                      onChange={(e) =>
                        cambiar("mostrarResenas", e.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 accent-accent"
                    />
                    <span>
                      <strong className="block text-ink">
                        Mostrar reseñas en mi página
                      </strong>
                      Sumá tu enlace de Google y hasta{" "}
                      {LANDING_MAX_COMENTARIOS} comentarios de clientas.
                    </span>
                  </label>

                  {config.mostrarResenas ? (
                    <>
                      <Field
                        label="Reseñas de Google"
                        htmlFor="landing-google-resenas"
                        hint="Pegá el enlace público a las reseñas de tu ficha de Google."
                      >
                        <Input
                          id="landing-google-resenas"
                          value={config.googleResenasUrl}
                          onChange={(e) =>
                            cambiar("googleResenasUrl", e.target.value)
                          }
                          placeholder="https://g.page/r/…/review"
                          inputMode="url"
                          autoComplete="off"
                        />
                      </Field>

                      <div className="space-y-3">
                        {config.comentarios.map((comentario, indice) => (
                          <div
                            key={indice}
                            className="space-y-2 rounded-md border border-line bg-surface p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">
                                Comentario {indice + 1}
                              </p>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => quitarComentario(indice)}
                              >
                                Quitar
                              </Button>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                              <Input
                                value={comentario.nombre}
                                onChange={(e) =>
                                  cambiarComentario(indice, {
                                    nombre: e.target.value,
                                  })
                                }
                                placeholder="Nombre de la clienta"
                                maxLength={60}
                                aria-label={`Nombre del comentario ${indice + 1}`}
                              />
                              <select
                                value={comentario.estrellas ?? ""}
                                onChange={(e) =>
                                  cambiarComentario(indice, {
                                    estrellas: e.target.value
                                      ? Number(e.target.value)
                                      : null,
                                  })
                                }
                                aria-label={`Estrellas del comentario ${indice + 1}`}
                                className="focus-ring h-11 rounded-md border border-line bg-surface px-3 text-sm text-ink"
                              >
                                <option value="">Sin estrellas</option>
                                {[5, 4, 3, 2, 1].map((estrellas) => (
                                  <option key={estrellas} value={estrellas}>
                                    {estrellas} ★
                                  </option>
                                ))}
                              </select>
                            </div>
                            <Textarea
                              value={comentario.texto}
                              onChange={(e) =>
                                cambiarComentario(indice, {
                                  texto: e.target.value,
                                })
                              }
                              placeholder="Ej.: Me atendieron increíble y llegué justo con mi pedido."
                              maxLength={400}
                              aria-label={`Texto del comentario ${indice + 1}`}
                            />
                          </div>
                        ))}

                        {config.comentarios.length <
                        LANDING_MAX_COMENTARIOS ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={agregarComentario}
                          >
                            Agregar comentario
                          </Button>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-ink-3">
                      El bloque de reseñas no se muestra en la página pública.
                    </p>
                  )}
                </div>

                <div className="space-y-3 rounded-md border border-line bg-surface-2/30 p-3">
                  <label className="flex items-start gap-2 text-sm text-ink-2">
                    <input
                      type="checkbox"
                      checked={config.mostrarGaleria}
                      onChange={(e) =>
                        cambiar("mostrarGaleria", e.target.checked)
                      }
                      className="mt-0.5 h-4 w-4 accent-accent"
                    />
                    <span>
                      <strong className="block text-ink">
                        Mostrar carrusel de fotos
                      </strong>
                      Ideal para equipo, servicios, trabajos realizados,
                      sucursales o novedades.
                    </span>
                  </label>

                  {config.galeria.length > 0 && !config.mostrarGaleria ? (
                    <p className="rounded-md border border-amber/40 bg-amber-soft/40 px-3 py-2 text-xs text-ink-2">
                      Tenés fotos guardadas. Activá el carrusel para que se
                      muestren en la página pública.
                    </p>
                  ) : null}

                  {config.mostrarGaleria ? (
                    <>
                      <div className="space-y-3">
                        {config.galeria.map((item, indice) => (
                          <div
                            key={item.id}
                            className="space-y-2 rounded-md border border-line bg-surface p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">
                                Foto {indice + 1}
                              </p>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => quitarGaleria(indice)}
                                iconLeft={<Trash2 className="h-3.5 w-3.5" />}
                              >
                                Quitar
                              </Button>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                id={`landing-galeria-file-${indice}`}
                                type="file"
                                accept="image/*"
                                onChange={(e) => void subirGaleria(indice, e)}
                                className="sr-only"
                              />
                              <label
                                htmlFor={`landing-galeria-file-${indice}`}
                                className={cn(
                                  buttonVariants({
                                    variant: "outline",
                                    size: "sm",
                                  }),
                                  "cursor-pointer gap-1.5",
                                  subiendoGaleria === indice &&
                                    "pointer-events-none opacity-60",
                                )}
                              >
                                <ImagePlus className="h-4 w-4" aria-hidden="true" />
                                {subiendoGaleria === indice
                                  ? "Subiendo…"
                                  : item.imagenUrl
                                    ? "Cambiar foto"
                                    : "Subir foto"}
                              </label>
                              {item.imagenUrl ? (
                                <div className="h-12 w-16 overflow-hidden rounded border border-line">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={item.imagenUrl}
                                    alt=""
                                    className="h-full w-full object-cover object-top"
                                  />
                                </div>
                              ) : null}
                            </div>

                            <Input
                              value={item.titulo}
                              onChange={(e) =>
                                cambiarGaleria(indice, {
                                  titulo: e.target.value,
                                })
                              }
                              placeholder="Título (ej.: Nuestro equipo)"
                              maxLength={80}
                              aria-label={`Título de la foto ${indice + 1}`}
                            />
                            <Textarea
                              value={item.descripcion}
                              onChange={(e) =>
                                cambiarGaleria(indice, {
                                  descripcion: e.target.value,
                                })
                              }
                              placeholder="Descripción breve"
                              maxLength={400}
                              aria-label={`Descripción de la foto ${indice + 1}`}
                            />
                          </div>
                        ))}
                      </div>

                      {config.galeria.length < LANDING_MAX_GALERIA ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={agregarGaleria}
                          iconLeft={<Plus className="h-4 w-4" />}
                        >
                          Agregar foto
                        </Button>
                      ) : null}
                    </>
                  ) : (
                    <p className="text-xs text-ink-3">
                      El carrusel de fotos no se muestra en la página pública.
                    </p>
                  )}
                </div>

                <div className="space-y-3 rounded-md border border-line bg-surface-2/30 p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        Preguntas frecuentes
                      </p>
                      <p className="mt-0.5 text-xs text-ink-2">
                        Opcional. Se muestran en Servicios y catálogo.
                      </p>
                    </div>
                    <Badge tone="neutral">{config.preguntasFrecuentes.length}/{LANDING_MAX_FAQ}</Badge>
                  </div>

                  {config.preguntasFrecuentes.length === 0 ? (
                    <p className="text-xs text-ink-3">
                      Todavía no cargaste preguntas. Si no agregás ninguna, el
                      bloque no aparece en la página.
                    </p>
                  ) : null}

                  {config.preguntasFrecuentes.map((item, indice) => (
                    <div
                      key={`faq-${indice}`}
                      className="space-y-2 rounded-md border border-line bg-surface p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">
                          Pregunta {indice + 1}
                        </p>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => quitarFaq(indice)}
                          iconLeft={<Trash2 className="h-3.5 w-3.5" />}
                        >
                          Quitar
                        </Button>
                      </div>
                      <Input
                        value={item.pregunta}
                        onChange={(e) =>
                          cambiarFaq(indice, { pregunta: e.target.value })
                        }
                        placeholder="Ej.: ¿Hacen envíos a domicilio?"
                        maxLength={160}
                        aria-label={`Pregunta frecuente ${indice + 1}`}
                      />
                      <Textarea
                        value={item.respuesta}
                        onChange={(e) =>
                          cambiarFaq(indice, { respuesta: e.target.value })
                        }
                        placeholder="Respondé de forma breve y clara."
                        maxLength={600}
                        aria-label={`Respuesta de la pregunta ${indice + 1}`}
                      />
                    </div>
                  ))}

                  {config.preguntasFrecuentes.length < LANDING_MAX_FAQ ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={agregarFaq}
                      iconLeft={<Plus className="h-4 w-4" />}
                    >
                      Agregar pregunta
                    </Button>
                  ) : null}
                </div>

                <div className="space-y-2 rounded-md border border-line bg-surface-2/30 p-3">
                  <p className="text-sm font-semibold text-ink">
                    Botón flotante de WhatsApp
                  </p>
                  <p className="text-xs leading-relaxed text-ink-2">
                    Tu página muestra un botón fijo de WhatsApp con un saludo
                    para el negocio. Si todavía no cargaste un número, el botón
                    ofrece copiar la consulta sin romper la página. No hay
                    formulario inferior.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-ink-2">
                      Productos destacados
                    </p>
                    <span className="tabular text-xs text-ink-3">
                      {config.destacados.length} / {LANDING_MAX_DESTACADOS}
                    </span>
                  </div>
                  <p className="text-xs text-ink-3">
                    Elegí hasta {LANDING_MAX_DESTACADOS} productos para mostrar
                    en la portada. Se muestran sólo si tienen stock.
                  </p>

                  <Input
                    value={busquedaDestacados}
                    onChange={(e) => {
                      setBusquedaDestacados(e.target.value);
                      setVisiblesDestacados(40);
                    }}
                    placeholder="Buscar por nombre o categoría…"
                    aria-label="Buscar productos para destacar"
                    autoComplete="off"
                  />

                  {cargandoProductos ? (
                    <ListSkeleton rows={3} />
                  ) : productos.length === 0 ? (
                    <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink-2">
                      Todavía no tenés productos en el catálogo.
                    </p>
                  ) : productosFiltrados.length === 0 ? (
                    <p className="rounded-md border border-line bg-surface-2/50 px-3 py-2 text-sm text-ink-2">
                      No encontramos productos con “{busquedaDestacados.trim()}”.
                    </p>
                  ) : (
                    <>
                      <ul className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-line p-1.5">
                        {productosVisibles.map((producto) => {
                          const activo = config.destacados.includes(producto.id);
                          const lleno =
                            config.destacados.length >= LANDING_MAX_DESTACADOS;
                          return (
                            <li key={producto.id}>
                              <button
                                type="button"
                                onClick={() => alternarDestacado(producto.id)}
                                disabled={!activo && lleno}
                                aria-pressed={activo}
                                className={cn(
                                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                                  activo
                                    ? "bg-accent-soft/60 text-ink"
                                    : "text-ink-2 hover:bg-surface-2",
                                  !activo && lleno && "opacity-50",
                                )}
                              >
                                <span
                                  className={cn(
                                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border",
                                    activo
                                      ? "border-accent bg-accent text-surface"
                                      : "border-line",
                                  )}
                                >
                                  {activo ? (
                                    <Check className="h-3 w-3" aria-hidden="true" />
                                  ) : null}
                                </span>
                                <span className="min-w-0 flex-1 truncate">
                                  {producto.nombre}
                                </span>
                                {producto.stock_actual <= 0 ? (
                                  <span className="shrink-0 text-[10px] uppercase tracking-wide text-danger">
                                    Sin stock
                                  </span>
                                ) : null}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      {productosVisibles.length < productosFiltrados.length ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setVisiblesDestacados((actual) => actual + 40)
                          }
                        >
                          Ver más ({productosFiltrados.length - productosVisibles.length})
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              </>
            )}

            {!cargando ? (
              <div className="space-y-2 border-t border-line pt-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="outline"
                    onClick={() => void guardar(false)}
                    loading={guardando}
                    disabled={sinSql || !hayCambios}
                    iconLeft={<Save className="h-4 w-4" />}
                  >
                    {hayCambios ? "Guardar cambios" : "Sin cambios"}
                  </Button>
                  <Button
                    onClick={alPublicar}
                    loading={publicando}
                    disabled={sinSql}
                    iconLeft={
                      liberaLanding ? (
                        <Rocket className="h-4 w-4" />
                      ) : (
                        <Lock className="h-4 w-4" />
                      )
                    }
                  >
                    {publicada ? "Actualizar publicación" : "Publicar mi Página Web"}
                  </Button>
                </div>
                <p className="text-right text-xs text-ink-3">
                  Los cambios se guardan primero; publicar los deja online.
                </p>
              </div>
            ) : null}
          </div>
        </Card>

        {/* Vista previa */}
        <div className="order-2 min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />
              <h2 className="text-h2 text-ink">Vista previa en vivo</h2>
            </div>
            <Badge tone="neutral">Así la ve tu clienta</Badge>
          </div>
          <p className="text-xs text-ink-3">
            La vista previa es privada: no tiene URL pública ni QR. Para que tus
            clientas la abran, publicá con Pro o Premium. El catálogo de
            productos es otra vista pública (`/catalogo/tu-negocio`).
          </p>

          {vistaPreviaLista ? (
            <LandingPublicaView
              landing={vistaPrevia}
              preview
              sinPublicar={mostrarAvisoNoPublicada && !verPreview}
              onPublicar={() => setPlanProAbierto(true)}
              className="shadow-paper"
            />
          ) : (
            <Card className="min-w-0">
              <div className="p-4 md:p-5">
                <ListSkeleton rows={4} />
              </div>
            </Card>
          )}

          <Sheet
            open={verPreview}
            onClose={() => setVerPreview(false)}
            title="Vista previa"
            description="Así verán a tu clienta la landing"
            size="lg"
          >
            {vistaPreviaLista ? (
              <LandingPublicaView
                landing={vistaPrevia}
                preview
                sinPublicar={mostrarAvisoNoPublicada}
                onPublicar={() => setPlanProAbierto(true)}
                className="w-full"
              />
            ) : (
              <ListSkeleton rows={4} />
            )}
          </Sheet>

          {publicada && urlPublica ? (
            <CodigoQr url={urlPublica} nombreArchivo={slug ?? "landing"} />
          ) : (
            <div className="rounded-lg border border-line bg-surface-2/50 p-4 text-sm text-ink-2">
              <p className="flex items-center gap-2 font-semibold text-ink">
                <ImagePlus className="h-4 w-4 text-accent" aria-hidden="true" />
                Publicación y QR
              </p>
              <p className="mt-1">
                Cuando publiques con Pro o Premium vas a poder descargar el
                código QR de tu página para mostrarlo en el local.
              </p>
              {!liberaLanding ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 gap-1.5"
                  onClick={() => setPlanProAbierto(true)}
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  Desbloquear con Pro o Premium
                </Button>
              ) : null}
            </div>
          )}

          <p className="text-xs text-ink-3">
            Dominio público:{" "}
            <span className="font-medium text-ink-2">{MARCA.siteUrl}</span>. El
            catálogo completo sigue disponible en{" "}
            <Link
              href={slug ? `/catalogo/${slug}` : "/productos"}
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              {slug ? `/catalogo/${slug}` : "tu catálogo"}
            </Link>
            .
          </p>
        </div>
      </div>

      <PlanUpgradeModal
        open={planProAbierto}
        onClose={() => setPlanProAbierto(false)}
        motivo="landing"
        nombreComercio={nombreComercio}
        negocioId={negocio.id}
        planActual={planCodigo}
        mostrarActual
      />
    </div>
  );
}
