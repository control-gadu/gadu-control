"use client";

import * as React from "react";

import { sincronizarUnaVez } from "@/lib/backgroundSync";
import {
  esAdmin,
  esEmpleado,
  esGestorCatalogo,
  esRevendedor,
  esSuperadmin,
  getAccesoActual,
  limpiarAccesoActual,
  normalizarRolEfectivo,
  puedeCrearClientes,
  puedeCobrar,
  puedeEditarProductos,
  puedeVerPrecioCosto,
  puedeVerBalance,
  puedeVerContabilidad,
  setAccesoActual,
  soloClientesPropios,
  subscribeAcceso,
  tieneAcceso,
  type Acceso,
  type EstadoAcceso,
} from "@/lib/accesoActual";
import {
  consultarAccesoNube,
  consultarNegociosAcceso,
  leerAccesoCache,
  limpiarAccesoCache,
  sincronizarAcceso,
} from "@/lib/accesoNube";
import type { NegocioAccesoResumen } from "@/lib/negociosAcceso";
import {
  debeLimpiarPreferencia,
  leerNegocioActivo,
  limpiarNegocioActivo,
  guardarNegocioActivo,
} from "@/lib/negocioActivo";
import { prepararBorradoLocal } from "@/lib/limpiezaLocal";
import { limpiarEstadoBoveda } from "@/lib/bovedaSesion";
import {
  cambiarNegocioSeguro,
  type ResultadoCambioNegocio,
} from "@/lib/cambioNegocio";
import {
  conBloqueoCambioNegocio,
  hayOtraPestanaActiva,
  LATIDO_MS,
  limpiarPestana,
  registrarPestana,
} from "@/lib/negocioPestanas";
import {
  limpiarNegocioTransferido,
  negocioPerdido,
} from "@/lib/transferenciaLocal";
import { reclamarInvitacionPendiente } from "@/lib/negocioNube";
import { normalizarModoCatalogo, normalizarTemaCatalogo, type ModoCatalogo, type TemaCatalogo } from "@/lib/temaCatalogo";
import { normalizarMoneda, type Moneda } from "@/lib/monedas";
import { normalizarModulos, type ModulosNegocio } from "@/lib/modulosNube";
import { getSupabaseSessionConTiempo } from "@/lib/supabase/client";

/**
 * Contexto de acceso multi-tenant de la app.
 *
 * `AccesoProvider` se monta UNA vez dentro del shell autenticado. Al abrir la
 * app:
 *
 * 1. Pinta con el último acceso guardado en este dispositivo (offline-first).
 * 2. Consulta Supabase (`miembros_negocio` + `negocios`) y corrige el rol.
 * 3. Publica el resultado en `accesoActual` (lo lee la capa de datos) y en el
 *    contexto de React (lo leen la navegación y las pantallas).
 *
 * `useAcceso()` nunca lanza aunque se use fuera del provider (login, tests):
 * devuelve el acceso global y los permisos calculados.
 */

export interface AccesoContextValue {
  /** Acceso vigente; `null` mientras se resuelve o si la cuenta no tiene rol. */
  acceso: Acceso | null;
  estado: EstadoAcceso;
  cargando: boolean;
  error: string | null;
  /** `true` si falta aplicar el SQL multi-tenant en Supabase. */
  sinMigracion: boolean;
  /** `true` mientras se intenta vincular una invitación pendiente del correo. */
  reclamandoInvitacion: boolean;
  /** Vuelve a consultar la nube a pedido (ej. tras aceptar una invitación). */
  refrescar: () => Promise<void>;
  /** Lista informativa de negocios activos; no cambia el negocio actual. */
  negocios: NegocioAccesoResumen[];
  cargandoNegocios: boolean;
  /** Cambia de negocio con validación, bloqueo por cola y purga local. */
  cambiarNegocio: (negocioId: string) => Promise<ResultadoCambioNegocio>;
  /** Identidad del negocio (Fase 5): fuente de cabecera y comprobantes. */
  negocio: NegocioAcceso;
  /** Atajo de `negocio.logoUrl`. */
  logoUrl: string | null;
  /** ¿Tiene un rol activo que le permite usar la libreta? */
  habilitado: boolean;
  /** Rol efectivo o `null`. */
  rol: Acceso["rol"] | null;
  negocioId: string | null;
  nombreNegocio: string | null;
  /** Slug del catálogo público (`/catalogo/<slug>`), si la Fase 2.1 está aplicada. */
  slug: string | null;
  /** Teléfono del negocio para los links de WhatsApp. */
  telefono: string | null;
  /** Plan Pro activo (freemium). */
  planPro: boolean;
  /** Código del plan vigente para fallbacks de topes y temas. */
  planCodigo: string | null;
  /** Tema forzado del catálogo público (Fase 18). */
  temaCatalogo: TemaCatalogo;
  /** Modo por defecto del catálogo (Fase 70). */
  modoCatalogo: ModoCatalogo;
  userId: string | null;
  // Atajos de permisos, para no repetir `puedeVerBalance(acceso?.rol)`.
  esAdmin: boolean;
  esEmpleado: boolean;
  esGestorCatalogo: boolean;
  esRevendedor: boolean;
  esSuperadmin: boolean;
  verBalance: boolean;
  verContabilidad: boolean;
  editarProductos: boolean;
  /** Fase 175: lectura de `precio_costo` (dueña o gestor habilitado). */
  verPrecioCosto: boolean;
  crearClientes: boolean;
  cobrar: boolean;
  soloPropios: boolean;
}

const AccesoContext = React.createContext<AccesoContextValue | null>(null);

/** Identidad pública del negocio, lista para cabecera y comprobantes. */
export interface NegocioAcceso {
  id: string | null;
  nombre: string | null;
  telefono: string | null;
  slug: string | null;
  logoUrl: string | null;
  temaCatalogo: TemaCatalogo;
  modoCatalogo: ModoCatalogo;
  instagramUrl: string | null;
  enviosTexto: string | null;
  /** Fase 85: moneda de trabajo del negocio (default ARS). */
  moneda: Moneda;
  /**
   * Fase 87: ISO en que se confirmó la moneda en primeros pasos.
   * `null` = pendiente; `undefined` = la base todavía no tiene la columna.
   */
  monedaConfirmadaEn?: string | null;
  /** Plan Pro activo (landing pública, catálogo ilimitado, revendedoras). */
  planPro: boolean;
  planCodigo: string | null;
  modulos: ModulosNegocio;
}

function negocioDe(acceso: Acceso | null): NegocioAcceso {
  return {
    id: acceso?.negocioId ?? null,
    nombre: acceso?.nombreNegocio ?? null,
    telefono: acceso?.telefono ?? null,
    slug: acceso?.slug ?? null,
    logoUrl: acceso?.logoUrl ?? null,
    temaCatalogo: normalizarTemaCatalogo(acceso?.temaCatalogo),
    modoCatalogo: normalizarModoCatalogo(acceso?.modoCatalogo),
    instagramUrl: acceso?.instagramUrl ?? null,
    enviosTexto: acceso?.enviosTexto ?? null,
    moneda: normalizarMoneda(acceso?.moneda),
    monedaConfirmadaEn: acceso?.monedaConfirmadaEn,
    planPro: acceso?.planPro === true,
    planCodigo: acceso?.planCodigo ?? null,
    modulos: normalizarModulos(acceso?.modulos),
  };
}

function calcularValor(
  acceso: Acceso | null,
  estado: EstadoAcceso,
  cargando: boolean,
  error: string | null,
  refrescar: () => Promise<void>,
  reclamandoInvitacion: boolean,
  negocios: NegocioAccesoResumen[],
  cargandoNegocios: boolean,
  cambiarNegocio: (negocioId: string) => Promise<ResultadoCambioNegocio>,
): AccesoContextValue {
  const rol = normalizarRolEfectivo(acceso?.rol ?? null);
  const negocio = negocioDe(acceso);

  return {
    acceso,
    estado,
    cargando,
    error,
    sinMigracion: estado === "sin-migracion",
    reclamandoInvitacion,
    refrescar,
    negocios,
    cargandoNegocios,
    cambiarNegocio,
    negocio,
    logoUrl: negocio.logoUrl,
    habilitado: tieneAcceso(acceso),
    rol,
    negocioId: acceso?.negocioId ?? null,
    nombreNegocio: acceso?.nombreNegocio ?? null,
    slug: acceso?.slug ?? null,
    telefono: acceso?.telefono ?? null,
    planPro: acceso?.planPro === true,
    planCodigo: acceso?.planCodigo ?? null,
    temaCatalogo: normalizarTemaCatalogo(acceso?.temaCatalogo),
    modoCatalogo: normalizarModoCatalogo(acceso?.modoCatalogo),
    userId: acceso?.userId ?? null,
    esAdmin: esAdmin(rol),
    esEmpleado: esEmpleado(rol),
    esGestorCatalogo: esGestorCatalogo(rol),
    esRevendedor: esRevendedor(rol),
    esSuperadmin: esSuperadmin(rol),
    verBalance: puedeVerBalance(rol),
    verContabilidad: puedeVerContabilidad(rol),
    editarProductos: puedeEditarProductos(rol),
    verPrecioCosto: puedeVerPrecioCosto(rol, acceso?.verPrecioCosto),
    crearClientes: puedeCrearClientes(rol),
    cobrar: puedeCobrar(rol),
    soloPropios: soloClientesPropios(rol),
  };
}

/** Valor por defecto cuando no hay provider montado (login, tests, Storybook). */
function valorSinProvider(): AccesoContextValue {
  return calcularValor(
    getAccesoActual(),
    "cargando",
    false,
    null,
    async () => undefined,
    false,
    [],
    false,
    async () => ({
      ok: false,
      motivo: "error",
      error: "No hay una sesión activa.",
    }),
  );
}

/** Tope de seguridad para no quedar en esqueleto si la sincronización no resuelve. */
const TIEMPO_MAXIMO_WATCHDOG_ACCESO_MS = 9_000;
const MENSAJE_WATCHDOG_ACCESO =
  "El acceso tardó demasiado en cargar. Revisá la conexión y reintentá.";

export function AccesoProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const [acceso, setAcceso] = React.useState<Acceso | null>(
    () => getAccesoActual(),
  );
  const [estado, setEstado] = React.useState<EstadoAcceso>("cargando");
  const [cargando, setCargando] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [avisoTransferencia, setAvisoTransferencia] = React.useState<
    string | null
  >(null);
  const [reclamandoInvitacion, setReclamandoInvitacion] =
    React.useState(false);
  const [negocios, setNegocios] = React.useState<NegocioAccesoResumen[]>([]);
  const [cargandoNegocios, setCargandoNegocios] = React.useState(false);
  const tabId = React.useRef<string>(
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `tab-${Date.now()}-${Math.random()}`,
  );
  const negocioAnteriorRef = React.useRef<string | null>(
    getAccesoActual()?.negocioId ?? null,
  );
  const candidatoTransferidoRef = React.useRef<string | null>(null);
  const limpiandoTransferenciaRef = React.useRef(false);
  const syncDisparado = React.useRef(false);
  const negociosSeq = React.useRef(0);
  /** Emails para los que ya intentamos reclamar una invitación pendiente. */
  const invitacionReclamada = React.useRef<string | null>(null);
  const watchdogAccesoRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const cancelarWatchdogAcceso = React.useCallback(() => {
    if (watchdogAccesoRef.current !== null) {
      clearTimeout(watchdogAccesoRef.current);
      watchdogAccesoRef.current = null;
    }
  }, []);

  /**
   * Si la sincronización no resuelve en el tope, sacamos el esqueleto y
   * mostramos un error recuperable. `RutaPorRol` ya ofrece el botón
   * "Reintentar" (llama a `refrescar`, que vuelve a armar este watchdog).
   */
  const programarWatchdogAcceso = React.useCallback(() => {
    cancelarWatchdogAcceso();
    watchdogAccesoRef.current = setTimeout(() => {
      watchdogAccesoRef.current = null;
      setCargando(false);
      const hayAcceso = getAccesoActual() !== null;
      setEstado((actual) => {
        if (!hayAcceso) return "error";
        return actual === "cargando" ? "listo" : actual;
      });
      setError((actual) => actual ?? MENSAJE_WATCHDOG_ACCESO);
    }, TIEMPO_MAXIMO_WATCHDOG_ACCESO_MS);
  }, [cancelarWatchdogAcceso]);

  const aplicarResultado = React.useCallback(
    (resultado: Awaited<ReturnType<typeof consultarAccesoNube>>) => {
      cancelarWatchdogAcceso();
      setEstado(resultado.estado);
      setError(resultado.error ?? null);
      setAcceso(getAccesoActual());
      setCargando(false);
    },
    [cancelarWatchdogAcceso],
  );

  /**
   * Lista informativa de negocios. No toca `acceso`, `negocioId`, IndexedDB
   * ni la selección activa: sólo lee membresías para mostrarlas.
   *
   * Sólo limpia la preferencia si la consulta fue confirmada y la lista no
   * contiene el negocio preferido. Un error transitorio no debe borrarla.
   */
  const cargarNegocios = React.useCallback(
    async (usuarioId: string | null): Promise<void> => {
      const solicitud = ++negociosSeq.current;
      if (!usuarioId) {
        setNegocios([]);
        setCargandoNegocios(false);
        return;
      }

      setCargandoNegocios(true);
      try {
        const resultado = await consultarNegociosAcceso(usuarioId);
        if (solicitud !== negociosSeq.current) return;

        setCargandoNegocios(false);
        if (!resultado.ok) {
          setNegocios([]);
          return;
        }

        const preferido = leerNegocioActivo(usuarioId);
        if (
          debeLimpiarPreferencia(preferido, resultado.negocios, true)
        ) {
          limpiarNegocioActivo(usuarioId);
        }
        setNegocios(resultado.negocios);
      } catch {
        if (solicitud !== negociosSeq.current) return;
        setCargandoNegocios(false);
        setNegocios([]);
      }
    },
    [],
  );

  const refrescar = React.useCallback(async () => {
    setCargando(true);
    programarWatchdogAcceso();
    try {
      const resultado = await sincronizarAcceso();
      aplicarResultado(resultado);
      // `refrescar` también actualiza la lista de negocios asociados. No se
      // purga IndexedDB: la lista es sólo lectura.
      await cargarNegocios(resultado.acceso?.userId ?? null);
    } catch (fallo) {
      cancelarWatchdogAcceso();
      setError(
        fallo instanceof Error ? fallo.message : "No pudimos leer tu acceso.",
      );
      setEstado("error");
      setCargando(false);
    }
  }, [
    aplicarResultado,
    cancelarWatchdogAcceso,
    cargarNegocios,
    programarWatchdogAcceso,
  ]);

  // Fase 150: al resolver el rol, el dispositivo no debe conservar costos de
  // una sesión no-admin (por ejemplo, un equipo compartido).
  React.useEffect(() => {
    if (cargando || !acceso) return;
    void import("@/db/syncEngine")
      .then(({ limpiarCostoLocalNoAdmin }) => limpiarCostoLocalNoAdmin())
      .catch(() => undefined);
  }, [cargando, acceso?.userId, acceso?.rol]);

  // Fase 174: cuando la cuenta queda "sin-negocio", borrar el acceso cacheado
  // y los costos locales para que una carga offline no pinte un rol/admin de
  // una sesión revocada.
  React.useEffect(() => {
    if (estado !== "sin-negocio") return;
    void (async () => {
      await limpiarAccesoCache();
      try {
        const { limpiarCostoLocalNoAdmin } = await import("@/db/syncEngine");
        await limpiarCostoLocalNoAdmin().catch(() => undefined);
      } catch {
        /* sincronización de costos no disponible */
      }
    })();
  }, [estado]);

  React.useEffect(() => {
    let cancelado = false;

    // El watchdog se arma ANTES del primer await: `leerAccesoCache()` usa
    // Dexie y también puede colgarse (upgrade bloqueado por otra pestaña).
    programarWatchdogAcceso();

    const desuscribir = subscribeAcceso((siguiente) => {
      if (!cancelado) setAcceso(siguiente);
    });

    (async () => {
      // 1. Pintar rápido con el cache del dispositivo (si hay).
      try {
        const cache = await leerAccesoCache();
        if (!cancelado && cache) {
          setAccesoActual(cache);
          setAcceso(cache);
          setEstado("listo");
          // Con cache ya podemos pintar la libreta: no esperamos la
          // confirmación de red para salir del esqueleto.
          setCargando(false);
        }
      } catch {
        /* sin cache: seguimos */
      }

      if (cancelado) return;

      // 2. Resolver contra Supabase (rol real).
      try {
        const resultado = await sincronizarAcceso();
        if (cancelado) return;
        aplicarResultado(resultado);

        // Con el negocio ya resuelto, empujamos y bajamos datos una vez: el
        // sync que dispara `SessionGuard` puede haber corrido antes de que el
        // acceso estuviera listo (y entonces trató al equipo como "legado").
        if (!syncDisparado.current && resultado.acceso) {
          syncDisparado.current = true;
          // No forzamos: `backgroundSync` comparte la promesa en curso y
          // respeta el cooldown. Antes `force: true` salteaba ambos y podía
          // disparar un segundo pull completo apenas terminaba el primero.
          void sincronizarUnaVez().catch(() => undefined);
        }
      } catch (fallo) {
        if (cancelado) return;
        cancelarWatchdogAcceso();
        const cache = await leerAccesoCache().catch(() => null);
        if (cache) {
          setAcceso(cache);
          setEstado("listo");
          setError(
            fallo instanceof Error
              ? fallo.message
              : "No pudimos leer tu acceso en la nube.",
          );
        } else {
          limpiarAccesoActual();
          setAcceso(null);
          setEstado("error");
          setError(
            fallo instanceof Error
              ? fallo.message
              : "No pudimos leer tu acceso en la nube.",
          );
        }
        setCargando(false);
      }
    })();

    return () => {
      cancelado = true;
      cancelarWatchdogAcceso();
      desuscribir();
    };
  }, [aplicarResultado, cancelarWatchdogAcceso, programarWatchdogAcceso]);

  // Al recuperar conectividad se revalida el usuario (AuthGate) y también el
  // rol/negocio (acá): sin esto, tras un arranque offline quedaba el cache
  // hasta recargar. `refrescar` arma su propio watchdog.
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const alVolverOnline = () => {
      void refrescar();
    };
    window.addEventListener("online", alVolverOnline);
    return () => window.removeEventListener("online", alVolverOnline);
  }, [refrescar]);

  /**
   * Lista informativa de negocios. Se recarga al cambiar de usuario y cuando
   * `refrescar()` lo solicita. La limpieza de preferencia se decide dentro de
   * `cargarNegocios` sólo con una lista confirmada.
   */
  React.useEffect(() => {
    void cargarNegocios(acceso?.userId ?? null);
    return () => {
      negociosSeq.current += 1;
    };
  }, [acceso?.userId, cargarNegocios]);

  React.useEffect(() => {
    const actual = acceso?.negocioId ?? null;
    const anterior = negocioAnteriorRef.current;
    if (anterior && anterior !== actual) {
      // El negocio anterior puede haber sido transferido. Se confirma contra
      // la lista de membresías activas antes de purgar.
      candidatoTransferidoRef.current = anterior;
      // F-01: la Bóveda de A no puede quedar desbloqueada al pasar a B.
      limpiarEstadoBoveda();
    }
    negocioAnteriorRef.current = actual;
  }, [acceso?.negocioId]);

  /**
   * Si la lista confirma que el negocio activo ya no es una membresía activa
   * (típicamente porque fue transferido), limpia solo esa sesión local.
   */
  React.useEffect(() => {
    const usuarioId = acceso?.userId ?? null;
    if (!usuarioId || cargandoNegocios || limpiandoTransferenciaRef.current) {
      return;
    }

    const candidato =
      candidatoTransferidoRef.current ?? acceso?.negocioId ?? null;
    if (!candidato) return;

    const listaConfirmada =
      negocios.length > 0 || estado === "sin-negocio";
    if (!negocioPerdido(candidato, negocios, listaConfirmada)) return;

    limpiandoTransferenciaRef.current = true;
    void limpiarNegocioTransferido({
      usuarioId,
      negocioTransferido: candidato,
      negociosRestantes: negocios,
      otrasPestanas: hayOtraPestanaActiva(usuarioId, tabId.current),
      conBloqueo: conBloqueoCambioNegocio,
      guardarPreferencia: (id) => guardarNegocioActivo(usuarioId, id),
      limpiarPreferencia: () => limpiarNegocioActivo(usuarioId),
      prepararPurga: () => prepararBorradoLocal(usuarioId),
      recargar: () => {
        limpiarEstadoBoveda();
        if (typeof window !== "undefined") window.location.reload();
      },
    })
      .then((resultado) => {
        if (resultado.ok) {
          candidatoTransferidoRef.current = null;
          setAvisoTransferencia(null);
          return;
        }
        const mensaje =
          resultado.motivo === "pendientes"
            ? `El negocio fue transferido, pero hay ${resultado.pendientes ?? 0} cambios sin sincronizar. Sincronizá antes de limpiar esta sesión.`
            : resultado.error ??
              "No pudimos limpiar la sesión local del negocio transferido.";
        setError(mensaje);
        setAvisoTransferencia(mensaje);
      })
      .finally(() => {
        limpiandoTransferenciaRef.current = false;
      });
  }, [acceso?.userId, acceso?.negocioId, negocios, cargandoNegocios, estado]);

  /**
   * Heartbeat de pestaña. Si otra pestaña del mismo usuario sigue viva, el
   * switch se bloquea para no borrar IndexedDB con una conexión abierta ni
   * dejar una pestaña operando con el negocio anterior.
   */
  React.useEffect(() => {
    const usuarioId = acceso?.userId ?? null;
    if (!usuarioId || typeof window === "undefined") return;

    const tab = tabId.current;
    const actualizar = () => registrarPestana(usuarioId, tab);
    const limpiar = () => limpiarPestana(usuarioId, tab);

    actualizar();
    const intervalo = window.setInterval(actualizar, LATIDO_MS);
    window.addEventListener("beforeunload", limpiar);

    return () => {
      window.clearInterval(intervalo);
      window.removeEventListener("beforeunload", limpiar);
      limpiar();
    };
  }, [acceso?.userId]);

  /**
   * Vinculación automática de invitaciones pendientes (Fase 6).
   *
   * Cuando la cuenta queda "sin-negocio", puede ser porque la invitaron por
   * email y todavía no se vinculó. Probamos UNA vez por email; si la RPC
   * acepta, refrescamos el acceso para que pase a "listo" antes de mostrar el
   * onboarding. Sin red o sin SQL seguimos con el onboarding de siempre.
   *
   * Ojo: en `sin-negocio` el `AccesoProvider` no tiene un `Acceso` (viene null),
   * así que el email se toma de la sesión de Supabase si hace falta.
   */
  React.useEffect(() => {
    if (estado !== "sin-negocio") return;

    let cancelado = false;
    const emailConocido = acceso?.email?.trim().toLowerCase() || null;

    const reclamar = async (email: string | null) => {
      if (!email) return;
      if (invitacionReclamada.current === email) return;

      invitacionReclamada.current = email;
      setReclamandoInvitacion(true);

      try {
        const resultado = await reclamarInvitacionPendiente();
        // No cancelamos este resultado por el cleanup del efecto: en Strict
        // Mode el primer montaje arranca la RPC y el segundo ve el ref. Si
        // descartáramos el resultado, la invitación nunca se vincularía.
        if (resultado.ok) {
          await refrescar();
        }
      } catch {
        // Sin red o RPC caída: no frenamos el onboarding.
      } finally {
        setReclamandoInvitacion(false);
      }
    };

    if (emailConocido) {
      void reclamar(emailConocido);
      return () => {
        cancelado = true;
      };
    }

    (async () => {
      try {
        const sesion = await getSupabaseSessionConTiempo(6000);
        if (cancelado) return;
        await reclamar(sesion?.user?.email ?? null);
      } catch {
        /* sin sesión legible: seguimos con el onboarding */
      }
    })();

    return () => {
      cancelado = true;
    };
  }, [estado, acceso?.email, refrescar]);

  const cambiarNegocio = React.useCallback(
    async (negocioId: string): Promise<ResultadoCambioNegocio> => {
      const usuarioId = acceso?.userId ?? null;
      return cambiarNegocioSeguro({
        usuarioId: usuarioId ?? "",
        nuevoNegocioId: negocioId,
        negocioActivo: acceso?.negocioId ?? null,
        negocios,
        guardarPreferencia: (id) =>
          Boolean(usuarioId) && guardarNegocioActivo(usuarioId!, id),
        limpiarPreferencia: () => {
          if (usuarioId) limpiarNegocioActivo(usuarioId);
        },
        otrasPestanas: usuarioId
          ? hayOtraPestanaActiva(usuarioId, tabId.current)
          : false,
        conBloqueo: conBloqueoCambioNegocio,
        prepararPurga: () =>
          usuarioId
            ? prepararBorradoLocal(usuarioId)
            : Promise.resolve({
                ok: false,
                motivo: "invitado",
                error: "No hay una cuenta activa.",
              }),
        recargar: () => {
          limpiarEstadoBoveda();
          if (typeof window !== "undefined") window.location.reload();
        },
      });
    },
    [acceso?.userId, acceso?.negocioId, negocios],
  );

  const valor = React.useMemo(
    () =>
      calcularValor(
        acceso,
        estado,
        cargando,
        error,
        refrescar,
        reclamandoInvitacion,
        negocios,
        cargandoNegocios,
        cambiarNegocio,
      ),
    [
      acceso,
      estado,
      cargando,
      error,
      refrescar,
      reclamandoInvitacion,
      negocios,
      cargandoNegocios,
      cambiarNegocio,
    ],
  );

  return (
    <AccesoContext.Provider value={valor}>
      {avisoTransferencia ? (
        <div
          role="alert"
          className="fixed inset-x-3 bottom-3 z-[70] mx-auto max-w-xl rounded-md border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-ink shadow-paper"
        >
          {avisoTransferencia}
        </div>
      ) : null}
      {children}
    </AccesoContext.Provider>
  );
}

/** Acceso vigente + permisos. Seguro fuera del provider. */
export function useAcceso(): AccesoContextValue {
  return React.useContext(AccesoContext) ?? valorSinProvider();
}

/**
 * ¿El acceso ya está resuelto? Útil para no mostrar la navegación vacía
 * durante el primer instante (los layouts la usan para evitar parpadeos).
 */
export function useAccesoResuelto(): boolean {
  const { cargando, acceso } = useAcceso();
  return !cargando && acceso !== null;
}
