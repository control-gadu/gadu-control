import {
  evaluarSuscripcion,
  LIMITE_ILIMITADO,
  type EstadoSuscripcion,
  type MotivoBloqueo,
  type PlanSuscripcion,
  type UsoSuscripcion,
} from "./suscripcion.ts";
import { normalizarModulos, type ModulosNegocio } from "./modulos.ts";
import {
  booleano,
  comoObjeto,
  estadoDe,
  motivoDe,
  numero,
  planDe,
  texto,
  usoDe,
} from "./suscripcionParsers.ts";

/**
 * Parser puro de un negocio del listado de Superadmin.
 *
 * Módulo sin Supabase ni Dexie para poder testear el estado Founder sin
 * levantar la app. La regla central: si el payload trae Founder en cualquiera
 * de los niveles conocidos, la tarjeta debe mostrarlo como Founder activo y no
 * arrastrar bloqueos/vencimientos viejos.
 */

export interface NegocioAdmin {
  id: string;
  nombreNegocio: string;
  slug: string | null;
  creadoEn: string | null;
  modulos: ModulosNegocio;
  dueno: {
    userId: string | null;
    email: string | null;
    nombre: string | null;
    telefono: string | null;
  };
  plan: PlanSuscripcion | null;
  /** Código del plan vigente: freemium | pro | premium. */
  planCodigo: string | null;
  /** Plan Pro (freemium): landing pública, catálogo sin tope y revendedoras. */
  planPro: boolean;
  /** La landing está publicada (sólo puede ser true con Plan Pro). */
  landingPublicada: boolean;
  suscripcion: {
    esLifetime: boolean;
    esGratis: boolean;
    lifetimeOtorgadoEn: string | null;
    lifetimeMotivo: string | null;
    limitesIlimitados: boolean;
    estado: EstadoSuscripcion;
    estadoEfectivo: EstadoSuscripcion;
    fechaInicio: string | null;
    fechaVencimiento: string | null;
    saldoDisponible: number;
    diasRestantes: number;
    bloqueada: boolean;
    motivo: MotivoBloqueo;
  };
  uso: UsoSuscripcion;
}

function planFounder(
  planCrudo: Record<string, unknown> | null,
): PlanSuscripcion {
  return {
    id: texto(planCrudo?.id) ?? "founder",
    codigo: "premium",
    nombre: "Founder",
    precioUsd: 0,
    precioBaseUsd: null,
    limiteEmpleados: LIMITE_ILIMITADO,
    limiteRevendedores: LIMITE_ILIMITADO,
    limiteProductos: 1_000,
    liberaLanding: true,
    temasLanding: [],
    disenosLanding: [],
    diasDuracion: 36_500,
    activo: true,
    esGratis: false,
    esLifetime: true,
  };
}

export function parseNegocioAdmin(valor: unknown): NegocioAdmin | null {
  const fila = comoObjeto(valor);
  if (!fila) return null;
  const id = texto(fila.id);
  if (!id) return null;

  const dueno = comoObjeto(fila.dueno);
  const planCrudo = comoObjeto(fila.plan);
  const sus = comoObjeto(fila.suscripcion);
  const esLifetime =
    booleano(sus?.es_lifetime) ||
    booleano(fila.es_lifetime) ||
    booleano(planCrudo?.es_lifetime) ||
    booleano(planCrudo?.esLifetime) ||
    booleano(planDe(fila.plan)?.esLifetime);

  // Si el payload reconoce Founder pero el plan llegó incompleto (sin id),
  // la tarjeta no debe caer en "Sin plan": se completa el plan Founder.
  const plan =
    planDe(fila.plan) ?? (esLifetime ? planFounder(planCrudo) : null);

  // Fix F-06: una Prueba Pro tiene precio 0 pero NO es un plan gratuito.
  // El estado "trial" también manda antes de mirar el precio del plan.
  const esPruebaPro =
    !esLifetime &&
    (booleano(sus?.es_prueba_pro) ||
      booleano(fila.es_prueba_pro) ||
      booleano(planCrudo?.es_prueba_pro) ||
      booleano(planCrudo?.esPruebaPro));
  const estadoEfectivoDeclarado = texto(sus?.estado_efectivo);
  const esTrial = esPruebaPro || estadoEfectivoDeclarado === "trial";

  const esGratis =
    !esLifetime &&
    !esTrial &&
    (booleano(fila.es_gratis) ||
      plan?.esGratis === true ||
      plan?.codigo === "freemium" ||
      plan?.nombre.trim().toLowerCase() === "freemium");

  const evaluado = evaluarSuscripcion({
    estado: estadoDe(sus?.estado),
    fechaVencimiento: texto(sus?.fecha_vencimiento),
    saldoDisponible: Math.max(0, numero(sus?.saldo_disponible)),
    esLifetime,
    esGratis,
    esPruebaPro,
    proTrialHasta: texto(sus?.pro_trial_hasta),
    planCodigo: plan?.codigo ?? null,
  });

  return {
    id,
    nombreNegocio: texto(fila.nombre_negocio) ?? "Negocio",
    slug: texto(fila.slug),
    creadoEn: texto(fila.creado_en),
    modulos: normalizarModulos(fila.modulos),
    dueno: {
      userId: texto(dueno?.user_id),
      email: texto(dueno?.email),
      nombre: texto(dueno?.nombre),
      telefono: texto(dueno?.telefono),
    },
    plan,
    planCodigo: esLifetime
      ? "premium"
      : (texto(fila.plan_codigo) ?? plan?.codigo ?? null),
    planPro:
      esLifetime ||
      booleano(fila.plan_pro) ||
      plan?.liberaLanding === true,
    landingPublicada: booleano(fila.landing_publicada),
    suscripcion: {
      esLifetime,
      esGratis,
      lifetimeOtorgadoEn: texto(sus?.lifetime_otorgado_en),
      lifetimeMotivo: texto(sus?.lifetime_motivo),
      limitesIlimitados: booleano(sus?.limites_ilimitados) || esLifetime,
      estado: estadoDe(sus?.estado),
      estadoEfectivo: esLifetime
        ? "activo"
        : texto(sus?.estado_efectivo) === null
          ? evaluado.estadoEfectivo
          : estadoDe(sus?.estado_efectivo),
      fechaInicio: texto(sus?.fecha_inicio),
      fechaVencimiento: texto(sus?.fecha_vencimiento),
      saldoDisponible: Math.max(0, numero(sus?.saldo_disponible)),
      diasRestantes:
        esLifetime || esGratis
          ? 0
          : sus?.dias_restantes === undefined
            ? evaluado.diasRestantes
            : Math.max(0, Math.trunc(numero(sus?.dias_restantes))),
      bloqueada: esLifetime
        ? false
        : sus?.bloqueada === undefined
          ? evaluado.bloqueada
          : booleano(sus?.bloqueada),
      motivo: esLifetime
        ? "ok"
        : sus?.motivo === undefined
          ? evaluado.motivo
          : motivoDe(sus?.motivo),
    },
    uso: usoDe(fila.uso),
  };
}
