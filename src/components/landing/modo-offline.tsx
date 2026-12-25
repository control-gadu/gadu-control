"use client";

import { useState } from "react";

export function ModoOffline() {
  const [sinSenal, setSinSenal] = useState(false);

  return (
    <article className="grid gap-2 py-5 sm:grid-cols-[2rem_minmax(0,1fr)] sm:gap-4">
      <p className="tabular font-display text-h2 font-semibold text-accent">01</p>
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h3 className="font-display text-h2 text-ink">
            ¿Y si me quedo sin señal?
          </h3>
          <div
            role="group"
            aria-label="Probar la libreta con o sin internet"
            className="flex shrink-0 rounded-full border border-line bg-paper p-1"
          >
            <button
              type="button"
              aria-pressed={!sinSenal}
              onClick={() => setSinSenal(false)}
              className={`focus-ring min-h-[44px] rounded-full px-3 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                !sinSenal ? "bg-ink text-paper" : "text-ink-2 hover:text-ink"
              }`}
            >
              Con señal
            </button>
            <button
              type="button"
              aria-pressed={sinSenal}
              onClick={() => setSinSenal(true)}
              className={`focus-ring min-h-[44px] rounded-full px-3 text-xs font-semibold transition-colors motion-reduce:transition-none ${
                sinSenal ? "bg-accent text-surface" : "text-ink-2 hover:text-ink"
              }`}
            >
              Sin señal
            </button>
          </div>
        </div>

        <p aria-live="polite" className="mt-2 max-w-prose text-sm text-ink-2">
          {sinSenal ? (
            <>
              Con la app abierta y la sesión local vigente, podés consultar y
              cargar clientes, ventas, productos, rendimiento, cuenta y perfil
              sin internet. El acceso offline dura hasta 7 días y lo pendiente
              se sincroniza al volver la señal; si cerraste la app, al volver a
              abrirla. Planes, soporte, administración y catálogo público
              necesitan conexión. Los datos locales no están cifrados: en un
              equipo compartido, cerrá sesión y borrá los datos del dispositivo.
            </>
          ) : (
            <>
              Con internet, todo funciona y lo pendiente se sincroniza. La app
              se instala desde el navegador. Los datos locales no están
              cifrados: en un equipo compartido, cerrá sesión y borrá los datos
              del dispositivo.
            </>
          )}
        </p>
      </div>
    </article>
  );
}
