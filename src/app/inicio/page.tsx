import type { Metadata } from "next";
import Image from "next/image";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
} from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { DemoPagoInicio } from "@/components/landing/demo-pago-inicio";
import { InicioAcceso } from "@/components/landing/inicio-acceso";
import { MenuMovilInicio } from "@/components/landing/menu-movil-inicio";
import { SolicitudCatalogoModal } from "@/components/landing/solicitud-catalogo-modal";
import { destinoDeIngreso } from "@/lib/authRoutes";
import { cargarContadorPro } from "@/lib/contadorProServidor";
import { DEMO_CAJA } from "@/lib/demoData";
import { displayFont, sansFont } from "@/lib/fonts";
import { formatMoney } from "@/lib/format";
import { crearFaqJsonLd, serializarJsonLd } from "@/lib/inicioJsonLd";
import { cargarPlanesLanding, cargarVideosLanding } from "@/lib/landingCache";
import { MARCA, urlPublica } from "@/lib/marca";
import { precioMensualPro } from "@/lib/planProLanding";
import { combinarPlanes, type PlanComercial } from "@/lib/planesComerciales";
import { normalizarCodigoReferidoNegocio } from "@/lib/referidoNegocio";
import {
  etiquetaOrigen,
  normalizarOrigenGadu,
  origenDeBusqueda,
  rutaConOrigen,
  urlTurnosDesdeControl,
} from "@/lib/turnosContexto";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "GADU Control | Cerrá la caja. Dormí tranquilo.",
  description:
    "Catálogo, cuotas, stock y caja en una sola libreta digital. Empezá gratis, cobrá directo a tu cliente y hacé que tu negocio deje de depender de cuadernos y chats.",
  alternates: { canonical: "/inicio" },
  openGraph: {
    title: "GADU Control | Cerrá la caja. Dormí tranquilo.",
    description:
      "Tu catálogo, tus cuotas, tu stock y tu caja en un solo lugar. Empezá gratis y cobrá directo a tu cliente.",
    type: "website",
    siteName: "GADU Control",
    locale: "es_AR",
    images: [
      {
        url: urlPublica(MARCA.logoCompartir),
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: "GADU Control — cerrá la caja, dormí tranquilo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "GADU Control | Cerrá la caja. Dormí tranquilo.",
    description:
      "Catálogo, cuotas, stock y caja en una sola libreta digital. Empezá gratis y cobrá directo.",
    images: [urlPublica(MARCA.logoCompartir)],
  },
};

/**
 * Los planes y el video se leen en cada request: si Superadmin cambia un plan
 * o el video, la próxima visita ya lo ve. Sin caché estática de la landing.
 */
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const PANTALLAS = [
  {
    id: "catalogo",
    numero: "01",
    titulo: "Catálogo vivo",
    detalle:
      "Productos, ofertas y temporada con la foto y el precio a la vista. Tu cliente elige y te llega la consulta.",
    src: "/inicio/capturas/demo-catalogo-390x520.png",
    alt: "Pantalla real del catálogo vivo de la demo: productos, ofertas y temporada.",
  },
  {
    id: "ventas",
    numero: "02",
    titulo: "Ventas del día",
    detalle:
      "Cada venta con su total y estado, del día y del historial. Sabés qué se vendió y qué falta cobrar.",
    src: "/inicio/capturas/demo-ventas-390x520.png",
    alt: "Pantalla real de ventas de la demo: ventas del día, operaciones y estados de pago.",
  },
  {
    id: "caja",
    numero: "03",
    titulo: "Cierre de caja",
    detalle:
      "Saldo del día, efectivo, transferencias y diferencia. El cierre deja de ser una cuenta mental.",
    src: "/inicio/capturas/demo-caja-390x520.png",
    alt: "Pantalla real de caja de la demo: saldo del día, efectivo, transferencias y diferencia.",
  },
] as const;

function Etiqueta({
  children,
  claro = false,
}: {
  children: ReactNode;
  claro?: boolean;
}) {
  return (
    <p
      className={cn(
        "inline-flex items-center gap-2.5 font-sans text-[0.72rem] font-bold uppercase tracking-[0.16em]",
        claro ? "text-[#c9a45c]" : "text-[#0f2e26]",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "h-px w-5 shrink-0",
          claro ? "bg-[#c9a45c]" : "bg-[#0f2e26]",
        )}
      />
      {children}
    </p>
  );
}

function Boton({
  href,
  children,
  tono = "principal",
  className,
}: {
  href: string;
  children: ReactNode;
  tono?: "principal" | "oscuro" | "claro" | "ambar" | "contorno" | "lima";
  className?: string;
}) {
  const estilos = {
    principal:
      "bg-[#0f2e26] text-[#ffffff] shadow-[0_3px_0_#0b1311] hover:bg-[#184237]",
    oscuro:
      "bg-[#121f1a] text-[#ffffff] shadow-[0_3px_0_#0b1311] hover:bg-[#184237]",
    claro:
      "bg-[#ffffff] text-[#184237] shadow-[0_3px_0_#7a827a] hover:bg-[#f7f6f2]",
    ambar:
      "border border-[#8a5a0b]/20 bg-[#f3ebd9] text-[#121f1a] hover:bg-[#e8d9ba]",
    lima:
      "bg-[#c9a45c] text-[#121f1a] shadow-[0_3px_0_#07100d] hover:bg-[#f7f6f2]",
    contorno:
      "border border-[#7a827a] bg-transparent text-[#121f1a] hover:border-[#0f2e26] hover:bg-[#ffffff] hover:text-[#184237]",
  }[tono];
  return (
    <Link
      href={href}
      className={cn(
        "focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[10px] px-5 py-3 text-sm font-bold transition duration-200 hover:-translate-y-0.5 active:translate-y-0 active:shadow-none motion-reduce:transition-none motion-reduce:hover:translate-y-0",
        estilos,
        className,
      )}
    >
      {children}
    </Link>
  );
}

function primerValor(valor: string | string[] | undefined): string | null {
  if (Array.isArray(valor)) return valor[0] ?? null;
  return valor ?? null;
}


function preguntasComerciales(
  planes: readonly PlanComercial[],
): ReadonlyArray<{ pregunta: string; respuesta: string }> {
  const gratis = planes.find((plan) => plan.id === "freemium") ?? planes[0];
  const pro = planes.find((plan) => plan.id === "pro") ?? planes[1];
  const premium = planes.find((plan) => plan.id === "premium") ?? planes[2];

  const detallePlan = (plan: PlanComercial | undefined): string =>
    plan
      ? `${plan.limiteProductos} productos, ${plan.limiteEmpleados} empleada/o y ${plan.limiteRevendedores} revendedora/or`
      : "los topes vigentes del tarifario";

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
      pregunta: "¿GADU reemplaza mi WhatsApp?",
      respuesta:
        "No. GADU no lee tus mensajes ni responde por vos. Ordena el link: tu cliente elige en tu catálogo, arma su consulta y te llega el mensaje. Si cada integrante comparte su propio link, la venta queda atribuida a quien la trajo. La conversación sigue siendo tuya y ocurre en WhatsApp.",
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
      pregunta: "¿Qué pasa si no renuevo, bajo o pauso?",
      respuesta:
        "No hay una pausa autogestionada: el pago es por período y, si no renovás, el plan vence; la landing deja de servirse y la app te pide regularizar, pero tus datos no se borran. Si un administrador te pasa de un plan pago a Freemium, la landing se despublica y los productos por encima del tope de Freemium se pausan sin borrarse. Al volver a Pro o Premium se reactivan hasta el cupo nuevo. Bajar de Premium a Pro no se hace desde el pago: lo gestiona un administrador.",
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
/* Página                                                                    */
/* -------------------------------------------------------------------------- */

export default async function InicioPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const consulta = (await searchParams) ?? {};
  const nextBruto = primerValor(consulta.next);
  const origen =
    normalizarOrigenGadu(primerValor(consulta.origen)) ??
    origenDeBusqueda(nextBruto ?? "");
  const destinoNext = nextBruto ? destinoDeIngreso(nextBruto) : null;
  const nextSeguro =
    destinoNext && destinoNext !== "/" ? destinoNext : null;
  const ref = normalizarCodigoReferidoNegocio(primerValor(consulta.ref));

  const hrefConOrigen = (ruta: string) =>
    (origen && rutaConOrigen(ruta, origen)) || ruta;
  const contexto = new URLSearchParams();
  if (origen) contexto.set("origen", origen);
  if (nextSeguro) contexto.set("next", nextSeguro);
  if (ref) contexto.set("ref", ref);
  const contextoQuery = contexto.toString();
  const hrefConContexto = (ruta: string) => {
    if (!contextoQuery) return ruta;
    const [camino, hash] = ruta.split("#");
    const separador = camino.includes("?") ? "&" : "?";
    return `${camino}${separador}${contextoQuery}${hash ? `#${hash}` : ""}`;
  };

  const inicioHref = hrefConOrigen("/inicio");
  const loginHref = hrefConContexto("/login");
  const registroHref = hrefConContexto("/registro");
  const demoHref = hrefConContexto("/demo");
  const suscripcionHref = hrefConContexto("/suscripcion#codigo-prepago");
  const suscripcionPanelHref = hrefConContexto("/suscripcion");

  const [planesNube, , contador] = await Promise.all([
    cargarPlanesLanding(),
    cargarVideosLanding(),
    cargarContadorPro(),
  ]);
  const planes = combinarPlanes(planesNube);
  const planPro = planes.find((plan) => plan.id === "pro");
  const precioPro = planPro ? precioMensualPro(contador, planPro) : null;
  const precioProTexto = planPro
    ? formatMoney(precioPro ?? planPro.precioArs)
    : null;
  const preguntas = preguntasComerciales(planes);
  const faqJsonLd = serializarJsonLd(crearFaqJsonLd(preguntas));

  return (
    <div
      data-bullion-publico="true"
      className={cn(
        displayFont.variable,
        sansFont.variable,
        "min-h-dvh overflow-x-clip bg-[#f7f6f2] font-sans text-[16px] leading-[1.6] text-[#121f1a]",
      )}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: faqJsonLd }}
      />

      <header className="sticky top-0 z-40 border-b border-[#f7f6f2]/10 bg-[#0b1311]/95 backdrop-blur-md">
        <div className="mx-auto flex h-[66px] w-[min(1200px,calc(100%-30px))] items-center justify-between gap-2 sm:w-[min(1200px,calc(100%-48px))] lg:h-[78px] lg:gap-4">
          <Link
            href="#inicio"
            className="focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-md"
            aria-label="GADU Control, ir al inicio"
          >
            <LogoGadu alt="" variant="noche" className="h-9 w-auto shrink-0" />
            <span className="whitespace-nowrap font-display text-[1.22rem] font-semibold leading-none tracking-[-0.02em] text-[#f7f6f2]">
              GADU{" "}
              <span className="font-sans text-[0.9rem] font-medium tracking-normal text-[#f7f6f2]/60">
                Control
              </span>
            </span>
          </Link>

          <nav
            aria-label="Navegación principal"
            className="hidden items-center gap-7 lg:flex"
          >
            <a
              href="#como-funciona"
              className="text-[0.9rem] font-semibold text-[#f7f6f2]/65 transition-colors hover:text-[#f7f6f2]"
            >
              Cómo funciona
            </a>
            <a
              href="#pantallas"
              className="text-[0.9rem] font-semibold text-[#f7f6f2]/65 transition-colors hover:text-[#f7f6f2]"
            >
              Pantallas
            </a>
            <a
              href="#demo"
              className="text-[0.9rem] font-semibold text-[#f7f6f2]/65 transition-colors hover:text-[#f7f6f2]"
            >
              Demo
            </a>
            <a
              href="#precios"
              className="text-[0.9rem] font-semibold text-[#f7f6f2]/65 transition-colors hover:text-[#f7f6f2]"
            >
              Precios
            </a>
            <a
              href="#preguntas"
              className="text-[0.9rem] font-semibold text-[#f7f6f2]/65 transition-colors hover:text-[#f7f6f2]"
            >
              Preguntas
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <InicioAcceso
              loginHref={loginHref}
              registroHref={registroHref}
              suscripcionHref={suscripcionPanelHref}
            />
            <MenuMovilInicio loginHref={loginHref} />
          </div>
        </div>
      </header>

      {etiquetaOrigen(origen) ? (
        <p
          role="status"
          className="border-b border-[#121f1a] bg-[#e3eae5] px-4 py-2 text-center text-sm font-semibold text-[#121f1a]"
        >
          {etiquetaOrigen(origen)}
          {origen === "turnos" && MARCA.turnosUrl ? (
            <>
              {" · "}
              <a
                href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                className="underline underline-offset-4"
              >
                Volver a GADU Turnos
              </a>
            </>
          ) : null}
        </p>
      ) : null}

      <main id="inicio">
        <section className="relative overflow-hidden bg-[#0b1311] text-[#f7f6f2]">
          <div aria-hidden="true" className="pointer-events-none absolute -right-44 -top-56 h-[680px] w-[680px] rounded-full border border-[#c9a45c]/25" />
          <div aria-hidden="true" className="pointer-events-none absolute -right-25 -top-35 h-[490px] w-[490px] rounded-full border border-[#c9a45c]/15" />
          <div className="relative mx-auto grid w-[min(1200px,calc(100%-30px))] gap-10 pb-24 pt-7 sm:w-[min(1200px,calc(100%-48px))] sm:gap-14 sm:pb-28 sm:pt-10 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:gap-10 lg:pb-36 lg:pt-14">
            <div className="relative z-10">
              <Etiqueta claro>Para el dueño que hace todo</Etiqueta>
              <h1
                id="hero-titulo"
                className="mt-4 max-w-[750px] font-display text-[clamp(2.8rem,6.1vw,5.7rem)] font-semibold leading-[0.9] tracking-[-0.05em] text-[#f7f6f2]"
              >
                Cerrá la caja.
                <span className="block text-[#c9a45c]">Dormí tranquilo.</span>
              </h1>
              <p className="mt-5 max-w-[390px] text-[1.06rem] leading-[1.48] text-[#f7f6f2]/72 sm:text-[1.18rem]">
                Ventas, cuotas y cobros en una sola libreta.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3 sm:gap-4">
                <Boton href={registroHref} tono="lima">
                  Crear mi cuenta gratis{" "}
                  <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </Boton>
                <Link
                  href={demoHref}
                  className="focus-ring inline-flex min-h-[48px] items-center justify-center gap-2 rounded-[10px] border border-[#f7f6f2]/30 px-5 py-3 text-sm font-bold text-[#f7f6f2] transition-colors hover:border-[#c9a45c] hover:text-[#c9a45c] motion-reduce:transition-none"
                >
                  Probar la demo{" "}
                  <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>

              <ul className="mt-6 flex max-w-[560px] flex-wrap gap-x-5 gap-y-2 text-[0.82rem] font-medium text-[#f7f6f2]/60">
                {[
                  "Gratis para empezar",
                  "0% comisión por venta",
                  "Cobro directo entre vos y tu cliente",
                  "Sin tarjeta",
                ].map((beneficio) => (
                  <li key={beneficio} className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-1 w-1 rounded-full bg-[#c9a45c]" />
                    {beneficio}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs font-medium text-[#f7f6f2]/45">
                No reemplaza WhatsApp: lo ordena.
              </p>
            </div>

            <div className="relative z-10 mx-auto w-full max-w-[520px] lg:justify-self-end">
              <div aria-hidden="true" className="pointer-events-none absolute -right-28 -top-24 hidden h-[440px] w-[440px] rounded-full border border-[#c9a45c]/25 sm:block" />
              <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-8 hidden h-[300px] w-[300px] rounded-full border border-[#c9a45c]/15 sm:block" />
              <div aria-hidden="true" className="absolute right-2 top-8 h-[360px] w-[310px] rotate-[-3deg] rounded-[4px] bg-[#9a7432] opacity-60 sm:right-6 sm:top-10 sm:h-[460px] sm:w-[330px]" />

              <div
                role="group"
                aria-label="Ticket de cierre de caja de ejemplo"
                className="relative mx-auto w-[min(100%,330px)] rotate-[2.4deg] rounded-[4px] bg-[#ffffff] p-5 text-[#121f1a] shadow-[0_32px_50px_-25px_rgba(0,0,0,0.7)] sm:w-[356px] sm:p-7"
              >
                <div className="flex items-center justify-between gap-3 border-b border-dashed border-[#7a827a] pb-4">
                  <span className="text-[0.62rem] font-bold uppercase leading-none tracking-[0.16em] text-[#46534c]">
                    Cierre de caja
                  </span>
                  <span className="rounded-full bg-[#c9a45c] px-2.5 py-1 text-[0.58rem] font-bold uppercase leading-none tracking-[0.1em] text-[#121f1a]">
                    En curso
                  </span>
                </div>
                <p className="mt-4 text-xs text-[#46534c]">
                  Couture Estudio · datos de ejemplo
                </p>
                <p className="mt-5 text-[0.65rem] font-bold uppercase tracking-[0.17em] text-[#46534c]">
                  Saldo esperado
                </p>
                <p className="mt-1 font-display text-[2.65rem] font-semibold leading-none tracking-[-0.045em] tabular-nums sm:text-[3.6rem]">
                  {formatMoney(DEMO_CAJA.saldo)}
                </p>

                <div className="my-5 h-px bg-[repeating-linear-gradient(90deg,#7a827a_0_3px,transparent_3px_6px)]" />

                <dl className="space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-[#46534c]">Ventas del día</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatMoney(DEMO_CAJA.ventasDelDia)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-[#46534c]">Gastos</dt>
                    <dd className="font-semibold tabular-nums">
                      − {formatMoney(DEMO_CAJA.gastos)}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#ddd8cc] pt-4">
                  <div>
                    <span className="block text-[0.65rem] font-bold uppercase leading-none tracking-[0.12em] text-[#46534c]">
                      Efectivo
                    </span>
                    <span className="mt-1.5 block font-display text-[1.25rem] font-semibold leading-none tabular-nums">
                      {formatMoney(DEMO_CAJA.efectivo)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[0.65rem] font-bold uppercase leading-none tracking-[0.12em] text-[#46534c]">
                      Transferencias
                    </span>
                    <span className="mt-1.5 block font-display text-[1.25rem] font-semibold leading-none tabular-nums">
                      {formatMoney(DEMO_CAJA.transferencias)}
                    </span>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-dashed border-[#7a827a] pt-3 text-[0.62rem] text-[#5f6b63]">
                  <span>Datos de ejemplo</span>
                  <span>{DEMO_CAJA.cierre}</span>
                </div>
              </div>

              <div className="absolute -bottom-2 right-3 z-10 rotate-[-6deg] rounded-[3px] bg-[#c9a45c] px-4 py-3 font-display text-[1.15rem] font-semibold leading-none tracking-[-0.025em] text-[#121f1a] shadow-[0_14px_24px_-14px_rgba(0,0,0,0.55)] sm:right-8 lg:right-0">
                Sin adivinar.
              </div>
            </div>
          </div>
        </section>

        <section
          id="como-funciona"
          className="relative z-10 -mt-7 scroll-mt-24 rounded-t-[30px] bg-[#f7f6f2] pb-10 pt-10 text-[#121f1a] sm:pt-14 lg:pb-12 lg:pt-16"
        >
          <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between lg:gap-10">
              <div>
                <Etiqueta>Tu día, en una sola vista</Etiqueta>
                <h2 className="mt-3 max-w-[760px] font-display text-[2.25rem] font-semibold leading-[0.94] tracking-[-0.045em] sm:text-[3rem] lg:text-[3.4rem]">
                  Lo que vendiste, quién te debe{" "}
                  <span className="text-[#0f2e26]">y cuánto te queda.</span>
                </h2>
              </div>
              <p className="max-w-[300px] text-sm leading-[1.55] text-[#46534c]">
                Sin abrir cinco planillas. Sin buscar la cuota entre chats.
              </p>
            </div>

            <div id="funciones" className="mt-8 grid border-y border-[#121f1a]/15 lg:grid-cols-3">
              {[
                {
                  number: "01",
                  title: "Todo vendido.",
                  text: "Catálogo, ofertas, cuotas y tu link de venta listo para compartir.",
                },
                {
                  number: "02",
                  title: "Todo cobrado.",
                  text: "Cada cuota, cada pago y cada saldo en su lugar.",
                },
                {
                  number: "03",
                  title: "Todo cuadrado.",
                  text: "Ventas, gastos y saldo del día en una sola caja.",
                },
              ].map((outcome) => (
                <article
                  key={outcome.number}
                  className="border-t border-[#121f1a]/12 py-6 first:border-t-0 lg:border-t-0 lg:border-l lg:px-7 lg:py-8 lg:first:border-l-0 lg:first:pl-0 lg:last:pr-0"
                >
                  <span className="font-display text-[1.25rem] font-semibold leading-none tracking-[-0.02em] text-[#0f2e26]">
                    {outcome.number}
                  </span>
                  <h3 className="mt-5 font-display text-[1.85rem] font-semibold leading-none tracking-[-0.03em] sm:text-[2rem]">
                    {outcome.title}
                  </h3>
                  <p className="mt-2.5 max-w-[240px] text-sm leading-[1.55] text-[#46534c]">
                    {outcome.text}
                  </p>
                </article>
              ))}
            </div>

            <div className="mt-7 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
              <p className="text-sm text-[#46534c]">
                <strong className="font-semibold text-[#121f1a]">Probalo por dentro.</strong>{" "}
                Dos minutos. Sin crear cuenta.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Boton href={demoHref} tono="principal">
                  Probar la demo{" "}
                  <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </Boton>
                <Boton href={registroHref} tono="contorno">
                  Crear mi cuenta gratis
                </Boton>
              </div>
            </div>
          </div>
        </section>

<section
          id="pantallas"
          aria-labelledby="pantallas-titulo"
          className="scroll-mt-24 border-y border-[#ddd8cc] bg-[#e3eae5] py-16 sm:py-20 lg:py-[96px]"
        >
          <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <div className="grid gap-5 lg:grid-cols-[0.92fr_1.08fr] lg:items-end lg:gap-16">
              <div>
                <Etiqueta>Pantallas reales, no maquetas</Etiqueta>
                <h2
                  id="pantallas-titulo"
                  className="mt-4 max-w-[560px] font-display text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.045em] text-[#121f1a] sm:text-[3.3rem] lg:text-[4rem]"
                >
                  Así se ve{" "}
                  <span className="text-[#0f2e26]">por dentro.</span>
                </h2>
              </div>
              <p className="max-w-[520px] text-[1.04rem] leading-[1.65] text-[#46534c] lg:justify-self-end">
                Capturas reales de la demo de GADU Control. Catálogo, ventas y
                caja: lo que ves es lo que usás.
              </p>
            </div>

            <div className="-mx-4 mt-10 flex snap-x snap-mandatory gap-5 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:pb-0">
              {PANTALLAS.map((pantalla) => (
                <figure
                  key={pantalla.id}
                  className="flex min-w-[78%] snap-center flex-col sm:min-w-[54%] lg:min-w-0"
                >
                  <div className="mx-auto w-full overflow-hidden rounded-[28px] border-[7px] border-[#121f1a] bg-[#121f1a] shadow-[0_24px_48px_-28px_rgba(25,23,18,0.6)]">
                    <Image
                      src={pantalla.src}
                      alt={pantalla.alt}
                      width={390}
                      height={520}
                      loading="eager"
                      sizes="(min-width: 1024px) 320px, (min-width: 640px) 250px, 78vw"
                      className="h-auto w-full"
                    />
                  </div>
                  <figcaption className="mt-4 flex items-start gap-3">
                    <span className="pt-0.5 font-display text-[1.15rem] font-semibold leading-none text-[#8a5a0b]">
                      {pantalla.numero}
                    </span>
                    <div>
                      <h3 className="font-display text-[1.3rem] font-semibold leading-tight text-[#121f1a]">
                        {pantalla.titulo}
                      </h3>
                      <p className="mt-1 text-sm leading-[1.55] text-[#46534c]">
                        {pantalla.detalle}
                      </p>
                    </div>
                  </figcaption>
                </figure>
              ))}
            </div>

            <p className="mt-5 text-xs leading-relaxed text-[#46534c]">
              Capturas de la demo con datos de ejemplo. En la app real ves tus
              propios productos, ventas y cierres.
            </p>
          </div>
        </section>

        <DemoPagoInicio demoHref={demoHref} />

        <section
          id="precios"
          className="scroll-mt-24 bg-[#f7f6f2] py-16 sm:py-20 lg:py-[104px]"
        >
          <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <div className="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-[760px]">
                <Etiqueta>Empezá a tu ritmo</Etiqueta>
                <h2 className="mt-4 font-display text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.045em] sm:text-[3.3rem] lg:text-[4.1rem]">
                  Empezá gratis.{" "}
                  <span className="text-[#0f2e26]">Crecé cuando lo pidas.</span>
                </h2>
                <p className="mt-4 max-w-[620px] text-[1.04rem] leading-[1.65] text-[#46534c]">
                  Sin comisión por venta y sin tarjeta para arrancar. Elegí el
                  plan que acompaña lo que hoy vendés.
                </p>
              </div>
              <p className="max-w-[260px] border-l-2 border-[#0f2e26] pl-4 text-sm leading-[1.55] text-[#46534c]">
                <strong className="font-semibold text-[#121f1a]">
                  Gratis para ordenar.
                </strong>{" "}
                Pro para publicar tu catálogo y sumar equipo.
              </p>
            </div>

            {planes.length === 0 ? (
              <p className="border-t border-[#121f1a]/20 pt-4 text-[#46534c]">
                Tarifario no disponible en este momento. No mostramos precios
                estimados.
              </p>
            ) : (
              <div className="grid items-stretch gap-5 lg:grid-cols-3">
                {planes.map((plan) => {
                  const esGratis = plan.precioArs === 0;
                  const esPro = plan.id === "pro";
                  const esOfertaPro =
                    esPro && precioPro !== null && precioPro < plan.precioArs;
                  const esDestacado = Boolean(plan.destacado);
                  const dias =
                    plan.periodos.find((periodo) => periodo.dias === 30)?.dias ??
                    plan.periodos[0]?.dias ??
                    30;
                  const destino = esGratis
                    ? registroHref
                    : hrefConContexto(
                        `/suscripcion?plan=${encodeURIComponent(plan.id)}&dias=${dias}`,
                      );
                  const descripcion =
                    plan.id === "freemium"
                      ? "Para ordenar tus primeros productos y empezar a vender."
                      : plan.id === "pro"
                        ? "Para publicar tu catálogo con tu link y sumar equipo."
                        : "Para un catálogo más grande y un equipo que crece.";
                  const apagado = esDestacado ? "text-[#e3eae5]" : "text-[#46534c]";
                  const valor = esDestacado ? "text-[#f7f6f2]" : "text-[#121f1a]";

                  return (
                    <article
                      key={plan.id}
                      id={plan.id === "freemium" ? "freemium" : undefined}
                      className={cn(
                        "flex flex-col rounded-[16px] border p-6 sm:p-7",
                        esDestacado
                          ? "border-[#0f2e26] bg-[#0f2e26] text-[#f7f6f2] shadow-[0_18px_45px_-24px_rgba(15,46,38,0.35)]"
                          : "border-[#ddd8cc] bg-[#ffffff] text-[#121f1a]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-display text-[1.55rem] font-semibold leading-none">
                          {plan.nombre}
                        </h3>
                        {esDestacado ? (
                          <span className="shrink-0 rounded-[4px] border border-[#8a5a0b]/20 bg-[#f3ebd9] px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-[#8a5a0b]">
                            Recomendado
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-5 font-display text-[2.8rem] font-semibold leading-none tracking-[-0.045em] tabular-nums">
                        {esGratis
                          ? "Gratis"
                          : esPro
                            ? precioProTexto
                            : formatMoney(plan.precioArs)}
                      </p>
                      <p className={cn("mt-1.5 text-sm", apagado)}>
                        {esGratis
                          ? "Para empezar, sin vencimiento"
                          : `ARS cada ${dias} días`}
                      </p>
                      <p className={cn("mt-3 min-h-[48px] text-sm leading-[1.55]", apagado)}>
                        {descripcion}
                      </p>

                      {esPro && (contador || esOfertaPro) ? (
                        <div className={cn("mt-3 text-sm leading-[1.5]", apagado)}>
                          {contador ? (
                    <p className={cn("font-bold", esDestacado ? "text-[#e0c486]" : "text-[#0f2e26]")}>
                              Cupo {contador.siguienteCupo} · {contador.tramoEtiqueta}
                            </p>
                          ) : null}
                          {esOfertaPro ? (
                            <p>Tarifa estándar {formatMoney(plan.precioArs)}/mes.</p>
                          ) : null}
                        </div>
                      ) : null}

                      <dl className={cn("mb-6 mt-4 grid gap-1.5 text-sm", apagado)}>
                        <div className="flex justify-between gap-3">
                          <dt>Productos</dt>
                          <dd className={cn("font-semibold tabular-nums", valor)}>
                            {plan.limiteProductos.toLocaleString("es-AR")}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt>Empleadas/os</dt>
                          <dd className={cn("font-semibold tabular-nums", valor)}>
                            {plan.limiteEmpleados}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt>Revendedoras/es</dt>
                          <dd className={cn("font-semibold tabular-nums", valor)}>
                            {plan.limiteRevendedores}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt>Tu landing</dt>
                          <dd className={cn("font-semibold", valor)}>
                            {plan.liberaLanding ? "Publicada + QR" : "Vista previa"}
                          </dd>
                        </div>
                      </dl>

                      <Boton
                        href={destino}
                        tono={esDestacado ? "claro" : "principal"}
                        className="mt-auto w-full"
                      >
                        {esGratis ? "Empezar gratis" : `Elegir ${plan.nombre}`}{" "}
                        <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                      </Boton>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="mt-8 max-w-[68ch] border-t border-[#121f1a]/15 pt-4 text-sm leading-[1.7] text-[#46534c]">
              <b className="font-semibold text-[#121f1a]">Todos los planes incluyen:</b>{" "}
              catálogo, ofertas y combos, link de venta por WhatsApp, cuotas,
              cobros y recibos, comisiones, cierre de caja, stock en
              consignación y devoluciones. El pago de planes se coordina por
              transferencia o saldo prepago; no hay débito automático ni cobro
              con tarjeta dentro de la app.{" "}
              <Link
                href={suscripcionHref}
                className="font-bold text-[#0f2e26] underline underline-offset-4"
              >
                Canjear código prepago
              </Link>
              .
            </div>
            <p className="mt-4 max-w-[68ch] text-sm text-[#46534c]">
              Precio por negocio, no por persona. El plan Freemium es gratis y
              no pide tarjeta.
            </p>
            <p className="mt-2 max-w-[68ch] text-sm text-[#46534c]">
              Empezá con el catálogo gratuito base de hasta 30 productos y la
              vista previa privada. Cuando quieras publicar tu landing y ampliar
              capacidad, activá directo el Plan Pro.
            </p>
            <details
              data-web-base="true"
              className="mt-4 max-w-[900px] border-t border-[#121f1a]/15 pt-3 text-sm text-[#46534c]"
            >
              <summary className="focus-ring cursor-pointer font-semibold text-[#121f1a]">
                Tu web oficial es una base configurable. La web a medida se cotiza aparte.
              </summary>
              <p className="mt-3">
                Con GADU Control publicás una landing base con tus textos, fotos,
                colores y productos, con tu URL pública y tu QR según el plan. No
                es una web diseñada desde cero. Si querés una web a medida
                —diseño propio, integraciones o funciones especiales—, se cotiza
                aparte con la agencia y no está incluida en el plan.
              </p>
            </details>
          </div>
        </section>

        <section
          id="seguridad"
          className="scroll-mt-24 bg-[#efece4] py-16 sm:py-20 lg:py-[92px]"
        >
          <div className="mx-auto grid w-[min(1200px,calc(100%-30px))] gap-8 sm:w-[min(1200px,calc(100%-48px))] lg:grid-cols-[0.86fr_1.14fr] lg:items-start lg:gap-16">
            <div>
              <Etiqueta>Control y tranquilidad</Etiqueta>
              <h2 className="mt-4 max-w-[700px] font-display text-[2.5rem] font-semibold leading-[0.97] tracking-[-0.045em] sm:text-[3.2rem] lg:text-[3.8rem]">
                Tu información es tuya. Punto.
              </h2>
              <p className="mt-4 max-w-[560px] text-[1.04rem] leading-[1.65] text-[#46534c]">
                Cerrá la caja con números que cuadran y sabé quién te debe, sin
                abrir una planilla.
              </p>
              <p className="mt-1.5 max-w-[560px] text-[1.04rem] leading-[1.65] text-[#46534c]">
                Cada negocio ve solo lo suyo. El soporte entra solo con tu
                aprobación y queda registrado.
              </p>
            </div>
            <div className="space-y-3">
              {[
                {
                  titulo: "Cada negocio, por separado.",
                  texto:
                    "La dueña, la empleada y la revendedora ven solo lo que les corresponde.",
                },
                {
                  titulo: "Acceso administrativo protegido.",
                  texto:
                    "Las cuentas y la auditoría piden una verificación extra además de la sesión.",
                },
                {
                  titulo: "Soporte que vos aprobás.",
                  texto:
                    "El acceso se pide, se autoriza y queda registrado. No entra nadie sin tu permiso.",
                },
              ].map((pista) => (
                <div
                  key={pista.titulo}
                  className="rounded-[12px] border border-[#ddd8cc] bg-[#ffffff] p-4"
                >
                  <p className="font-display text-[1.15rem] font-semibold leading-tight text-[#121f1a]">
                    {pista.titulo}
                  </p>
                  <p className="mt-1 text-sm leading-[1.6] text-[#46534c]">
                    {pista.texto}
                  </p>
                </div>
              ))}
            </div>
          </div>
          <div className="mx-auto mt-6 w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <details
              aria-label="Prueba real verificable"
              className="border-t border-[#121f1a]/20 pt-4 text-sm text-[#46534c]"
            >
              <summary className="focus-ring cursor-pointer font-semibold text-[#121f1a]">
                Ver detalle: seguridad, soporte y uso sin conexión
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                <p>
                  <strong className="text-[#121f1a]">Cada negocio, por separado:</strong>{" "}
                  Cada negocio ve solo lo suyo. La dueña, la empleada y la
                  revendedora acceden únicamente a lo que les corresponde. El
                  costo y la caja quedan reservados a quien administra.
                </p>
                <p>
                  El acceso administrativo suma un <strong>segundo factor</strong>{" "}
                  además de la sesión habitual: una sesión común no alcanza para
                  tocar cuentas o auditoría. La conexión entre GADU Control y
                  GADU Turnos es un canal firmado entre apps.
                </p>
                <p>
                  La Bóveda suma un acceso protegido con PIN y bloqueo
                  automático. La dueña aprueba, genera un código de un solo uso
                  y el soporte entra 15 minutos, hoy solo en escritura. Queda
                  en “Registro de Accesos”; al salir se cierra la sesión y el
                  superadmin vuelve a autenticarse.
                </p>
                <ul className="grid gap-1.5">
                  {[
                    "Cierre diario e historial",
                    "Diferencias de caja visibles",
                    "Acceso por roles y verificación en dos pasos",
                    "Soporte auditado: acceso temporal aprobado de 15 minutos, hoy solo en escritura.",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <Check
                        aria-hidden="true"
                        className="mt-1 h-4 w-4 shrink-0 text-[#0f2e26]"
                      />
                      {item}
                    </li>
                  ))}
                </ul>
                <p>
                  <strong className="text-[#121f1a]">Tu negocio es tuyo.</strong>{" "}
                  Cada negocio mantiene sus propios clientes, ventas y números.
                  Además, podés exportar tu catálogo a Excel o CSV.
                </p>
                <p>
                  <strong className="text-[#121f1a]">Uso sin conexión:</strong>{" "}
                  requiere que la app ya esté abierta y la sesión vigente; el
                  acceso offline se conserva hasta 7 días. Al volver la conexión
                  se sincroniza lo pendiente; si cerraste la app, al reabrirla.
                  Planes, soporte, administración y catálogo público necesitan
                  internet. La copia local (IndexedDB no está cifrada): si
                  compartís el equipo, cerrá sesión y borrá los datos locales.
                </p>
              </div>
            </details>
          </div>
        </section>

        <section
          id="preguntas"
          className="scroll-mt-24 bg-[#f7f6f2] py-16 sm:py-20 lg:py-[92px]"
        >
          <div className="mx-auto flex w-[min(1200px,calc(100%-30px))] flex-col gap-10 sm:w-[min(1200px,calc(100%-48px))] lg:grid lg:grid-cols-[0.68fr_1.32fr] lg:gap-16">
            <div className="contents lg:block">
              <div className="lg:sticky lg:top-28">
                <Etiqueta>Antes de empezar</Etiqueta>
                <h2 className="mt-4 font-display text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.045em] sm:text-[3.3rem] lg:text-[4rem]">
                  Preguntas que{" "}
                  <span className="text-[#0f2e26]">sí importan.</span>
                </h2>
                <p className="mt-4 max-w-[380px] text-[1.02rem] leading-[1.65] text-[#46534c]">
                  Lo que necesitás saber antes de crear tu cuenta. Sin letra
                  chica.
                </p>
              </div>

              <div
                id="carga-catalogo"
                className="order-3 mt-7 max-w-[380px] rounded-[16px] border border-[#ddd8cc] bg-[#ffffff] p-5 lg:order-none"
              >
                <h3 className="font-display text-[1.35rem] font-semibold leading-tight">
                  ¿Preferís que lo carguemos nosotros?
                </h3>
                <p className="mt-2 text-sm leading-[1.6] text-[#46534c]">
                  Es opcional y se cotiza aparte: remota o con visita al local,
                  según cantidad y ubicación. No tiene precio fijo ni plazo
                  prometido en la app.
                </p>
                <div className="mt-3">
                  <SolicitudCatalogoModal />
                </div>
              </div>
            </div>

            <div className="order-2 lg:order-none">
              <p className="mb-3 text-xs font-medium text-[#46534c]">
                Tocá una pregunta para abrir la respuesta.
              </p>
              <div className="overflow-hidden rounded-[16px] border border-[#ddd8cc] bg-[#ffffff]">
              {preguntas.map((item) => (
                <details
                  key={item.pregunta}
                  data-faq-plegable="true"
                  className="group border-b border-[#ddd8cc] last:border-b-0 group-open:border-l-2 group-open:border-l-[#0f2e26] group-open:bg-[#f7f6f2]"
                >
                  <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-5 px-5 py-4 font-display text-[1.06rem] font-semibold leading-snug text-[#121f1a] [&::-webkit-details-marker]:hidden">
                    <span>{item.pregunta}</span>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#ddd8cc] bg-[#f7f6f2] text-[#0f2e26]">
                      <span
                        aria-hidden="true"
                        className="font-sans text-[1.2rem] font-normal leading-none group-open:hidden"
                      >
                        +
                      </span>
                      <span
                        aria-hidden="true"
                        className="hidden font-sans text-[1.2rem] font-normal leading-none group-open:inline"
                      >
                        −
                      </span>
                    </span>
                  </summary>
                  <p className="max-w-[64ch] px-5 pb-4 text-sm leading-[1.65] text-[#46534c] sm:text-[0.97rem]">
                    {item.respuesta}
                  </p>
                </details>
              ))}
              </div>
            </div>
          </div>
        </section>

        <section
          id="cierre"
          className="relative scroll-mt-24 overflow-hidden border-t border-[#f7f6f2]/10 bg-[#0b1311] py-16 text-[#f7f6f2] sm:py-20 lg:py-[100px]"
        >
          <div className="relative mx-auto flex w-[min(1200px,calc(100%-30px))] flex-col items-start justify-between gap-8 sm:w-[min(1200px,calc(100%-48px))] lg:flex-row lg:items-end">
            <div>
              <p className="inline-flex items-center gap-2.5 text-[0.72rem] font-bold uppercase tracking-[0.16em] text-[#e3eae5]">
                <span aria-hidden="true" className="h-px w-5 bg-[#c9a45c]" />
                Tu próximo cierre
              </p>
              <h2 className="mt-4 max-w-[720px] font-display text-[2.8rem] font-semibold leading-[0.9] tracking-[-0.05em] sm:text-[4rem] lg:text-[4.9rem]">
                El próximo cierre
                <span className="block text-[#c9a45c]">puede ser distinto.</span>
              </h2>
              <p className="mt-4 max-w-[560px] text-[1.05rem] leading-[1.6] text-[#e3eae5]">
                Creá tu cuenta gratis, cargá tus primeros productos y empezá a
                vender con todo en orden.
              </p>
            </div>
            <Boton href={registroHref} tono="claro" className="shrink-0">
              Crear mi cuenta gratis{" "}
              <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </Boton>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#ddd8cc] bg-[#f7f6f2] pb-28 pt-8 text-sm text-[#46534c] md:pb-10">
        <div className="mx-auto flex w-[min(1200px,calc(100%-30px))] flex-col justify-between gap-5 sm:w-[min(1200px,calc(100%-48px))] md:flex-row md:items-center">
          <div>
            <Link
              href="#inicio"
              className="focus-ring inline-flex items-center gap-2 rounded-md font-display font-semibold text-[#121f1a]"
            >
              <LogoGadu alt="" className="h-7 w-auto" />
              GADU{" "}
              <span className="font-sans text-[0.85rem] font-medium text-[#46534c]">
                Control
              </span>
            </Link>
            <p className="mt-2">Hecho para negocios de verdad. © {new Date().getFullYear()} GADU Control.</p>
          </div>
          <nav
            aria-label="Enlaces del sitio"
            className="flex flex-wrap items-center gap-x-5 gap-y-1"
          >
            <Link href={hrefConOrigen("/terminos")} className="hover:text-[#184237] hover:underline">
              Términos
            </Link>
            <Link href={hrefConOrigen("/privacidad")} className="hover:text-[#184237] hover:underline">
              Privacidad
            </Link>
            <Link href={hrefConOrigen("/cookies")} className="hover:text-[#184237] hover:underline">
              Cookies
            </Link>
            <Link href={hrefConOrigen("/aviso-legal")} className="hover:text-[#184237] hover:underline">
              Aviso legal
            </Link>
            {MARCA.turnosUrl ? (
              <a
                id="ecosistema-titulo"
                href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#184237] hover:underline"
              >
                Conocer GADU Turnos
              </a>
            ) : null}
            <Link href={loginHref} className="font-bold text-[#0f2e26] hover:underline">
              Iniciar sesión
            </Link>
          </nav>
        </div>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#ddd8cc] bg-[#ffffff]/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
        <Link
          href={registroHref}
          className="focus-ring inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[10px] bg-[#0f2e26] px-5 py-3 text-sm font-bold text-[#ffffff]"
        >
          Empezar gratis{" "}
          <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
