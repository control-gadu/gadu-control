"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useAcceso } from "./AccesoProvider";
import {
  mensajeBloqueo,
  mensajeLimitePlan,
  puedeInvitarRol,
  type MotivoBloqueo,
  type RolLimitado,
  type Suscripcion,
} from "@/lib/suscripcion";
import {
  getSuscripcionActual,
  setSuscripcionActual,
  subscribeSuscripcion,
} from "@/lib/suscripcionActual";
import {
  consultarMiSuscripcion as consultarMiSuscripcionNube,
  guardarSuscripcionCache,
  leerSuscripcionCache,
  limpiarCacheMiSuscripcion,
} from "@/lib/suscripcionNube";

/**
 * Contexto de suscripción (Fase 4).
 *
 * Resuelve, para el negocio de la persona logueada, el plan, el estado, el
 * saldo, los días restantes y los límites de equipo:
 *
 * 1. Pinta con el último dato guardado (offline-first).
 * 2. Consulta `mi_suscripcion()` en Supabase y corrige.
 * 3. Publica el estado en `suscripcionActual` (lo lee la capa de datos para
 *    bloquear altas) y en el contexto (lo leen las pantallas).
 *
 * Mientras no hay dato (`null`), **no se bloquea nada**: preferimos dejar
 * trabajar offline antes que frenar la app por una consulta que falló.
 */
export interface SuscripcionContextValue {
  suscripcion: Suscripcion | null;
  cargando: boolean;
  error: string | null;
  /** La base todavía no tiene el SQL de la Fase 4. */
  sinSql: boolean;
  /** `true` si hay que frenar altas (vencida o activa sin saldo). */
  bloqueado: boolean;
  motivo: MotivoBloqueo;
  diasRestantes: number;
  diasVisiblesRestantes: number;
  enGracia: boolean;
  plan: Suscripcion["plan"] | null;
  saldo: number;
  uso: Suscripcion["uso"] | null;
  limites: Suscripcion["limites"] | null;
  /** Muestra el modal "Cargá saldo para seguir". */
  abrirAviso: () => void;
  refrescar: () => Promise<void>;
  /** Atajo para el panel de equipo. */
  puedeInvitar: (rol: RolLimitado) => boolean;
  mensajeInvitar: (rol: RolLimitado) => string;
}

const SuscripcionContext = React.createContext<SuscripcionContextValue | null>(
  null,
);

function calcularValor(
  suscripcion: Suscripcion | null,
  cargando: boolean,
  error: string | null,
  sinSql: boolean,
  abrirAviso: () => void,
  refrescar: () => Promise<void>,
): SuscripcionContextValue {
  const limite = (rol: RolLimitado) => puedeInvitarRol(suscripcion, rol);

  return {
    suscripcion,
    cargando,
    error,
    sinSql,
    bloqueado: suscripcion?.bloqueada === true,
    motivo: suscripcion?.motivo ?? "ok",
    diasRestantes: suscripcion?.diasRestantes ?? 0,
    diasVisiblesRestantes:
      suscripcion?.diasVisiblesRestantes ?? suscripcion?.diasRestantes ?? 0,
    enGracia: suscripcion?.enGracia === true,
    plan: suscripcion?.plan ?? null,
    saldo: suscripcion?.saldoDisponible ?? 0,
    uso: suscripcion?.uso ?? null,
    limites: suscripcion?.limites ?? null,
    abrirAviso,
    refrescar,
    puedeInvitar: (rol) => limite(rol).permitido,
    mensajeInvitar: (rol) => {
      const { limite: maximo } = limite(rol);
      return mensajeLimitePlan(rol, maximo);
    },
  };
}

function valorSinProvider(): SuscripcionContextValue {
  return calcularValor(
    getSuscripcionActual(),
    false,
    null,
    false,
    () => undefined,
    async () => undefined,
  );
}

export function SuscripcionProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const { negocioId, cargando: cargandoAcceso } = useAcceso();
  const router = useRouter();
  const pathname = usePathname();

  const [suscripcion, setSuscripcion] = React.useState<Suscripcion | null>(
    () => getSuscripcionActual(),
  );
  const [cargando, setCargando] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [sinSql, setSinSql] = React.useState(false);
  const [avisoAbierto, setAvisoAbierto] = React.useState(false);
  const [refrescando, setRefrescando] = React.useState(false);

  // El aviso de suscripción es un Sheet global: si el usuario navega mientras
  // está abierto, su overlay z-50 dejaría el menú inutilizable. Cerramos al
  // cambiar de ruta.
  React.useEffect(() => {
    setAvisoAbierto(false);
  }, [pathname]);

  const aplicar = React.useCallback((siguiente: Suscripcion | null) => {
    setSuscripcionActual(siguiente);
    setSuscripcion(siguiente);
  }, []);

  const consultar = React.useCallback(async () => {
    const resultado = await consultarMiSuscripcionNube();

    if (resultado.ok && resultado.suscripcion) {
      aplicar(resultado.suscripcion);
      setError(null);
      setSinSql(false);
      void guardarSuscripcionCache(resultado.suscripcion).catch(() => undefined);
      return;
    }

    if (resultado.motivo === "sin_sql") {
      setSinSql(true);
      setError(resultado.error ?? null);
      // Sin SQL no hay suscripción que mostrar: no se bloquea la app.
      aplicar(null);
      return;
    }

    // Error de red: nos quedamos con el cache (si existe) y no bloqueamos de más.
    const cache = await leerSuscripcionCache().catch(() => null);
    if (cache) {
      aplicar(cache);
      setError(resultado.error ?? null);
    } else {
      setError(resultado.error ?? null);
    }
  }, [aplicar]);

  const refrescar = React.useCallback(async () => {
    setRefrescando(true);
    try {
      await consultar();
    } finally {
      setRefrescando(false);
    }
  }, [consultar]);

  React.useEffect(() => {
    if (cargandoAcceso) return;
    if (!negocioId) {
      aplicar(null);
      setCargando(false);
      return;
    }

    let cancelado = false;
    setCargando(true);
    setSuscripcion(getSuscripcionActual());

    const desuscribir = subscribeSuscripcion((siguiente) => {
      if (!cancelado) setSuscripcion(siguiente);
    });

    (async () => {
      try {
        const cache = await leerSuscripcionCache();
        if (!cancelado && cache && cache.negocioId === negocioId) {
          aplicar(cache);
        }
      } catch {
        /* sin cache: seguimos con la consulta */
      }

      if (cancelado) return;
      await consultar();
      if (!cancelado) setCargando(false);
    })();

    return () => {
      cancelado = true;
      desuscribir();
    };
  }, [negocioId, cargandoAcceso, aplicar, consultar]);

  const abrirAviso = React.useCallback(() => setAvisoAbierto(true), []);

  const valor = React.useMemo(
    () =>
      calcularValor(
        suscripcion,
        cargando || refrescando,
        error,
        sinSql,
        abrirAviso,
        refrescar,
      ),
    [suscripcion, cargando, refrescando, error, sinSql, abrirAviso, refrescar],
  );

  const motivo = suscripcion?.motivo ?? "ok";

  return (
    <SuscripcionContext.Provider value={valor}>
      {children}

      <ConfirmDialog
        open={avisoAbierto && valor.bloqueado}
        title={
          motivo === "sin_saldo"
            ? "Cargá saldo para seguir"
            : "Tu suscripción venció"
        }
        description={`${mensajeBloqueo(motivo === "ok" ? "vencida" : motivo)} Podés ver tus datos, pero para crear clientes o ventas necesitás regularizar el plan.`}
        confirmLabel="Cargar saldo"
        cancelLabel="Ahora no"
        tone="default"
        onConfirm={() => {
          setAvisoAbierto(false);
          router.push("/suscripcion");
        }}
        onClose={() => setAvisoAbierto(false)}
      />
    </SuscripcionContext.Provider>
  );
}

/** Suscripción vigente + límites. Seguro fuera del provider. */
export function useSuscripcion(): SuscripcionContextValue {
  return React.useContext(SuscripcionContext) ?? valorSinProvider();
}
