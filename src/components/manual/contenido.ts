/**
 * Contenido del Manual Operativo (Fase: manual didáctico).
 *
 * Vive separado de los componentes para poder testearlo como dato puro:
 * acá no hay React, ni estado, ni acceso a red. Cada sección está pensada
 * como una situación real ("para qué sirve", "en el día a día", "qué evitar")
 * y no como una lista de ítems suelta.
 *
 * Regla de oro: todo lo que dice este archivo tiene que coincidir con el
 * código real de permisos (`src/lib/accesoActual.ts`) y de navegación
 * (`src/lib/navAcceso.ts`). Si cambia un permiso, se actualiza acá.
 */

/** Perfiles de cuenta que existen en la libreta (el superadmin queda afuera). */
export type PerfilManual = "duena" | "empleada" | "revendedora";

export interface PerfilDefinicion {
  id: PerfilManual;
  /** Etiqueta corta para los chips de filtro. */
  etiqueta: string;
  /** Cómo se llama el rol en el código y en la app. */
  nombreReal: string;
}

export const PERFILES: readonly PerfilDefinicion[] = [
  { id: "duena", etiqueta: "Dueña/o", nombreReal: "Admin (dueña del negocio)" },
  { id: "empleada", etiqueta: "Empleada/o", nombreReal: "Empleado/a de mostrador" },
  { id: "revendedora", etiqueta: "Revendedora/or", nombreReal: "Revendedor/a" },
] as const;

/** Categorías temáticas para filtrar el manual por tema, no solo por rol. */
export type CategoriaManual =
  | "todos"
  | "empezar"
  | "catalogo"
  | "ventas"
  | "equipo"
  | "cuenta"
  | "seguridad";

export const CATEGORIAS_MANUAL: readonly {
  id: CategoriaManual;
  etiqueta: string;
  icono: string; // nombre del icono de lucide-react
}[] = [
  { id: "todos", etiqueta: "Todo el manual", icono: "BookOpen" },
  { id: "empezar", etiqueta: "Primeros pasos", icono: "PlayCircle" },
  { id: "catalogo", etiqueta: "Catálogo y stock", icono: "Package" },
  { id: "ventas", etiqueta: "Ventas y cuotas", icono: "ShoppingCart" },
  { id: "equipo", etiqueta: "Equipo y revendedoras", icono: "Users" },
  { id: "cuenta", etiqueta: "Mi cuenta y perfil", icono: "User" },
  { id: "seguridad", etiqueta: "Seguridad y respaldo", icono: "Shield" },
] as const;

export interface PasoManual {
  titulo: string;
  detalle: string;
}

export interface SeccionManual {
  id: string;
  /** Categoría temática para filtrar (además del filtro por perfil). */
  categoria: CategoriaManual;
  /** Eyebrow contextual: "Primeros pasos", "Catálogo", "Ventas", etc. */
  eyebrow: string;
  titulo: string;
  /** A quién le sirve: "todos" o la lista de perfiles. */
  para: "todos" | readonly PerfilManual[];
  /** Una o dos frases: para qué sirve, en lenguaje de negocio. */
  paraQue: string;
  /** La situación real, paso a paso, con verbo de acción inicial. */
  diaADia: readonly PasoManual[];
  /** Errores típicos que conviene no repetir. */
  evitar: readonly string[];
  /** Recuadro ámbar: riesgo o límite que no se puede pasar por alto. */
  ojo: string;
  /** Recuadro verde: atajo que ahorra tiempo. */
  tip: string;
  /** Sólo la sección de permisos muestra además la tabla de roles. */
  bloqueRoles?: boolean;
}

/** Ilustración SVG simple por sección (inline, sin dependencias externas). */
export const ILUSTRACIONES_SECCION: Record<string, string> = {
  "primeros-pasos": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><rect x="8" y="16" width="48" height="36" rx="6" stroke="currentColor" stroke-width="2"/><rect x="12" y="20" width="20" height="4" rx="1" fill="currentColor"/><rect x="12" y="26" width="36" height="3" rx="1" fill="currentColor" opacity="0.5"/><rect x="12" y="32" width="28" height="3" rx="1" fill="currentColor" opacity="0.5"/><circle cx="48" cy="20" r="6" stroke="currentColor" stroke-width="2"/><path d="M46 18 L50 22 M50 18 L46 22" stroke="currentColor" stroke-width="2"/></svg>`,
  "roles-permisos": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><rect x="10" y="10" width="20" height="44" rx="4" stroke="currentColor" stroke-width="2"/><rect x="34" y="10" width="20" height="44" rx="4" stroke="currentColor" stroke-width="2"/><path d="M20 18 L30 18 M20 30 L30 30 M20 42 L30 42" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  "duena": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><circle cx="32" cy="20" r="10" stroke="currentColor" stroke-width="2"/><path d="M10 54 Q10 38 22 38 Q32 38 32 30 Q32 38 42 38 Q54 38 54 54" stroke="currentColor" stroke-width="2"/><path d="M32 10 L32 14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  "empleada": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><rect x="14" y="10" width="36" height="12" rx="4" stroke="currentColor" stroke-width="2"/><rect x="14" y="26" width="36" height="24" rx="4" stroke="currentColor" stroke-width="2"/><rect x="18" y="30" width="8" height="8" rx="2" fill="currentColor" opacity="0.4"/><rect x="38" y="30" width="8" height="8" rx="2" fill="currentColor" opacity="0.4"/></svg>`,
  "revendedora": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><path d="M18 46 L46 46" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="34" r="8" stroke="currentColor" stroke-width="2"/><path d="M32 18 L32 26 M24 34 L40 34" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18 46 L18 40 M46 46 L46 40" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
  "catalogo-publico": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><rect x="8" y="10" width="48" height="40" rx="6" stroke="currentColor" stroke-width="2"/><rect x="12" y="14" width="20" height="4" rx="1" fill="currentColor"/><rect x="12" y="22" width="36" height="3" rx="1" fill="currentColor" opacity="0.5"/><rect x="12" y="28" width="28" height="3" rx="1" fill="currentColor" opacity="0.5"/><circle cx="52" cy="18" r="4" stroke="currentColor" stroke-width="1.5"/><path d="M50 16 L54 20 M54 16 L50 20" stroke="currentColor" stroke-width="1.5"/></svg>`,
  "seguridad-respaldo": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><path d="M32 8 L32 16 M56 32 L48 32 M32 56 L32 48 M8 32 L16 32" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M32 32 m-16 0 a16 16 0 1 0 32 0 a16 16 0 1 0 -32 0" stroke="currentColor" stroke-width="2"/><path d="M32 26 L32 38 M26 32 L38 32" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`,
} as const;

export const SECCIONES_MANUAL: readonly SeccionManual[] = [
  {
    id: "primeros-pasos",
    categoria: "empezar",
    eyebrow: "Primeros pasos",
    titulo: "Abrí la libreta y dejá todo listo",
    para: "todos",
    paraQue:
      "Dejar la libreta funcionando en el teléfono de cada persona del equipo, con o sin internet, antes de la primera venta.",
    diaADia: [
      {
        titulo: "Entrá con tu cuenta de Google",
        detalle:
          "Una cuenta de Google = un negocio. Si te equivocaste de cuenta, cerrá sesión desde Cuenta y volvé a entrar con la correcta.",
      },
      {
        titulo: "Aceptá la invitación del equipo",
        detalle:
          "La dueña comparte un enlace /invitacion/<token>. Es de un solo uso y caduca: si ya se usó, pedí uno nuevo.",
      },
      {
        titulo: "Instalá la app en el teléfono",
        detalle:
          "En iPhone: Compartir → Añadir a pantalla de inicio. En Android: menú ⋮ → Instalar app. Queda como una app más, sin pasar por la tienda.",
      },
      {
        titulo: "Probala sin señal",
        detalle:
          "Abrí el catálogo en modo avión. La libreta sigue respondiendo y sube los cambios sola cuando vuelve la conexión.",
      },
      {
        titulo: "Completá tu perfil",
        detalle:
          "Nombre y WhatsApp en Perfil. Ahí también elegís las etiquetas de género: se guardan solo en este dispositivo, no viajan a otros.",
      },
    ],
    evitar: [
      "Compartir una misma cuenta de Google entre dos personas: se mezclan los datos y la trazabilidad.",
      "Reusar una invitación vieja que ya fue utilizada o que ya venció.",
    ],
    ojo:
      "Antes de desinstalar la app o borrar datos del navegador, mirá el semáforo de sincronización. Si hay cambios sin subir, el borrado se bloquea a propósito.",
    tip:
      "Instalá la app el primer día: abre más rápido y no dependés de buscar el link en WhatsApp cada vez.",
  },
  {
    id: "roles-permisos",
    categoria: "equipo",
    eyebrow: "Equipo y permisos",
    titulo: "Quién puede qué (y dónde está el candado)",
    para: "todos",
    paraQue:
      "Saber de antemano qué ve y qué puede hacer cada persona, para no exponer costos, caja ni datos del negocio sin querer.",
    diaADia: [
      {
        titulo: "Empezá por el área",
        detalle:
          "La tabla está agrupada por Catálogo, Ventas y cobros, Equipo y plata, y Cuenta. Buscá el área de la duda antes de bajar fila por fila.",
      },
      {
        titulo: "Mirá el candado de perfil",
        detalle:
          "Empleada y revendedora no pueden compartir el catálogo hasta completar nombre y WhatsApp en Perfil. La dueña no tiene ese candado.",
      },
      {
        titulo: "Ante la duda, preguntá",
        detalle:
          "Si una acción figura como bloqueada, no la fuerces: pedísela a la dueña. El sistema la va a frenar igual.",
      },
    ],
    evitar: [
      "Mostrar la pantalla del precio de costo a una empleada o revendedora.",
      "Prestar la cuenta de la dueña para \"una venta rápida\".",
    ],
    ojo:
      "El precio de costo, los márgenes, el arqueo de caja y la Bóveda son exclusivos de la dueña. La Bóveda protege el Balance, no el catálogo.",
    tip:
      "Para capacitar a alguien nuevo, abrí esta página con el filtro de su perfil: ve solo lo que le corresponde.",
    bloqueRoles: true,
  },
  {
    id: "duena",
    categoria: "ventas",
    eyebrow: "Dueña",
    titulo: "Tu día en la libreta, de la apertura al cierre",
    para: ["duena"],
    paraQue:
      "Llevar el negocio de punta a punta: delegar consultas, publicar, vender, entregar tenencia y cerrar el día con la caja cuadrada.",
    diaADia: [
      {
        titulo: "Arrancá en Hoy",
        detalle:
          "El Radar del Día muestra las ventas del día, las consultas pendientes, el stock bajo y el mensaje de la fecha. Es el tablero de la mañana.",
      },
      {
        titulo: "Delegá una consulta de WhatsApp",
        detalle:
          "Si te escribió una clienta y querés que la atienda tu empleada, reenviá el mensaje al chat del negocio y avisale. La venta queda a nombre de quien la carga, así sabés siempre quién la hizo.",
      },
      {
        titulo: "Cargá o ajustá un producto",
        detalle:
          "En Catálogo: foto, nombre, precio de contado y plan de cuotas. El precio de costo solo lo ves vos. Al crear o duplicar, la app sugiere un SKU correlativo (PREFIJO-001, PREFIJO-002…) que nunca choca con el original.",
      },
      {
        titulo: "Ocultá lo que no querés mostrar",
        detalle:
          "Icono de ojo más vencimiento: indefinido, 1 semana, 1 mes o una fecha elegida. Cuando vence, el producto vuelve a mostrarse solo.",
      },
      {
        titulo: "Armá un combo o una promo relámpago",
        detalle:
          "El combo agrupa productos con un porcentaje sugerido. La promo relámpago tiene duración (24, 48 o 72 horas) y aparece destacada arriba del catálogo.",
      },
      {
        titulo: "Revisá qué falta y qué no se mueve",
        detalle:
          "En Catálogo, los productos sin foto o marcados para revisión salen en rojo, y \"Revisar catálogo\" los agrupa. El stock bajo (1 o 2 unidades) aparece en el Radar. Las etiquetas de \"más vendido\" y \"temporada\" las ponés a mano: sirven para empujar lo que sí rota.",
      },
      {
        titulo: "Entregá tenencia a una revendedora",
        detalle:
          "En Administración → Tenencia asignás unidades y ves cuánto tiene en mano. Si vende, baja del stock total y de su tenencia; si devuelve lo que no vendió, vuelve al disponible.",
      },
      {
        titulo: "Cerrá el día",
        detalle:
          "El arqueo de caja muestra el total del día y la diferencia. La Bóveda pide PIN (y biometría si la activaste) y se bloquea sola a los 5 minutos de inactividad.",
      },
    ],
    evitar: [
      "Lanzar una promo sin mirar el stock bajo del Radar.",
      "Registrar una devolución sin motivo: sin motivo no queda trazable.",
    ],
    ojo:
      "Una devolución repone el stock y deja la venta, sus cuotas y sus pagos como historial. No se borra nada: se corrige con trazabilidad.",
    tip:
      "Antes de una promo grande, exportá el CSV del catálogo desde Administración. Si algo sale mal, volvés atrás sin perder el catálogo.",
  },
  {
    id: "empleada",
    categoria: "ventas",
    eyebrow: "Empleada",
    titulo: "Atender, cargar y compartir sin pisar la plata del negocio",
    para: ["empleada"],
    paraQue:
      "Atender el mostrador y el WhatsApp, cargar ventas y cobrar cuotas, sin acceso a costos, caja ni a la identidad del negocio.",
    diaADia: [
      {
        titulo: "Destrabá tu perfil",
        detalle:
          "Completá nombre y un WhatsApp válido en Perfil. Sin eso, la app no te deja compartir el catálogo (es el candado de perfil).",
      },
      {
        titulo: "Revisá el catálogo del día",
        detalle:
          "En Catálogo mirá los productos que salen en rojo: están sin foto o marcados para revisión urgente. \"Revisar catálogo\" los lista juntos para no ir uno por uno.",
      },
      {
        titulo: "Compartí a nombre del negocio",
        detalle:
          "El link sale con tu referencia, pero el crédito es del negocio: no hay comisión automática. Sirve para saber quién atendió cada consulta.",
      },
      {
        titulo: "Cargá la venta que vino por WhatsApp",
        detalle:
          "Si en el medio creás una clienta nueva, volvé al mensaje y revisá que sigan los productos y las cuotas precargadas antes de confirmar.",
      },
      {
        titulo: "Cobrá cuotas y registrá devoluciones",
        detalle:
          "Marcá el pago del mes, o registrá la devolución total o parcial con su motivo. El stock vuelve al catálogo automáticamente.",
      },
    ],
    evitar: [
      "Pasar el teléfono con tu sesión abierta a otra persona.",
      "Confirmar una venta sin revisar la modalidad elegida (contado o en cuotas).",
    ],
    ojo:
      "No ves el precio de costo ni la valuación total del catálogo, y no podés cambiar el nombre, el logo ni el link del negocio.",
    tip:
      "Cargá la clienta primero y después volvé al chat: así no perdés lo que ya estaba precargado en la consulta.",
  },
  {
    id: "revendedora",
    categoria: "equipo",
    eyebrow: "Revendedora",
    titulo: "Tu catálogo, tus clientas y tu rendimiento",
    para: ["revendedora"],
    paraQue:
      "Mostrar el catálogo, atender a tus clientas y seguir tus ganancias, sin mezclarte con la caja ni con los costos del negocio.",
    diaADia: [
      {
        titulo: "Destrabá el candado",
        detalle:
          "Abrí Perfil y completá nombre y un WhatsApp válido. Hasta que no lo hagas, la app no te habilita el botón de compartir.",
      },
      {
        titulo: "Compartí con tu referencia",
        detalle:
          "Usá el botón de compartir del catálogo o del producto: el link viaja con tu ?ref=<uuid>, así la clienta queda asociada a vos y la venta te cuenta.",
      },
      {
        titulo: "Atendé la consulta",
        detalle:
          "Respondé por WhatsApp y mandá el link del producto. La consulta multi-producto llega con todo lo que la clienta eligió, contado o en cuotas.",
      },
      {
        titulo: "Cargá tus clientas y tus ventas",
        detalle:
          "Ves y cargás solo tus propios clientes. Cada venta queda a tu nombre, con su cuota y su forma de pago.",
      },
      {
        titulo: "Mirá tus números",
        detalle:
          "En Mi Rendimiento ves tus ventas, tus ganancias (sin costos del negocio) y el saldo a transferir.",
      },
    ],
    evitar: [
      "Copiar el link a mano: si se pierde el ?ref=, la venta no te queda asociada.",
      "Prometer cuotas que ese producto no tiene cargadas.",
    ],
    ojo:
      "El catálogo es solo lectura: no podés editar productos, precios ni la identidad del negocio. Tampoco ves Balance, caja ni precios de costo.",
    tip:
      "Guardá el link con tu referencia en los destacados de tu WhatsApp: lo repetís sin buscarlo cada vez.",
  },
  {
    id: "catalogo-publico",
    categoria: "catalogo",
    eyebrow: "Catálogo público",
    titulo: "Lo que ve tu clienta cuando abre el link",
    para: "todos",
    paraQue:
      "Entender el recorrido de la clienta para acompañarla por WhatsApp y publicar el catálogo con expectativas claras.",
    diaADia: [
      {
        titulo: "Entra sin cuenta",
        detalle:
          "Abre /catalogo/<slug> y navega sin registrarse: bienvenida, destacados, combos y categorías.",
      },
      {
        titulo: "Guarda favoritos",
        detalle:
          "El corazón guarda en el dispositivo de ella, no en la nube. Si cambia de teléfono, esos favoritos no la siguen.",
      },
      {
        titulo: "Arma la consulta",
        detalle:
          "Elige cantidades, compara Contado contra En cuotas y toca consultar: se abre WhatsApp con el mensaje ya armado para la vendedora.",
      },
      {
        titulo: "Descarga la placa",
        detalle:
          "Historias en 1080×1920 o Feed en 1080×1080, lista para publicar en Instagram o TikTok.",
      },
    ],
    evitar: [
      "Prometer stock que el catálogo no muestra.",
      "Recortar la placa antes de publicar: ya viene en la medida correcta.",
    ],
    ojo:
      "El catálogo no cobra ni reserva: la venta se cierra siempre por WhatsApp con la vendedora.",
    tip:
      "Para ver el catálogo como clienta, abrí el link desde una ventana privada o desde otro teléfono: así no usás tu sesión.",
  },
  {
    id: "seguridad-respaldo",
    categoria: "seguridad",
    eyebrow: "Seguridad y respaldo",
    titulo: "Sincronizar, respaldar y pedir soporte",
    para: "todos",
    paraQue:
      "No perder datos cuando cambiás de teléfono o te quedás sin señal, y pedir ayuda sin entregar la cuenta.",
    diaADia: [
      {
        titulo: "Mirá el semáforo",
        detalle:
          "Verde: todo subido. Naranja: está subiendo. Rojo: hubo errores; tocá \"Sincronizar ahora\" antes de seguir.",
      },
      {
        titulo: "Antes de cerrar sesión o borrar datos",
        detalle:
          "Esperá el verde. Si hay cambios pendientes, el borrado local se bloquea a propósito para no perder ventas.",
      },
      {
        titulo: "Cuidá las fotos y el CSV",
        detalle:
          "Fotos JPG o PNG de hasta 5 MB. En la importación elegí Actualizar (respeta lo que ya existe) o Reemplazar (pisa todo el catálogo).",
      },
      {
        titulo: "Respaldá",
        detalle:
          "Exportá el CSV desde Administración y guardalo fuera del teléfono. Es tu copia de emergencia del catálogo.",
      },
      {
        titulo: "Pedí soporte",
        detalle:
          "La dueña genera un código de 6 dígitos que expira y se usa una sola vez, con tu consentimiento. No es tu contraseña ni sirve para entrar a tu cuenta.",
      },
    ],
    evitar: [
      "Reemplazar el catálogo sin exportar antes.",
      "Compartir el código de soporte en grupos o chats abiertos.",
    ],
    ojo:
      "El modo Reemplazar borra lo que había. Con cambios pendientes, primero sincronizá y después importá.",
    tip:
      "Una vez por semana: exportá el CSV y abrí el catálogo en modo avión. Son dos minutos que te ahorran un dolor de cabeza.",
  },
] as const;

/* -------------------------------------------------------------------------- */
/* Roles y permisos                                                           */
/* -------------------------------------------------------------------------- */

/** Nivel de acceso de un perfil a una fila de la tabla. */
export type Acceso = "si" | "no" | "limitado";

export interface FilaRol {
  area: AreaRol;
  accion: string;
  admin: Acceso;
  empleado: Acceso;
  revendedor: Acceso;
  /** Aclaración cuando el acceso es "limitado" (o cuando hace falta). */
  nota?: string;
}

export type AreaRol =
  | "Catálogo"
  | "Ventas y cobros"
  | "Equipo y plata"
  | "Cuenta y perfil";

export const AREAS_ROLES: readonly AreaRol[] = [
  "Catálogo",
  "Ventas y cobros",
  "Equipo y plata",
  "Cuenta y perfil",
] as const;

/**
 * Permisos reales, alineados con `src/lib/accesoActual.ts` y `navAcceso.ts`.
 *
 * Notas de precisión (no cambiar sin volver a chequear el código):
 * - La revendedora SÍ ve el catálogo, pero en sólo lectura (`puedeEditarProductos`).
 * - "Mi Rendimiento" (/rendimiento) es sólo del revendedor en la navegación.
 * - La Bóveda protege Balance/Contabilidad y `puedeVerBalance` es sólo admin.
 * - No existe un rol "cliente": el visitante entra al catálogo público sin cuenta.
 */
export const FILAS_ROLES: readonly FilaRol[] = [
  {
    area: "Catálogo",
    accion: "Ver el catálogo y los precios",
    admin: "si",
    empleado: "si",
    revendedor: "limitado",
    nota: "Sólo lectura: no edita productos ni precios.",
  },
  {
    area: "Catálogo",
    accion: "Crear, editar y duplicar productos",
    admin: "si",
    empleado: "si",
    revendedor: "no",
    nota: "Al duplicar se sugiere un SKU correlativo (PREFIJO-001, PREFIJO-002…).",
  },
  {
    area: "Catálogo",
    accion: "Ver precio de costo y márgenes",
    admin: "si",
    empleado: "no",
    revendedor: "no",
  },
  {
    area: "Catálogo",
    accion: "Ocultar productos (ojo + vencimiento)",
    admin: "si",
    empleado: "si",
    revendedor: "no",
  },
  {
    area: "Catálogo",
    accion: "Combos y promociones relámpago",
    admin: "si",
    empleado: "limitado",
    revendedor: "no",
    nota: "La empleada arma combos; la promo relámpago la publica la dueña.",
  },
  {
    area: "Catálogo",
    accion: "Revisar catálogo y fotos faltantes",
    admin: "si",
    empleado: "si",
    revendedor: "no",
  },
  {
    area: "Ventas y cobros",
    accion: "Cargar clientes",
    admin: "si",
    empleado: "si",
    revendedor: "limitado",
    nota: "Sólo los clientes que carga la propia revendedora.",
  },
  {
    area: "Ventas y cobros",
    accion: "Cargar ventas y cobrar cuotas",
    admin: "si",
    empleado: "si",
    revendedor: "limitado",
    nota: "Sólo para sus propios clientes.",
  },
  {
    area: "Ventas y cobros",
    accion: "Devoluciones con reposición de stock",
    admin: "si",
    empleado: "si",
    revendedor: "limitado",
    nota: "Sólo sobre sus ventas; el stock vuelve al catálogo.",
  },
  {
    area: "Ventas y cobros",
    accion: "Mi Rendimiento (/rendimiento)",
    admin: "no",
    empleado: "no",
    revendedor: "si",
    nota: "La dueña ve el total del negocio en Balance.",
  },
  {
    area: "Ventas y cobros",
    accion: "Compartir catálogo con ?ref=",
    admin: "si",
    empleado: "si",
    revendedor: "si",
  },
  {
    area: "Equipo y plata",
    accion: "Invitar y administrar el equipo",
    admin: "si",
    empleado: "no",
    revendedor: "no",
  },
  {
    area: "Equipo y plata",
    accion: "Tenencia / consignación por revendedora",
    admin: "si",
    empleado: "no",
    revendedor: "no",
  },
  {
    area: "Equipo y plata",
    accion: "Arqueo de caja (cierre del día)",
    admin: "si",
    empleado: "no",
    revendedor: "no",
  },
  {
    area: "Equipo y plata",
    accion: "Ver Balance y contabilidad",
    admin: "si",
    empleado: "no",
    revendedor: "no",
  },
  {
    area: "Equipo y plata",
    accion: "Bóveda (PIN, biometría, bloqueo a los 5 min)",
    admin: "si",
    empleado: "no",
    revendedor: "no",
    nota: "Protege el Balance; se abre con el PIN de la dueña.",
  },
  {
    area: "Cuenta y perfil",
    accion: "Candado de perfil al compartir",
    admin: "no",
    empleado: "si",
    revendedor: "si",
    nota: "Se destraba completando nombre y WhatsApp en Perfil.",
  },
  {
    area: "Cuenta y perfil",
    accion: "Código temporal de soporte",
    admin: "si",
    empleado: "no",
    revendedor: "no",
    nota: "6 dígitos, expira y requiere consentimiento. Lo genera la dueña.",
  },
] as const;

export const NOTA_VISITANTE =
  "El visitante del catálogo público no tiene cuenta ni rol: entra por /catalogo/<slug>, mira los productos, guarda favoritos en su propio dispositivo y consulta por WhatsApp. No ve costos, ni clientes, ni nada del panel privado.";

/** Atajos que se ofrecen cuando la búsqueda no encuentra nada. */
export const SUGERENCIAS_BUSQUEDA: readonly string[] = [
  "sincronizar",
  "candado",
  "SKU",
  "devolución",
  "código",
] as const;