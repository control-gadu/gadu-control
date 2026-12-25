"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

const ENLACES = [
  { href: "#como-funciona", label: "Cómo funciona" },
  { href: "#funciones", label: "Funciones" },
  { href: "#precios", label: "Precios" },
  { href: "#preguntas", label: "Preguntas" },
] as const;

export function MenuMovilInicio({ loginHref }: { loginHref: string }) {
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    if (!abierto) return;
    const cerrarConEscape = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
    };
    window.addEventListener("keydown", cerrarConEscape);
    return () => window.removeEventListener("keydown", cerrarConEscape);
  }, [abierto]);

  return (
    <div className="relative lg:hidden">
      <button
        type="button"
        aria-label={abierto ? "Cerrar navegación" : "Abrir navegación"}
        aria-controls="menu-movil-inicio"
        aria-expanded={abierto}
        onClick={() => setAbierto((valor) => !valor)}
        className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#14251f]/20 bg-[#fffaf0] text-[#14251f] transition-colors hover:border-[#14251f] motion-reduce:transition-none"
      >
        {abierto ? (
          <X aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
        ) : (
          <Menu aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
        )}
      </button>

      {abierto ? (
        <nav
          id="menu-movil-inicio"
          aria-label="Navegación móvil"
          className="absolute right-0 top-[calc(100%+0.65rem)] z-50 flex w-[min(18rem,calc(100vw-2rem))] flex-col gap-1 rounded-[20px] border border-[#d8cebb] bg-[#fffaf0] p-3 shadow-[0_18px_40px_rgba(20,37,31,0.16)]"
        >
          {ENLACES.map((enlace) => (
            <Link
              key={enlace.href}
              href={enlace.href}
              onClick={() => setAbierto(false)}
              className="focus-ring flex min-h-[44px] items-center rounded-xl px-3 text-sm font-semibold text-[#3f5147] hover:bg-[#f4efe4] hover:text-[#14251f]"
            >
              {enlace.label}
            </Link>
          ))}
          <Link
            href={loginHref}
            onClick={() => setAbierto(false)}
            className="focus-ring mt-1 flex min-h-[44px] items-center rounded-xl border-t border-[#d8cebb] px-3 pt-2 text-sm font-semibold text-[#9b3a24] hover:bg-[#f4efe4]"
          >
            Iniciar sesión
          </Link>
        </nav>
      ) : null}
    </div>
  );
}
