"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LifeBuoy, LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import {
  finalizarSesionSoporte,
  leerSesionSoporte,
  limpiarSesionSoporte,
  sesionSoporteCoincide,
  soporteVigente,
  type SesionSoporte,
  type TipoAccesoSoporte,
} from "@/lib/impersonacionNube";
import { cerrarSesionCompleta } from "@/lib/sesionSalida";
import { getSupabaseSessionConTiempo } from "@/lib/supabase/client";

/**
 * Aviso de "modo soporte".
 *
 * Aparece cuando un superadmin impersonó una cuenta: recuerda quién está
 * mirando y permite cerrar la sesión impersonada. No restaura la sesión del
 * superadmin desde este navegador; para volver hay que reautenticarse.
 */
export function BannerSoporte() {
  const { toast } = useToast();
  const [sesion, setSesion] = useState<SesionSoporte | null>(null);
  const [saliendo, setSaliendo] = useState(false);
  const [restante, setRestante] = useState(0);
  // Evita disparar el cierre automático más de una vez por montaje (anti-bucle).
  const cerrandoRef = useRef(false);

  useEffect(() => {
    let activo = true;

    const validar = async () => {
      const actual = leerSesionSoporte();
      if (!actual) return;

      // Sesión de soporte vencida: cerrar la fila de impersonación y la
      // sesión target de Supabase si el handoff sigue vigente, para que el
      // superadmin no siga operando como la cuenta asistida tras los 15 min.
      // Nota (Opción D): esto cierra la sesión del cliente, pero no revoca un
      // JWT de Supabase ya emitido por otros medios; el cierre manual sigue
      // disponible mediante el botón del banner.
      if (!soporteVigente(actual)) {
        if (!cerrandoRef.current) {
          const sesionSupabase = await getSupabaseSessionConTiempo(3000);
          if (
            activo &&
            sesionSupabase?.user &&
            sesionSoporteCoincide(actual, sesionSupabase.user)
          ) {
            cerrandoRef.current = true;
            try {
              const cierre = await finalizarSesionSoporte();
              if (!cierre.ok) {
                toast({
                  title: "Sesión de soporte vencida",
                  description:
                    "No se pudo registrar el cierre en la auditoría. Se cierra igual.",
                  tone: "error",
                });
              }
              // omitirFinalizarSoporte: la fila ya se cerró arriba.
              await cerrarSesionCompleta({ omitirFinalizarSoporte: true });
            } catch {
              /* falló el cierre remoto: dejamos el handoff para cierre manual */
            } finally {
              limpiarSesionSoporte();
              if (activo) setSesion(null);
            }
          } else {
            limpiarSesionSoporte();
            if (activo) setSesion(null);
          }
        }
        return;
      }

      // El handoff sólo vale si la sesión activa es la cuenta impersonada.
      // Así una persona que use el mismo navegador después no ve el banner
      // ni puede restaurar la sesión de superadmin.
      const sesionSupabase = await getSupabaseSessionConTiempo(3000);
      if (!activo) return;
      if (!sesionSoporteCoincide(actual, sesionSupabase?.user)) {
        limpiarSesionSoporte();
        return;
      }

      setSesion(actual);
      document.documentElement.dataset.soporte = actual.tipoAcceso;
    };

    void validar();
    return () => {
      activo = false;
      document.documentElement.dataset.soporte = "";
    };
  }, []);

  useEffect(() => {
    if (!sesion?.expiraEn) return;
    const calcular = () => {
      const segundos = Math.max(
        0,
        Math.floor((new Date(sesion.expiraEn).getTime() - Date.now()) / 1000),
      );
      setRestante(segundos);
    };
    calcular();
    const intervalo = window.setInterval(calcular, 1000);
    return () => window.clearInterval(intervalo);
  }, [sesion]);

  const salir = useCallback(async () => {
    setSaliendo(true);
    try {
      // Primero se cierra la fila de impersonación y se audita
      // `impersonacion_fin`; recién después se cierra la sesión target.
      const cierre = await finalizarSesionSoporte();
      if (!cierre.ok) {
        toast({
          title: "No se pudo registrar el cierre de soporte",
          description:
            cierre.error ??
            "La sesión igual se cierra; avisá al equipo para revisar la auditoría.",
          tone: "error",
        });
      }
      // No se restauran tokens de superadmin desde el navegador del target:
      // se cierra la sesión impersonada y el superadmin debe reautenticarse.
      await cerrarSesionCompleta({ omitirFinalizarSoporte: cierre.ok });
    } catch {
      toast({
        title: "No pudimos cerrar el modo soporte",
        description: "Cerrá la sesión y volvé a entrar con tu cuenta.",
        tone: "error",
      });
      setSaliendo(false);
    }
  }, [toast]);

  if (!sesion) return null;

  const vigente = soporteVigente(sesion);
  const tipo: TipoAccesoSoporte = sesion.tipoAcceso ?? "lectura";
  const minutos = Math.floor(restante / 60).toString().padStart(2, "0");
  const segundos = (restante % 60).toString().padStart(2, "0");

  return (
    <div
      role="status"
      className={`sticky top-0 z-40 mb-4 flex flex-col gap-2 rounded-md border px-3 py-2.5 shadow-sm sm:flex-row sm:items-center sm:justify-between ${
        vigente
          ? "border-amber/40 bg-amber-soft/60"
          : "border-danger/40 bg-danger-soft/50"
      }`}
    >
      <p className="flex items-center gap-2 text-sm text-ink">
        <LifeBuoy aria-hidden="true" className="h-4 w-4 shrink-0 text-amber" />
        <span>
          <strong className="font-semibold">
            MODO SOPORTE: {tipo === "lectura" ? "LECTURA" : "ESCRITURA"}
          </strong>
          {sesion.targetEmail ? ` · viendo como ${sesion.targetEmail}` : ""}
          {` · Sesión termina en ${minutos}:${segundos}`}
          {vigente ? "" : " · Sesión vencida"}
        </span>
      </p>

      <Button
        size="sm"
        variant="outline"
        onClick={() => void salir()}
        loading={saliendo}
        iconLeft={<LogOut className="h-4 w-4" />}
        data-soporte-permitido
      >
        Cerrar sesión de soporte
      </Button>
    </div>
  );
}
