"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

const ENLACES = [
  { href: "#como-funciona", label: "Cómo funciona" },
  { href: "#funciones", label: "Funciones" },
  { href: "#pantallas", label: "Pantallas" },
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
        className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-[#bfbdb5] bg-[#fcfaf5] text-[#191712] transition-colors hover:border-[#2d4fe3] hover:text-[#233fb1] motion-reduce:transition-none"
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
          className="absolute right-0 top-[calc(100%+0.65rem)] z-50 flex w-[min(18rem,calc(100vw-2rem))] flex-col gap-1 rounded-[20px] border border-[#d5d2cb] bg-[#fcfaf5] p-3 shadow-[0_18px_40px_rgba(20,37,31,0.16)]"
        >
          {ENLACES.map((enlace) => (
            <Link
              key={enlace.href}
              href={enlace.href}
              onClick={() => setAbierto(false)}
              className="focus-ring flex min-h-[44px] items-center rounded-[8px] px-3 text-sm font-semibold text-[#57534a] hover:bg-[#f4f1e9] hover:text-[#233fb1]"
            >
              {enlace.label}
            </Link>
          ))}
          <Link
            href={loginHref}
            onClick={() => setAbierto(false)}
            className="focus-ring mt-1 flex min-h-[44px] items-center rounded-[8px] border-t border-[#d5d2cb] px-3 pt-2 text-sm font-semibold text-[#2d4fe3] hover:bg-[#f4f1e9]"
          >
            Iniciar sesión
          </Link>
        </nav>
      ) : null}
    </div>
  );
}
