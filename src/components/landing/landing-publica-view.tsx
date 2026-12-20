import Link from "next/link";
import type { CSSProperties } from "react";
import {
  AlertCircle,
  ArrowRight,
  Briefcase,
  CalendarDays,
  Clock,
  ExternalLink,
  House,
  Instagram,
  MapPin,
  MessageCircle,
  Rocket,
  Star,
  Store,
} from "lucide-react";

import { CarruselLanding } from "@/components/landing/carrusel-landing";
import { GaleriaFotosLanding } from "@/components/landing/galeria-fotos-landing";
import { LandingNav } from "@/components/landing/landing-nav";
import { PortadaLanding } from "@/components/landing/portada-landing";
import { VideoLanding } from "@/components/landing/video-landing";
import { WhatsappFlotante } from "@/components/landing/whatsapp-flotante";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  descripcionLanding,
  linkWhatsappLanding,
  resumenHorarios,
  urlFacebook,
  urlInstagram,
  urlTikTok,
  urlVideoLanding,
  urlMapaEmbedLanding,
  urlMapaLanding,
  type LandingPublica,
  type ProductoLanding,
} from "@/lib/landing";
import {
  inicialesNegocio,
  linkWhatsapp,
  linkWhatsappCompraProducto,
  preciosProducto,
  precioCatalogo,
  urlAbsoluta,
  urlProductoModo,
} from "@/lib/catalogo";
import {
  cssVarsTemaLanding,
  normalizarDisenoLanding,
  type DisenoLanding,
} from "@/lib/landingTemas";
import { cn } from "@/lib/utils";
import { MARCA } from "@/lib/marca";
import {
  etiquetaOrigen,
  rutaConOrigen,
  type OrigenGadu,
  urlTurnosDesdeControl,
} from "@/lib/turnosContexto";

export interface LandingPublicaViewProps {
  landing: LandingPublica;
  /** En el backoffice desactiva enlaces que salen de la vista previa. */
  preview?: boolean;
  /** Fuerza día/noche (la vista previa sigue el tema activo de la app). */
  modo?: "dia" | "noche";
  className?: string;
  /** Si la landing no está publicada y no tiene plan Pro, muestra aviso glassmorphism. */
  sinPublicar?: boolean;
  /** Callback al tocar "Publicar" en el aviso (abre PlanProModal). */
  onPublicar?: () => void;
  /** Origen de navegación (`?origen=turnos|control`), ya validado. */
  origen?: OrigenGadu | null;
}

interface ContextoLanding {
  whatsapp: string | null;
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  portada: string;
  portadaMovil: string;
  descripcion: string;
}

/* -------------------------------------------------------------------------- */
/* Piezas compartidas                                                         */
/* -------------------------------------------------------------------------- */

function BotonWhatsApp({
  href,
  preview,
  compacto = false,
}: {
  href: string | null;
  preview: boolean;
  compacto?: boolean;
}) {
  if (!href) return null;
  return (
    <a
      href={preview ? undefined : href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "focus-ring inline-flex items-center gap-2 rounded-md bg-accent font-semibold text-surface transition-colors hover:bg-accent-ink",
        compacto ? "min-h-9 px-3 text-xs" : "min-h-10 px-4 text-sm",
        "hidden sm:flex" // ocultar en móvil: el botón flotante cubre WhatsApp
      )}
    >
      <MessageCircle className={compacto ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
      Consultar por WhatsApp
    </a>
  );
}

/**
 * Fase 109: CTA de reservas de GADU Turnos.
 *
 * Es un `<a>` normal (nunca un iframe: la CSP y `X-Frame-Options` lo bloquean,
 * y además sumaría requests de terceros). Si el comercio no cargó el link, no
 * renderiza nada y la landing queda exactamente igual que antes.
 */
function BotonReserva({
  url,
  preview,
  compacto = false,
  claro = false,
  className,
}: {
  url: string;
  preview: boolean;
  compacto?: boolean;
  claro?: boolean;
  className?: string;
}) {
  if (!url) return null;

  return (
    <a
      href={preview ? undefined : url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Reservar turno (se abre en una pestaña nueva)"
      className={cn(
        "focus-ring inline-flex items-center gap-2 rounded-md font-semibold transition-colors",
        compacto ? "min-h-9 px-3 text-xs" : "min-h-10 px-4 text-sm",
        claro
          ? "border border-white/30 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20"
          : "bg-accent text-surface hover:bg-accent-ink",
        className,
      )}
    >
      <CalendarDays className="h-4 w-4" aria-hidden="true" />
      Reservar turno
    </a>
  );
}

function BotonCatalogo({
  href,
  preview,
  compacto = false,
  claro = false,
}: {
  href: string;
  preview: boolean;
  compacto?: boolean;
  claro?: boolean;
}) {
  if (preview) {
    return (
      <span
        className={cn(
          "inline-flex items-center gap-2 rounded-md border font-semibold opacity-60",
          compacto ? "min-h-9 px-3 text-xs" : "min-h-10 px-4 text-sm",
          claro
            ? "border-white/40 bg-white/10 text-white"
            : "border-line bg-surface text-ink-2",
        )}
      >
        <Store className="h-4 w-4" aria-hidden="true" />
        Ver catálogo completo
      </span>
    );
  }

  return (
    <Link
      href={href}
      className={cn(
        "focus-ring inline-flex items-center gap-2 rounded-md border font-semibold transition-colors",
        compacto ? "min-h-9 px-3 text-xs" : "min-h-10 px-4 text-sm",
        claro
          ? "border-white/40 bg-white/10 text-white backdrop-blur-sm hover:bg-white/20"
          : "border-line bg-surface text-ink-2 hover:bg-surface-2",
      )}
    >
      <Store className="h-4 w-4" aria-hidden="true" />
      Ver catálogo completo
    </Link>
  );
}

function InfoNegocio({
  landing,
  ctx,
  preview,
  variante = "tarjetas",
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
  variante?: "tarjetas" | "lineas";
}) {
  const items = [
    {
      icon: Clock,
      label: "Horarios",
      valor: resumenHorarios(landing.horarios) || "Consultanos por WhatsApp.",
      extra: null,
    },
    {
      icon: MapPin,
      label: "Ubicación",
      valor: landing.direccion || "Consultanos por WhatsApp.",
      extra:
        urlMapaLanding(landing.direccion, landing.mapaUrl) && !preview ? (
          <a
            href={
              urlMapaLanding(landing.direccion, landing.mapaUrl) ?? undefined
            }
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring mt-1 inline-block text-sm font-semibold text-accent underline-offset-4 hover:underline"
          >
            Ver en Google Maps
          </a>
        ) : null,
    },
    {
      icon: Instagram,
      label: "Redes",
      valor: null,
      extra:
        ctx.instagram || ctx.facebook || ctx.tiktok ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {ctx.instagram ? (
              <a
                href={preview ? undefined : ctx.instagram}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-accent underline-offset-4 hover:underline"
              >
                Instagram
              </a>
            ) : null}
            {ctx.tiktok ? (
              <a
                href={preview ? undefined : ctx.tiktok}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-accent underline-offset-4 hover:underline"
              >
                TikTok
              </a>
            ) : null}
            {ctx.facebook ? (
              <a
                href={preview ? undefined : ctx.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-accent underline-offset-4 hover:underline"
              >
                Facebook
              </a>
            ) : null}
          </div>
        ) : null,
    },
  ].filter((item) => item.valor || item.extra);

  if (variante === "lineas") {
    return (
      <section className="grid border-y border-line sm:grid-cols-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="border-b border-line px-5 py-5 last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0"
            >
              <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-3">
                <Icon className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                {item.label}
              </p>
              {item.valor ? (
                <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-2">
                  {item.valor}
                </p>
              ) : null}
              {item.extra}
            </div>
          );
        })}
      </section>
    );
  }

  return (
    <section className="grid gap-4 border-b border-line p-5 sm:grid-cols-3 sm:p-6">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.label} className="flex items-start gap-3">
            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line bg-surface-2 text-accent">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
                {item.label}
              </p>
              {item.valor ? (
                <p className="whitespace-pre-line break-words text-sm text-ink-2">
                  {item.valor}
                </p>
              ) : null}
              {item.extra}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function ProductoDestacado({
  producto,
  negocioSlug,
  telefono,
  nombreComercio,
  preview,
  variante,
}: {
  producto: ProductoLanding;
  negocioSlug: string;
  telefono: string | null;
  nombreComercio: string;
  preview: boolean;
  variante: "tarjeta" | "editorial" | "compacto" | "vidriera";
}) {
  const precios = preciosProducto(producto);
  // Misma intención de venta que la ficha pública: el mensaje de consulta
  // lleva la ficha con `vender=1` para que el negocio pueda cargar la venta
  // con el producto ya precargado.
  const rutaProductoVenta = urlProductoModo(
    negocioSlug,
    producto.slug ?? producto.id,
    null,
    "vendedora",
  );
  const urlProductoVenta = urlAbsoluta(rutaProductoVenta, MARCA.siteUrl);
  const whatsapp = linkWhatsappCompraProducto(
    telefono,
    producto.nombre,
    null,
    precios.contadoVigente,
    urlProductoVenta,
    null,
    null,
    null,
    precios.resumenCuotas ?? null,
  );

  if (variante === "compacto") {
    return (
      <article className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3 shadow-sm">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md bg-surface-2">
          {producto.imagen_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={producto.imagen_url}
              alt={producto.nombre}
              loading="lazy"
              className="h-full w-full object-cover object-top"
            />
          ) : (
            <div className="grid h-full w-full place-items-center text-lg font-display text-ink-3">
              {inicialesNegocio(producto.nombre)}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold text-ink">
            {producto.nombre}
          </h3>
          <p className="mt-0.5 text-sm font-semibold text-ink">
            {precioCatalogo(precios.contadoVigente)}
          </p>
        </div>
        {whatsapp ? (
          <a
            href={preview ? undefined : whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring shrink-0 text-xs font-semibold text-accent underline-offset-4 hover:underline"
            aria-label={`Consultar por ${producto.nombre}`}
          >
            Consultar
          </a>
        ) : null}
      </article>
    );
  }

  const editorial = variante === "editorial";
  const vidriera = variante === "vidriera";

  return (
    <article className="overflow-hidden rounded-lg border border-line bg-surface shadow-sm">
      <div
        className={cn(
          "relative w-full overflow-hidden bg-surface-2",
          editorial ? "aspect-[4/5]" : vidriera ? "aspect-[3/4]" : "aspect-[4/3]",
        )}
      >
        {producto.imagen_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={producto.imagen_url}
            alt={producto.nombre}
            loading="lazy"
            className="h-full w-full object-cover object-top transition-transform duration-500 hover:scale-[1.03]"
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-2xl font-display text-ink-3">
            {inicialesNegocio(producto.nombre)}
          </div>
        )}
        {precios.oferta ? (
          <Badge tone="amber" stamp className="absolute left-2 top-2">
            Oferta
          </Badge>
        ) : null}
      </div>
      <div className="space-y-1.5 p-3">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 text-sm font-semibold text-ink">
            {producto.nombre}
          </h3>
          {producto.categoria && !vidriera ? (
            <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] text-ink-3">
              {producto.categoria}
            </span>
          ) : null}
        </div>
        <p className="amount tabular text-h2 text-ink">
          {precioCatalogo(precios.contadoVigente)}
        </p>
        {precios.resumenCuotas ? (
          <p className="text-xs text-ink-3">en cuotas {precios.resumenCuotas}</p>
        ) : null}
        {whatsapp ? (
          <a
            href={preview ? undefined : whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-2.5 text-xs font-semibold text-accent hover:bg-surface-2"
            aria-label={`Consultar por ${producto.nombre} a ${nombreComercio}`}
          >
            <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Consultar
          </a>
        ) : null}
      </div>
    </article>
  );
}

function SinDestacados({
  preview,
  catalogoUrl,
  whatsapp,
}: {
  preview: boolean;
  catalogoUrl: string;
  whatsapp: string | null;
}) {
  return (
    <div className="rounded-lg border border-dashed border-line bg-surface-2/40 px-5 py-9 text-center">
      <Store className="mx-auto h-7 w-7 text-accent" aria-hidden="true" />
      <p className="mt-3 font-semibold text-ink">
        {preview
          ? "Todavía no elegiste productos destacados"
          : "El catálogo completo está a un toque"}
      </p>
      <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">
        {preview
          ? "Desde Mi Página Web podés elegir hasta 6 productos para mostrarlos acá."
          : whatsapp
            ? "Consultanos por WhatsApp o entrá al catálogo para ver todo lo disponible."
            : "Entrá al catálogo para ver todo lo disponible."}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        {preview ? (
          <Link
            href="/mi-pagina"
            className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-semibold text-accent hover:bg-surface"
          >
            Elegir destacados
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        ) : (
          <>
            <BotonCatalogo href={catalogoUrl} preview={false} compacto />
            <BotonWhatsApp href={whatsapp} preview={false} compacto />
          </>
        )}
      </div>
    </div>
  );
}

function ProductosSeccion({
  landing,
  preview,
  variante,
  cardClass,
  eyebrow,
  titulo,
}: {
  landing: LandingPublica;
  preview: boolean;
  variante: "tarjeta" | "editorial" | "compacto" | "vidriera";
  cardClass: string;
  eyebrow: string;
  titulo: string;
}) {
  const whatsapp = linkWhatsappLanding(
    landing.whatsapp || landing.telefono,
    landing.nombreNegocio,
  );
  const productos = landing.productos.slice(0, 6);

  return (
    <section className="px-5 py-8 sm:px-6 sm:py-10">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="mt-1 font-display text-xl text-ink sm:text-2xl">
            {titulo}
          </h2>
        </div>
        {!preview && landing.productos.length > 0 ? (
          <Link
            href={landing.catalogoUrl}
            className="focus-ring shrink-0 text-sm font-semibold text-accent underline-offset-4 hover:underline"
          >
            Ver todo el catálogo
          </Link>
        ) : null}
      </div>

      {productos.length === 0 ? (
        <div className="mt-4">
          <SinDestacados
            preview={preview}
            catalogoUrl={landing.catalogoUrl}
            whatsapp={whatsapp}
          />
        </div>
      ) : (
        <CarruselLanding label={titulo} className="mt-5">
          {productos.map((producto) => (
            <div
              key={producto.id}
              className={cn("shrink-0 snap-start", cardClass)}
            >
              <ProductoDestacado
                producto={producto}
                negocioSlug={landing.slug}
                telefono={landing.whatsapp || landing.telefono}
                nombreComercio={landing.nombreNegocio}
                preview={preview}
                variante={variante}
              />
            </div>
          ))}
        </CarruselLanding>
      )}
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Reseñas                                                                    */
/* -------------------------------------------------------------------------- */

function ResenasLanding({
  landing,
  preview,
}: {
  landing: LandingPublica;
  preview: boolean;
}) {
  if (!landing.mostrarResenas) return null;
  const comentarios = landing.comentarios ?? [];
  const google = landing.googleResenasUrl;
  if (!google && comentarios.length === 0) return null;

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Opiniones</p>
          <h2 className="mt-1 font-display text-xl text-ink sm:text-2xl">
            Lo que dicen de nosotros
          </h2>
        </div>
        {google ? (
          <a
            href={preview ? undefined : google}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm font-semibold text-accent hover:bg-surface-2"
          >
            Ver reseñas en Google
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        ) : null}
      </div>

      {comentarios.length > 0 ? (
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {comentarios.map((comentario, indice) => {
            const estrellas = comentario.estrellas ?? 0;
            return (
              <article
                key={`${comentario.nombre}-${indice}`}
                className="rounded-lg border border-line bg-surface p-4"
              >
                {estrellas > 0 ? (
                  <div
                    className="flex gap-0.5 text-amber"
                    aria-label={`${estrellas} de 5 estrellas`}
                  >
                    {Array.from({ length: 5 }, (_, i) => (
                      <Star
                        key={i}
                        className={cn(
                          "h-3.5 w-3.5",
                          i < estrellas ? "fill-current" : "text-line-strong",
                        )}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                ) : null}
                <p className="mt-2 break-words text-sm leading-relaxed text-ink-2">
                  “{comentario.texto}”
                </p>
                <p className="mt-3 break-words text-xs font-semibold uppercase tracking-[0.12em] text-ink-3">
                  {comentario.nombre}
                </p>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="mt-4 text-sm text-ink-2">
          Las opiniones de nuestras clientas están disponibles en Google.
        </p>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Cómo comprar                                                               */
/* -------------------------------------------------------------------------- */

function ComoComprar({ landing }: { landing: LandingPublica }) {
  const pasos = [
    {
      titulo: "Mirá el catálogo",
      texto: "Encontrá lo que buscás o inspirate con la selección.",
    },
    {
      titulo: "Consultanos",
      texto: "Escribinos por WhatsApp con tu zona y lo que necesitás.",
    },
    {
      titulo: "Coordinamos",
      texto: "Confirmamos disponibilidad, pago y entrega o retiro.",
    },
  ];

  return (
    <section className="border-t border-line px-5 py-8 sm:px-6 sm:py-10">
      <div className="grid gap-5 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
        <div>
          <p className="eyebrow">Así de simple</p>
          <h2 className="mt-1 font-display text-xl text-ink sm:text-2xl">
            Cómo comprar o encargar
          </h2>
          {landing.formasPago ? (
            <p className="mt-2 break-words text-sm leading-relaxed text-ink-2">
              Formas de pago: {landing.formasPago}.
            </p>
          ) : null}
          {landing.envios ? (
            <p className="mt-1 break-words text-sm leading-relaxed text-ink-2">
              Envíos: {landing.envios}.
            </p>
          ) : null}
        </div>
        <ol className="grid gap-3 sm:grid-cols-3">
          {pasos.map((paso, indice) => (
            <li
              key={paso.titulo}
              className="rounded-lg border border-line bg-surface p-3"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent">
                {indice + 1}
              </span>
              <p className="mt-2 text-sm font-semibold text-ink">
                {paso.titulo}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-2">
                {paso.texto}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/* Galería libre                                                              */
/* -------------------------------------------------------------------------- */

function GaleriaLanding({ landing }: { landing: LandingPublica }) {
  if (!landing.mostrarGaleria || landing.galeria.length === 0) return null;

  return (
    <div className="mt-8">
      <div>
        <p className="eyebrow">Conocé más</p>
        <h2 className="mt-1 font-display text-xl text-ink sm:text-2xl">
          Nuestro trabajo, equipo y espacios
        </h2>
      </div>

      <GaleriaFotosLanding items={landing.galeria} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Diseños                                                                    */
/* -------------------------------------------------------------------------- */

function FondoHeroe({ ctx }: { ctx: ContextoLanding }) {
  if (ctx.portada) {
    return (
      <PortadaLanding
        pc={ctx.portada}
        movil={ctx.portadaMovil}
        className="absolute inset-0 h-full w-full object-cover"
      />
    );
  }
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,rgb(var(--accent-soft)),transparent_55%),radial-gradient(circle_at_88%_8%,rgb(var(--amber-soft)),transparent_45%)]"
    />
  );
}

function VeloHeroe() {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/45 to-black/15"
    />
  );
}

function Clasico({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  return (
    <>
      <section className="relative min-h-[320px] overflow-hidden bg-surface-2 sm:min-h-[420px]">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative flex min-h-[320px] flex-col justify-end gap-4 p-6 sm:min-h-[420px] sm:p-10">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/75">
              Bienvenido
            </p>
            <h1 className="mt-1 max-w-3xl break-words font-display text-4xl font-semibold leading-[0.95] text-white sm:text-5xl">
              {landing.nombreNegocio}
            </h1>
          </div>
          <p className="max-w-2xl text-sm leading-relaxed text-white/90 sm:text-base">
            {ctx.descripcion}
          </p>
        </div>
      </section>
    </>
  );
}

function Editorial({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  return (
    <>
      <section className="relative min-h-[360px] overflow-hidden bg-surface-2 sm:min-h-[500px]">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative mx-auto flex min-h-[360px] w-full max-w-content flex-col justify-center gap-5 px-6 py-10 sm:min-h-[500px] sm:px-10 lg:px-14">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/75">
            Boutique
          </p>
          <h1 className="max-w-3xl break-words font-display text-4xl font-semibold leading-[0.92] text-white sm:text-5xl lg:text-6xl">
            {landing.nombreNegocio}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-white/90">
            {ctx.descripcion}
          </p>
        </div>
      </section>
    </>
  );
}

function Profesionales({
  landing,
  ctx,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  const datos = [
    landing.horarios
      ? { Icono: Clock, texto: resumenHorarios(landing.horarios) }
      : null,
    landing.direccion
      ? { Icono: MapPin, texto: landing.direccion }
      : null,
    landing.formasPago
      ? { Icono: Store, texto: landing.formasPago }
      : null,
  ].filter(
    (dato): dato is { Icono: typeof Clock; texto: string } => dato !== null,
  );

  return (
    <>
      <section className="relative overflow-hidden bg-surface-2">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative mx-auto flex min-h-[380px] w-full max-w-content flex-col justify-center gap-5 px-6 py-10 sm:min-h-[480px] sm:px-10 lg:px-14">
          <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/30 bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/85">
            <Briefcase className="h-3 w-3" aria-hidden="true" />
            Profesionales
          </p>
          <h1 className="max-w-3xl break-words font-display text-4xl font-semibold leading-[0.92] text-white sm:text-5xl lg:text-6xl">
            {landing.nombreNegocio}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-white/90">
            {ctx.descripcion}
          </p>
          {datos.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {datos.map(({ Icono, texto }) => (
                <span
                  key={texto}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs text-white/90"
                >
                  <Icono className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{texto}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      </section>
    </>
  );
}

function Turnos({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  const telefono = landing.whatsapp || landing.telefono;
  const reserva = linkWhatsapp(
    telefono,
    `¡Hola! Quiero reservar un turno en ${landing.nombreNegocio}.`,
  );

  return (
    <>
      <section className="relative overflow-hidden bg-surface-2">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative mx-auto flex min-h-[380px] w-full max-w-content flex-col justify-center gap-5 px-6 py-10 sm:min-h-[480px] sm:px-10 lg:px-14">
          <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/30 bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/85">
            <CalendarDays className="h-3 w-3" aria-hidden="true" />
            Turnos y estética
          </p>
          <h1 className="max-w-3xl break-words font-display text-4xl font-semibold leading-[0.92] text-white sm:text-5xl lg:text-6xl">
            {landing.nombreNegocio}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-white/90">
            {ctx.descripcion}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            {/* Fase 109: la agenda es el CTA principal; si no hay link, el
                hero cae al WhatsApp de siempre (comportamiento anterior). */}
            <BotonReserva
              url={urlTurnosDesdeControl(landing.urlTurnos) ?? ""}
              preview={preview}
              claro
            />
            {!landing.urlTurnos && reserva ? (
              <a
                href={preview ? undefined : reserva}
                target="_blank"
                rel="noopener noreferrer"
                className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-surface transition-colors hover:bg-accent-ink"
              >
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
                Reservar turno
              </a>
            ) : null}
            {landing.horarios ? (
              <span className="inline-flex min-h-10 items-center gap-2 rounded-md border border-white/30 bg-white/10 px-3 text-xs text-white/90 backdrop-blur-sm">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {resumenHorarios(landing.horarios)}
              </span>
            ) : null}
          </div>
        </div>
      </section>
    </>
  );
}

function Inmobiliaria({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  const propiedades = landing.productos.slice(0, 6);

  return (
    <>
      <section className="relative overflow-hidden bg-surface-2">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative mx-auto flex min-h-[360px] w-full max-w-content flex-col justify-center gap-5 px-6 py-10 sm:min-h-[460px] sm:px-10 lg:px-14">
          <p className="inline-flex w-fit items-center gap-2 rounded-full border border-white/30 bg-white/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.22em] text-white/85">
            <House className="h-3 w-3" aria-hidden="true" />
            Inmobiliaria
          </p>
          <h1 className="max-w-3xl break-words font-display text-4xl font-semibold leading-[0.92] text-white sm:text-5xl lg:text-6xl">
            {landing.nombreNegocio}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-white/90">
            {ctx.descripcion}
          </p>
        </div>
      </section>

      <section className="border-b border-line px-5 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Propiedades</p>
            <h2 className="mt-1 font-display text-2xl text-ink sm:text-3xl">
              Propiedades destacadas
            </h2>
          </div>
          <BotonCatalogo
            href={landing.catalogoUrl}
            preview={preview}
            compacto
          />
        </div>
        {propiedades.length > 0 ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {propiedades.map((propiedad) => (
              <ProductoDestacado
                key={propiedad.id}
                producto={propiedad}
                negocioSlug={landing.slug}
                telefono={landing.whatsapp || landing.telefono}
                nombreComercio={landing.nombreNegocio}
                preview={preview}
                variante="vidriera"
              />
            ))}
          </div>
        ) : (
          <p className="mt-4 max-w-xl text-sm text-ink-2">
            Las propiedades destacadas aparecen acá cuando las cargues en tu
            catálogo.
          </p>
        )}
      </section>
    </>
  );
}

function Vidriera({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  return (
    <>
      <section className="relative min-h-[260px] overflow-hidden border-b border-line bg-surface-2">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative flex min-h-[260px] flex-col justify-end gap-3 px-5 py-6 sm:px-6 sm:py-8">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/75">
            Tienda oficial
          </p>
          <h1 className="max-w-3xl break-words font-display text-3xl font-semibold leading-[0.95] text-white sm:text-4xl">
            {landing.nombreNegocio}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-white/90">
            {ctx.descripcion}
          </p>
        </div>
      </section>
    </>
  );
}

function Tienda({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  const productos = landing.productos.slice(0, 6);

  return (
    <>
      <section className="relative overflow-hidden bg-surface-2">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative flex min-h-[320px] flex-col justify-end gap-4 p-6 sm:min-h-[400px] sm:p-10">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/75">
            Tienda oficial
          </p>
          <h1 className="max-w-3xl break-words font-display text-4xl font-semibold leading-[0.95] text-white sm:text-5xl">
            {landing.nombreNegocio}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-white/90 sm:text-base">
            {ctx.descripcion}
          </p>
        </div>
      </section>

      <section className="border-b border-line px-5 py-8 sm:px-6 sm:py-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Catálogo</p>
            <h2 className="mt-1 font-display text-2xl text-ink sm:text-3xl">
              Productos destacados
            </h2>
          </div>
          <BotonCatalogo
            href={landing.catalogoUrl}
            preview={preview}
            compacto
          />
        </div>
        {productos.length > 0 ? (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {productos.map((producto) => (
              <ProductoDestacado
                key={producto.id}
                producto={producto}
                negocioSlug={landing.slug}
                telefono={landing.whatsapp || landing.telefono}
                nombreComercio={landing.nombreNegocio}
                preview={preview}
                variante="vidriera"
              />
            ))}
          </div>
        ) : (
          <p className="mt-4 max-w-xl text-sm text-ink-2">
            Los productos destacados aparecen acá cuando los cargues en tu
            catálogo.
          </p>
        )}
      </section>
    </>
  );
}

function WebServicios({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  // Servicios editoriales independientes del catálogo de productos (Fase 15+).
  const servicioTitulo = landing.servicioTitulo?.trim();
  const servicioDescripcion = landing.servicioDescripcion?.trim();
  const servicioDuracion = landing.servicioDuracion?.trim();
  const servicioSeña = landing.servicioSeña?.trim();
  const servicioNotas = landing.servicioNotas?.trim();

  // CTA inteligente: Turnos > WhatsApp
  const tieneTurnos = Boolean(landing.urlTurnos?.trim());
  const hrefTurnos = tieneTurnos
    ? preview
      ? undefined
      : landing.urlTurnos
    : undefined;
  const hrefWhatsApp = linkWhatsappLanding(landing.whatsapp, landing.nombreNegocio);

  const servicios = [
    landing.horarios
      ? { icono: Clock, titulo: "Horarios", detalle: resumenHorarios(landing.horarios) }
      : null,
    landing.direccion
      ? { icono: MapPin, titulo: "Dónde encontrarnos", detalle: landing.direccion }
      : null,
    landing.formasPago
      ? { icono: Store, titulo: "Formas de pago", detalle: landing.formasPago }
      : null,
    servicioTitulo
      ? { icono: Briefcase, titulo: servicioTitulo, detalle: servicioDescripcion }
      : null,
  ].filter((item): item is NonNullable<typeof item> => Boolean(item));

  return (
    <>
      <section className="relative min-h-[360px] overflow-hidden bg-surface-2 sm:min-h-[500px]">
        <FondoHeroe ctx={ctx} />
        <VeloHeroe />
        <div className="relative mx-auto flex min-h-[360px] w-full max-w-content flex-col justify-center gap-5 px-6 py-10 sm:min-h-[500px] sm:px-10 lg:px-14">
          <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/75">
            Servicios
          </p>
          <h1 className="max-w-3xl break-words font-display text-4xl font-semibold leading-[0.92] text-white sm:text-5xl">
            {landing.nombreNegocio}
          </h1>
          <p className="max-w-prose text-base leading-relaxed text-white/90">
            {ctx.descripcion}
          </p>
        </div>
      </section>

      {servicios.length > 0 || servicioTitulo || servicioSeña ? (
        <section className="grid gap-3 border-b border-line px-5 py-7 sm:grid-cols-3 sm:px-6">
          {servicios.map(({ icono: Icono, titulo, detalle }) => (
            <div key={titulo} className="rounded-lg border border-line bg-surface p-4">
              <Icono className="h-4 w-4 text-accent" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-ink">{titulo}</p>
              <p className="mt-1 whitespace-pre-line break-words text-sm text-ink-2">
                {detalle}
              </p>
            </div>
          ))}
          {servicioSeña && (
            <div key="seña" className="rounded-lg border border-line bg-surface p-4">
              <Briefcase className="h-4 w-4 text-accent" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-ink">Seña/Oferta</p>
              <p className="mt-1 whitespace-pre-line break-words text-sm text-ink-2">
                {servicioSeña}
              </p>
            </div>
          )}
          {servicioNotas && (
            <div key="notas" className="rounded-lg border border-line bg-surface p-4">
              <Briefcase className="h-4 w-4 text-accent" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-ink">Notas</p>
              <p className="mt-1 whitespace-pre-line break-words text-sm text-ink-2">
                {servicioNotas}
              </p>
            </div>
          )}
        </section>
      ) : null}

      {/* CTA inteligente debajo de la sección Servicios */}
      {tieneTurnos || hrefWhatsApp ? (
        <div className="mt-6 flex flex-col sm:flex-row gap-3 items-start">
          {tieneTurnos && (
            <a
              href={hrefTurnos}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-md bg-accent font-semibold text-surface px-4 py-2.5 text-sm sm:text-base transition-colors hover:bg-accent-ink"
              aria-label="Reservar turno"
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Reservar turno
            </a>
          )}
          {hrefWhatsApp && (
            <a
              href={hrefWhatsApp}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-md bg-green-600 font-semibold text-white px-4 py-2.5 text-sm sm:text-base transition-colors hover:bg-green-700"
              aria-label="Consultar por WhatsApp"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Consultar por WhatsApp
            </a>
          )}
        </div>
      ) : null}
    </>
  );
}

/* -------------------------------------------------------------------------- */
/* Secciones compartidas                                                      */
/* -------------------------------------------------------------------------- */

function MapaNegocio({ landing }: { landing: LandingPublica }) {
  const embed = urlMapaEmbedLanding(landing.direccion, landing.mapaUrl);
  const href = urlMapaLanding(landing.direccion, landing.mapaUrl);

  if (!embed || !href) {
    return (
      <p className="mt-4 rounded-lg border border-line bg-surface px-4 py-3 text-sm text-ink-2">
        Todavía no cargamos una ubicación. Consultanos por WhatsApp y te
        indicamos cómo llegar.
      </p>
    );
  }

  return (
    <div className="mt-5 overflow-hidden rounded-lg border border-line bg-surface">
      <div className="relative h-48 w-full sm:h-60">
        <iframe
          title={`Ubicación de ${landing.nombreNegocio} en Google Maps`}
          src={embed}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          allowFullScreen
          className="absolute inset-0 h-full w-full border-0"
        />
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Abrir la ubicación de ${landing.nombreNegocio} en Google Maps`}
          className="focus-ring absolute inset-0 z-10 block"
        >
          <span className="sr-only">Abrir en Google Maps</span>
        </a>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-3 py-2">
        <span className="text-xs font-medium text-ink-3">
          Tocá el mapa para abrirlo en Google Maps
        </span>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ring text-xs font-semibold text-accent underline-offset-4 hover:underline"
        >
          Ver en Google Maps
        </a>
      </div>
    </div>
  );
}

function PreguntasFrecuentes({ landing }: { landing: LandingPublica }) {
  const preguntas = landing.preguntasFrecuentes ?? [];
  if (preguntas.length === 0) return null;

  return (
    <div className="mt-8">
      <p className="eyebrow">Antes de escribir</p>
      <h2 className="mt-1 font-display text-xl text-ink sm:text-2xl">
        Preguntas frecuentes
      </h2>
      <div className="mt-4 space-y-2">
        {preguntas.map((item, indice) => (
          <details
            key={`${item.pregunta}-${indice}`}
            className="rounded-lg border border-line bg-surface px-4 py-3"
          >
            <summary className="cursor-pointer break-words text-sm font-semibold text-ink marker:text-accent">
              {item.pregunta}
            </summary>
            <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-ink-2">
              {item.respuesta}
            </p>
          </details>
        ))}
      </div>
    </div>
  );
}

function QuienesSomos({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  return (
    <section
      id="quienes-somos"
      aria-labelledby="quienes-somos-titulo"
      className="landing-glass landing-glass--surface scroll-mt-20 overflow-hidden rounded-2xl px-5 py-10 sm:px-6 sm:py-12"
    >
      <div className="mx-auto w-full max-w-content">
        <p className="eyebrow">Quiénes somos</p>
        <h2
          id="quienes-somos-titulo"
          className="mt-1 font-display text-2xl text-ink sm:text-3xl"
        >
          La historia detrás de {landing.nombreNegocio}
        </h2>
        <p className="mt-3 max-w-3xl whitespace-pre-line break-words text-base leading-relaxed text-ink-2">
          {ctx.descripcion}
        </p>
        <GaleriaLanding landing={landing} />
        <ResenasLanding landing={landing} preview={preview} />
      </div>
    </section>
  );
}

function Servicios({
  landing,
  preview,
}: {
  landing: LandingPublica;
  preview: boolean;
}) {
  const diseno = normalizarDisenoLanding(landing.diseno);
  const variante:
    | "tarjeta"
    | "editorial"
    | "compacto"
    | "vidriera" =
    diseno === "web" || diseno === "turnos" || diseno === "profesionales"
      ? "compacto"
      : diseno === "editorial"
        ? "editorial"
        : diseno === "vidriera" ||
            diseno === "tienda" ||
            diseno === "inmobiliaria"
          ? "vidriera"
          : "tarjeta";
  const cardClass =
    diseno === "web" || diseno === "turnos" || diseno === "profesionales"
      ? "w-[88%] shrink-0 snap-start sm:w-[48%]"
      : diseno === "editorial"
        ? "w-[82%] shrink-0 snap-start sm:w-[48%] lg:w-[38%]"
        : diseno === "vidriera" ||
            diseno === "tienda" ||
            diseno === "inmobiliaria"
          ? "w-[74%] shrink-0 snap-start sm:w-[42%] lg:w-[31%]"
          : "w-[78%] shrink-0 snap-start sm:w-[45%] lg:w-[31%]";

  return (
    <section
      id="servicios"
      aria-labelledby="servicios-titulo"
      className="landing-glass landing-glass--surface-2 scroll-mt-20 overflow-hidden rounded-2xl px-5 py-10 sm:px-6 sm:py-12"
    >
      <div className="mx-auto w-full max-w-content">
        <p className="eyebrow">Servicios y catálogo</p>
        <h2
          id="servicios-titulo"
          className="mt-1 font-display text-2xl text-ink sm:text-3xl"
        >
          Lo que podemos ofrecerte
        </h2>
        <ProductosSeccion
          landing={landing}
          preview={preview}
          variante={variante}
          cardClass={cardClass}
          eyebrow="Destacados"
          titulo="Una muestra de la tienda"
        />
        <ComoComprar landing={landing} />
        <PreguntasFrecuentes landing={landing} />
      </div>
    </section>
  );
}

function Contacto({
  landing,
  ctx,
  preview,
}: {
  landing: LandingPublica;
  ctx: ContextoLanding;
  preview: boolean;
}) {
  return (
    <section
      id="contacto"
      aria-labelledby="contacto-titulo"
      className="landing-glass landing-glass--accent scroll-mt-20 overflow-hidden rounded-2xl px-5 py-10 sm:px-6 sm:py-12"
    >
      <div className="mx-auto w-full max-w-content">
        <p className="eyebrow">Contacto</p>
        <h2
          id="contacto-titulo"
          className="mt-1 font-display text-2xl text-ink sm:text-3xl"
        >
          Hablemos
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-2">
          Escribinos, visitanos o consultanos por redes. Te respondemos por
          WhatsApp.
        </p>
        <InfoNegocio landing={landing} ctx={ctx} preview={preview} />
        <MapaNegocio landing={landing} />
        <div className="mt-6 flex justify-center">
          <a
            href="#inicio"
            className="focus-ring inline-flex min-h-9 items-center rounded-full border border-line bg-surface px-4 text-xs font-semibold text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
          >
            Volver arriba
          </a>
        </div>
      </div>
    </section>
  );
}

function FooterLanding({
  landing,
  preview,
}: {
  landing: LandingPublica;
  preview: boolean;
}) {
  return (
    <footer
      aria-label={`Pie de página de ${landing.nombreNegocio}`}
      className="relative z-10 flex flex-col items-center gap-3 border-t border-line px-5 pb-24 pt-4 text-center text-xs text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:pb-20 sm:text-left"
    >
      <span className="min-w-0 break-words">
        GADU Control, todos los derechos reservados.
      </span>
      <div className="flex min-w-0 w-full flex-wrap items-center justify-center gap-x-3 gap-y-2 sm:w-auto sm:justify-end">
        <Link
          href="/terminos"
          className="focus-ring text-[11px] text-ink-3 underline-offset-4 transition-colors hover:text-ink hover:underline"
        >
          Términos
        </Link>
        <Link
          href="/privacidad"
          className="focus-ring text-[11px] text-ink-3 underline-offset-4 transition-colors hover:text-ink hover:underline"
        >
          Privacidad
        </Link>
        <Link
          href="/cookies"
          className="focus-ring text-[11px] text-ink-3 underline-offset-4 transition-colors hover:text-ink hover:underline"
        >
          Cookies
        </Link>
        <Link
          href="/aviso-legal"
          className="focus-ring text-[11px] text-ink-3 underline-offset-4 transition-colors hover:text-ink hover:underline"
        >
          Aviso legal
        </Link>
        <a
          href="https://www.instagram.com/jacinto.cards"
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ring text-[11px] text-ink-3 underline-offset-4 transition-colors hover:text-ink hover:underline"
        >
          creado por Jacinto Cards
        </a>
        {MARCA.turnosUrl && !preview ? (
          <a
            href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring text-[11px] text-ink-3 underline-offset-4 transition-colors hover:text-ink hover:underline"
          >
            GADU Turnos
          </a>
        ) : null}
        <Link
          href="/inicio"
          className="focus-ring inline-flex min-h-8 items-center gap-1 rounded-full border border-line bg-surface px-3 text-[11px] font-semibold text-ink-2 transition-colors hover:border-line-strong hover:text-accent"
        >
          Creá el tuyo
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
        {preview ? (
          <span className="rounded-full border border-line bg-surface-2/60 px-2 py-0.5 text-[10px] font-semibold text-ink-3">
            Vista previa
          </span>
        ) : null}
      </div>
    </footer>
  );
}

/* -------------------------------------------------------------------------- */
/* Vista principal                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Vista pública de la landing del comercio.
 *
 * La comparten la ruta `/[slug]` y la vista previa del backoffice. Cada diseño
 * cambia la composición (no solo el color) y el tema pinta los tokens día/noche
 * de la paleta elegida.
 */
export function ToastNoPublicada({
  sinPublicar,
  onPublicar,
  landing,
}: {
  sinPublicar: boolean;
  onPublicar?: () => void;
  landing: LandingPublica;
}) {
  if (!sinPublicar) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-4 bottom-4 z-50 md:bottom-6"
      data-testid="landing-toast-no-publicada"
    >
      <div className="glass-panel pointer-events-auto mx-auto max-w-sm rounded-xl border border-line/80 p-4 shadow-sheet">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber" aria-hidden="true" />
          <div className="flex-1">
            <p className="font-semibold text-ink">Landing no publicada</p>
            <p className="mt-1 text-sm text-ink-2">
              Activa el Plan Pro para que tus clientes la vean en{" "}
              <code>/{landing.slug}</code>.
            </p>
          </div>
        </div>
        <Button
          className="mt-3 w-full"
          onClick={() => onPublicar?.()}
          iconLeft={<Rocket className="h-4 w-4" />}
        >
          Publicar
        </Button>
      </div>
    </div>
  );
}

export function LandingPublicaView({
  landing,
  preview = false,
  modo,
  className,
  sinPublicar = false,
  onPublicar,
  origen = null,
}: LandingPublicaViewProps) {
  const urlTurnos = urlTurnosDesdeControl(landing.urlTurnos);
  const catalogoUrl = origen
    ? rutaConOrigen(landing.catalogoUrl, origen) ?? landing.catalogoUrl
    : landing.catalogoUrl;
  const textoOrigen = etiquetaOrigen(origen);
  const whatsapp = linkWhatsappLanding(
    landing.whatsapp || landing.telefono,
    landing.nombreNegocio,
  );
  const instagram = urlInstagram(landing.instagram || landing.instagramUrl);
  const facebook = urlFacebook(landing.facebook);
  const tiktok = urlTikTok(landing.tiktok);
  const tieneVideo = urlVideoLanding(landing.videoUrl) !== null;
  const descripcion = descripcionLanding(
    landing.nombreNegocio,
    landing.descripcion,
  );
  const diseno = normalizarDisenoLanding(landing.diseno);
  const modoFinal = modo ?? landing.modo ?? "dia";
  const estiloTema = cssVarsTemaLanding(
    landing.tema,
    modoFinal,
    landing.temaVariante,
  ) as CSSProperties;

  const portadaPc = landing.portadaUrl || landing.portadaMovilUrl;
  const portadaMovil = landing.portadaMovilUrl || landing.portadaUrl;

  const ctx: ContextoLanding = {
    whatsapp,
    instagram,
    facebook,
    tiktok,
    portada: portadaPc,
    portadaMovil,
    descripcion,
  };

  const props = { landing, ctx, preview };
  const hero =
    diseno === "editorial" ? (
      <Editorial {...props} />
    ) : diseno === "vidriera" ? (
      <Vidriera {...props} />
    ) : diseno === "tienda" ? (
      <Tienda {...props} />
    ) : diseno === "profesionales" ? (
      <Profesionales {...props} />
    ) : diseno === "turnos" ? (
      <Turnos {...props} />
    ) : diseno === "inmobiliaria" ? (
      <Inmobiliaria {...props} />
    ) : (
      <Clasico {...props} />
    );
  // Servicios editoriales: siempre disponibles, pero solo se muestran
  // cuando el comercio ha cargado campos de servicio (titulo, descripción, etc.)
  const serviciosSection = <WebServicios {...props} />;

  return (
    <div
      style={estiloTema}
      data-diseno={diseno as DisenoLanding}
      data-modo={modoFinal}
      className={cn(
        "relative isolate scroll-smooth [overflow-x:clip] bg-paper pb-16 text-ink shadow-paper",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        <div className="landing-atmosphere absolute inset-0" />
        <div
          className="absolute inset-0 opacity-[0.055]"
          style={{
            backgroundImage:
              "linear-gradient(to right, rgb(var(--line)) 1px, transparent 1px), linear-gradient(to bottom, rgb(var(--line)) 1px, transparent 1px)",
            backgroundSize: "28px 28px",
          }}
        />
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full text-ink opacity-[0.035] mix-blend-multiply"
        >
          <filter id="landing-paper-grain">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.8"
              numOctaves="2"
              stitchTiles="stitch"
            />
          </filter>
          <rect
            width="100%"
            height="100%"
            fill="currentColor"
            filter="url(#landing-paper-grain)"
          />
        </svg>
      </div>

      <LandingNav
        landing={landing}
        preview={preview}
        catalogoUrl={catalogoUrl}
        urlTurnos={urlTurnos}
      />
      <div className="relative z-10 h-1 w-full bg-accent" />
      {textoOrigen && !preview ? (
        <div className="relative z-10 mx-auto w-full max-w-content px-3 pt-3 sm:px-5">
          <p className="rounded-xl border border-line bg-surface/80 px-4 py-2 text-xs font-medium text-ink-2">
            {textoOrigen}
            {origen === "turnos" && MARCA.turnosUrl ? (
              <>
                {" · "}
                <a
                  href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                  className="font-semibold text-accent underline-offset-4 hover:underline"
                >
                  Volver a GADU Turnos
                </a>
              </>
            ) : null}
          </p>
        </div>
      ) : null}
      {urlTurnos && !preview && (
        <div className="relative z-10 mx-auto w-full max-w-content px-3 py-2 sm:px-5 sm:py-3">
          <div className="landing-glass landing-glass--surface rounded-xl border border-accent/30">
            <a
              href={urlTurnos}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring flex items-center justify-center gap-2 min-h-[48px] px-4 text-sm font-semibold text-accent transition-colors hover:bg-accent/10"
              aria-label="Reservar turno en GADU Turnos (se abre en una pestaña nueva)"
            >
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Reservar turno
            </a>
          </div>
        </div>
      )}
      <main className="relative z-10 mx-auto w-full max-w-content space-y-5 px-3 py-4 sm:space-y-6 sm:px-5 sm:py-6">
        <section
          id="inicio"
          className="landing-glass landing-glass--paper scroll-mt-20 overflow-hidden rounded-2xl"
        >
          {hero}
          {serviciosSection}
        </section>
        {tieneVideo ? (
          <section
            aria-labelledby="video-landing-titulo"
            className="landing-glass landing-glass--surface scroll-mt-20 overflow-hidden rounded-2xl px-5 py-8 sm:px-6 sm:py-10"
          >
            <p className="eyebrow">Video</p>
            <h2
              id="video-landing-titulo"
              className="mt-1 font-display text-2xl text-ink sm:text-3xl"
            >
              Conocé el comercio en movimiento
            </h2>
            <div className="mt-5">
              <VideoLanding
                videoUrl={landing.videoUrl}
                titulo={`Video de ${landing.nombreNegocio}`}
              />
            </div>
          </section>
        ) : null}
        <QuienesSomos landing={landing} ctx={ctx} preview={preview} />
        <Servicios landing={landing} preview={preview} />
        <Contacto landing={landing} ctx={ctx} preview={preview} />
      </main>
      {!preview ? (
        <WhatsappFlotante
          telefono={landing.whatsapp || landing.telefono}
          nombreNegocio={landing.nombreNegocio}
        />
      ) : null}
      <FooterLanding landing={landing} preview={preview} />
      <ToastNoPublicada
        sinPublicar={sinPublicar}
        onPublicar={onPublicar}
        landing={landing}
      />
    </div>
  );
}
