"use client";

import { useEffect, useState } from "react";
import { Eye, LockKeyhole, ShieldCheck } from "lucide-react";

import { Card } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import {
  listarMisAccesos,
  type AccesoAuditoria,
} from "@/lib/privacidadNube";

function etiquetaAccion(accion: string): string {
  if (accion === "impersonacion_inicio") return "Soporte ingresó al sistema";
  if (accion === "impersonacion_fin") return "Soporte salió del sistema";
  if (accion === "soporte_ver_cuenta") return "Soporte consultó tu cuenta";
  return "Acceso de soporte";
}

export function RegistroAccesos() {
  const [eventos, setEventos] = useState<AccesoAuditoria[]>([]);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let activo = true;
    void listarMisAccesos().then((resultado) => {
      if (!activo) return;
      setEventos(resultado.ok ? resultado.eventos : []);
      setCargando(false);
    });
    return () => {
      activo = false;
    };
  }, []);

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Eye aria-hidden="true" className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-h3 text-ink">Registro de Accesos</h2>
            <p className="mt-1 text-sm text-ink-2">
              Cada vez que una persona de soporte ingresa o consulta tu cuenta,
              queda registrado acá.
            </p>
          </div>
        </div>

        {cargando ? (
          <div className="space-y-2">
            {[1, 2].map((item) => (
              <div
                key={item}
                className="h-11 animate-pulse rounded-md bg-surface-2"
              />
            ))}
          </div>
        ) : eventos.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line px-5 py-8 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-accent">
              <LockKeyhole aria-hidden="true" className="h-6 w-6" />
            </span>
            <p className="mt-3 font-display text-xl text-ink">
              Nadie ha accedido a tu cuenta. Solo vos.
            </p>
            <p className="mx-auto mt-1 max-w-sm text-sm text-ink-2">
              Si algún día alguien de soporte necesita revisar algo, vas a verlo
              en esta lista con fecha, acción y usuario.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-line bg-surface-2/60 text-[10px] uppercase tracking-[0.12em] text-ink-3">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Fecha</th>
                  <th className="px-3 py-2.5 font-semibold">Acción</th>
                  <th className="px-3 py-2.5 font-semibold">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {eventos.map((evento) => (
                  <tr key={evento.id}>
                    <td className="px-3 py-3 text-ink-2">
                      {formatDateTime(evento.creadoEn)}
                    </td>
                    <td className="px-3 py-3 font-medium text-ink">
                      {etiquetaAccion(evento.accion)}
                    </td>
                    <td className="px-3 py-3 text-ink-2">
                      {evento.actorEmail ?? "Soporte"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <p className="flex items-start gap-2 text-xs text-ink-3">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
          El acceso de soporte queda auditado. Según la acción, el soporte puede
          haber consultado tu cuenta (solo lectura) u operado con la sesión
          completa (impersonación con escritura). Si necesitás revisar el
          detalle, entrá a esta sección después del ingreso.
        </p>
      </div>
    </Card>
  );
}
