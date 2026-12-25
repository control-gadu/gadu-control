"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  Info,
  Link2,
  Store,
} from "lucide-react";

import { useAcceso } from "@/components/auth/AccesoProvider";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { vistaCatalogoPanel } from "@/components/cuenta/catalogoPanel";
import { urlAbsoluta, urlCatalogo } from "@/lib/catalogo";

/**
 * Tarjeta "Catálogo público" del panel privado (Fase 2.1).
 *
 * La comparten la dueña, la empleada y la revendedora porque el catálogo es el
 * mismo del negocio. Si falta el SQL de la Fase 2.1 (`slug` null) o la cuenta
 * es de soporte, la tarjeta queda deshabilitada con una explicación clara: la
 * pantalla nunca se rompe por no tener link público.
 *
 * El link se muestra en relativo, pero se copia absoluto para que se pueda
 * pegar en WhatsApp tal cual.
 */

function copiarConSeleccion(texto: string): boolean {
  if (typeof document === "undefined") return false;

  try {
    const area = document.createElement("textarea");
    area.value = texto;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copiado = document.execCommand("copy");
    document.body.removeChild(area);
    return copiado;
  } catch {
    return false;
  }
}

/** `navigator.clipboard` con fallback para navegadores viejos o sin permiso. */
async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Permiso denegado o portapapeles bloqueado: probamos el fallback.
  }

  return copiarConSeleccion(texto);
}

function Aviso({
  tono,
  texto,
}: {
  tono: "info" | "amber";
  texto: string;
}) {
  const Icono = tono === "amber" ? AlertTriangle : Info;
  return (
    <p
      className={
        tono === "amber"
          ? "flex items-start gap-2 rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-amber"
          : "flex items-start gap-2 rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2"
      }
    >
      <Icono
        className="mt-0.5 h-4 w-4 shrink-0"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span className="min-w-0">{texto}</span>
    </p>
  );
}

export function CatalogoPublicoCard() {
  const { slug, telefono, esSuperadmin, sinMigracion } = useAcceso();
  const { toast } = useToast();
  const [copiando, setCopiando] = useState(false);

  const vista = vistaCatalogoPanel({
    slug,
    telefono,
    esSuperadmin,
    sinMigracion,
  });
  const ruta = vista.slug ? urlCatalogo(vista.slug) : null;

  const copiar = async () => {
    if (!ruta) return;

    setCopiando(true);
    try {
      const url = urlAbsoluta(ruta, window.location.origin);
      const copiado = await copiarTexto(url);

      if (copiado) {
        toast({
          title: "Link copiado",
          description: "Ya podés pegarlo en WhatsApp.",
          tone: "success",
        });
      } else {
        toast({
          title: "No pudimos copiar el link",
          description: "Copialo a mano desde el link que aparece arriba.",
          tone: "error",
        });
      }
    } finally {
      setCopiando(false);
    }
  };

  return (
    <Card className="rounded-[22px] border-line bg-surface">
      <div className="space-y-5 p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-accent-soft text-accent">
              <Store className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-accent">
                Vitrina online
              </p>
              <h2 className="mt-1 font-display text-[1.65rem] font-semibold leading-tight tracking-[-0.025em] text-ink">
                Catálogo público
              </h2>
            </div>
          </div>
          <Badge tone={vista.habilitado ? "accent" : "neutral"}>
            {vista.habilitado ? "Activo" : "Sin link"}
          </Badge>
        </div>

        <p className="text-sm leading-relaxed text-ink-2">
          Un link para mandar por WhatsApp; tus clientas lo ven sin cuenta.
        </p>

        {ruta ? (
          <div className="flex items-center gap-2 rounded-[14px] border border-line bg-paper/70 px-3.5 py-2.5">
            <Link2
              className="h-4 w-4 shrink-0 text-accent"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <code className="min-w-0 select-all truncate text-sm text-ink-2">
              {ruta}
            </code>
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {ruta ? (
            <a
              href={ruta}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: "primary" })}
            >
              <ExternalLink
                className="h-4 w-4"
                strokeWidth={2}
                aria-hidden="true"
              />
              Ver mi catálogo público
            </a>
          ) : (
            <Button
              disabled
              title="Primero tiene que existir el link público del negocio"
            >
              <ExternalLink
                className="h-4 w-4"
                strokeWidth={2}
                aria-hidden="true"
              />
              Ver mi catálogo público
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={copiar}
            loading={copiando}
            disabled={!vista.habilitado}
          >
            <Copy className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Copiar link del catálogo
          </Button>
        </div>

        {vista.avisos.map((aviso) => (
          <Aviso key={aviso.texto} tono={aviso.tono} texto={aviso.texto} />
        ))}
      </div>
    </Card>
  );
}
