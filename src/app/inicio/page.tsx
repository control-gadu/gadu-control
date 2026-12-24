import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronDown,
  Home,
  LockKeyhole,
  Package,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  Users,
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

const MOMENTOS: ReadonlyArray<{
  numero: string;
  titulo: string;
  texto: string;
}> = [
  {
    numero: "01",
    titulo: "Organizá catálogo y stock",
    texto:
      "Cargá fotos, SKU, costo y plan de cuotas; si ya tenés una planilla, importá Excel o CSV. Sumá ofertas y combos por fecha y asigná stock a cada revendedora.",
  },
  {
    numero: "02",
    titulo: "Registrá ventas y cuotas",
    texto:
      "Cada integrante comparte su link y la venta queda atribuida a quien la trajo. Cargá la venta, las cuotas, los pagos y el recibo listo para mandar por WhatsApp.",
  },
  {
    numero: "03",
    titulo: "Mirá el stock y controlá el cierre",
    texto:
      "Consultá el stock en mano, registrá devoluciones y reponé unidades. Cerrá el día con diferencia, historial y una Bóveda que se bloquea sola.",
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
        "Sí, con la app ya abierta y la sesión local vigente: la libreta vive en el dispositivo y podés seguir viendo y cargando. El acceso offline se conserva hasta 7 días y las operaciones pendientes se sincronizan al volver la conexión; si cerraste la app, al volver a abrirla. Planes, soporte, administración y catálogo público necesitan internet. Los datos locales no están cifrados; en un dispositivo compartido, borrá los datos al terminar.",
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
        "Solo tu cuenta. Cada negocio ve únicamente su información y cada rol tiene permisos acotados. El acceso administrativo requiere un segundo factor y el soporte solo puede abrir una sesión temporal con tu aprobación, un código de un solo uso y auditoría.",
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
        "La conexión viaja cifrada y cada negocio está aislado; los roles limitan lo que cada persona puede ver. El acceso administrativo exige verificación en dos pasos. La copia local en IndexedDB no está cifrada: la Bóveda protege el acceso a la contabilidad con PIN/biometría, no cifra la base. Si compartís el dispositivo, cerrá sesión y borrá los datos locales.",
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
      <div className="overflow-hidden border border-line bg-surface">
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
          <p className="mt-1 truncate font-display text-h2 text-ink">
            Remera de algodón blanca
          </p>
        </div>
        <p className="shrink-0 text-right">
          <span className="amount block text-h2 text-ink">
            {formatMoney(24_900)}
          </span>
          <span className="text-sm font-semibold text-ink-2">Oferta · 3 cuotas</span>
        </p>
      </figcaption>
      <p className="mt-1 text-sm font-semibold text-ink-2">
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
            <span className="font-display text-h2 text-ink">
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
          className="grid gap-7 pt-6 sm:gap-8 sm:pt-8 lg:grid-cols-[minmax(0,55fr)_minmax(0,45fr)] lg:items-center lg:gap-12 lg:pt-12"
        >
          <div className="motion-safe:animate-rise">
            <h1
              id="hero-titulo"
              className="max-w-3xl font-display text-display text-ink text-balance"
            >
              Tu negocio, del catálogo al cierre de caja.
            </h1>
            <p className="mt-3 max-w-prose text-body text-ink-2">
              Dejá de buscar cuotas en el cuaderno, stock en WhatsApp y ventas
              en la planilla. GADU Control junta catálogo, cobros y cierre de
              caja en una libreta que vive en el celular. No reemplaza WhatsApp: lo ordena.
            </p>

            <div className="mt-5 flex flex-col gap-2 sm:flex-row">
              <BotonPrincipal href={registroHref}>
                Crear mi cuenta gratis
              </BotonPrincipal>
              <Link
                href={demoHref}
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "w-full gap-2 sm:w-auto",
                )}
              >
                Ver demostración
              </Link>
            </div>

            <p className="mt-2 max-w-prose text-sm text-ink-2">
              30 productos gratis + vista previa de tu web sin tarjeta ·{" "}
              Cobro directo entre vos y tu cliente.{" "}
              <a
                href="#precios"
                className="whitespace-nowrap font-semibold text-accent underline underline-offset-4"
              >
                Ver precios
              </a>
            </p>
          </div>

          <div className="motion-safe:animate-rise motion-safe:[animation-delay:120ms]">
            <HeroCatalogoImagen />
          </div>
        </section>

        <SelectorRubro origen={origen} />

        {/* ESCENAS COTIDIANAS -------------------------------------------- */}
        <section
          id="escenas"
          aria-labelledby="escenas-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="escenas-titulo"
              className="max-w-2xl font-display text-title text-ink"
            >
              El costo diario de no ordenar.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Cuatro escenas ilustrativas de un día en el mostrador. No son
              casos reales ni métricas.
            </p>
          </div>

          <ol className="mt-4 border-t border-line">
            <li className="grid gap-2 border-b border-line py-5 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-5">
              <p className="tabular font-display text-h2 font-semibold text-accent">
                09:20
              </p>
              <div>
                <h3 className="font-display text-h2 text-ink">
                  “¿Cuánto debo este mes?”
                </h3>
                <p className="mt-1 text-sm text-ink-2">
                  La cuota está en el cuaderno que quedó en el local.
                </p>
              </div>
              <p className="text-sm text-ink-2">
                <span className="font-semibold text-ink">Lo que cambia:</span>{" "}
                la ficha del cliente muestra fecha y saldo.
              </p>
            </li>

            <li className="grid gap-2 border-b border-line py-5 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-5">
              <p className="tabular font-display text-h2 font-semibold text-accent">
                12:10
              </p>
              <div>
                <h3 className="font-display text-h2 text-ink">
                  “¿Te queda stock?”
                </h3>
                <p className="mt-1 text-sm text-ink-2">
                  La respuesta está entre el depósito y el chat.
                </p>
              </div>
              <p className="text-sm text-ink-2">
                <span className="font-semibold text-ink">Lo que cambia:</span>{" "}
                el stock y la tenencia por revendedora quedan en el mismo lugar.
              </p>
            </li>

            <li className="grid gap-2 border-b border-line py-5 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-5">
              <p className="tabular font-display text-h2 font-semibold text-accent">
                17:30
              </p>
              <div>
                <h3 className="font-display text-h2 text-ink">
                  “¿Dónde quedó esa venta?”
                </h3>
                <p className="mt-1 text-sm text-ink-2">
                  El mensaje está; el detalle del pago no.
                </p>
              </div>
              <p className="text-sm text-ink-2">
                <span className="font-semibold text-ink">Lo que cambia:</span>{" "}
                la venta, las cuotas, los pagos y las devoluciones quedan en su
                ficha.
              </p>
            </li>

            <li className="grid gap-2 border-b border-line py-5 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-5">
              <p className="tabular font-display text-h2 font-semibold text-accent">
                20:10
              </p>
              <div>
                <h3 className="font-display text-h2 text-ink">
                  “El número no da.”
                </h3>
                <p className="mt-1 text-sm text-ink-2">
                  Sumás efectivo, transferencias y gastos, y no coincide.
                </p>
              </div>
              <p className="text-sm text-ink-2">
                <span className="font-semibold text-ink">Lo que cambia:</span>{" "}
                el cierre del día queda con diferencia, historial y una Bóveda
                bajo PIN.
              </p>
            </li>
          </ol>
        </section>

        {/* TRES MOMENTOS -------------------------------------------------- */}
        <section
          id="como-funciona"
          aria-labelledby="circuito-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="max-w-2xl">
            <h2
              id="circuito-titulo"
              className="font-display text-title text-ink"
            >
              Del catálogo al cierre, en el mismo lugar.
            </h2>
            <p className="mt-2 max-w-prose text-sm text-ink-2">
              Tres momentos de la libreta: ordenás lo que vendés, registrás lo
              que cobrás y mirás lo que queda.
            </p>
          </div>

          <ol className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            {MOMENTOS.map((momento) => (
              <li key={momento.numero} className="border-t border-line pt-3">
                <p className="tabular font-display text-h2 font-semibold text-accent">
                  {momento.numero}
                </p>
                <h3 className="mt-1 font-display text-h2 text-ink">
                  {momento.titulo}
                </h3>
                <p className="mt-1 text-sm text-ink-2">{momento.texto}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* PRODUCTO REAL: CAPTURAS DE LA DEMO ----------------------------- */}
        <section
          id="capturas"
          aria-labelledby="capturas-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="capturas-titulo"
              className="max-w-2xl font-display text-title text-ink"
            >
              Mirá la libreta por dentro.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Capturas actuales de la demo pública, con datos de ejemplo. No son
              datos de un comercio real.
            </p>
          </div>

          <div className="mt-4 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            <figure>
              <div className="overflow-hidden border border-line bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/inicio/capturas/demo-catalogo-390.png"
                  alt="Pantalla de la demo de GADU Control con el catálogo vivo y una oferta de ejemplo"
                  width={390}
                  height={844}
                  decoding="async"
                  className="h-auto w-full"
                />
              </div>
              <figcaption className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line pt-2">
                <span className="font-semibold text-ink">Catálogo vivo</span>
                <span className="text-sm text-ink-2">
                  Ejemplo · datos ficticios
                </span>
              </figcaption>
            </figure>

            <figure className="lg:mt-8">
              <div className="overflow-hidden border border-line bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/inicio/capturas/demo-ventas-390.png"
                  alt="Pantalla de Ventas de la demo de GADU Control con totales y tabla de ejemplo"
                  width={390}
                  height={844}
                  decoding="async"
                  className="h-auto w-full"
                />
              </div>
              <figcaption className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line pt-2">
                <span className="font-semibold text-ink">Ventas y cuotas</span>
                <span className="text-sm text-ink-2">
                  Ejemplo · datos ficticios
                </span>
              </figcaption>
            </figure>

            <figure className="lg:mt-16">
              <div className="overflow-hidden border border-line bg-surface">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/inicio/capturas/demo-caja-390.png"
                  alt="Pantalla de Caja de la demo de GADU Control con un cierre de ejemplo"
                  width={390}
                  height={844}
                  decoding="async"
                  className="h-auto w-full"
                />
              </div>
              <figcaption className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line pt-2">
                <span className="font-semibold text-ink">Caja</span>
                <span className="text-sm text-ink-2">
                  Ejemplo · datos ficticios
                </span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* SEGURIDAD Y SOPORTE ------------------------------------------ */}
        <section
          id="seguridad"
          aria-labelledby="seguridad-titulo"
          className="mt-8 bg-ink px-5 py-6 text-paper sm:mt-10 sm:px-8 sm:py-7 lg:mt-14 lg:px-10 lg:py-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="seguridad-titulo"
              className="max-w-2xl font-display text-title text-paper"
            >
              La libreta también es una caja fuerte.
            </h2>
            <p className="max-w-sm text-sm text-paper/75">
              Seguridad de sesiones, roles y soporte explicada sin letra chica.
            </p>
          </div>

          <ul
            aria-label="Prueba real verificable"
            className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-paper/80"
          >
            {PRUEBAS_HERO.map((prueba) => (
              <li key={prueba} className="flex items-center gap-1.5">
                <Check
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0"
                  strokeWidth={2}
                />
                {prueba}
              </li>
            ))}
          </ul>

          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <article className="border-t border-paper/25 pt-3">
              <ShieldCheck
                aria-hidden="true"
                className="h-5 w-5 text-paper"
                strokeWidth={1.75}
              />
              <h3 className="mt-2 font-display text-h2 text-paper">
                Cada negocio, aislado
              </h3>
              <p className="mt-1.5 text-sm text-paper/75">
                Cada negocio ve solo lo suyo: la dueña, la empleada y la
                revendedora acceden únicamente a lo que les corresponde. El
                costo y la caja quedan reservados a quien administra.
              </p>
            </article>

            <article className="border-t border-paper/25 pt-3">
              <LockKeyhole
                aria-hidden="true"
                className="h-5 w-5 text-paper"
                strokeWidth={1.75}
              />
              <h3 className="mt-2 font-display text-h2 text-paper">
                Acceso administrativo con verificación en dos pasos
              </h3>
              <p className="mt-1.5 text-sm text-paper/75">
                Además de la sesión habitual hace falta un segundo factor para
                tocar cuentas o auditoría. Una sesión común no alcanza.
              </p>
            </article>

            <article className="border-t border-paper/25 pt-3">
              <Users
                aria-hidden="true"
                className="h-5 w-5 text-paper"
                strokeWidth={1.75}
              />
              <h3 className="mt-2 font-display text-h2 text-paper">
                Soporte que deja rastro
              </h3>
              <p className="mt-1.5 text-sm text-paper/75">
                La dueña aprueba, genera un código de un solo uso y el soporte
                entra 15 minutos, hoy solo en escritura. Queda en “Registro de
                Accesos”; al salir se cierra la sesión y el superadmin vuelve a
                autenticarse.
              </p>
            </article>
          </div>

          <p className="mt-5 border-t border-paper/20 pt-3 text-sm text-paper/75">
            La conexión entre GADU Control y GADU Turnos es un canal firmado
            entre apps. Una sesión vencida no abre el panel privado, tampoco en
            la navegación interna de la app.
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
              className="max-w-2xl font-display text-title text-ink"
            >
              La mercadería no se pierde de vista.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Stock en consignación por revendedora y devoluciones que dejan
              rastro, sin planillas paralelas.
            </p>
          </div>

          <div className="mt-4 divide-y divide-line border-t border-line">
            <article className="grid gap-2 py-5 sm:grid-cols-[1.75rem_minmax(0,1fr)] sm:gap-4">
              <Package
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 text-accent"
                strokeWidth={1.75}
              />
              <div className="min-w-0">
                <h3 className="font-display text-h2 text-ink">
                  Stock en mano: entregás unidades, no el control.
                </h3>
                <p className="mt-1.5 max-w-prose text-sm text-ink-2">
                  Asigná stock a cada revendedora y mirá cuánto tiene en mano.
                  Cuando vende, se descuenta del total y de su tenencia; lo que no
                  vendió vuelve al depósito. La dueña lo ve en un solo informe.
                </p>

                <div className="mt-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-ink">
                      Perfume Ámbar
                    </p>
                    <Badge stamp tone="amber" tilt>
                      Ejemplo
                    </Badge>
                  </div>
                  <dl className="mt-2 grid grid-cols-3 divide-x divide-line border-y border-line text-center">
                    {[
                      ["Total", "10"],
                      ["En mano", "5"],
                      ["Disponible", "5"],
                    ].map(([etiqueta, valor]) => (
                      <div key={etiqueta} className="px-2 py-2">
                        <dt className="text-sm font-semibold text-ink-2">
                          {etiqueta}
                        </dt>
                        <dd className="tabular mt-0.5 font-display text-h2 text-ink">
                          {valor}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-2 text-sm text-ink-2">
                    En mano: Ana 2 · Bea 3. El resto queda en el depósito.
                  </p>
                </div>

                <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-accent">
                  <Check
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={2}
                  />
                  Entregar no cambia el stock total: lo reparte.
                </p>
              </div>
            </article>

            <article className="grid gap-2 py-5 sm:grid-cols-[1.75rem_minmax(0,1fr)] sm:gap-4">
              <RotateCcw
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 text-accent"
                strokeWidth={1.75}
              />
              <div className="min-w-0">
                <h3 className="font-display text-h2 text-ink">
                  Devoluciones: la venta no se borra, queda el rastro.
                </h3>
                <p className="mt-1.5 text-sm text-ink-2">
                  Devolución total o parcial por producto, con motivo, fecha y
                  autor. El stock vuelve y, si el producto estaba visible, reaparece
                  en el catálogo. La venta, las cuotas y los pagos quedan como
                  historial.
                </p>

                <div className="mt-3 border-y border-line py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold uppercase tracking-[0.1em] text-ink-2">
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
                  <p className="text-sm text-ink-2">Motivo: no era el talle</p>
                  <p className="mt-2 border-t border-line pt-2 text-sm font-semibold text-accent">
                    Stock +1 · la venta y sus pagos siguen ahí
                  </p>
                </div>

                <p className="mt-3 text-sm text-ink-2">
                  Queda en el informe de Devoluciones de la dueña.
                </p>
              </div>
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
              className="max-w-2xl font-display text-title text-ink"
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
          <div className="mt-4 hidden border-t border-line md:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Capacidades por rol: dueña/o, empleada/o y revendedora/or
              </caption>
              <thead>
                <tr className="border-y border-line">
                  <th
                    scope="col"
                    className="w-[38%] px-4 py-3 text-sm font-semibold uppercase tracking-[0.12em] text-ink-2"
                  >
                    Capacidad
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-sm font-semibold uppercase tracking-[0.12em] text-ink-2"
                  >
                    Dueña/o
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-sm font-semibold uppercase tracking-[0.12em] text-ink-2"
                  >
                    Empleada/o
                  </th>
                  <th
                    scope="col"
                    className="px-4 py-3 text-sm font-semibold uppercase tracking-[0.12em] text-ink-2"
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
          <div className="mt-4 divide-y divide-line border-t border-line md:hidden">
            {(
              [
                ["Dueña/o", "duena"],
                ["Empleada/o", "empleada"],
                ["Revendedora/or", "revendedora"],
              ] as const
            ).map(([rol, clave]) => (
              <article
                key={rol}
                className="py-4"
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

        {/* OBJECIONES ----------------------------------------------------- */}
        <section
          id="objeciones"
          aria-labelledby="objeciones-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="objeciones-titulo"
              className="max-w-2xl font-display text-title text-ink"
            >
              Cuatro dudas, respondidas antes de decidir.
            </h2>
            <p className="max-w-sm text-sm text-ink-2">
              Lo que pasa con la señal, WhatsApp, tu plan y la carga del catálogo.
            </p>
          </div>

          <div className="mt-4 divide-y divide-line border-t border-line">
            <article className="grid gap-2 py-5 sm:grid-cols-[2rem_minmax(0,1fr)] sm:gap-4">
              <p className="tabular font-display text-h2 font-semibold text-accent">
                01
              </p>
              <div className="min-w-0">
                <h3 className="font-display text-h2 text-ink">
                  ¿Y si me quedo sin señal?
                </h3>
                <p className="mt-1.5 max-w-prose text-sm text-ink-2">
                  La app se instala desde el navegador. Con la app ya abierta y
                  la sesión local vigente, podés consultar y cargar en clientes,
                  ventas, productos, rendimiento, cuenta y perfil sin internet.
                  El acceso offline dura hasta 7 días y las operaciones pendientes
                  se envían al volver la conexión; si cerraste la app, se
                  sincronizan al volver a abrirla. Planes, soporte, administración
                  y catálogo público necesitan internet. Los datos locales no están
                  cifrados: en un equipo compartido, cerrá sesión y borrá los datos
                  del dispositivo.
                </p>
              </div>
            </article>

            <article className="grid gap-2 py-5 sm:grid-cols-[2rem_minmax(0,1fr)] sm:gap-4">
              <p className="tabular font-display text-h2 font-semibold text-accent">
                02
              </p>
              <div className="min-w-0">
                <h3 className="font-display text-h2 text-ink">
                  ¿Esto reemplaza mi WhatsApp?
                </h3>
                <p className="mt-1.5 max-w-prose text-sm text-ink-2">
                  No: GADU no lee tu WhatsApp ni responde por vos. Ordena el link:
                  tu cliente elige en tu catálogo, arma su consulta y te llega el
                  mensaje. Si cada integrante comparte su propio link, la venta
                  queda atribuida a quien la trajo. La conversación sigue siendo
                  tuya y ocurre en WhatsApp.
                </p>
              </div>
            </article>

            <article className="grid gap-2 py-5 sm:grid-cols-[2rem_minmax(0,1fr)] sm:gap-4">
              <p className="tabular font-display text-h2 font-semibold text-accent">
                03
              </p>
              <div className="min-w-0">
                <h3 className="font-display text-h2 text-ink">
                  ¿Qué pasa si no renuevo, bajo o pauso?
                </h3>
                <p className="mt-1.5 max-w-prose text-sm text-ink-2">
                  No hay una pausa autogestionada: el pago es por período y, si
                  no renovás, el plan vence; la landing deja de servirse y la app
                  te pide regularizar, pero tus datos no se borran. Si un
                  administrador te pasa de un plan pago a Freemium, la landing se
                  despublica y los productos por encima de 30 se pausan sin
                  borrarse. Al volver a Pro o Premium se reactivan hasta el cupo
                  nuevo. Bajar de Premium a Pro no se hace desde el pago: lo
                  gestiona un administrador.
                </p>
              </div>
            </article>

            <details
              data-carga-plegable="true"
              id="carga-catalogo"
              aria-labelledby="carga-catalogo-titulo"
              className="group"
            >
              <summary className="focus-ring flex cursor-pointer list-none items-start justify-between gap-4 py-5">
                <span className="grid flex-1 gap-2 sm:grid-cols-[2rem_minmax(0,1fr)] sm:gap-4">
                  <span className="tabular font-display text-h2 font-semibold text-accent">
                    04
                  </span>
                  <span className="min-w-0">
                    <span
                      id="carga-catalogo-titulo"
                      className="block font-display text-h2 text-ink"
                    >
                      ¿Preferís que lo carguemos nosotros?
                    </span>
                    <span className="mt-1.5 block max-w-prose text-sm font-normal text-ink-2">
                      Es opcional y se cotiza aparte: remota o con visita al
                      local, según cantidad y ubicación. No tiene precio fijo ni
                      plazo prometido en la app.
                    </span>
                  </span>
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-ink-2 transition-transform duration-[var(--dur)] ease-paper group-open:rotate-180 motion-reduce:transition-none"
                  strokeWidth={1.9}
                />
              </summary>
              <div className="border-t border-line pb-4 pt-4">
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
          </div>

          <div className="mt-4 grid gap-2 border-t border-line pt-4 text-sm text-ink-2 sm:grid-cols-2">
            <p>
              Cada negocio, por separado: tus clientes, tus ventas y tus números
              no se mezclan con los de otro local.
            </p>
            <p>
              Tus datos no quedan encerrados: podés exportar el catálogo a Excel
              o CSV cuando quieras.
            </p>
          </div>
        </section>
        {/* FREEMIUM ------------------------------------------------------ */}
        <section
          id="freemium"
          aria-labelledby="freemium-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div>
            <h2
              id="freemium-titulo"
              className="max-w-2xl font-display text-title text-ink"
            >
              Plan Freemium: empezá gratis, para siempre.
            </h2>
            <p className="mt-2 max-w-prose text-sm text-ink-2">
              Sin tarjeta y sin vencimiento. El Plan Freemium incluye 30
              productos, 1 empleado y 1 revendedor.
            </p>
            <p className="mt-2 max-w-prose text-sm text-ink-2">
              Cuando necesites más, pasá a Pro o Premium y desbloqueá la
              landing publicada con QR, más productos y más equipo.
            </p>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-sm text-ink-2">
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
            <p className="mt-4 border-t border-line pt-3 text-sm text-ink-2">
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
        </section>
        {/* TARIFARIO ------------------------------------------------------ */}
        <section
          id="precios"
          aria-labelledby="precios-titulo"
          className="mt-8 border-t border-line pt-5 sm:mt-10 sm:pt-7 lg:mt-14 lg:pt-10"
        >
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2
              id="precios-titulo"
              className="max-w-2xl font-display text-title text-ink"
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

          <p className="mt-5 text-sm text-ink-2">
            Precio por negocio (una dueña), no por persona. Los límites cuentan
            personas activas del equipo. Facturado en pesos; la referencia en
            dólares es al tipo de cambio del día. La duración indicada en cada
            plan corresponde a un período mensual.
          </p>

          <details
            data-web-base="true"
            className="mt-5 border-y border-line"
          >
            <summary className="focus-ring flex min-h-[48px] cursor-pointer list-none items-center justify-between gap-4 py-3 text-sm font-semibold text-ink">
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
            <p className="border-t border-line pb-4 pt-3 text-sm text-ink-2">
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
            className="font-display text-title text-ink"
          >
            Lo que suelen preguntar antes de empezar.
          </h2>

          <details
            data-faq-plegable="true"
            className="mt-4 border-y border-line"
          >
            <summary className="focus-ring flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-4 py-3 text-sm font-semibold text-ink">
              <span>Ver las {preguntas.length} preguntas frecuentes</span>
              <ChevronDown
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-ink-2"
                strokeWidth={1.9}
              />
            </summary>
            <div className="border-t border-line pb-1">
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

        {/* ECOSISTEMA GADU — referencia secundaria ------------------------ */}
        {MARCA.turnosUrl ? (
          <section
            aria-labelledby="ecosistema-titulo"
            className="mt-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 border-t border-line pt-4"
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <h2
                id="ecosistema-titulo"
                className="font-display text-h2 text-ink"
              >
                Ecosistema GADU
              </h2>
              <p className="text-sm text-ink-2">
                Control y Turnos, conectados. Cada uno con sus datos y accesos.
              </p>
            </div>
            <a
              href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-accent underline-offset-4 hover:underline"
            >
              <CalendarCheck
                aria-hidden="true"
                className="h-4 w-4"
                strokeWidth={1.75}
              />
              Conocer GADU Turnos
              <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </a>
          </section>
        ) : null}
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
                  className="font-display text-title text-ink"
                >
                  Conocé la app en 2 minutos.
                </h2>
                <p className="mt-3 max-w-prose text-sm text-ink-2">
                  La dueña muestra cómo publica, comparte el catálogo, cobra y
                  cierra la caja. También vas a ver el acceso por roles, la
                  Bóveda y el soporte auditado. Sin sonido obligatorio: podés
                  mirarlo con los subtítulos.
                </p>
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
          className="mt-8 bg-accent px-5 py-6 text-surface sm:mt-10 sm:px-8 sm:py-7 lg:mt-14 lg:px-10"
        >
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h2
                id="demo-titulo"
                className="font-display text-title text-surface"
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
              className="focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-2 self-start text-sm font-semibold text-surface underline underline-offset-4 hover:text-surface-2 lg:self-auto"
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

        {/* CIERRE ---------------------------------------------------------- */}
        <section
          id="cierre"
          aria-labelledby="cierre-titulo"
          className="mt-8 border-t-2 border-ink pt-6 sm:mt-10 lg:mt-14"
        >
          <h2
            id="cierre-titulo"
            className="max-w-2xl font-display text-title text-ink"
          >
            Llevá tu catálogo, tus cuotas y tu caja a una sola libreta.
          </h2>
          <p className="mt-2 max-w-prose text-sm text-ink-2">
            Creá tu cuenta gratis y empezá con 30 productos, un empleado y un
            revendedor. Sin tarjeta.
          </p>
          <div className="mt-5">
            <BotonPrincipal href={registroHref}>
              Crear mi cuenta gratis
            </BotonPrincipal>
          </div>
        </section>

        {/* FOOTER --------------------------------------------------------- */}
        <footer className="mt-8 border-t border-line pt-5 sm:mt-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-ink-2">
              <LogoGadu alt="" className="h-7 w-auto" />
              <span className="text-sm font-semibold">GADU Control</span>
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
          <p className="mt-4 flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
            <ReceiptText aria-hidden="true" className="h-3.5 w-3.5" />
            © {new Date().getFullYear()} GADU Control. Hecho para negocios
            de verdad.
          </p>
        </footer>
      </div>
    </div>
  );
}
