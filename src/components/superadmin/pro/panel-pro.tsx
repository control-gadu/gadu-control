"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldAlert } from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ListSkeleton } from "@/components/ui/skeleton";
import { mensajeErrorPro, type ModoAccionPro } from "@/lib/proCupos";
import {
  consultarResumenPro,
  consultarTramosPro,
} from "@/lib/proCuposNube";
import {
  consultarPruebaProGlobalAdmin,
  type ModoAccionPruebaProAdmin,
  type ResultadoPruebaProGlobalAdmin,
} from "@/lib/pruebaProAdminNube";
import type { NegocioPro, ResumenPro, TramoPro } from "@/lib/resumenPro";
import { AccionProSheet } from "./accion-pro-sheet";
import { BloquesPro } from "./bloques-pro";
import { NegociosPro } from "./negocios-pro";
import { PruebaProGlobalCard } from "./prueba-pro-global-card";
import { PruebaProSheet } from "./prueba-pro-sheet";
import { RegistrarPagoProSheet } from "./registrar-pago-pro-sheet";
import { TramosPro } from "./tramos-pro";

/**
 * Panel de cobros Pro del SuperAdmin.
 *
 * Carga `admin_suscripciones_resumen()` y muestra los 4 bloques + la tabla.
 * Las acciones abren hojas; al terminar, se recarga el resumen.
 */
export function PanelPro() {
  const { esSuperadmin } = useAcceso();

  const [resumen, setResumen] = useState<ResumenPro | null>(null);
  const [tramos, setTramos] = useState<TramoPro[]>([]);
  const [pruebaProGlobal, setPruebaProGlobal] =
    useState<ResultadoPruebaProGlobalAdmin | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sinSql, setSinSql] = useState(false);
  const [pagoPara, setPagoPara] = useState<NegocioPro | null>(null);
  const [accion, setAccion] = useState<{
    negocio: NegocioPro;
    modo: ModoAccionPro;
  } | null>(null);
  const [pruebaAccion, setPruebaAccion] = useState<{
    negocio: NegocioPro;
    modo: ModoAccionPruebaProAdmin;
  } | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);

    const [resultado, resultadoTramos, resultadoPrueba] = await Promise.all([
      consultarResumenPro(),
      consultarTramosPro(),
      consultarPruebaProGlobalAdmin(),
    ]);
    setCargando(false);
    setPruebaProGlobal(resultadoPrueba);

    if (!resultado.ok) {
      setResumen(null);
      setSinSql(resultado.motivo === "sin_sql");
      setError(
        resultado.motivo === "no_superadmin"
          ? mensajeErrorPro("no_superadmin")
          : (resultado.error ?? mensajeErrorPro(resultado.motivo)),
      );
      return;
    }

    setSinSql(false);
    setResumen(resultado.resumen ?? null);
    setTramos(resultadoTramos.ok ? (resultadoTramos.tramos ?? []) : []);
  }, []);

  useEffect(() => {
    if (esSuperadmin) void cargar();
  }, [esSuperadmin, cargar]);

  const refrescarTrasAccion = useCallback(async () => {
    setPagoPara(null);
    setAccion(null);
    setPruebaAccion(null);
    await cargar();
  }, [cargar]);

  if (!esSuperadmin) {
    return (
      <Card>
        <div className="flex items-start gap-3 p-4 md:p-5">
          <ShieldAlert
            className="mt-0.5 h-5 w-5 shrink-0 text-danger"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <div>
            <h2 className="font-display text-h2 text-ink">
              Acceso restringido
            </h2>
            <p className="mt-1 text-sm text-ink-2">
              Solo una cuenta superadmin puede ver los cobros Pro.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-h2 text-ink">Resumen de cupos</h2>
          <p className="mt-0.5 text-sm text-ink-3">
            Cupos 1–20, 21–40, 41–60 y 61+; pagos manuales, garantía de 20 días
            y bajas sin permanencia.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void cargar()}
          loading={cargando}
          iconLeft={<RefreshCw className="h-4 w-4" />}
        >
          Actualizar
        </Button>
      </div>

      {sinSql ? (
        <Card tone="amber">
          <div className="p-4 text-sm text-ink-2 md:p-5">
            <p className="font-semibold text-ink">
              Falta aplicar la Fase 1 de cupos
            </p>
            <p className="mt-1">
              Corré las migraciones 110 a 113 en Supabase para habilitar los 4
              bloques, el registro de pagos y la garantía.
            </p>
          </div>
        </Card>
      ) : null}

      {error && !sinSql ? (
        <Card tone="amber">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 md:p-5">
            <p className="text-sm text-ink-2">{error}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void cargar()}
              loading={cargando}
            >
              Reintentar
            </Button>
          </div>
        </Card>
      ) : null}

      {cargando && !resumen ? <ListSkeleton rows={4} /> : null}

      {resumen ? (
        <>
          <PruebaProGlobalCard
            estado={pruebaProGlobal}
            cargando={cargando}
            onSaved={cargar}
          />
          {tramos.length > 0 ? (
            <TramosPro tramos={tramos} onSaved={refrescarTrasAccion} />
          ) : null}
          <BloquesPro bloques={resumen.bloques} tramos={tramos} />
          <NegociosPro
            negocios={resumen.negocios}
            onPago={setPagoPara}
            onReembolso={(negocio) =>
              setAccion({ negocio, modo: "reembolso" })
            }
            onCancelacion={(negocio) =>
              setAccion({ negocio, modo: "cancelacion" })
            }
            onPrueba={(negocio, modo) =>
              setPruebaAccion({ negocio, modo })
            }
          />
        </>
      ) : null}

      <RegistrarPagoProSheet
        negocio={pagoPara}
        onClose={() => setPagoPara(null)}
        onSuccess={refrescarTrasAccion}
      />

      {accion ? (
        <AccionProSheet
          negocio={accion.negocio}
          modo={accion.modo}
          onClose={() => setAccion(null)}
          onSuccess={refrescarTrasAccion}
        />
      ) : null}

      {pruebaAccion ? (
        <PruebaProSheet
          negocio={pruebaAccion.negocio}
          modo={pruebaAccion.modo}
          onClose={() => setPruebaAccion(null)}
          onSuccess={refrescarTrasAccion}
        />
      ) : null}
    </section>
  );
}
