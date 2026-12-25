import * as React from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  eyebrow?: React.ReactNode;
  backHref?: string;
  action?: React.ReactNode;
  className?: string;
  /** `lg` es para las pantallas principales de cuenta y ayuda. */
  size?: "md" | "lg";
}

/**
 * Cabecera editorial de página: título serif, subtítulo en tinta media y acción
 * a la derecha. No es sticky (la cabecera compacta del shell ya cubre eso).
 */
export function PageHeader({
  title,
  subtitle,
  eyebrow,
  backHref,
  action,
  className,
  size = "md",
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between",
        className,
      )}
    >
      <div className="min-w-0">
        {backHref ? (
          <Link
            href={backHref}
            className="focus-ring -ml-2 mb-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-2 text-sm font-medium text-ink-2 transition-colors hover:text-ink"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            Volver
          </Link>
        ) : null}
        {eyebrow ? <p className="eyebrow mb-1.5">{eyebrow}</p> : null}
        <h1
          className={cn(
            "font-display text-ink",
            size === "lg"
              ? "text-[2.3rem] font-semibold leading-[1.03] tracking-[-0.035em] sm:text-[2.9rem]"
              : "text-title",
          )}
        >
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1.5 max-w-prose text-sm text-ink-2">{subtitle}</p>
        ) : null}
      </div>
      {action ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>
      ) : null}
    </header>
  );
}
