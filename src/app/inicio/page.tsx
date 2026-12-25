import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  PackageCheck,
  ShoppingBag,
  UsersRound,
  Wallet,
} from "lucide-react";

import { LogoGadu } from "@/components/layout/logo-gadu";
import { DemoPagoInicio } from "@/components/landing/demo-pago-inicio";
import { InicioAcceso } from "@/components/landing/inicio-acceso";
import { MenuMovilInicio } from "@/components/landing/menu-movil-inicio";
import { SolicitudCatalogoModal } from "@/components/landing/solicitud-catalogo-modal";
import { destinoDeIngreso } from "@/lib/authRoutes";
import { cargarContadorPro } from "@/lib/contadorProServidor";
import { DEMO_CAJA, DEMO_PRODUCTOS, DEMO_VENTAS } from "@/lib/demoData";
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
  title: "GADU Control | Vendé más. Perseguí menos.",
  description:
    "Catálogo, cuotas, stock y caja en una sola libreta digital. Empezá gratis, cobrá directo a tu cliente y hacé que tu negocio deje de depender de cuadernos y chats.",
  alternates: { canonical: "/inicio" },
  openGraph: {
    title: "GADU Control | Vendé más. Perseguí menos.",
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
        alt: "GADU Control — vendé más, perseguí menos",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "GADU Control | Vendé más. Perseguí menos.",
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

const ANTES_DESPUES = [
  {
    antes: "Buscás la cuota entre cuadernos y mensajes.",
    despues: "La ficha del cliente te dice cuánto debe y qué venció.",
  },
  {
    antes: "Tu catálogo está perdido entre chats.",
    despues: "Un solo link con productos, ofertas y combos.",
  },
  {
    antes: "El stock está repartido y nadie sabe cuánto hay.",
    despues: "Cada unidad tiene dueño, ubicación y movimiento.",
  },
  {
    antes: "La caja no cuadra y no sabés por qué.",
    despues: "Cierre diario, gastos y comisiones con historial.",
  },
] as const;

const PASOS = [
  {
    titulo: "Cargás",
    texto:
      "Fotos, precios, stock y cuotas. También podés importar tu catálogo desde Excel o CSV.",
  },
  {
    titulo: "Publicás",
    texto:
      "Armás tu catálogo con ofertas y combos. Con Plan Pro, lo publicás con link y QR.",
  },
  {
    titulo: "Compartís",
    texto:
      "Mandás el link por WhatsApp. Cada integrante puede compartir con su propio enlace.",
  },
  {
    titulo: "Cobrás",
    texto:
      "Registrás cuotas, pagos parciales y recibos. El cobro va directo entre vos y tu cliente.",
  },
  {
    titulo: "Cerrás",
    texto:
      "Revisás caja, gastos, devoluciones y comisiones. Todo queda con historial.",
  },
] as const;

const FUNCIONES = [
  {
    id: "venta",
    numero: "01",
    nombre: "Venta",
    titulo: "Tu vidriera, lista para compartir.",
    texto:
      "Mostrá productos, precios, cuotas, ofertas y combos. Compartí un link y recibí consultas ordenadas, listas para seguir por WhatsApp.",
    etiquetas: ["Catálogo", "QR", "Ofertas", "Combos"],
  },
  {
    id: "cobros",
    numero: "02",
    nombre: "Cobros",
    titulo: "Sabés quién debe y quién ya pagó.",
    texto:
      "Registrá cuotas y pagos parciales, prepará recibos y mirá el saldo de cada cliente. Sin perseguir mensajes.",
    etiquetas: ["0% comisión", "Cuotas", "Recibos"],
  },
  {
    id: "equipo",
    numero: "03",
    nombre: "Equipo",
    titulo: "Cada persona, en lo suyo.",
    texto:
      "Permisos por rol para dueña, empleados y revendedoras. Cada uno ve justo lo que necesita para trabajar.",
    etiquetas: ["Roles", "Comisiones", "Links propios"],
  },
  {
    id: "stock",
    numero: "04",
    nombre: "Stock",
    titulo: "La mercadería tiene dueño y lugar.",
    texto:
      "Asigná unidades a cada revendedora y mirá qué tiene en mano. Lo vendido se descuenta; lo que vuelve se registra.",
    etiquetas: [],
  },
] as const;

const ICONO_FUNCION = {
  venta: ShoppingBag,
  cobros: Wallet,
  equipo: UsersRound,
  stock: PackageCheck,
} as const;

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
        "inline-flex items-center gap-2.5 font-sans text-[0.72rem] font-bold uppercase tracking-[0.18em]",
        claro ? "text-[#ffb49e]" : "text-[#9b3a24]",
      )}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff5a36]" />
      {children}
    </p>
  );
}

function Boton({
  href,
  children,
  tono = "tinta",
  className,
}: {
  href: string;
  children: ReactNode;
  tono?: "tinta" | "coral" | "lima" | "contorno";
  className?: string;
}) {
  const estilos = {
    tinta:
      "bg-[#14251f] text-[#fffaf0] shadow-[0_4px_0_#b9ad99] hover:bg-[#1f3b31]",
    coral:
      "bg-[#ff5a36] text-[#14251f] shadow-[0_4px_0_#a6331c] hover:bg-[#ff704f]",
    lima: "bg-[#d8f36a] text-[#14251f] shadow-[0_4px_0_#91a83a] hover:bg-[#e6fa8b]",
    contorno:
      "border border-[#14251f]/25 text-[#14251f] hover:border-[#14251f] hover:bg-[#fffaf0]",
  }[tono];
  return (
    <Link
      href={href}
      className={cn(
        "focus-ring inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-bold transition duration-200 hover:-translate-y-0.5 motion-reduce:transition-none",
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
  const planFreemium = planes.find((plan) => plan.id === "freemium");
  const planPro = planes.find((plan) => plan.id === "pro");
  const precioPro = planPro ? precioMensualPro(contador, planPro) : null;
  const precioProTexto = planPro
    ? formatMoney(precioPro ?? planPro.precioArs)
    : null;
  const preguntas = preguntasComerciales(planes);
  const faqJsonLd = serializarJsonLd(crearFaqJsonLd(preguntas));
  const productosGratis = planFreemium?.limiteProductos;
  const productoEjemplo = DEMO_PRODUCTOS.find(
    (producto) => producto.slug === "cartera-roja-cuero",
  );
  const cantidadCuotasEjemplo = productoEjemplo?.cantidadCuotas ?? 0;
  const valorCuotaEjemplo =
    productoEjemplo?.precioCuotas && cantidadCuotasEjemplo > 0
      ? Math.round(productoEjemplo.precioCuotas / cantidadCuotasEjemplo)
      : null;

  return (
    <div
      className={cn(
        displayFont.variable,
        sansFont.variable,
        "min-h-dvh overflow-x-clip bg-[#f4efe4] font-sans text-[16px] leading-[1.6] text-[#14251f]",
      )}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: faqJsonLd }}
      />

      <header className="sticky top-0 z-40 border-b border-[#d8cebb] bg-[#f4efe4]/95 backdrop-blur-md">
        <div className="mx-auto flex h-[66px] w-[min(1200px,calc(100%-30px))] items-center justify-between gap-2 sm:w-[min(1200px,calc(100%-48px))] lg:h-[78px] lg:gap-4">
          <Link
            href="#inicio"
            className="focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-2.5 rounded-md"
            aria-label="GADU Control, ir al inicio"
          >
            <LogoGadu alt="" className="h-9 w-auto shrink-0" />
            <span className="whitespace-nowrap font-display text-[1.22rem] font-semibold leading-none tracking-[-0.02em] text-[#14251f]">
              GADU{" "}
              <span className="font-sans text-[0.9rem] font-medium tracking-normal text-[#6c6c5f]">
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
              className="text-[0.9rem] font-semibold text-[#3f5147] transition-colors hover:text-[#14251f]"
            >
              Cómo funciona
            </a>
            <a
              href="#funciones"
              className="text-[0.9rem] font-semibold text-[#3f5147] transition-colors hover:text-[#14251f]"
            >
              Funciones
            </a>
            <a
              href="#precios"
              className="text-[0.9rem] font-semibold text-[#3f5147] transition-colors hover:text-[#14251f]"
            >
              Precios
            </a>
            <a
              href="#preguntas"
              className="text-[0.9rem] font-semibold text-[#3f5147] transition-colors hover:text-[#14251f]"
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
          className="border-b border-[#14251f] bg-[#ff5a36] px-4 py-2 text-center text-sm font-semibold text-[#14251f]"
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
        <section className="relative overflow-hidden bg-[#f4efe4] pt-10 sm:pt-14 lg:pt-[82px]">
          <div className="relative mx-auto grid w-[min(1200px,calc(100%-30px))] gap-12 pb-20 sm:w-[min(1200px,calc(100%-48px))] sm:pb-24 lg:grid-cols-[1.04fr_0.96fr] lg:items-center lg:gap-10 lg:pb-[100px]">
            <div className="relative z-10">
              <Etiqueta>Para vender por WhatsApp, mostrador y con revendedoras</Etiqueta>
              <h1
                id="hero-titulo"
                className="mt-5 max-w-[720px] font-display text-[2.8rem] font-semibold leading-[0.92] tracking-[-0.055em] text-[#14251f] sm:text-[4rem] lg:text-[4.35rem] xl:text-[5.3rem]"
              >
                Vendé más.{" "}
                <span className="block text-[#d94726]">Perseguí menos.</span>
              </h1>
              <p className="mt-6 max-w-[590px] text-[1.08rem] leading-[1.65] text-[#4f594f] sm:text-[1.2rem]">
                GADU Control junta catálogo, cuotas, stock y caja en una sola
                libreta digital. Dejá de buscar entre cuadernos y chats: sabé
                qué vendiste, quién debe y cuánto te queda.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
                <Boton href={registroHref} tono="tinta">
                  Crear mi cuenta gratis{" "}
                  <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </Boton>
                <Link
                  href={demoHref}
                  className="focus-ring inline-flex min-h-[52px] items-center gap-2 rounded-full px-2 text-sm font-bold text-[#14251f] underline decoration-[#ff5a36] decoration-2 underline-offset-[6px] transition-colors hover:text-[#9b3a24]"
                >
                  Ver la demo por dentro{" "}
                  <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </Link>
              </div>

              <ul className="mt-7 flex max-w-[560px] flex-wrap gap-x-5 gap-y-2 text-sm font-medium text-[#3f5147]">
                {[
                  "Gratis para empezar",
                  "0% comisión por venta",
                  "Cobro directo entre vos y tu cliente",
                  "Sin tarjeta",
                ].map((beneficio) => (
                  <li key={beneficio} className="inline-flex items-center gap-1.5">
                    <Check
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 text-[#2f6b4f]"
                    />
                    {beneficio}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-xs font-medium text-[#6c6c5f]">
                No reemplaza WhatsApp: lo ordena.
              </p>
            </div>

            <div
              role="group"
              aria-label="Ejemplo de cierre de caja con datos de demo"
              className="relative mx-auto w-full max-w-[560px] pb-9"
            >
              <div
                aria-hidden="true"
                className="absolute right-0 top-2 h-[310px] w-[310px] rounded-full bg-[#ff5a36] sm:h-[370px] sm:w-[370px] lg:right-2 lg:h-[410px] lg:w-[410px]"
              />
              <div
                aria-hidden="true"
                className="absolute left-0 top-0 h-20 w-20 rounded-full border-2 border-[#14251f]/20 sm:left-4"
              />

              <div className="relative mx-auto w-[min(440px,88%)] rotate-[1.2deg] border-2 border-[#14251f] bg-[#fffdf7] px-5 pb-32 pt-5 shadow-[10px_10px_0_#14251f] sm:px-7 sm:pb-32 sm:pt-7">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[0.68rem] font-bold uppercase tracking-[0.18em] text-[#6c6c5f]">
                    Cierre de caja
                  </p>
                  <span className="shrink-0 rounded-full bg-[#14251f] px-2.5 py-1 text-[0.6rem] font-bold uppercase tracking-[0.12em] text-[#f4efe4]">
                    Datos de ejemplo
                  </span>
                </div>
                <p className="mt-4 text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-[#9b3a24]">
                  {DEMO_CAJA.cierre}
                </p>
                <p className="mt-1 font-display text-[2.2rem] font-semibold leading-none tracking-[-0.04em]">
                  Tu día, en orden.
                </p>

                <div className="mt-5 border-t border-dashed border-[#14251f]/25 pt-4">
                  <p className="text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-[#6c6c5f]">
                    Saldo del día
                  </p>
                  <p className="mt-1 font-display text-[clamp(2.7rem,8vw,4rem)] font-semibold leading-none tracking-[-0.05em] tabular-nums">
                    {formatMoney(DEMO_CAJA.saldo)}
                  </p>
                </div>

                <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-3">
                  {[
                    ["Ventas registradas", DEMO_CAJA.ventasDelDia],
                    ["Efectivo", DEMO_CAJA.efectivo],
                    ["Transferencias", DEMO_CAJA.transferencias],
                    ["Gastos", DEMO_CAJA.gastos],
                  ].map(([etiqueta, monto]) => (
                    <div key={etiqueta}>
                      <dt className="text-[0.66rem] font-semibold uppercase tracking-[0.1em] text-[#6c6c5f]">
                        {etiqueta}
                      </dt>
                      <dd className="mt-0.5 font-display text-[1.1rem] font-semibold leading-none tabular-nums">
                        {formatMoney(monto as number)}
                      </dd>
                    </div>
                  ))}
                </dl>

                <div className="mt-5 border-t border-dashed border-[#14251f]/25 pt-3">
                  <p className="text-[0.66rem] font-bold uppercase tracking-[0.14em] text-[#6c6c5f]">
                    Último movimiento
                  </p>
                  <ul className="mt-1">
                    {DEMO_VENTAS.slice(0, 1).map((venta) => (
                      <li
                        key={venta.id}
                        className="flex items-baseline justify-between gap-3 border-b border-[#14251f]/10 py-2 text-sm last:border-b-0"
                      >
                        <span>{venta.detalle}</span>
                        <strong className="shrink-0 font-semibold tabular-nums">
                          {formatMoney(venta.total)}
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {productoEjemplo && valorCuotaEjemplo !== null ? (
                <div className="absolute -bottom-2 left-0 w-[215px] -rotate-[4deg] border-2 border-[#14251f] bg-[#d8f36a] p-4 shadow-[5px_5px_0_#14251f] sm:left-2 sm:w-[230px]">
                  <p className="text-[0.62rem] font-bold uppercase tracking-[0.16em] text-[#14251f]">
                    Cobro de ejemplo
                  </p>
                  <p className="mt-1 font-display text-[1.15rem] font-semibold leading-tight">
                    {productoEjemplo.nombre}
                  </p>
                  <p className="mt-2 flex items-baseline justify-between gap-2 text-sm">
                    <span>{cantidadCuotasEjemplo} cuotas de</span>
                    <strong className="shrink-0 font-display text-[1.35rem] font-semibold leading-none tabular-nums">
                      {formatMoney(valorCuotaEjemplo)}
                    </strong>
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        <div className="border-y border-[#14251f] bg-[#ff5a36] text-[#14251f]">
          <div className="mx-auto flex w-[min(1200px,calc(100%-30px))] flex-wrap items-center justify-center gap-x-6 gap-y-2 py-3.5 text-[0.8rem] font-bold sm:w-[min(1200px,calc(100%-48px))] sm:gap-x-8 sm:text-sm">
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

        <section className="bg-[#f4efe4] py-16 sm:py-20 lg:py-[104px]">
          <div className="mx-auto grid w-[min(1200px,calc(100%-30px))] gap-10 sm:w-[min(1200px,calc(100%-48px))] lg:grid-cols-[0.78fr_1.22fr] lg:gap-16">
            <div>
              <Etiqueta>El costo de llevar todo en la cabeza</Etiqueta>
              <h2 className="mt-4 max-w-[480px] font-display text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.045em] sm:text-[3.3rem] lg:text-[4.1rem]">
                Dejá de perseguir.{" "}
                <span className="text-[#d94726]">Empezá a vender.</span>
              </h2>
              <p className="mt-5 max-w-[430px] text-[1.04rem] leading-[1.65] text-[#5c6258]">
                Cuadernos, chats y planillas te comen tiempo. GADU ordena lo
                que ya vendés para que puedas vender más.
              </p>
            </div>

            <div className="lg:pt-1">
              <div className="grid grid-cols-2 gap-5 border-b border-[#14251f]/20 pb-2 text-[0.68rem] font-bold uppercase tracking-[0.16em] text-[#6c6c5f] sm:gap-8">
                <span>Lo que pasa hoy</span>
                <span>Lo que pasa con GADU</span>
              </div>
              {ANTES_DESPUES.map((fila) => (
                <div
                  key={fila.antes}
                  className="grid gap-2 border-b border-[#14251f]/12 py-4 sm:grid-cols-2 sm:gap-8"
                >
                  <p className="text-sm leading-[1.55] text-[#8a5d50] sm:text-[0.95rem]">
                    {fila.antes}
                  </p>
                  <p className="flex gap-2 text-[1.02rem] font-medium leading-[1.5] text-[#14251f]">
                    <span aria-hidden="true" className="text-[#d94726]">
                      →
                    </span>
                    <span>{fila.despues}</span>
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section
          id="como-funciona"
          className="scroll-mt-24 bg-[#14251f] py-16 text-[#f4efe4] sm:py-20 lg:py-[104px]"
        >
          <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <div className="mb-10 grid gap-5 lg:grid-cols-[0.8fr_1.2fr] lg:items-end lg:gap-16">
              <div>
                <Etiqueta claro>El método GADU</Etiqueta>
                <h2 className="mt-4 font-display text-[2.7rem] font-semibold leading-[0.92] tracking-[-0.045em] sm:text-[3.6rem] lg:text-[4.6rem]">
                  Tu día,
                  <span className="block text-[#ff8b6d]">paso a paso.</span>
                </h2>
              </div>
              <p className="max-w-[490px] text-[1.02rem] leading-[1.65] text-[#bfcfc3] lg:justify-self-end">
                Un negocio ordenado no necesita más horas. Necesita que cada
                cosa tenga su lugar. Estos cinco pasos ya son tu día entero.
              </p>
            </div>

            <ol className="grid gap-x-7 gap-y-9 sm:grid-cols-2 lg:grid-cols-5">
              {PASOS.map((paso, indice) => (
                <li
                  key={paso.titulo}
                  className={cn(
                    "border-t border-[#f4efe4]/25 pt-3",
                    indice === PASOS.length - 1 && "col-span-2 sm:col-span-1",
                  )}
                >
                  <span className="font-display text-[2.6rem] font-semibold leading-none text-[#ff8b6d]">
                    {String(indice + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-3 font-display text-[1.5rem] font-semibold leading-none">
                    {paso.titulo}
                  </h3>
                  <p className="mt-2 text-sm leading-[1.6] text-[#c7d3ca]">
                    {paso.texto}
                  </p>
                </li>
              ))}
            </ol>

            <div className="mt-10 flex flex-wrap items-center justify-between gap-5 border-t border-[#f4efe4]/20 pt-6">
              <p className="max-w-[540px] font-display text-[1.25rem] font-medium leading-snug">
                No necesitás cambiar cómo vendés. Solo tener un lugar donde
                todo tenga sentido.
              </p>
              <Boton href={registroHref} tono="coral">
                Empezá por el paso uno{" "}
                <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
              </Boton>
            </div>
          </div>
        </section>



        <section
          id="funciones"
          className="scroll-mt-24 bg-[#f4efe4] py-16 sm:py-20 lg:py-[104px]"
        >
          <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <div className="mb-9 max-w-[720px]">
              <Etiqueta>Lo que tenés en un solo lugar</Etiqueta>
              <h2 className="mt-4 font-display text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.045em] sm:text-[3.3rem] lg:text-[4.1rem]">
                Todo tu negocio.{" "}
                <span className="text-[#d94726]">Sin perder el hilo.</span>
              </h2>
              <p className="mt-4 max-w-[590px] text-[1.04rem] leading-[1.65] text-[#5c6258]">
                Vendé, cobrá, compartí el trabajo y controlá la mercadería.
                Cuatro piezas que ya trabajan juntas.
              </p>
            </div>

            <div className="grid gap-4 lg:grid-cols-12">
              {FUNCIONES.map((funcion) => {
                const Icono = ICONO_FUNCION[funcion.id];
                const ocupa =
                  funcion.id === "venta" || funcion.id === "stock"
                    ? "lg:col-span-7"
                    : "lg:col-span-5";
                return (
                  <article
                    key={funcion.id}
                    className={cn(
                      "flex flex-col rounded-[22px] border border-[#d8cebb] bg-[#fffaf0] p-5 sm:p-7",
                      ocupa,
                    )}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-[#14251f] text-[#f4efe4]">
                        <Icono
                          aria-hidden="true"
                          className="h-5 w-5"
                          strokeWidth={1.8}
                        />
                      </span>
                      <span className="text-[0.66rem] font-bold uppercase tracking-[0.18em] text-[#6c6c5f]">
                        {funcion.numero} · {funcion.nombre}
                      </span>
                    </div>

                    <h3 className="mt-4 max-w-[440px] font-display text-[1.7rem] font-semibold leading-[1.05] tracking-[-0.025em] sm:text-[2.05rem]">
                      {funcion.titulo}
                    </h3>
                    <p className="mt-2 max-w-[540px] text-[0.98rem] leading-[1.65] text-[#5c6258]">
                      {funcion.texto}
                    </p>

                    {funcion.etiquetas.length > 0 ? (
                      <p className="mt-3 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-[#9b3a24]">
                        {funcion.etiquetas.join(" · ")}
                      </p>
                    ) : null}

                    {funcion.id === "stock" ? (
                      <div className="mt-5 max-w-[420px]">
                        <div className="flex items-center justify-between gap-3 text-sm font-semibold">
                          <span>Perfume Ámbar</span>
                          <span className="tabular-nums">10 unidades</span>
                        </div>
                        <div
                          aria-hidden="true"
                          className="my-2.5 flex h-2 overflow-hidden rounded-full bg-[#e9e2d4]"
                        >
                          <span className="w-[20%] bg-[#ff5a36]" />
                          <span className="w-[30%] bg-[#2f6b4f]" />
                          <span className="w-[50%] bg-[#d8cebb]" />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#5c6258]">
                          <span>Ana: 2 en mano</span>
                          <span>Bea: 3 en mano</span>
                          <span>Depósito: 5</span>
                        </div>
                      </div>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <DemoPagoInicio demoHref={demoHref} />

        <section
          id="precios"
          className="scroll-mt-24 bg-[#f4efe4] py-16 sm:py-20 lg:py-[104px]"
        >
          <div className="mx-auto w-[min(1200px,calc(100%-30px))] sm:w-[min(1200px,calc(100%-48px))]">
            <div className="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-[760px]">
                <Etiqueta>Empezá a tu ritmo</Etiqueta>
                <h2 className="mt-4 font-display text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.045em] sm:text-[3.3rem] lg:text-[4.1rem]">
                  Empezá gratis.{" "}
                  <span className="text-[#d94726]">Crecé cuando lo pidas.</span>
                </h2>
                <p className="mt-4 max-w-[620px] text-[1.04rem] leading-[1.65] text-[#5c6258]">
                  Sin comisión por venta y sin tarjeta para arrancar. Elegí el
                  plan que acompaña lo que hoy vendés.
                </p>
              </div>
              <p className="max-w-[260px] border-l-2 border-[#ff5a36] pl-4 text-sm leading-[1.55] text-[#5c6258]">
                <strong className="font-semibold text-[#14251f]">
                  Gratis para ordenar.
                </strong>{" "}
                Pro para publicar tu catálogo y sumar equipo.
              </p>
            </div>

            {planes.length === 0 ? (
              <p className="border-t border-[#14251f]/20 pt-4 text-[#5c6258]">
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
                  const apagado = esDestacado ? "text-[#bfcfc3]" : "text-[#5c6258]";
                  const valor = esDestacado ? "text-[#f4efe4]" : "text-[#14251f]";

                  return (
                    <article
                      key={plan.id}
                      id={plan.id === "freemium" ? "freemium" : undefined}
                      className={cn(
                        "flex flex-col rounded-[24px] border p-6 sm:p-7",
                        esDestacado
                          ? "border-[#14251f] bg-[#14251f] text-[#f4efe4] shadow-[8px_8px_0_#ff5a36]"
                          : "border-[#d8cebb] bg-[#fffaf0] text-[#14251f]",
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="font-display text-[1.55rem] font-semibold leading-none">
                          {plan.nombre}
                        </h3>
                        {esDestacado ? (
                          <span className="shrink-0 rounded-full bg-[#ff5a36] px-2.5 py-1 text-[0.62rem] font-bold uppercase tracking-[0.12em] text-[#14251f]">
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
                            <p className={cn("font-bold", esDestacado ? "text-[#d8f36a]" : "text-[#176b4e]")}>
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
                        tono={esDestacado ? "lima" : "tinta"}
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

            <div className="mt-8 border-t border-[#14251f]/15 pt-4 text-sm leading-[1.7] text-[#5c6258]">
              <b className="font-semibold text-[#14251f]">Todos los planes incluyen:</b>{" "}
              catálogo, ofertas y combos, link de venta por WhatsApp, cuotas,
              cobros y recibos, comisiones, cierre de caja, stock en
              consignación y devoluciones. El pago de planes se coordina por
              transferencia o saldo prepago; no hay débito automático ni cobro
              con tarjeta dentro de la app.{" "}
              <Link
                href={suscripcionHref}
                className="font-bold text-[#9b3a24] underline underline-offset-4"
              >
                Canjear código prepago
              </Link>
              .
            </div>
            <p className="mt-4 text-sm text-[#5c6258]">
              Precio por negocio, no por persona. El plan Freemium es gratis y
              no pide tarjeta.
            </p>
            <p className="mt-2 max-w-[900px] text-sm text-[#5c6258]">
              Empezá con el catálogo gratuito base de hasta 30 productos y la
              vista previa privada. Cuando quieras publicar tu landing y ampliar
              capacidad, activá directo el Plan Pro.
            </p>
            <details
              data-web-base="true"
              className="mt-4 max-w-[900px] border-t border-[#14251f]/15 pt-3 text-sm text-[#5c6258]"
            >
              <summary className="focus-ring cursor-pointer font-semibold text-[#14251f]">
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
          className="scroll-mt-24 bg-[#eaf1e4] py-16 sm:py-20 lg:py-[92px]"
        >
          <div className="mx-auto w-[min(860px,calc(100%-30px))] sm:w-[min(860px,calc(100%-48px))]">
            <Etiqueta>Control y tranquilidad</Etiqueta>
            <h2 className="mt-4 max-w-[700px] font-display text-[2.5rem] font-semibold leading-[0.97] tracking-[-0.045em] sm:text-[3.2rem] lg:text-[3.8rem]">
              Tu información es tuya. Punto.
            </h2>
            <p className="mt-4 max-w-[680px] text-[1.04rem] leading-[1.65] text-[#4f594f]">
              Cerrá la caja con números que cuadran y sabé quién te debe, sin
              abrir una planilla.
            </p>
            <p className="mt-1.5 max-w-[680px] text-[1.04rem] leading-[1.65] text-[#4f594f]">
              Cada negocio ve solo lo suyo. El soporte entra solo con tu
              aprobación y queda registrado.
            </p>

            <details
              aria-label="Prueba real verificable"
              className="mt-6 max-w-[760px] border-t border-[#14251f]/20 pt-4 text-sm text-[#5c6258]"
            >
              <summary className="focus-ring cursor-pointer font-semibold text-[#14251f]">
                Ver detalle: seguridad, soporte y uso sin conexión
              </summary>
              <div className="mt-4 grid gap-3">
                <p>
                  <strong className="text-[#14251f]">Cada negocio, por separado:</strong>{" "}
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
                        className="mt-1 h-4 w-4 shrink-0 text-[#2f6b4f]"
                      />
                      {item}
                    </li>
                  ))}
                </ul>
                <p>
                  <strong className="text-[#14251f]">Tu negocio es tuyo.</strong>{" "}
                  Cada negocio mantiene sus propios clientes, ventas y números.
                  Además, podés exportar tu catálogo a Excel o CSV.
                </p>
                <p>
                  <strong className="text-[#14251f]">Uso sin conexión:</strong>{" "}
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
          className="scroll-mt-24 bg-[#f4efe4] py-16 sm:py-20 lg:py-[92px]"
        >
          <div className="mx-auto grid w-[min(1200px,calc(100%-30px))] gap-10 sm:w-[min(1200px,calc(100%-48px))] lg:grid-cols-[0.68fr_1.32fr] lg:gap-16">
            <div className="lg:sticky lg:top-28 lg:self-start">
              <Etiqueta>Antes de empezar</Etiqueta>
              <h2 className="mt-4 font-display text-[2.6rem] font-semibold leading-[0.95] tracking-[-0.045em] sm:text-[3.3rem] lg:text-[4rem]">
                Preguntas que{" "}
                <span className="text-[#d94726]">sí importan.</span>
              </h2>
              <p className="mt-4 max-w-[380px] text-[1.02rem] leading-[1.65] text-[#5c6258]">
                Lo que necesitás saber antes de crear tu cuenta. Sin letra
                chica.
              </p>

              <div
                id="carga-catalogo"
                className="mt-7 max-w-[380px] rounded-[20px] border border-[#d8cebb] bg-[#fffaf0] p-5"
              >
                <h3 className="font-display text-[1.35rem] font-semibold leading-tight">
                  ¿Preferís que lo carguemos nosotros?
                </h3>
                <p className="mt-2 text-sm leading-[1.6] text-[#5c6258]">
                  Es opcional y se cotiza aparte: remota o con visita al local,
                  según cantidad y ubicación. No tiene precio fijo ni plazo
                  prometido en la app.
                </p>
                <div className="mt-3">
                  <SolicitudCatalogoModal />
                </div>
              </div>
            </div>

            <div>
              {preguntas.map((item) => (
                <details
                  key={item.pregunta}
                  data-faq-plegable="true"
                  className="group border-b border-[#d8cebb] py-4 first:border-t first:border-[#d8cebb]"
                >
                  <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-5 rounded-sm font-display text-[1.08rem] font-semibold leading-snug text-[#14251f]">
                    {item.pregunta}
                    <span
                      aria-hidden="true"
                      className="shrink-0 font-sans text-[1.35rem] font-normal leading-none text-[#9b3a24] group-open:hidden"
                    >
                      +
                    </span>
                    <span
                      aria-hidden="true"
                      className="hidden shrink-0 font-sans text-[1.35rem] font-normal leading-none text-[#9b3a24] group-open:inline"
                    >
                      −
                    </span>
                  </summary>
                  <p className="mt-3 max-w-[750px] text-[#5c6258]">{item.respuesta}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section
          id="cierre"
          className="relative scroll-mt-24 overflow-hidden bg-[#ff5a36] py-16 text-[#14251f] sm:py-20 lg:py-[100px]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-28 -top-36 h-[420px] w-[420px] rounded-full border-[36px] border-[#14251f]/10"
          />
          <div className="relative mx-auto flex w-[min(1200px,calc(100%-30px))] flex-col items-start justify-between gap-8 sm:w-[min(1200px,calc(100%-48px))] lg:flex-row lg:items-end">
            <div>
              <p className="inline-flex items-center gap-2 text-[0.72rem] font-bold uppercase tracking-[0.18em] text-[#14251f]">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#14251f]" />
                Tu próximo cierre
              </p>
              <h2 className="mt-4 max-w-[720px] font-display text-[2.8rem] font-semibold leading-[0.9] tracking-[-0.05em] sm:text-[4rem] lg:text-[4.9rem]">
                El próximo cierre
                <span className="block">puede ser distinto.</span>
              </h2>
              <p className="mt-4 max-w-[560px] text-[1.05rem] leading-[1.6] text-[#14251f]">
                Creá tu cuenta gratis, cargá tus primeros productos y empezá a
                vender con todo en orden.
              </p>
            </div>
            <Boton href={registroHref} tono="tinta" className="shrink-0">
              Crear mi cuenta gratis{" "}
              <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
            </Boton>
          </div>
        </section>
      </main>

      <footer className="bg-[#f4efe4] pb-28 pt-8 text-sm text-[#5c6258] md:pb-10">
        <div className="mx-auto flex w-[min(1200px,calc(100%-30px))] flex-col justify-between gap-5 sm:w-[min(1200px,calc(100%-48px))] md:flex-row md:items-center">
          <div>
            <Link
              href="#inicio"
              className="focus-ring inline-flex items-center gap-2 rounded-md font-display font-semibold text-[#14251f]"
            >
              <LogoGadu alt="" className="h-7 w-auto" />
              GADU{" "}
              <span className="font-sans text-[0.85rem] font-medium text-[#6c6c5f]">
                Control
              </span>
            </Link>
            <p className="mt-2">Hecho para negocios de verdad. © {new Date().getFullYear()} GADU Control.</p>
          </div>
          <nav
            aria-label="Enlaces del sitio"
            className="flex flex-wrap items-center gap-x-5 gap-y-1"
          >
            <Link href={hrefConOrigen("/terminos")} className="hover:text-[#14251f] hover:underline">
              Términos
            </Link>
            <Link href={hrefConOrigen("/privacidad")} className="hover:text-[#14251f] hover:underline">
              Privacidad
            </Link>
            <Link href={hrefConOrigen("/cookies")} className="hover:text-[#14251f] hover:underline">
              Cookies
            </Link>
            <Link href={hrefConOrigen("/aviso-legal")} className="hover:text-[#14251f] hover:underline">
              Aviso legal
            </Link>
            {MARCA.turnosUrl ? (
              <a
                id="ecosistema-titulo"
                href={urlTurnosDesdeControl(MARCA.turnosUrl) ?? undefined}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#14251f] hover:underline"
              >
                Conocer GADU Turnos
              </a>
            ) : null}
            <Link href={loginHref} className="font-bold text-[#9b3a24] hover:underline">
              Iniciar sesión
            </Link>
          </nav>
        </div>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#d8cebb] bg-[#fffaf0]/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
        <Link
          href={registroHref}
          className="focus-ring inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#14251f] px-5 py-3 text-sm font-bold text-[#fffaf0]"
        >
          Empezar gratis{" "}
          <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}
