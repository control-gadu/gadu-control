import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { DM_Sans, Manrope } from "next/font/google";
import { Check, Sparkles } from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { DemoPagoInicio } from "@/components/landing/demo-pago-inicio";
import { InicioAcceso } from "@/components/landing/inicio-acceso";
import { MenuMovilInicio } from "@/components/landing/menu-movil-inicio";
import { SolicitudCatalogoModal } from "@/components/landing/solicitud-catalogo-modal";
import { destinoDeIngreso } from "@/lib/authRoutes";
import { cargarContadorPro } from "@/lib/contadorProServidor";
import { DEMO_CAJA, DEMO_PRODUCTOS, DEMO_VENTAS } from "@/lib/demoData";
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

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-manrope",
  display: "swap",
});

const dmSans = DM_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-dm-sans",
  display: "swap",
});

const TEMA_INICIO = {
  "--font-display": "var(--font-manrope)",
  "--font-sans": "var(--font-dm-sans)",
} as CSSProperties;

export const metadata: Metadata = {
  title: "GADU Control | Vendé, cobrá y controlá tu negocio",
  description:
    "Ordená tus ventas, cuotas, stock y caja desde el celular. Catálogo con link y QR, 0% de comisión por venta y plan gratis para empezar.",
  alternates: { canonical: "/inicio" },
  openGraph: {
    title: "GADU Control | Vendé, cobrá y controlá tu negocio",
    description:
      "Publicá, compartí, cobrá y cerrá caja desde el celular. Catálogo vivo, cuotas, stock en consignación, Bóveda y soporte auditado. Empezá gratis con el Plan Freemium.",
    type: "website",
    siteName: "GADU Control",
    locale: "es_AR",
    images: [
      {
        url: urlPublica(MARCA.logoCompartir),
        type: "image/jpeg",
        width: 1200,
        height: 630,
        alt: "GADU Control — vendé, cobrá y controlá tu negocio",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "GADU Control | Vendé, cobrá y controlá tu negocio",
    description:
      "Catálogo vivo, cuotas, stock en consignación, cierre de caja y soporte auditado. Empezá gratis con el Plan Freemium.",
    images: [urlPublica(MARCA.logoCompartir)],
  },
};

/**
 * Los planes y el video se leen en cada request: si Superadmin cambia un plan
 * o el video, la próxima visita ya lo ve. Sin caché estática de la landing.
 */
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const DOLORES = [
  {
    numero: "01",
    titulo: "¿Quién debe y cuánto?",
    texto:
      "Cuaderno de cuotas, hojas sueltas y mensajes que no encontrás cuando los necesitás.",
  },
  {
    numero: "02",
    titulo: "¿Dónde está la mercadería?",
    texto:
      "El catálogo perdido en WhatsApp y el stock repartido entre el local, el depósito y quienes revenden.",
  },
  {
    numero: "03",
    titulo: "¿Por qué no cierra la caja?",
    texto:
      "Ventas, pagos, gastos y comisiones en cuentas separadas: el cierre no cuadra.",
  },
] as const;

const PASOS = [
  {
    titulo: "Cargás",
    texto:
      "Agregá fotos, precios, costos, stock y cuotas. También podés importar Excel o CSV.",
  },
  {
    titulo: "Publicás",
    texto:
      "Preparás tu catálogo para mostrar productos, ofertas y combos.",
  },
  {
    titulo: "Compartís",
    texto:
      "Enviás tu link por WhatsApp. Cada integrante puede compartir con su propio enlace.",
  },
  {
    titulo: "Cobrás",
    texto:
      "Registrás cuotas, pagos parciales y recibos en la ficha de cada cliente.",
  },
  {
    titulo: "Cerrás",
    texto:
      "Revisás caja, diferencias, devoluciones y comisiones con historial.",
  },
] as const;

const FUNCIONES = [
  {
    id: "venta",
    numero: "01",
    nombre: "Venta",
    titulo: "Una vidriera que trabaja con vos.",
    texto:
      "Mostrá tus productos, precios, cuotas, ofertas y combos. Compartí el link de tu catálogo y recibí consultas listas para continuar por WhatsApp.",
    etiquetas: ["Catálogo y QR", "Ofertas", "Combos"],
    oscura: false,
  },
  {
    id: "cobros",
    numero: "02",
    nombre: "Cobros",
    titulo: "Sabé qué cobraste y qué falta.",
    texto:
      "Consultá el estado de cada cliente, registrá cuotas y pagos parciales, y prepará recibos para enviar. El cobro se realiza directamente entre vos y tu cliente.",
    etiquetas: ["0% comisión", "Cuotas", "Recibos"],
    oscura: true,
  },
  {
    id: "equipo",
    numero: "03",
    nombre: "Equipo",
    titulo: "Compartí tareas, no el desorden.",
    texto:
      "Dueña/o, empleadas/os y revendedoras/es tienen permisos según su rol. Cada persona accede a lo que necesita para trabajar.",
    etiquetas: ["Roles", "Comisiones", "Links individuales"],
    oscura: true,
  },
  {
    id: "stock",
    numero: "04",
    nombre: "Stock",
    titulo: "Entregás unidades, no el control.",
    texto:
      "Asigná mercadería a cada revendedora y consultá cuánto tiene en mano. Lo vendido se descuenta y lo que vuelve se registra.",
    etiquetas: [],
    oscura: false,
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
        "inline-flex items-center gap-2 text-[0.78rem] font-extrabold uppercase tracking-[0.12em]",
        claro ? "text-[#d8f36a]" : "text-[#176b4e]",
      )}
    >
      <span aria-hidden="true" className="h-0.5 w-[22px] shrink-0 bg-[#ffbd59]" />
      {children}
    </p>
  );
}

function Boton({
  href,
  children,
  tono = "lima",
  className,
}: {
  href: string;
  children: ReactNode;
  tono?: "lima" | "oscuro" | "borde";
  className?: string;
}) {
  const estilos = {
    lima: "bg-[#d8f36a] text-[#10251e] shadow-[0_5px_0_rgba(0,0,0,0.13)] hover:shadow-[0_8px_18px_rgba(0,0,0,0.13)]",
    oscuro: "bg-[#10251e] text-white shadow-[0_5px_0_rgba(0,0,0,0.13)] hover:bg-[#18382c]",
    borde: "border border-white/60 text-white hover:bg-white/10",
  }[tono];
  return (
    <Link
      href={href}
      className={cn(
        "focus-ring inline-flex min-h-[52px] items-center justify-center gap-2.5 rounded-full px-6 py-3.5 text-sm font-extrabold transition duration-200 hover:-translate-y-0.5 motion-reduce:transition-none",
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
  const planFreemium = planes.find((plan) => plan.id === "freemium");
  const planPro = planes.find((plan) => plan.id === "pro");
  const precioPro = planPro ? precioMensualPro(contador, planPro) : null;
  const precioProTexto = planPro
    ? formatMoney(precioPro ?? planPro.precioArs)
    : null;
  const preguntas = preguntasComerciales(planes);
  const faqJsonLd = serializarJsonLd(crearFaqJsonLd(preguntas));
  const productosGratis = planFreemium?.limiteProductos;

  return (
    <div
      className={cn(
        manrope.variable,
        dmSans.variable,
        "min-h-dvh bg-[#f7f8f4] font-sans text-[16px] leading-[1.6] text-[#14251f]",
      )}
      style={TEMA_INICIO}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: faqJsonLd }}
      />

      <header className="sticky top-0 z-40 border-b border-[#e6ebe5] bg-[#f7f8f4]/90 backdrop-blur-md">
        <div className="mx-auto flex h-[66px] w-[min(1160px,calc(100%-30px))] items-center justify-between gap-2 lg:h-[76px] lg:w-[min(1160px,calc(100%-40px))] lg:gap-3">
          <Link
            href="#inicio"
            className="focus-ring inline-flex min-h-[44px] items-center gap-2.5 rounded-md"
            aria-label="GADU Control, ir al inicio"
          >
            <LogoGadu alt="" className="h-9 w-auto shrink-0" />
            <span className="whitespace-nowrap font-display text-[1.05rem] font-extrabold leading-none text-[#10251e] sm:text-[1.18rem]">
              GADU <span className="font-medium text-[#718078]">Control</span>
            </span>
          </Link>

          <nav aria-label="Navegación principal" className="hidden items-center gap-7 lg:flex">
            <a href="#como-funciona" className="text-[0.93rem] font-bold text-[#43564d] transition-colors hover:text-[#10251e]">Cómo funciona</a>
            <a href="#funciones" className="text-[0.93rem] font-bold text-[#43564d] transition-colors hover:text-[#10251e]">Funciones</a>
            <a href="#precios" className="text-[0.93rem] font-bold text-[#43564d] transition-colors hover:text-[#10251e]">Precios</a>
            <a href="#preguntas" className="text-[0.93rem] font-bold text-[#43564d] transition-colors hover:text-[#10251e]">Preguntas</a>
          </nav>

          <div className="flex items-center gap-2.5">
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
          className="bg-[#edf4e9] px-4 py-2 text-center text-sm font-semibold text-[#176b4e]"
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
        <section className="relative overflow-hidden bg-[#10251e] py-14 text-white sm:py-16 lg:py-[76px]">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-40 -top-56 h-[620px] w-[620px] rounded-full opacity-75"
            style={{
              background: "radial-gradient(circle, #285b42 0, transparent 68%)",
            }}
          />
          <div className="relative mx-auto grid w-[min(1160px,calc(100%-30px))] gap-9 sm:w-[min(1160px,calc(100%-40px))] lg:grid-cols-[1.05fr_0.95fr] lg:items-center lg:gap-[55px]">
            <div>
              <Etiqueta claro>Tu negocio, más ordenado</Etiqueta>
              <h1
                id="hero-titulo"
                className="mt-4 max-w-[760px] font-display text-[2.8rem] font-extrabold leading-[1.04] tracking-[-0.045em] sm:text-[3.8rem] lg:text-[4.6rem] xl:text-[5.3rem]"
              >
                Vendé más tranquilo.{" "}
                <span className="text-[#d8f36a]">Controlá todo.</span>
              </h1>
              <p className="mt-5 max-w-[630px] text-[1.08rem] leading-[1.6] text-[#d7e5dc] sm:text-[1.2rem]">
                Dejá atrás el cuaderno de cuotas, el catálogo perdido en
                WhatsApp, el stock repartido y la caja que no cuadra. GADU
                Control junta tu catálogo, tus cuotas, tu equipo y tu caja en
                una sola libreta.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Boton href={registroHref}>
                  Crear cuenta gratis <span aria-hidden="true">→</span>
                </Boton>
                <Boton href={demoHref} tono="borde">
                  Explorar demo
                </Boton>
              </div>
              <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-[#c4d4ca]">
                <span className="inline-flex items-center gap-2">
                  <Check aria-hidden="true" className="h-4 w-4 text-[#d8f36a]" /> Gratis para empezar
                </span>
                <span className="inline-flex items-center gap-2">
                  <Check aria-hidden="true" className="h-4 w-4 text-[#d8f36a]" /> 0% comisión por venta
                </span>
                <span className="inline-flex items-center gap-2">
                  <Check aria-hidden="true" className="h-4 w-4 text-[#d8f36a]" /> Sin tarjeta
                </span>
                <span className="inline-flex items-center gap-2">
                  <Check aria-hidden="true" className="h-4 w-4 text-[#d8f36a]" /> Cobro directo entre vos y tu cliente
                </span>
              </div>
              <p className="mt-3 text-xs font-semibold text-[#a9bdb1]">
                No reemplaza WhatsApp: lo ordena.
              </p>
            </div>

            <div
              className="relative grid min-h-[410px] place-items-center py-5 lg:min-h-[450px]"
              aria-label="Vista ilustrativa del panel de GADU Control"
            >
              <div
                aria-hidden="true"
                className="absolute h-[360px] w-[360px] rounded-full opacity-70"
                style={{
                  background: "rgba(216,243,106,0.12)",
                  filter: "blur(8px)",
                }}
              />
              <div className="relative w-[min(330px,88%)] rotate-[1.5deg] rounded-[32px] border-[7px] border-[#263c31] bg-[#f9fbf7] p-5 text-[#14251f] shadow-[0_35px_80px_rgba(0,0,0,0.45)] lg:w-[min(360px,90%)]">
                <p className="text-center text-[0.68rem] font-semibold text-[#738078]">
                  VISTA ILUSTRATIVA · DATOS DE EJEMPLO
                </p>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <div className="font-display text-sm font-extrabold">
                    Mi negocio
                    <small className="block text-xs font-medium text-[#7b8981]">
                      Resumen de hoy
                    </small>
                  </div>
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-[#e5f0dc] font-extrabold text-[#176b4e]">
                    G
                  </span>
                </div>
                <div className="mt-4 rounded-[18px] bg-[#10251e] p-4 text-white">
                  <small className="text-[#b8c9bd]">Ventas registradas hoy</small>
                  <strong className="mt-1 block font-display text-[2rem] font-extrabold leading-none">
                    {formatMoney(DEMO_CAJA.ventasDelDia)}
                  </strong>
                  <small className="text-[#b8c9bd]">Tu actividad, siempre a mano</small>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-[14px] bg-[#edf3ec] p-3">
                    <small className="block text-xs text-[#64736c]">Operaciones de ejemplo</small>
                    <b className="text-[1.1rem]">{DEMO_VENTAS.length}</b>
                  </div>
                  <div className="rounded-[14px] bg-[#edf3ec] p-3">
                    <small className="block text-xs text-[#64736c]">Productos de ejemplo</small>
                    <b className="text-[1.1rem]">{DEMO_PRODUCTOS.length}</b>
                  </div>
                </div>
                <p className="mb-2 mt-4 text-xs font-extrabold text-[#64736c]">
                  MOVIMIENTOS RECIENTES
                </p>
                {DEMO_VENTAS.slice(0, 3).map((venta) => (
                  <div key={venta.id} className="flex items-center justify-between gap-3 border-b border-[#e4e9e3] py-2.5 text-[0.82rem]">
                    <span>Venta · {venta.detalle}</span>
                    <b className="shrink-0 text-[#176b4e]">{formatMoney(venta.total)}</b>
                  </div>
                ))}
                <p className="mt-3 rounded-xl bg-[#eaf4e7] px-3 py-2.5 text-xs font-extrabold text-[#276342]">
                  ✓ Caja y movimientos organizados
                </p>
              </div>

            </div>
          </div>
        </section>

        <div className="bg-[#d8f36a] py-4 text-[#10251e]">
          <div className="mx-auto flex w-[min(1160px,calc(100%-30px))] flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[0.82rem] font-extrabold sm:w-[min(1160px,calc(100%-40px))] sm:gap-x-8 sm:text-[0.92rem]">
            <span className="inline-flex items-center gap-1.5">
              <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
              {typeof productosGratis === "number"
                ? `${productosGratis} productos gratis`
                : "Gratis para empezar"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
              0% comisión por venta
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
              Cobrás directo a tu cliente
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
              Desde el celular
            </span>
          </div>
        </div>

        <section className="py-16 sm:py-20 lg:py-[92px]">
          <div className="mx-auto w-[min(1160px,calc(100%-30px))] sm:w-[min(1160px,calc(100%-40px))]">
            <div className="mb-9 max-w-[700px]">
              <Etiqueta>El problema de todos los días</Etiqueta>
              <h2 className="mt-3 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-[#14251f] sm:text-4xl lg:text-[3.4rem]">
                Tu negocio creció. Tus anotaciones ya no alcanzan.
              </h2>
              <p className="mt-4 text-[1.05rem] text-[#64736c]">
                Cuando la información está repartida entre cuadernos, planillas
                y WhatsApp, cada venta exige más esfuerzo del necesario.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {DOLORES.map((dolor) => (
                <article key={dolor.numero} className="rounded-[24px] border border-[#e4e9e3] bg-white p-6">
                  <div className="font-display text-[2.3rem] font-extrabold leading-none text-[#c4d0c7]">{dolor.numero}</div>
                  <h3 className="mt-3 font-display text-[1.25rem] font-extrabold leading-[1.2] text-[#14251f]">{dolor.titulo}</h3>
                  <p className="mt-2 text-[#64736c]">{dolor.texto}</p>
                </article>
              ))}
            </div>
            <div className="mt-5 flex items-start gap-4 rounded-[18px] bg-[#edf4e9] px-5 py-5 sm:items-center sm:px-6">
              <Sparkles aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0 text-[#ffbd59]" />
              <p className="text-[#14251f]">
                <strong>GADU junta todo en una sola libreta digital:</strong>{" "}
                sabés quién debe, qué stock queda y cuánto cerró la caja, sin
                perseguir información entre cuadernos y chats.
              </p>
            </div>
          </div>
        </section>

        <section id="como-funciona" className="scroll-mt-24 pb-16 pt-2 sm:pb-20 lg:pb-[92px] lg:pt-4">
          <div className="mx-auto w-[min(1160px,calc(100%-30px))] sm:w-[min(1160px,calc(100%-40px))]">
            <div className="mb-8 max-w-[700px]">
              <Etiqueta>Simple de poner en marcha</Etiqueta>
              <h2 className="mt-3 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-[#14251f] sm:text-4xl lg:text-[3.4rem]">
                Del primer producto al cierre del día.
              </h2>
              <p className="mt-4 text-[1.05rem] text-[#64736c]">
                Un recorrido claro para que sepas qué pasa en cada etapa de tu
                negocio.
              </p>
            </div>
            <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {PASOS.map((paso, indice) => (
                <li key={paso.titulo} className="rounded-[19px] border border-[#e4e9e3] bg-white p-4 sm:p-5">
                  <span className="mb-5 grid h-9 w-9 place-items-center rounded-xl bg-[#d8f36a] font-extrabold text-[#10251e]">
                    {indice + 1}
                  </span>
                  <h3 className="font-display text-[1.15rem] font-extrabold text-[#14251f]">{paso.titulo}</h3>
                  <p className="mt-2 text-[0.9rem] leading-[1.55] text-[#64736c]">{paso.texto}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="funciones" className="scroll-mt-24 bg-[#eaf1e8] py-16 sm:py-20 lg:py-[92px]">
          <div className="mx-auto w-[min(1160px,calc(100%-30px))] sm:w-[min(1160px,calc(100%-40px))]">
            <div className="mb-9 max-w-[700px]">
              <Etiqueta>Más que un catálogo</Etiqueta>
              <h2 className="mt-3 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-[#14251f] sm:text-4xl lg:text-[3.4rem]">
                Todo conectado. Cada dato en su lugar.
              </h2>
              <p className="mt-4 text-[1.05rem] text-[#64736c]">
                GADU acompaña la venta completa: desde que mostrás un producto
                hasta que controlás el dinero y la mercadería.
              </p>
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              {FUNCIONES.map((funcion) => (
                <article
                  key={funcion.id}
                  className={cn(
                    "rounded-[24px] p-6 shadow-[0_12px_40px_rgba(24,60,38,0.06)] sm:p-8",
                    funcion.oscura
                      ? "bg-[#10251e] text-white"
                      : "border border-[#e4e9e3] bg-white text-[#14251f]",
                  )}
                >
                  <Etiqueta claro={funcion.oscura}>
                    {funcion.numero} · {funcion.nombre}
                  </Etiqueta>
                  <h3 className="mt-3 font-display text-[1.5rem] font-extrabold leading-[1.15] tracking-[-0.03em] sm:text-[1.75rem]">
                    {funcion.titulo}
                  </h3>
                  <p className={cn("mt-3", funcion.oscura ? "text-[#c4d4ca]" : "text-[#64736c]")}>
                    {funcion.texto}
                  </p>
                  {funcion.etiquetas.length > 0 ? (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {funcion.etiquetas.map((etiqueta) => (
                        <span
                          key={etiqueta}
                          className={cn(
                            "rounded-full px-3 py-1.5 text-xs font-extrabold",
                            funcion.oscura
                              ? "bg-[#294438] text-[#d8f36a]"
                              : "bg-[#edf4e9] text-[#176b4e]",
                          )}
                        >
                          {etiqueta}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {funcion.id === "stock" ? (
                    <div className="mt-5 rounded-[16px] bg-[#f6f8f3] p-5 text-[#14251f]">
                      <b className="font-display text-sm">Perfume Ámbar · 10 unidades</b>
                      <div className="my-3 flex h-3 overflow-hidden rounded-full bg-[#e4eae2]" aria-hidden="true">
                        <span className="w-[20%] bg-[#f4bd61]" />
                        <span className="w-[30%] bg-[#73a987]" />
                        <span className="w-[50%] bg-[#dce7dc]" />
                      </div>
                      <div className="flex justify-between gap-3 border-b border-[#e5eae4] py-2 text-sm">
                        <span>Ana · en mano</span><b>2</b>
                      </div>
                      <div className="flex justify-between gap-3 border-b border-[#e5eae4] py-2 text-sm">
                        <span>Bea · en mano</span><b>3</b>
                      </div>
                      <div className="flex justify-between gap-3 py-2 text-sm">
                        <span>Disponible en depósito</span><b>5</b>
                      </div>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="seguridad" className="scroll-mt-24 py-16 sm:py-20 lg:py-[92px]">
          <div className="mx-auto grid w-[min(1160px,calc(100%-30px))] gap-8 sm:w-[min(1160px,calc(100%-40px))] lg:grid-cols-2 lg:items-center lg:gap-9">
            <div>
              <Etiqueta>Control y tranquilidad</Etiqueta>
              <h2 className="mt-3 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-[#14251f] sm:text-4xl lg:text-[3.1rem]">
                Tu caja merece algo mejor que una cuenta a último momento.
              </h2>
              <p className="mt-4 text-[#64736c]">
                Registrá movimientos, revisá diferencias y consultá el historial
                de cierres. La Bóveda suma un acceso protegido con PIN y
                bloqueo automático.
              </p>
              <ul
                aria-label="Prueba real verificable"
                className="mt-5 grid gap-2 text-[#14251f]"
              >
                {[
                  "Cierre diario e historial",
                  "Diferencias de caja visibles",
                  "Acceso por roles y verificación en dos pasos",
                  "Soporte auditado: acceso temporal aprobado de 15 minutos, hoy solo en escritura.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2 border-b border-[#e4e9e3] pb-2">
                    <Check aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-[#176b4e]" />
                    {item}
                  </li>
                ))}
              </ul>
              <details className="mt-5 rounded-2xl border border-[#e4e9e3] bg-white p-4 text-sm text-[#64736c]">
                <summary className="focus-ring cursor-pointer font-bold text-[#14251f]">
                  Ver seguridad, soporte y límites en detalle
                </summary>
                <div className="mt-3 grid gap-3">
                  <p>
                    <strong className="text-[#14251f]">Cada negocio, por separado:</strong>{" "}
                    Cada negocio ve solo lo suyo. La dueña, la empleada y la
                    revendedora acceden únicamente a lo que les corresponde. El
                    costo y la caja quedan reservados a quien administra.
                  </p>
                  <p>
                    El acceso administrativo suma un <strong>segundo factor</strong>{" "}
                    además de la sesión habitual: una sesión común no alcanza
                    para tocar cuentas o auditoría.
                  </p>
                  <p>
                    La dueña aprueba, genera un código de un solo uso y el
                    soporte entra 15 minutos, hoy solo en escritura. Queda en
                    “Registro de Accesos”; al salir se cierra la sesión y el
                    superadmin vuelve a autenticarse.
                  </p>
                  <p>
                    La conexión entre GADU Control y GADU Turnos es un canal firmado
                    entre apps. Una sesión vencida no abre el panel
                    privado, tampoco en la navegación interna de la app.
                  </p>
                </div>
              </details>
            </div>

            <div className="rounded-[24px] bg-[#10251e] p-6 text-white sm:p-8">
              <Etiqueta claro>Tu información</Etiqueta>
              <h3 className="mt-3 font-display text-[1.7rem] font-extrabold leading-[1.15] tracking-[-0.03em] sm:text-[2rem]">
                Tu negocio es tuyo.
              </h3>
              <p className="mt-3 text-[#c4d4ca]">
                Cada negocio mantiene sus propios clientes, ventas y números.
                Además, podés exportar tu catálogo a Excel o CSV.
              </p>
              <p className="mt-4 rounded-[16px] bg-[#193b30] p-4 text-sm leading-[1.6] text-[#d7e5dc]">
                <b className="text-[#d8f36a]">Importante:</b> el uso sin conexión
                requiere que la app ya esté abierta y la sesión vigente; el
                acceso offline se conserva hasta 7 días. Al volver la conexión
                se sincroniza lo pendiente; si cerraste la app, al reabrirla.
                Planes, soporte, administración y catálogo público necesitan
                internet. La copia local (IndexedDB no está cifrada): si
                compartís el equipo, cerrá sesión y borrá los datos locales.
              </p>
            </div>
          </div>
        </section>

        <section id="precios" className="scroll-mt-24 bg-[#10251e] py-16 text-white sm:py-20 lg:py-[92px]">
          <div className="mx-auto w-[min(1160px,calc(100%-30px))] sm:w-[min(1160px,calc(100%-40px))]">
            <div className="mb-9 max-w-[700px]">
              <Etiqueta claro>Empezá a tu ritmo</Etiqueta>
              <h2 className="mt-3 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-white sm:text-4xl lg:text-[3.4rem]">
                Probalo gratis. Crecé cuando lo necesites.
              </h2>
              <p className="mt-4 text-[1.05rem] text-[#c2d3c8]">
                Sin tarjeta y sin comisión por venta. Elegí el tamaño de plan
                que acompaña a tu negocio.
              </p>
            </div>

            {planes.length === 0 ? (
              <p className="rounded-[24px] border border-[#3d5b49] p-6 text-[#d3e2d8]">
                Tarifario no disponible en este momento. No mostramos precios
                estimados.
              </p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-3">
                {planes.map((plan) => {
                  const esGratis = plan.precioArs === 0;
                  const esPro = plan.id === "pro";
                  const esOfertaPro =
                    esPro && precioPro !== null && precioPro < plan.precioArs;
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
                      ? "Conocé la libreta digital y organizá tus primeros productos."
                      : plan.id === "pro"
                        ? "Para negocios que quieren publicar su catálogo y sumar equipo."
                        : "Para equipos más grandes y catálogos con más productos.";
                  return (
                    <article
                      key={plan.id}
                      id={plan.id === "freemium" ? "freemium" : undefined}
                      className={cn(
                        "flex flex-col rounded-[23px] bg-white p-6 text-[#14251f] sm:p-7",
                        plan.destacado &&
                          "border-2 border-[#d8f36a] shadow-[0_20px_45px_rgba(0,0,0,0.2)] lg:-translate-y-2",
                      )}
                    >
                      {plan.destacado ? (
                        <span className="mb-3 inline-flex self-start rounded-full bg-[#d8f36a] px-2.5 py-1 text-[0.7rem] font-extrabold text-[#10251e]">
                          RECOMENDADO
                        </span>
                      ) : null}
                      <h3 className="font-display text-[1.3rem] font-extrabold">{plan.nombre}</h3>
                      <p className="mt-3 font-display text-[2.1rem] font-extrabold leading-none tracking-[-0.055em]">
                        {esGratis
                          ? "Gratis"
                          : esPro
                            ? precioProTexto
                            : formatMoney(plan.precioArs)}
                      </p>
                      <p className="mt-1 text-sm text-[#64736c]">
                        {esGratis
                          ? "Para empezar, sin vencimiento"
                          : esOfertaPro
                            ? `ARS cada ${dias} días · precio de lanzamiento`
                            : `ARS cada ${dias} días`}
                      </p>
                      <p className="mt-3 min-h-[48px] text-sm text-[#64736c]">{descripcion}</p>
                      {esPro && contador ? (
                        <p className="mt-1 text-sm font-bold text-[#176b4e]">
                          Cupo {contador.siguienteCupo} · {contador.tramoEtiqueta}
                        </p>
                      ) : null}
                      {esOfertaPro ? (
                        <p className="mt-1 text-sm text-[#64736c]">
                          Tarifa estándar {formatMoney(plan.precioArs)}/mes.
                        </p>
                      ) : null}
                      <dl className="my-4 grid gap-2.5 border-y border-[#e4e9e3] py-4 text-sm">
                        <div className="flex justify-between gap-3">
                          <dt className="text-[#64736c]">Productos</dt>
                          <dd className="font-extrabold">{plan.limiteProductos.toLocaleString("es-AR")}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[#64736c]">Empleadas/os</dt>
                          <dd className="font-extrabold">{plan.limiteEmpleados}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[#64736c]">Revendedoras/es</dt>
                          <dd className="font-extrabold">{plan.limiteRevendedores}</dd>
                        </div>
                        <div className="flex justify-between gap-3">
                          <dt className="text-[#64736c]">Tu landing</dt>
                          <dd className="font-extrabold">{plan.liberaLanding ? "Publicada + QR" : "Vista previa"}</dd>
                        </div>
                      </dl>
                      <Boton href={destino} tono="oscuro" className="mt-auto w-full">
                        {esGratis ? "Empezar gratis" : `Elegir ${plan.nombre}`} <span aria-hidden="true">→</span>
                      </Boton>
                    </article>
                  );
                })}
              </div>
            )}

            <div className="mt-6 rounded-[17px] border border-[#3d5b49] px-5 py-4 text-sm leading-[1.65] text-[#d3e2d8]">
              <b className="text-[#d8f36a]">Todos los planes incluyen:</b> catálogo,
              ofertas y combos, link de venta por WhatsApp, cuotas, cobros y
              recibos, comisiones, cierre de caja, stock en consignación y
              devoluciones. El pago de planes se coordina por transferencia o
              saldo prepago; no hay débito automático ni cobro con tarjeta
              dentro de la app.{" "}
              <Link href={suscripcionHref} className="font-bold text-[#d8f36a] underline underline-offset-4">
                Canjear código prepago
              </Link>
              .
            </div>
            <p className="mt-5 text-center text-sm text-[#c2d3c8]">
              Precio por negocio, no por persona. El plan Freemium es gratis y
              no pide tarjeta.
            </p>

            <p className="mx-auto mt-4 max-w-[900px] text-center text-sm text-[#c2d3c8]">
              Empezá con el catálogo gratuito base de hasta 30 productos y la
              vista previa privada. Cuando quieras publicar tu landing y ampliar
              capacidad, activá directo el Plan Pro.
            </p>

            <details data-web-base="true" className="mx-auto mt-4 max-w-[900px] rounded-2xl border border-[#3d5b49] p-4 text-sm text-[#c2d3c8]">
              <summary className="focus-ring cursor-pointer font-bold text-[#d3e2d8]">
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

        <DemoPagoInicio demoHref={demoHref} />

        <section id="preguntas" className="scroll-mt-24 pb-16 pt-4 sm:pb-20 lg:pb-[92px]">
          <div className="mx-auto w-[min(850px,calc(100%-30px))] sm:w-[min(850px,calc(100%-40px))]">
            <div className="mb-7">
              <Etiqueta>Antes de empezar</Etiqueta>
              <h2 className="mt-3 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] text-[#14251f] sm:text-4xl lg:text-[3.2rem]">
                Preguntas frecuentes.
              </h2>
              <p className="mt-4 text-[1.05rem] text-[#64736c]">
                Información clara para que sepas qué estás contratando.
              </p>
            </div>

            <div>
              {preguntas.map((item) => (
                <details
                  key={item.pregunta}
                  data-faq-plegable="true"
                  className="group border-b border-[#e4e9e3] py-4"
                >
                  <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-5 rounded-sm font-display text-[1.02rem] font-extrabold text-[#14251f]">
                    {item.pregunta}
                    <span aria-hidden="true" className="shrink-0 text-[1.3rem] font-normal leading-none text-[#176b4e] group-open:hidden">+</span>
                    <span aria-hidden="true" className="hidden shrink-0 text-[1.3rem] font-normal leading-none text-[#176b4e] group-open:inline">−</span>
                  </summary>
                  <p className="mt-3 max-w-[750px] text-[#64736c]">{item.respuesta}</p>
                </details>
              ))}
            </div>

            <div id="carga-catalogo" className="mt-6 rounded-[20px] bg-[#edf4e9] p-5 sm:p-6">
              <h3 className="font-display text-[1.2rem] font-extrabold text-[#14251f]">
                ¿Preferís que lo carguemos nosotros?
              </h3>
              <p className="mt-2 text-sm text-[#64736c]">
                Es opcional y se cotiza aparte: remota o con visita al local,
                según cantidad y ubicación. No tiene precio fijo ni plazo
                prometido en la app.
              </p>
              <div className="mt-3">
                <SolicitudCatalogoModal />
              </div>
            </div>
          </div>
        </section>

        <section id="cierre" className="scroll-mt-24 bg-[#d8f36a] py-16 text-[#10251e] sm:py-20">
          <div className="mx-auto flex w-[min(1160px,calc(100%-30px))] flex-col items-start justify-between gap-8 sm:w-[min(1160px,calc(100%-40px))] lg:flex-row lg:items-center">
            <div>
              <Etiqueta>Tu próximo paso</Etiqueta>
              <h2 className="mt-3 max-w-[650px] font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-[-0.045em] sm:text-4xl lg:text-[3.4rem]">
                Dejá de perseguir datos. Volvé a enfocarte en tu negocio.
              </h2>
              <p className="mt-3 text-[#3c5141]">
                Creá tu cuenta, cargá tus primeros productos y empezá a ordenar
                tus ventas.
              </p>
            </div>
            <Boton href={registroHref} tono="oscuro" className="shrink-0">
              Crear mi cuenta gratis <span aria-hidden="true">↗</span>
            </Boton>
          </div>
        </section>
      </main>

      <footer className="pb-28 pt-8 text-sm text-[#64736c] md:pb-10">
        <div className="mx-auto flex w-[min(1160px,calc(100%-30px))] flex-col justify-between gap-5 sm:w-[min(1160px,calc(100%-40px))] md:flex-row md:items-center">
          <div>
            <Link href="#inicio" className="focus-ring inline-flex items-center gap-2 rounded-md font-display font-extrabold text-[#10251e]">
              <LogoGadu alt="" className="h-7 w-auto" />
              GADU <span className="font-medium text-[#718078]">Control</span>
            </Link>
            <p className="mt-2">Hecho para negocios de verdad. © {new Date().getFullYear()} GADU Control.</p>
          </div>
          <nav aria-label="Enlaces del sitio" className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link href={hrefConOrigen("/terminos")} className="hover:text-[#10251e] hover:underline">Términos</Link>
            <Link href={hrefConOrigen("/privacidad")} className="hover:text-[#10251e] hover:underline">Privacidad</Link>
            <Link href={hrefConOrigen("/cookies")} className="hover:text-[#10251e] hover:underline">Cookies</Link>
            <Link href={hrefConOrigen("/aviso-legal")} className="hover:text-[#10251e] hover:underline">Aviso legal</Link>
            {MARCA.turnosUrl ? (
              <a
                id="ecosistema-titulo"
                href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#10251e] hover:underline"
              >
                Conocer GADU Turnos
              </a>
            ) : null}
            <Link href={loginHref} className="font-bold text-[#176b4e] hover:underline">Iniciar sesión</Link>
          </nav>
        </div>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e4e9e3] bg-white/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:hidden">
        <Link
          href={registroHref}
          className="focus-ring inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#10251e] px-5 py-3 text-sm font-extrabold text-white"
        >
          Empezar gratis <span aria-hidden="true">→</span>
        </Link>
      </div>
    </div>
  );
}
