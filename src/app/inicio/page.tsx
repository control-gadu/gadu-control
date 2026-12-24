import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Home,
  LockKeyhole,
  MessageCircle,
  Package,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Store,
  Users,
  WifiOff,
  type LucideIcon,
} from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { InicioAcceso } from "@/components/landing/inicio-acceso";
import { PlanesLanding } from "@/components/landing/planes-landing";
import { SelectorRubro } from "@/components/landing/selector-rubro";
import { SolicitudCatalogoModal } from "@/components/landing/solicitud-catalogo-modal";
import { VideoYouTubeTabs } from "@/components/contenido/video-youtube-tabs";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { formatMoney } from "@/lib/format";
import { cargarPlanesLanding, cargarVideosLanding } from "@/lib/landingCache";
import { cargarContadorPro } from "@/lib/contadorProServidor";
import { cargarPruebaProHabilitada } from "@/lib/pruebaProGlobalServidor";
import { MARCA, urlPublica } from "@/lib/marca";
import { combinarPlanes, type PlanComercial } from "@/lib/planesComerciales";
import { precioMensualPro } from "@/lib/planProLanding";
import {
  etiquetaOrigen,
  normalizarOrigenGadu,
  rutaConOrigen,
  urlTurnosDesdeControl,
} from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

/**
 * Landing pública de GADU Control.
 *
 * Tesis: no es un anotador, es el mostrador completo del comercio en una PWA
 * que publica, comparte, cobra y cierra caja. La página recorre ese circuito en
 * orden (catálogo → link de venta → cobro → comisión → cierre) en vez de listar
 * features sueltas.
 *
 * Los precios salen de `planesComerciales` (fuente única) y se formatean con
 * `formatMoney`; no se escriben montos a mano. La estética es la del sistema
 * "Libreta": papel, tinta, un solo acento y sellos de estado.
 */

export const metadata: Metadata = {
  title: "GADU Control — PWA de ventas y cobros para comercios",
  description:
    "Catálogo vivo con ofertas relámpago, link de venta por WhatsApp, cuotas, comisiones, stock en consignación, devoluciones con reposición y cierre de caja con Bóveda. Aislamiento por negocio, superadmin con segundo factor y soporte auditado. Empezá gratis con el Plan Freemium.",
  alternates: { canonical: "/inicio" },
  openGraph: {
    title: "GADU Control — PWA de ventas y cobros para comercios",
    description:
      "Publicá, compartí, cobrá y cerrá caja desde el celular. Catálogo vivo, stock en consignación, devoluciones con reposición, Bóveda y soporte auditado. Empezá gratis con el Plan Freemium.",
    type: "website",
    siteName: "GADU Control",
    locale: "es_AR",
    images: [
      {
        url: urlPublica(MARCA.logoCompartir),
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: "GADU Control — PWA de ventas y cobros para comercios",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "GADU Control — PWA de ventas y cobros para comercios",
    description:
      "Catálogo vivo, link de venta por WhatsApp, cuotas, comisiones, stock en consignación, devoluciones y soporte auditado. Empezá gratis con el Plan Freemium.",
    images: [urlPublica(MARCA.logoCompartir)],
  },
};

/**
 * Los precios y el video se leen en cada request: si Superadmin cambia un plan
 * o el video, la próxima visita ya lo ve. Sin caché estática de la landing.
 */
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

/* -------------------------------------------------------------------------- */
/* Datos de la página                                                        */
/* -------------------------------------------------------------------------- */

const PRUEBAS_HERO = [
  "Bóveda con PIN",
  "Roles por negocio",
  "Soporte auditado de 15 min",
] as const;

const PASOS: ReadonlyArray<{
  numero: string;
  titulo: string;
  texto: string;
}> = [
  {
    numero: "01",
    titulo: "Cargás el catálogo",
    texto:
      "Fotos, SKU, costo y plan de cuotas. Si ya tenés una planilla, la importás en Excel o CSV.",
  },
  {
    numero: "02",
    titulo: "Se publica",
    texto:
      "Link público con tu vidriera. Calendario estacional y ofertas relámpago de 1 a 7 días.",
  },
  {
    numero: "03",
    titulo: "Se comparte",
    texto:
      "Cada persona comparte con su link: el mensaje lleva precio, cuotas y la venta precargada. Si es revendedora, también ve su stock en mano.",
  },
  {
    numero: "04",
    titulo: "Se cobra",
    texto:
      "Cuotas del día y vencidas, pago parcial y recibo listo para mandar por WhatsApp. Si un cliente devuelve, queda el motivo y vuelve el stock.",
  },
  {
    numero: "05",
    titulo: "Se cierra",
    texto:
      "Caja del día con diferencia, Bóveda con PIN y bloqueo automático, y las comisiones del equipo.",
  },
] as const;

const CAPACIDADES_INCLUIDAS = [
  "Catálogo, ofertas y combos",
  "Link de venta por WhatsApp",
  "Cuotas, cobros y recibos",
  "Comisiones y cierre de caja",
  "Stock en consignación",
  "Devoluciones con reposición",
] as const;

interface FilaRol {
  capacidad: string;
  duena: string;
  empleada: string;
  revendedora: string;
}

const FILAS_ROLES: readonly FilaRol[] = [
  {
    capacidad: "Catálogo",
    duena: "Edita",
    empleada: "Edita, sin costo",
    revendedora: "Solo lectura",
  },
  {
    capacidad: "Costo y margen",
    duena: "Ve",
    empleada: "—",
    revendedora: "—",
  },
  {
    capacidad: "Clientes",
    duena: "Todos",
    empleada: "Todos",
    revendedora: "Solo los suyos",
  },
  {
    capacidad: "Ventas y cobros",
    duena: "Todos",
    empleada: "Todos",
    revendedora: "Solo las suyas",
  },
  {
    capacidad: "Stock en mano",
    duena: "Todos",
    empleada: "—",
    revendedora: "Solo el suyo",
  },
  {
    capacidad: "Devoluciones",
    duena: "Sí",
    empleada: "Sí",
    revendedora: "Sus ventas",
  },
  {
    capacidad: "Ofertas y combos",
    duena: "Sí",
    empleada: "Combos",
    revendedora: "—",
  },
  {
    capacidad: "Caja y Bóveda",
    duena: "Sí",
    empleada: "—",
    revendedora: "—",
  },
  {
    capacidad: "Rendimiento y comisión",
    duena: "Liquidaciones",
    empleada: "—",
    revendedora: "Su comisión",
  },
] as const;

const OFFLINE: ReadonlyArray<{
  icon: LucideIcon;
  titulo: string;
  texto: string;
}> = [
  {
    icon: WifiOff,
    titulo: "Sigue sin señal",
    texto:
      "La libreta vive en el dispositivo: si se corta internet, seguís viendo y cargando. Al volver, sincroniza.",
  },
  {
    icon: Download,
    titulo: "Se instala como app",
    texto:
      "Es una PWA: la agregás a la pantalla de inicio y abre como una app, sin tienda de aplicaciones.",
  },
  {
    icon: ShieldCheck,
    titulo: "Cada negocio aislado",
    texto:
      "RLS por negocio: tus clientes, tus ventas y tus números no se mezclan con los de otro local.",
  },
  {
    icon: FileSpreadsheet,
    titulo: "Tus datos salen",
    texto:
      "Exportá el catálogo a Excel o CSV cuando quieras. Lo cargado es tuyo, no queda encerrado.",
  },
] as const;

function preguntasComerciales(
  planes: readonly PlanComercial[],
  pruebaProHabilitada: boolean,
): ReadonlyArray<{ pregunta: string; respuesta: string }> {
  const gratis = planes.find((plan) => plan.id === "freemium") ?? planes[0];
  const pro = planes.find((plan) => plan.id === "pro") ?? planes[1];
  const premium = planes.find((plan) => plan.id === "premium") ?? planes[2];

  const detallePlan = (plan: PlanComercial | undefined): string =>
    plan
      ? `${plan.limiteProductos} productos, ${plan.limiteEmpleados} empleada/o y ${plan.limiteRevendedores} revendedora/or`
      : "los topes vigentes del tarifario";

  const respuestaPruebaPro = pruebaProHabilitada
    ? "La prueba opt-in de 15 días está habilitada por la plataforma: se libera al completar los 60 cupos Pro pagos. No cambia tu plan, no consume cupo y no pide tarjeta; durante la prueba tenés catálogo de hasta 100 productos y landing publicada con los temas de Pro. El Plan Pro pago tiene 300 productos. Es una sola vez por negocio y no aplica a cuentas Founder ni a beneficios anuales. Al vencer volvés a Freemium: la landing se despublica conservando tus datos y los productos que superen los 30 activos quedan pausados sin borrarse. Se activa desde Mi suscripción y su disponibilidad se gestiona por etapas."
    : "La prueba Pro de 15 días se habilita por etapas, según disponibilidad, y puede que todavía no esté disponible en tu cuenta: se libera al completar los 60 cupos Pro pagos. Cuando esté habilitada se activa desde Mi suscripción, sin cambiar tu plan y sin consumir cupo ni pedir tarjeta; durante la prueba el catálogo es de hasta 100 productos y el Plan Pro pago tiene 300. Es una sola vez por negocio y no aplica a cuentas Founder ni a beneficios anuales. Al vencer volvés a Freemium: la landing se despublica conservando tus datos y los productos que superen los 30 activos quedan pausados sin borrarse.";

  return [
    {
      pregunta: "¿Funciona si me quedo sin internet?",
      respuesta:
        "Sí, con la app ya abierta: la libreta vive en el dispositivo y podés seguir viendo y cargando. Cuando vuelve la señal, sincroniza sola. El acceso offline se conserva hasta 7 días y los datos locales no están cifrados; en un dispositivo compartido, borrá los datos al terminar.",
    },
    {
      pregunta: "¿Puedo pasar mi catálogo actual?",
      respuesta:
        "Sí. Importás un Excel o CSV con nombre, SKU, precios, stock y plan de cuotas. Si algo no cierra, la app te muestra la fila exacta antes de escribir nada.",
    },
    {
      pregunta: "¿Cómo se paga?",
      respuesta:
        "El Plan Freemium es gratis y no pide tarjeta. Si pasás a Pro o Premium, pagás por transferencia con saldo prepago: no hay débito automático ni cobro con tarjeta dentro de la App.",
    },
    {
      pregunta: "¿Qué incluye el Plan Freemium?",
      respuesta: `${detallePlan(gratis)}, sin vencimiento ni tarjeta. Es el plan para empezar; la landing se ve en vista previa. Cuando necesites publicarla o sumar más equipo, pasás a Pro o Premium.`,
    },
    {
      pregunta: "¿Cómo paso a Pro o Premium?",
      respuesta: `Desde Mi suscripción pedís el cambio por WhatsApp. Pro suma ${detallePlan(pro)} y la landing publicada con QR. Premium lleva el catálogo a ${detallePlan(premium)}, con todos los temas y diseños de landing.`,
    },
    {
      pregunta: "¿Qué pasa si crece mi equipo?",
      respuesta:
        "Cambiás al plan que tenga el tope que necesitás. Todos los planes usan el mismo sistema: cambia cuántas empleadas y revendedoras podés sumar.",
    },
    {
      pregunta:
        "¿Qué pasa con el stock si una revendedora no vende o un cliente devuelve?",
      respuesta:
        "Podés asignar unidades a cada revendedora y ver cuánto tiene en mano. Si vende, se descuenta del stock total y de su tenencia. Si devuelve lo que no vendió, vuelve al disponible. Si devuelve un cliente, registrás total o parcialmente con motivo y autor: el stock vuelve al catálogo y la venta, sus cuotas y sus pagos quedan como historial.",
    },
    {
      pregunta: "¿Quién ve mis números?",
      respuesta:
        "Solo tu cuenta. Cada negocio queda aislado por RLS y por roles. El superadmin requiere segundo factor y el soporte solo puede abrir una sesión temporal con tu aprobación, un código de un solo uso y auditoría.",
    },
    {
      pregunta: "¿Pueden cargarme el catálogo?",
      respuesta:
        "Sí. La carga y el armado de catálogo se cotizan aparte: se hacen de forma remota o con visita al local, según el volumen de productos y la ubicación. Podés enviar fotos, Excel o CSV; el equipo revisa el material y te cotiza a mano antes de empezar. No está incluido en el plan ni tiene un precio fijo en la app.",
    },
    {
      pregunta: "¿Cómo pido soporte o reporto una falla?",
      respuesta:
        "Desde la sección de soporte de tu cuenta podés abrir un ticket por una duda, una falla, un tema de plan/pago o una carga de catálogo. Queda el hilo dentro de la app, con estado y respuesta, sin depender de WhatsApp.",
    },
    {
      pregunta: "¿Cómo protegen mi cuenta y mis datos?",
      respuesta:
        "La app usa HTTPS, roles por negocio y RLS en la base. El superadmin exige verificación en dos pasos. La copia local en IndexedDB no está cifrada: la Bóveda protege el acceso a la contabilidad con PIN/biometría, no cifra la base. Si compartís el dispositivo, cerrá sesión y borrá los datos locales.",
    },
    {
      pregunta: "¿Cómo funciona el soporte auditado?",
      respuesta:
        "Vos aprobás la solicitud y generás un código de un solo uso. El soporte entra por 15 minutos y hoy solo en modo escritura; cada acceso queda registrado en “Registro de Accesos”. Al terminar, la sesión impersonada se cierra y el superadmin debe autenticarse de nuevo: no se guardan tokens de retorno en tu navegador.",
    },
    {
      pregunta: "¿Qué incluye la prueba Pro?",
      respuesta: respuestaPruebaPro,
    },
    {
      pregunta: "¿Qué pasa con los datos si cierro sesión?",
      respuesta:
        "Cerrar sesión no borra automáticamente toda la copia local. Podés usar “Borrar datos del dispositivo” para eliminar la base IndexedDB de esa cuenta. En un dispositivo compartido, esa acción es la recomendada antes de salir.",
    },
    {
      pregunta: "¿La landing de mi comercio es pública en todos los planes?",
      respuesta:
        "No. En Freemium podés editar y ver la vista previa. Pro y Premium publican la landing con URL y QR. El tarifario muestra el alcance de cada plan.",
    },
    {
      pregunta: "¿Qué es Founder?",
      respuesta:
        "Founder es una licencia histórica de por vida para cuentas que la recibieron. Si tu cuenta la tiene, aparece en Mi suscripción como licencia, sin vencimiento ni recargas. No se vende como un plan nuevo.",
    },
  ];
}

/* -------------------------------------------------------------------------- */
/* Piezas                                                                    */
/* -------------------------------------------------------------------------- */

function BotonPrincipal({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn(
        buttonVariants({ variant: "primary", size: "lg" }),
        "w-full gap-2 sm:w-auto",
      )}
    >
      {children}
      <ArrowRight aria-hidden="true" className="h-4 w-4" strokeWidth={1.9} />
    </Link>
  );
}

/**
 * Imagen protagonista del hero: foto de producto del catálogo de ejemplo
 * (sin marcas visibles ni recursos externos), acompañada por su ficha.
 * Los datos son ficticios y están rotulados.
 */
function HeroCatalogoImagen() {
  return (
    <figure className="mx-auto w-full max-w-[23rem]">
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/catalogo/ropa-1.jpg"
          alt="Remera de algodón blanca en el catálogo de ejemplo de GADU Control"
          width={800}
          height={1000}
          decoding="async"
          className="aspect-[4/5] h-auto w-full object-cover"
        />
      </div>
      <figcaption className="mt-2 flex items-end justify-between gap-3 border-t border-line pt-2">
        <div className="min-w-0">
          <p className="eyebrow">Catálogo público · ejemplo</p>
          <p className="mt-1 truncate font-display text-h2 text-ink">
            Remera de algodón blanca
          </p>
        </div>
        <p className="shrink-0 text-right">
          <span className="amount block text-h2 text-ink">
            {formatMoney(24_900)}
          </span>
          <span className="text-[11px] text-ink-2">Oferta · 3 cuotas</span>
        </p>
      </figcaption>
      <p className="mt-1 text-[11px] text-ink-2">
        Imagen de ejemplo con datos ficticios.
      </p>
    </figure>
  );
}

/* -------------------------------------------------------------------------- */
/* Página                                                                    */
/* -------------------------------------------------------------------------- */

export default async function InicioPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const consulta = (await searchParams) ?? {};
  const origen = normalizarOrigenGadu(consulta.origen);
  // Conserva el origen en los accesos internos, sin agregar datos del negocio.
  const hrefConOrigen = (ruta: string) =>
    (origen && rutaConOrigen(ruta, origen)) || ruta;
  const inicioHref = hrefConOrigen("/inicio");
  const loginHref = hrefConOrigen("/login");
  const registroHref = hrefConOrigen("/registro");
  const demoHref = hrefConOrigen("/demo");
  const suscripcionHref = hrefConOrigen("/suscripcion#codigo-prepago");
  const suscripcionPanelHref = hrefConOrigen("/suscripcion");
  const [planesNube, videos, contador, pruebaProHabilitada] = await Promise.all([
    cargarPlanesLanding(),
    cargarVideosLanding(),
    cargarContadorPro(),
    cargarPruebaProHabilitada(),
  ]);
  const planes = combinarPlanes(planesNube);
  const planPro = planes.find((plan) => plan.id === "pro");
  const planPremium = planes.find((plan) => plan.id === "premium");
  const precioPro = planPro ? precioMensualPro(contador, planPro) : null;
  const preguntas = preguntasComerciales(planes, pruebaProHabilitada);

  return (
    <div className="relative pb-2">
      {/* Textura de libreta muy sutil, solo decorativa. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[620px] paper-lines opacity-40"
      />

      <div className="relative">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
          <Link
            href={inicioHref}
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-md px-1"
          >
            <LogoGadu alt="" className="h-8 w-auto shrink-0" />
            <span className="font-display text-[1.0625rem] font-semibold tracking-tight text-ink">
              GADU Control
            </span>
          </Link>

          <Link
            href={inicioHref}
            className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-2 text-sm font-semibold text-ink-2 hover:text-ink"
            aria-label="Volver al inicio"
          >
            <Home aria-hidden="true" className="h-4 w-4" />
            <span className="hidden sm:inline">Inicio</span>
          </Link>

          <nav aria-label="Acceso" className="flex items-center gap-1.5">
            <a
              href="#como-funciona"
              className="focus-ring hidden min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-ink-2 hover:text-ink md:inline-flex"
            >
              Cómo funciona
            </a>
            <a
              href="#precios"
              className="focus-ring hidden min-h-[44px] items-center rounded-md px-3 text-sm font-semibold text-ink-2 hover:text-ink sm:inline-flex"
            >
              Precios
            </a>
            <InicioAcceso
              loginHref={loginHref}
              registroHref={registroHref}
              suscripcionHref={suscripcionPanelHref}
            />
          </nav>
        </header>

        {etiquetaOrigen(origen) ? (
          <p
            role="status"
            className="mt-4 rounded-md border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm text-accent"
          >
            {etiquetaOrigen(origen)}
            {origen === "turnos" && MARCA.turnosUrl ? (
              <>
                {" · "}
                <a
                  href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                  className="font-semibold underline underline-offset-4"
                >
                  Volver a GADU Turnos
                </a>
              </>
            ) : null}
          </p>
        ) : null}

        {/* HERO ------------------------------------------------------------ */}
        <section
          aria-labelledby="hero-titulo"
          className="grid gap-7 pt-6 sm:gap-8 sm:pt-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-center lg:gap-12 lg:pt-12"
        >
          <div className="motion-safe:animate-rise">
            <h1
              id="hero-titulo"
              className="max-w-3xl font-display text-display-sm text-ink text-balance sm:text-display"
            >
              Tu negocio, del catálogo al cierre de caja.
            </h1>
            <p className="mt-3 max-w-prose text-body text-ink-2">
              Publicá tu catálogo, compartí un link de venta por WhatsApp y cobrá
              tus cuotas. 0% comisión por venta: el cobro va directo entre vos y
              tu cliente. No reemplaza WhatsApp: lo ordena.
            </p>

            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <BotonPrincipal href={registroHref}>
                Empezar gratis
              </BotonPrincipal>
              <Link
                href={demoHref}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "w-full gap-2 sm:w-auto",
                )}
              >
                Ver la demo
              </Link>
            </div>

            <p className="mt-2 max-w-prose text-xs text-ink-2">
              30 productos gratis + vista previa de tu web sin tarjeta · 0%
              comisión por venta · Cobro directo entre vos y tu cliente.
            </p>
          </div>

          <div className="motion-safe:animate-rise motion-safe:[animation-delay:120ms]">
            <HeroCatalogoImagen />
          </div>
        </section>

        <SelectorRubro origen={origen} />

        {/* ECOSISTEMA GADU ------------------------------------------------ */}
        {MARCA.turnosUrl ? (
          <section
            aria-labelledby="ecosistema-titulo"
            className="mt-8 border-t border-line pt-5 sm:mt-10 lg:mt-14"
          >
            <div className="rounded-lg border border-line bg-surface/70 px-4 py-4 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="eyebrow">Ecosistema GADU</p>
                  <h2
                    id="ecosistema-titulo"
                    className="mt-1 font-display text-xl text-ink"
                  >
                    Control y Turnos, conectados.
                  </h2>
                  <p className="mt-1 max-w-prose text-sm text-ink-2">
                    Gestioná catálogo, ventas y caja en Control; tomá reservas y
                    turnos en Turnos. Cada herramienta conserva sus propios
                    datos y accesos.
                  </p>
                </div>
                <a
                  href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    buttonVariants({ variant: "outline", size: "sm" }),
                    "shrink-0 gap-1.5",
                  )}
                >
                  <CalendarCheck
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.75}
                  />
                  Conocer GADU Turnos
                  <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                </a>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
                <span className="inline-flex items-center gap-1.5">
                  <Store aria-hidden="true" className="h-3.5 w-3.5" />
                  GADU Control · catálogo, ventas y caja
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CalendarCheck aria-hidden="true" className="h-3.5 w-3.5" />
                  GADU Turnos · agenda y reservas
                </span>
              </div>
            </div>
          </section>
        ) : null}

        {/* EL PROBLEMA ---------------------------------------------------- */}
        <section
          aria-labelledby="problema-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-10">
            <div>
              <h2
                id="problema-titulo"
                className="max-w-xl font-display text-title text-ink sm:text-[2.1rem]"
              >
                Lo que hoy vive en tres lugares.
              </h2>
              <p className="mt-3 max-w-md text-sm text-ink-2">
                El costo diario de no ordenar: consultas que quedan en el chat,
                cuotas que nadie sigue y una caja que no cuadra.
              </p>
            </div>

            <div>
              <ul>
                <li className="ledger-row grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-4">
                  <span className="font-semibold text-ink">El cuaderno</span>
                  <span className="text-sm text-ink-2">
                    Se pierde el stock y la cuota que vence.
                  </span>
                </li>
                <li className="ledger-row grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-4">
                  <span className="font-semibold text-ink">La planilla</span>
                  <span className="text-sm text-ink-2">
                    La comisión de tu equipo no cierra nunca.
                  </span>
                </li>
                <li className="ledger-row grid gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-4">
                  <span className="font-semibold text-ink">El WhatsApp suelto</span>
                  <span className="text-sm text-ink-2">
                    La venta no queda atribuida a quien la trajo.
                  </span>
                </li>
              </ul>

              <p className="mt-4 max-w-prose text-body text-ink">
                GADU Control junta las tres cosas en una sola libreta que
                además vende, atribuye y cierra el día.
              </p>
            </div>
          </div>
        </section>

        {/* EL CIRCUITO ---------------------------------------------------- */}
        <section
          id="como-funciona"
          aria-labelledby="circuito-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="circuito-titulo"
              className="max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
            >
              Del catálogo al cierre, en el mismo lugar.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Cinco pasos que hoy hacés en cuatro herramientas distintas.
            </p>
          </div>

          <div className="mt-5 overflow-hidden rounded-lg border border-line bg-line shadow-paper">
            <ol className="grid gap-px sm:grid-cols-2 lg:grid-cols-5">
              {PASOS.map((paso, indice) => (
                <li
                  key={paso.numero}
                  className={cn(
                    "min-w-0 bg-surface p-5",
                    indice === PASOS.length - 1 &&
                      "sm:col-span-2 lg:col-span-1",
                  )}
                >
                  <p className="font-display text-[1.35rem] font-semibold text-accent">
                    {paso.numero}
                  </p>
                  <h3 className="mt-1 text-h2 text-ink">{paso.titulo}</h3>
                  <p className="mt-1.5 text-sm text-ink-2">{paso.texto}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* TRES PROFUNDIDADES -------------------------------------------- */}
        <section
          aria-labelledby="profundidades-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <h2
            id="profundidades-titulo"
            className="max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
          >
            Tres cosas que un anotador no puede hacer.
          </h2>

          <div className="mt-5 grid gap-3 lg:grid-cols-12">
            {/* A. Catálogo vivo */}
            <article className="rounded-lg border border-line bg-surface p-5 shadow-paper sm:p-6 lg:col-span-7">
              <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-accent-soft/60 text-accent">
                <Store aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h3 className="mt-4 font-display text-title text-ink">
                Un catálogo que cambia con la fecha
              </h3>
              <p className="mt-2 max-w-prose text-sm text-ink-2">
                Día de la Madre, Navidad, Reyes: el catálogo se arma para la
                ocasión. Sumá ofertas relámpago de 1 a 7 días con cuenta
                regresiva, combos y lo que tus clientes guardaron en favoritos.
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                <Badge stamp tone="amber" tilt>
                  Oferta relámpago
                </Badge>
                <span className="text-xs text-ink-2">
                  termina en 2 días · 3 cuotas de {formatMoney(17_900)}
                </span>
              </div>
            </article>

            {/* B. WhatsApp con atribución */}
            <article className="rounded-lg border border-line bg-surface p-5 shadow-paper sm:p-6 lg:col-span-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-accent-soft/60 text-accent">
                <MessageCircle
                  aria-hidden="true"
                  className="h-5 w-5"
                  strokeWidth={1.75}
                />
              </span>
              <h3 className="mt-4 font-display text-title text-ink">
                WhatsApp que atribuye la venta
              </h3>
              <p className="mt-2 text-sm text-ink-2">
                Cada integrante comparte con su link. La venta queda a nombre de
                quien la trajo aunque la cargues vos, así las comisiones y las
                liquidaciones salen sin planillas.
              </p>
              <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-accent">
                <Users
                  aria-hidden="true"
                  className="h-3.5 w-3.5"
                  strokeWidth={1.9}
                />
                Dueña/o, empleada/o y revendedora/or, cada persona con su link
              </p>
            </article>

            {/* C. Caja y Bóveda */}
            <article className="mt-3 grid gap-6 rounded-lg border border-line bg-surface p-5 shadow-paper sm:p-6 lg:col-span-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-center">
              <div>
                <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-accent-soft/60 text-accent">
                  <LockKeyhole
                    aria-hidden="true"
                    className="h-5 w-5"
                    strokeWidth={1.75}
                  />
                </span>
                <h3 className="mt-4 font-display text-title text-ink">
                  Caja cerrada y bajo llave
                </h3>
                <p className="mt-2 max-w-prose text-sm text-ink-2">
                  Cierre del día con diferencia, historial y una Bóveda que no
                  queda abierta: se bloquea sola a la hora, a los 15 minutos sin
                  actividad o cuando la bloqueás vos. El soporte solo entra con
                  tu aprobación, un código de un solo uso y queda auditado en tu
                  perfil; al terminar, la sesión se cierra y el superadmin debe
                  volver a autenticarse.
                </p>
                <ul className="mt-4 grid gap-1.5 text-sm text-ink-2 sm:grid-cols-2">
                  {[
                    "PIN y biometría local",
                    "Bloqueo a la hora y por inactividad",
                    "Bloqueo manual",
                    "Diferencia e historial de cierres",
                  ].map((item) => (
                    <li key={item} className="flex items-center gap-2">
                      <Check
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-accent"
                        strokeWidth={2}
                      />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="surface-flat bg-surface-2/50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="eyebrow">Cierre del día</p>
                  <Badge stamp tone="accent" tilt>
                    Cerrado
                  </Badge>
                </div>
                <dl className="mt-3 space-y-1.5 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-2">Cobrado</dt>
                    <dd className="tabular font-semibold text-ink">
                      {formatMoney(184_500)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-ink-2">Efectivo en caja</dt>
                    <dd className="tabular font-semibold text-ink">
                      {formatMoney(184_500)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3 border-t border-line pt-1.5">
                    <dt className="text-ink-2">Diferencia</dt>
                    <dd className="tabular font-semibold text-accent">
                      {formatMoney(0)}
                    </dd>
                  </div>
                </dl>
              </div>
            </article>
          </div>
        </section>

        {/* SEGURIDAD Y SOPORTE ------------------------------------------ */}
        <section
          id="seguridad"
          aria-labelledby="seguridad-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="seguridad-titulo"
              className="max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
            >
              La libreta también es una caja fuerte.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Seguridad de sesiones, roles y soporte explicada sin letra chica.
            </p>
          </div>

          <ul
            aria-label="Prueba real verificable"
            className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-2 sm:text-sm"
          >
            {PRUEBAS_HERO.map((prueba) => (
              <li key={prueba} className="flex items-center gap-1.5">
                <Check
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-accent"
                  strokeWidth={2}
                />
                {prueba}
              </li>
            ))}
          </ul>

          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <article className="rounded-lg border border-line bg-surface p-5 shadow-paper">
              <ShieldCheck
                aria-hidden="true"
                className="h-5 w-5 text-accent"
                strokeWidth={1.75}
              />
              <h3 className="mt-3 font-display text-h2 text-ink">
                Cada negocio, aislado
              </h3>
              <p className="mt-1.5 text-sm text-ink-2">
                RLS y roles por negocio: la dueña, la empleada y la revendedora
                ven solo lo que les corresponde. El costo y la caja quedan
                fuera del alcance de quien no administra.
              </p>
            </article>

            <article className="rounded-lg border border-line bg-surface p-5 shadow-paper">
              <LockKeyhole
                aria-hidden="true"
                className="h-5 w-5 text-accent"
                strokeWidth={1.75}
              />
              <h3 className="mt-3 font-display text-h2 text-ink">
                Superadmin con segundo factor (AAL2)
              </h3>
              <p className="mt-1.5 text-sm text-ink-2">
                El acceso administrativo exige verificación en dos pasos. Las
                políticas de la base también lo exigen: no alcanza con una
                sesión común para tocar cuentas o auditoría.
              </p>
            </article>

            <article className="rounded-lg border border-line bg-surface p-5 shadow-paper">
              <Users
                aria-hidden="true"
                className="h-5 w-5 text-accent"
                strokeWidth={1.75}
              />
              <h3 className="mt-3 font-display text-h2 text-ink">
                Soporte que deja rastro
              </h3>
              <p className="mt-1.5 text-sm text-ink-2">
                La dueña aprueba, genera un código de un solo uso y el soporte
                entra 15 minutos, hoy solo en escritura. Queda en “Registro de
                Accesos”; al salir se cierra la sesión y el superadmin vuelve a
                autenticarse.
              </p>
            </article>
          </div>

          <p className="mt-4 rounded-lg border border-line bg-surface-2/40 px-4 py-3 text-xs text-ink-2">
            La comunicación entre GADU Control y GADU Turnos usa un canal
            firmado con HMAC. Una sesión vencida no abre el panel privado,
            tampoco en la navegación interna de la app.
          </p>
        </section>

        {/* MERCADERÍA ----------------------------------------------------- */}
        <section
          id="mercaderia"
          aria-labelledby="mercaderia-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="mercaderia-titulo"
              className="max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
            >
              La mercadería no se pierde de vista.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Stock en consignación por revendedora y devoluciones que dejan
              rastro, sin planillas paralelas.
            </p>
          </div>

          <div className="mt-5 grid gap-3 lg:grid-cols-12">
            {/* Tenencia / consignación */}
            <article className="flex flex-col rounded-lg border border-line bg-surface p-5 shadow-paper sm:p-6 lg:col-span-7">
              <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-accent-soft/60 text-accent">
                <Package
                  aria-hidden="true"
                  className="h-5 w-5"
                  strokeWidth={1.75}
                />
              </span>
              <p className="eyebrow mt-4">Stock en mano</p>
              <h3 className="mt-1 font-display text-title text-ink">
                Entregás unidades, no el control.
              </h3>
              <p className="mt-2 max-w-prose text-sm text-ink-2">
                Asigná stock a cada revendedora y mirá cuánto tiene en mano.
                Cuando vende, se descuenta del total y de su tenencia; lo que no
                vendió vuelve al depósito. La dueña lo ve en un solo informe.
              </p>

              <div className="mt-4 rounded-md border border-line bg-surface-2/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-ink">
                    Perfume Ámbar
                  </p>
                  <Badge stamp tone="amber" tilt>
                    Ejemplo
                  </Badge>
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2">
                  {[
                    ["Total", "10"],
                    ["En mano", "5"],
                    ["Disponible", "5"],
                  ].map(([etiqueta, valor]) => (
                    <div
                      key={etiqueta}
                      className="rounded-sm border border-line bg-surface px-2 py-2 text-center"
                    >
                      <dt className="eyebrow">{etiqueta}</dt>
                      <dd className="tabular mt-0.5 font-display text-h2 text-ink">
                        {valor}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-2 text-xs text-ink-3">
                  En mano: Ana 2 · Bea 3. El resto queda en el depósito.
                </p>
              </div>

              <p className="mt-auto flex items-center gap-1.5 pt-3 text-xs font-semibold text-accent">
                <Check
                  aria-hidden="true"
                  className="h-3.5 w-3.5 shrink-0"
                  strokeWidth={2}
                />
                Entregar no cambia el stock total: lo reparte.
              </p>
            </article>

            {/* Devoluciones */}
            <article className="flex flex-col rounded-lg border border-line bg-surface p-5 shadow-paper sm:p-6 lg:col-span-5">
              <span className="flex h-10 w-10 items-center justify-center rounded-md border border-line bg-accent-soft/60 text-accent">
                <RotateCcw
                  aria-hidden="true"
                  className="h-5 w-5"
                  strokeWidth={1.75}
                />
              </span>
              <p className="eyebrow mt-4">Devoluciones</p>
              <h3 className="mt-1 font-display text-title text-ink">
                La venta no se borra: queda el rastro.
              </h3>
              <p className="mt-2 text-sm text-ink-2">
                Devolución total o parcial por producto, con motivo, fecha y
                autor. El stock vuelve y, si el producto estaba visible, reaparece
                en el catálogo. La venta, las cuotas y los pagos quedan como
                historial.
              </p>

              <div className="mt-4 rounded-md border border-line bg-surface-2/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-3">
                    Venta #104 · 3 cuotas
                  </p>
                  <Badge stamp tone="accent" tilt>
                    Repuesto
                  </Badge>
                </div>
                <p className="mt-2 font-semibold text-ink">
                  Devolución parcial
                </p>
                <p className="text-sm text-ink-2">Perfume Ámbar × 1</p>
                <p className="text-xs text-ink-3">Motivo: no era el talle</p>
                <p className="mt-2 border-t border-line pt-2 text-xs font-semibold text-accent">
                  Stock +1 · la venta y sus pagos siguen ahí
                </p>
              </div>

              <p className="mt-auto pt-3 text-xs text-ink-3">
                Queda en el informe de Devoluciones de la dueña.
              </p>
            </article>
          </div>
        </section>

        {/* ROLES ---------------------------------------------------------- */}
        <section
          id="roles"
          aria-labelledby="roles-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="roles-titulo"
              className="max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
            >
              Cada rol ve lo que necesita.
            </h2>
            <p className="max-w-md text-sm text-ink-2">
              Los permisos se aplican en la interfaz y en la base. La app adapta
              el nombre del rol a cada persona: Dueña, Dueño o Titular; Empleada,
              Empleado o Integrante; Revendedora, Revendedor o Vendedor(a).
            </p>
          </div>

          {/* Desktop: matriz */}
          <div className="mt-5 hidden overflow-hidden rounded-lg border border-line bg-surface shadow-paper md:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Capacidades por rol: dueña/o, empleada/o y revendedora/or
              </caption>
              <thead>
                <tr className="border-b border-line bg-surface-2/50">
                  <th
                    scope="col"
                    className="w-[38%] px-4 py-3 text-micro font-semibold uppercase tracking-[0.12em] text-ink-2"
                  >
                    Capacidad
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-micro font-semibold uppercase tracking-[0.12em] text-ink-2"
                  >
                    Dueña/o
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-micro font-semibold uppercase tracking-[0.12em] text-ink-2"
                  >
                    Empleada/o
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-micro font-semibold uppercase tracking-[0.12em] text-ink-2"
                  >
                    Revendedora/or
                  </th>
                </tr>
              </thead>
              <tbody>
                {FILAS_ROLES.map((fila) => (
                  <tr key={fila.capacidad} className="border-b border-line last:border-0">
                    <th
                      scope="row"
                      className="px-4 py-3 font-semibold text-ink"
                    >
                      {fila.capacidad}
                    </th>
                    <td className="px-4 py-3 text-ink-2">{fila.duena}</td>
                    <td className="px-4 py-3 text-ink-2">{fila.empleada}</td>
                    <td className="px-4 py-3 text-ink-2">{fila.revendedora}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile: un bloque por rol */}
          <div className="mt-5 grid gap-3 md:hidden">
            {(
              [
                ["Dueña/o", "duena"],
                ["Empleada/o", "empleada"],
                ["Revendedora/or", "revendedora"],
              ] as const
            ).map(([rol, clave]) => (
              <article
                key={rol}
                className="rounded-lg border border-line bg-surface p-4"
              >
                <h3 className="font-display text-h2 text-ink">{rol}</h3>
                <dl className="mt-2 space-y-1.5 text-sm">
                  {FILAS_ROLES.map((fila) => (
                    <div
                      key={fila.capacidad}
                      className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 last:border-0 last:pb-0"
                    >
                      <dt className="text-ink-2">{fila.capacidad}</dt>
                      <dd className="text-right font-medium text-ink">
                        {fila[clave] === "—" ? "No" : fila[clave]}
                      </dd>
                    </div>
                  ))}
                </dl>
              </article>
            ))}
          </div>
        </section>

        {/* OFFLINE / PWA / DATOS ----------------------------------------- */}
        <section
          aria-labelledby="offline-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <h2
            id="offline-titulo"
            className="max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
          >
            La libreta vive en el celular, no en una pestaña.
          </h2>

          <ul className="mt-5 grid gap-px overflow-hidden rounded-lg border border-line bg-line shadow-paper sm:grid-cols-2 lg:grid-cols-4">
            {OFFLINE.map(({ icon: Icono, titulo, texto }) => (
              <li key={titulo} className="bg-surface p-5">
                <Icono
                  aria-hidden="true"
                  className="h-5 w-5 text-accent"
                  strokeWidth={1.75}
                />
                <h3 className="mt-2 text-h2 text-ink">{titulo}</h3>
                <p className="mt-1 text-sm text-ink-2">{texto}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* FREEMIUM ------------------------------------------------------ */}
        <section
          id="freemium"
          aria-labelledby="freemium-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="overflow-hidden rounded-lg border border-accent/30 bg-accent-soft/40 shadow-paper">
            <div className="grid gap-4 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-8">
              <div>
                <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-accent">
                  <CalendarCheck
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.9}
                  />
                  Plan Freemium
                </p>
                <h2
                  id="freemium-titulo"
                  className="mt-2 max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
                >
                  Empezá gratis, para siempre.
                </h2>
                <p className="mt-2 max-w-prose text-sm text-ink-2">
                  Sin tarjeta, sin vencimiento y sin comisión por venta. El Plan
                  Freemium incluye 30 productos, 1 empleado y 1 revendedor.
                </p>
                <p className="mt-2 max-w-prose text-sm text-ink-2">
                  Cuando necesites más, pasá a Pro o Premium y desbloqueá la
                  landing publicada con QR, más productos y más equipo.
                </p>
                <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-2">
                  {[
                    "Sin tarjeta",
                    "Sin vencimiento",
                    "30 productos",
                    "1 empleado · 1 revendedor",
                  ].map((item) => (
                    <li key={item} className="inline-flex items-center gap-2">
                      <Check
                        aria-hidden="true"
                        className="h-4 w-4 shrink-0 text-accent"
                        strokeWidth={2}
                      />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center lg:flex-col lg:items-stretch">
                <Link
                  href={registroHref}
                  className={cn(
                    buttonVariants({ variant: "primary", size: "lg" }),
                    "w-full gap-2 sm:w-auto lg:w-full",
                  )}
                >
                  Empezar gratis
                  <ArrowRight
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.9}
                  />
                </Link>
                <p className="text-center text-xs text-ink-2">
                  {planPro && planPremium ? (
                    <>
                      Pro {formatMoney(precioPro ?? planPro.precioArs)}/mes · Premium{" "}
                      {formatMoney(planPremium.precioArs)}/mes
                    </>
                  ) : (
                    "Tarifario no disponible en este momento"
                  )}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* TARIFARIO ------------------------------------------------------ */}
        <section
          id="precios"
          aria-labelledby="precios-titulo"
          data-neu="on"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="precios-titulo"
              className="max-w-2xl font-display text-title text-ink sm:text-[2.1rem]"
            >
              Precio por negocio, no por persona.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Plan Freemium gratis para siempre. Pro y Premium se facturan
              mensualmente, sin permanencia. Todos incluyen la libreta; cambia
              el tamaño del equipo, los productos y la publicación de la
              landing.
            </p>
          </div>

          <PlanesLanding
            planes={planes}
            capacidades={CAPACIDADES_INCLUIDAS}
            contador={contador}
            origen={origen}
          />

          <p className="mt-3 text-sm text-ink-2">
            ¿Ya tenés un código prepago?{" "}
            <Link
              href={suscripcionHref}
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              Canjealo en Mi suscripción
            </Link>
            .
          </p>

          <p className="mt-3 text-sm text-ink-2">
            Empezá con el catálogo gratuito base de hasta 30 productos y la
            vista previa privada. Cuando quieras publicar tu landing y ampliar
            capacidad, activá directo el Plan Pro.
          </p>

          {pruebaProHabilitada ? (
            <p className="mt-3 text-sm text-ink-2">
              ¿Querés probar Pro? La prueba opt-in de 15 días está habilitada:
              se libera al completar los 60 cupos Pro pagos. No cambia tu plan,
              no consume cupo y no pide tarjeta; durante la prueba el catálogo
              llega a hasta 100 productos (el Plan Pro pago tiene 300). Es una
              sola vez por negocio y no aplica a cuentas Founder ni a beneficios
              anuales. Se activa desde Mi suscripción; al vencer volvés a
              Freemium con 30 productos y los excedentes pausados.
            </p>
          ) : (
            <p className="mt-3 text-sm text-ink-2">
              La prueba Pro de 15 días no está disponible por ahora: se habilita
              por etapas, según disponibilidad. Se libera al completar los 60
              cupos Pro pagos. Cuando se habilite la vas a ver en Mi
              suscripción.
            </p>
          )}

          <p className="mt-6 rounded-lg border border-accent/20 bg-accent-soft/35 px-4 py-3 text-sm text-ink-2">
            Al contratar y pagar tu plan incluimos{" "}
            <strong className="font-semibold text-ink">
              acompañamiento personalizado
            </strong>
            : online o presencial en zona con movilidad cubierta.
          </p>

          <p className="mt-5 text-xs text-ink-2">
            Precio por negocio (una dueña), no por persona. Los límites cuentan
            personas activas del equipo. Facturado en pesos; la referencia en
            dólares es al tipo de cambio del día. La duración indicada en cada
            plan corresponde a un período mensual.
          </p>

          <details
            data-web-base="true"
            className="mt-6 rounded-lg border border-line bg-surface/50"
          >
            <summary className="focus-ring flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-4 py-2.5 text-sm font-semibold text-ink">
              <span id="web-base-titulo">
                Tu web oficial es una base configurable. La web a medida se
                cotiza aparte.
              </span>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-ink-2"
                strokeWidth={1.9}
              />
            </summary>
            <p className="border-t border-line px-4 py-3 text-sm text-ink-2">
              Con GADU Control publicás una landing base con tus textos, fotos,
              colores y productos, con tu URL pública y tu QR según el plan. No
              es una web diseñada desde cero. Si querés una web a medida —diseño
              propio, integraciones o funciones especiales—, se cotiza aparte
              con la agencia y no está incluida en el plan.
            </p>
          </details>
        </section>

        {/* FAQ ------------------------------------------------------------ */}
        <section
          id="preguntas"
          aria-labelledby="faq-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <h2
            id="faq-titulo"
            className="font-display text-title text-ink sm:text-[2.1rem]"
          >
            Lo que suelen preguntar antes de empezar.
          </h2>

          <details
            data-faq-plegable="true"
            className="mt-4 rounded-lg border border-line bg-surface/50"
          >
            <summary className="focus-ring flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-4 py-3 text-sm font-semibold text-ink">
              <span>Ver las {preguntas.length} preguntas frecuentes</span>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-ink-2"
                strokeWidth={1.9}
              />
            </summary>
            <div className="border-t border-line px-4 pb-1">
              {preguntas.map((item) => (
                <details
                  key={item.pregunta}
                  className="group border-b border-line py-3 last:border-b-0"
                >
                  <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm text-body font-semibold text-ink">
                    {item.pregunta}
                    <ChevronDown
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-ink-2 transition-transform duration-[var(--dur)] ease-paper group-open:rotate-180 motion-reduce:transition-none"
                      strokeWidth={1.9}
                    />
                  </summary>
                  <p className="mt-2 max-w-prose text-sm text-ink-2">
                    {item.respuesta}
                  </p>
                </details>
              ))}
            </div>
          </details>
        </section>

        {/* CARGA DE CATÁLOGO --------------------------------------------- */}
        <section
          id="carga-catalogo"
          aria-labelledby="carga-catalogo-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <details
            data-carga-plegable="true"
            className="rounded-lg border border-line bg-surface/50"
          >
            <summary className="focus-ring flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-4 rounded-lg px-4 py-3 sm:px-5">
              <span className="min-w-0">
                <span
                  id="carga-catalogo-titulo"
                  className="block text-sm font-semibold text-ink"
                >
                  ¿Preferís que lo carguemos nosotros?
                </span>
                <span className="block text-xs font-normal text-ink-2">
                  Servicio de carga a cotizar · remoto o con visita
                </span>
              </span>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-ink-2"
                strokeWidth={1.9}
              />
            </summary>
            <div className="border-t border-line px-4 py-4 sm:px-5">
              <p className="max-w-3xl text-sm text-ink-2">
                La carga y el armado de catálogo se cotizan aparte: se hacen de
                forma remota o con visita al local, según el volumen de
                productos y la ubicación. Podés enviar fotos, Excel o CSV; el
                equipo revisa el material y te pasa un presupuesto antes de
                empezar. No está incluido en el plan ni tiene un precio fijo en
                la app.
              </p>
              <div className="mt-3">
                <SolicitudCatalogoModal />
              </div>
            </div>
          </details>
        </section>

        {/* VIDEO ---------------------------------------------------------- */}
        {videos.length > 0 ? (
          <section
            id="video"
            aria-labelledby="video-titulo"
            className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
          >
            <div className="grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-12">
              <div>
                <h2
                  id="video-titulo"
                  className="font-display text-title text-ink sm:text-[2.1rem]"
                >
                  Conocé la app en 2 minutos.
                </h2>
                <p className="mt-3 max-w-prose text-sm text-ink-2">
                  La dueña muestra cómo publica, comparte el catálogo, cobra y
                  cierra la caja. También vas a ver el acceso por roles, la
                  Bóveda y el soporte auditado. Sin sonido obligatorio: podés
                  mirarlo con los subtítulos.
                </p>
                <Link
                  href={registroHref}
                  className={cn(
                    buttonVariants({ variant: "outline", size: "md" }),
                    "mt-5 gap-2",
                  )}
                >
                  Empezar gratis
                  <ArrowRight
                    aria-hidden="true"
                    className="h-4 w-4"
                    strokeWidth={1.9}
                  />
                </Link>
              </div>
              <VideoYouTubeTabs
                videos={videos}
                titulo="Cómo funciona GADU Control"
              />
            </div>
          </section>
        ) : null}

        {/* DEMO ----------------------------------------------------------- */}
        <section
          id="demo"
          aria-labelledby="demo-titulo"
          className="mt-8 overflow-hidden rounded-lg border border-accent/30 bg-accent p-5 text-surface sm:mt-10 sm:p-7 lg:mt-14"
        >
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h2
                id="demo-titulo"
                className="font-display text-title text-surface sm:text-[2.1rem]"
              >
                Probalo vos misma, sin crear cuenta.
              </h2>
              <p className="mt-2 max-w-prose text-sm text-accent-soft/90">
                Un recorrido corto por la libreta de un comercio: cobros del
                día, catálogo, equipo y cierre de caja.
              </p>
            </div>
            <Link
              href={demoHref}
              className={cn(
                buttonVariants({ variant: "secondary", size: "lg" }),
                "w-full shrink-0 gap-2 bg-surface text-accent hover:bg-surface-2 sm:w-auto",
              )}
            >
              Ver demo interactiva
              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.9}
              />
            </Link>
          </div>
        </section>

        {/* FOOTER --------------------------------------------------------- */}
        <footer className="mt-8 border-t border-line pt-5 sm:mt-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-ink-2">
              <LogoGadu alt="" className="h-7 w-auto" />
              <span className="text-xs font-semibold">GADU Control</span>
            </div>

            <nav
              aria-label="Enlaces del sitio"
              className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm"
            >
              <Link
                href={hrefConOrigen("/terminos")}
                className="focus-ring inline-flex min-h-[44px] items-center rounded-md text-ink-2 hover:text-ink"
              >
                Términos
              </Link>
              <Link
                href={hrefConOrigen("/privacidad")}
                className="focus-ring inline-flex min-h-[44px] items-center rounded-md text-ink-2 hover:text-ink"
              >
                Privacidad
              </Link>
              <Link
                href={hrefConOrigen("/cookies")}
                className="focus-ring inline-flex min-h-[44px] items-center rounded-md text-ink-2 hover:text-ink"
              >
                Cookies
              </Link>
              <Link
                href={hrefConOrigen("/aviso-legal")}
                className="focus-ring inline-flex min-h-[44px] items-center rounded-md text-ink-2 hover:text-ink"
              >
                Aviso legal
              </Link>
              {MARCA.turnosUrl ? (
                <a
                  href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-ring inline-flex min-h-[44px] items-center rounded-md text-ink-2 hover:text-ink"
                >
                  GADU Turnos
                </a>
              ) : null}
              <Link
                href={loginHref}
                className="focus-ring inline-flex min-h-[44px] items-center rounded-md font-semibold text-accent hover:underline"
              >
                Iniciar sesión
              </Link>
            </nav>
          </div>
          <p className="mt-4 flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
            <ReceiptText aria-hidden="true" className="h-3.5 w-3.5" />
            © {new Date().getFullYear()} GADU Control. Hecho para negocios
            de verdad.
          </p>
        </footer>
      </div>
    </div>
  );
}
