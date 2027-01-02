/**
 * Fuente única de paletas de la libreta (Etapa E1).
 *
 * Este módulo es puro: no importa React ni Next. De acá salen
 *  - el registro de paletas (`PALETAS`),
 *  - la derivación de tokens por modo (`tokensDesdePaleta`),
 *  - el CSS que consume la app (`generarCssPaletas`), que se emite en
 *    `src/app/paletas.css` con `npm run paletas:css`.
 *
 * Regla de oro: ningún token de texto se escribe a mano. Cada valor pasa por
 * `asegurar()`, que lo mezcla con negro (Día) o blanco (Noche) hasta que
 * cumple el objetivo de contraste **contra los tres fondos** (`paper`,
 * `surface`, `surface-2`). Así las 15 paletas × 2 modos quedan en AA sin
 * depender de que alguien recuerde el ratio.
 */

/* -------------------------------------------------------------------------- */
/* Color: utilidades mínimas (sRGB, mismas fórmulas que WCAG)                 */
/* -------------------------------------------------------------------------- */

export type RGB = readonly [number, number, number];
export type ModoPaleta = "dia" | "noche";
export type FamiliaPaleta = "clasica" | "estructurada" | "gradiente";

const NEGRO: RGB = [0, 0, 0];
const BLANCO: RGB = [255, 255, 255];

/** Acepta `#RRGGBB`, `RRGGBB` o un RGB ya resuelto. */
export function aRgb(valor: string | RGB): RGB {
  if (typeof valor !== "string") return valor;
  const limpio = valor.replace("#", "").trim();
  if (limpio.length !== 6) throw new Error(`Color inválido: ${valor}`);
  return [
    parseInt(limpio.slice(0, 2), 16),
    parseInt(limpio.slice(2, 4), 16),
    parseInt(limpio.slice(4, 6), 16),
  ];
}

export function aHex(rgb: RGB): string {
  return (
    "#" +
    rgb
      .map((canal) => Math.max(0, Math.min(255, Math.round(canal))).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

/** Mezcla lineal en sRGB: `t=0` devuelve `a`, `t=1` devuelve `b`. */
export function mezclar(a: RGB, b: RGB, t: number): RGB {
  const f = Math.max(0, Math.min(1, t));
  return [
    a[0] * (1 - f) + b[0] * f,
    a[1] * (1 - f) + b[1] * f,
    a[2] * (1 - f) + b[2] * f,
  ];
}

export function luminancia(rgb: RGB): number {
  const canal = (valor: number) => {
    const v = valor / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * canal(rgb[0]) + 0.7152 * canal(rgb[1]) + 0.0722 * canal(rgb[2]);
}

/** Contraste WCAG entre dos colores (hex o RGB). */
export function contraste(a: string | RGB, b: string | RGB): number {
  const la = luminancia(aRgb(a));
  const lb = luminancia(aRgb(b));
  const claro = Math.max(la, lb);
  const oscuro = Math.min(la, lb);
  return (claro + 0.05) / (oscuro + 0.05);
}

/** Redondea a enteros: es lo que termina en el CSS, así el ratio medido es el real. */
function cuantizar(rgb: RGB): RGB {
  return [
    Math.max(0, Math.min(255, Math.round(rgb[0]))),
    Math.max(0, Math.min(255, Math.round(rgb[1]))),
    Math.max(0, Math.min(255, Math.round(rgb[2]))),
  ];
}

/** El peor contraste del color contra todos los fondos donde va a vivir. */
export function peorContraste(color: string | RGB, fondos: ReadonlyArray<string | RGB>): number {
  return Math.min(...fondos.map((fondo) => contraste(color, fondo)));
}

/**
 * Fuerza el contraste de un color mezclándolo con negro o blanco.
 * Es idempotente: si ya cumple, devuelve el mismo color sin tocarlo.
 * Compara y devuelve colores ya redondeados, para que el hex emitido cumpla
 * exactamente el ratio medido (si no, `#RRGGBB` puede caer 0.01 abajo).
 */
export function asegurar(
  color: string | RGB,
  fondos: ReadonlyArray<string | RGB>,
  objetivo: number,
  direccion: "oscurecer" | "aclarar",
): RGB {
  const base = cuantizar(aRgb(color));
  if (peorContraste(base, fondos) >= objetivo) return base;
  const paso = direccion === "oscurecer" ? NEGRO : BLANCO;
  for (let t = 0.02; t <= 0.96; t += 0.02) {
    const candidato = cuantizar(mezclar(base, paso, t));
    if (peorContraste(candidato, fondos) >= objetivo) return candidato;
  }
  return cuantizar(mezclar(base, paso, 0.96));
}

/**
 * Tinte de fondo (`--accent-soft`, `--secondary-soft`) que mantiene AA con su
 * color de texto. Si el tinte más fuerte no alcanza, se baja el porcentaje:
 * el chip queda más sutil antes que ilegible.
 */
export function tinteConContraste(
  color: RGB,
  superficie: RGB,
  objetivo: number,
  tintes: ReadonlyArray<number>,
): RGB {
  for (const tinte of tintes) {
    const soft = cuantizar(mezclar(superficie, color, tinte));
    if (contraste(color, soft) >= objetivo) return soft;
  }
  const minimo = tintes[tintes.length - 1] ?? 0.03;
  return cuantizar(mezclar(superficie, color, Math.min(minimo, 0.02)));
}

/** `#RRGGBB` → `r g b` (el formato que espera `rgb(var(--token) / alpha)`). */
export function triplete(hex: string): string {
  return aRgb(hex).join(" ");
}

/* -------------------------------------------------------------------------- */
/* Tokens                                                                     */
/* -------------------------------------------------------------------------- */

export interface TokensPaleta {
  paper: string;
  surface: string;
  surface2: string;
  ink: string;
  ink2: string;
  ink3: string;
  line: string;
  lineStrong: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  secondary: string;
  secondarySoft: string;
  secondaryInk: string;
  amber: string;
  danger: string;
  success: string;
  /* Material (E4): sombras y vidrio/relieve tintados con la paleta. */
  shadowInk: string;
  glassHi: string;
  neuHi: string;
  neuLo: string;
}

/** Objetivos de contraste por token (los que pide el plan). */
export const OBJETIVOS = {
  ink: 4.6,
  ink2: 6.0,
  ink3: 4.6,
  accent: 4.6,
  accentInk: 7.0,
  secondaryInk: 4.6,
  senal: 4.6,
} as const;

/** Semillas de señal por modo: se afinan por paleta con `asegurar`. */
const SENAL_DIA = { amber: "#9A5B06", danger: "#9C2B20", success: "#0C5C46" };
const SENAL_NOCHE = { amber: "#E0A64B", danger: "#E4857A", success: "#6FC3A0" };

/* -------------------------------------------------------------------------- */
/* Registro                                                                   */
/* -------------------------------------------------------------------------- */

export const IDS_PALETAS = [
  // Clásicas: se conservan sus valores actuales salvo lo que no cumple AA.
  "libreta",
  "noir",
  "tinta",
  "rose",
  "bosque",
  // Estructuradas: Primary / Accent / Secondary / Background.
  "pizarra",
  "cobalto",
  "lavanda",
  "violeta",
  "durazno",
  "fucsia",
  "turquesa",
  // Gradiente: acento sólido medido + paradas para portadas.
  "aurora",
  "sunset",
  "viola",
] as const;

export type TemaColor = (typeof IDS_PALETAS)[number];

export interface SemillaPaleta {
  id: TemaColor;
  label: string;
  descripcion: string;
  familia: FamiliaPaleta;
  primary: string;
  accent: string;
  secondary: string;
  background: string;
  /** Paradas del degradé (sólo paletas de familia "gradiente"). */
  gradientes?: readonly [string, string, string, string];
  /**
   * Tokens actuales que se conservan tal cual si ya cumplen AA (paletas
   * clásicas). El paso por `asegurar()` sólo modifica lo que falla.
   */
  conservar?: { dia?: Partial<TokensPaleta>; noche?: Partial<TokensPaleta> };
  /** Conserva además `line`, `lineStrong` y `accentSoft` de `conservar`. */
  conservarDerivados?: boolean;
  /** Señales semánticas propias (si faltan, se usan las globales). */
  senales?: {
    dia?: Partial<Pick<TokensPaleta, "amber" | "danger" | "success">>;
    noche?: Partial<Pick<TokensPaleta, "amber" | "danger" | "success">>;
  };
}

const CLASICAS_CONSERVAR: Record<
  "libreta" | "noir" | "tinta" | "rose" | "bosque",
  { dia: Partial<TokensPaleta>; noche: Partial<TokensPaleta> }
> = {
  libreta: {
    dia: {
      paper: "#F7F6F2",
      surface: "#FFFFFF",
      surface2: "#EFECE4",
      ink: "#121F1A",
      ink2: "#46534C",
      ink3: "#5F6B63",
      line: "#DDD8CC",
      lineStrong: "#7A827A",
      accent: "#0F2E26",
      accentInk: "#184237",
      accentSoft: "#E3EAE5",
    },
    noche: {
      paper: "#0B1311",
      surface: "#111B18",
      surface2: "#17241F",
      ink: "#E9E2D3",
      ink2: "#A2ADA6",
      ink3: "#8C9A92",
      line: "#243430",
      lineStrong: "#62736B",
      accent: "#C9A45C",
      accentInk: "#E0C486",
      accentSoft: "#2B2416",
    },
  },
  noir: {
    dia: {
      paper: "#EFEDE7",
      surface: "#FAF8F3",
      surface2: "#E6E2D8",
      ink: "#141312",
      ink2: "#4E4940",
      ink3: "#787164",
      line: "#D5D0C4",
      lineStrong: "#BDB6A6",
      accent: "#8A6A2F",
      accentInk: "#684E1E",
    },
    noche: {
      paper: "#0B0B0C",
      surface: "#151517",
      surface2: "#1E1E21",
      ink: "#F4F1E8",
      ink2: "#BCB7AA",
      ink3: "#8C877B",
      line: "#2C2C30",
      lineStrong: "#3D3D42",
      accent: "#D4AF37",
      accentInk: "#F0DA8C",
    },
  },
  tinta: {
    dia: {
      paper: "#E8EEF2",
      surface: "#F7FAFC",
      surface2: "#DDE7EF",
      ink: "#14202E",
      ink2: "#3F4E5E",
      ink3: "#6B7A89",
      line: "#CBD8E2",
      lineStrong: "#AEC2D2",
      accent: "#1E4E79",
      accentInk: "#163959",
    },
    noche: {
      paper: "#0B1219",
      surface: "#111B24",
      surface2: "#17252F",
      ink: "#E6EEF5",
      ink2: "#B0C3D3",
      ink3: "#8497A8",
      line: "#263A47",
      lineStrong: "#36505F",
      accent: "#7FB4D9",
      accentInk: "#C4E0F0",
    },
  },
  rose: {
    dia: {
      paper: "#F8EFEE",
      surface: "#FFFBFA",
      surface2: "#F3E3E5",
      ink: "#3A2428",
      ink2: "#62464C",
      ink3: "#8B6E73",
      line: "#E7D2D5",
      lineStrong: "#D5B6BB",
      accent: "#A34D5D",
      accentInk: "#803646",
    },
    noche: {
      paper: "#1B1113",
      surface: "#241619",
      surface2: "#2E1C20",
      ink: "#F7E9EB",
      ink2: "#D6B0B8",
      ink3: "#A57E87",
      line: "#432A2F",
      lineStrong: "#573A40",
      accent: "#E8A0AC",
      accentInk: "#F8CDD4",
    },
  },
  bosque: {
    dia: {
      paper: "#F0EEE3",
      surface: "#FAF8F0",
      surface2: "#E8E5D6",
      ink: "#24251A",
      ink2: "#4B4F3B",
      ink3: "#767A64",
      line: "#D8D3C0",
      lineStrong: "#C2BCA5",
      accent: "#5B6B2F",
      accentInk: "#445220",
    },
    noche: {
      paper: "#12150F",
      surface: "#1C2016",
      surface2: "#252B1E",
      ink: "#EDEFE2",
      ink2: "#B9C6A6",
      ink3: "#8C9979",
      line: "#343C2A",
      lineStrong: "#465238",
      accent: "#B5C77A",
      accentInk: "#D9E7AA",
    },
  },
};

export const PALETAS: readonly SemillaPaleta[] = [
  {
    id: "libreta",
    label: "Bullion",
    descripcion: "Papel marfil, verde pino y dorado mate",
    familia: "clasica",
    primary: "#121F1A",
    accent: "#0F2E26",
    secondary: "#9A7432",
    background: "#F7F6F2",
    conservar: CLASICAS_CONSERVAR.libreta,
    conservarDerivados: true,
    senales: {
      dia: { amber: "#8A5A0B", danger: "#A5232E", success: "#1B6B47" },
      noche: { amber: "#E0B25A", danger: "#F08A93", success: "#7CC3A0" },
    },
  },
  {
    id: "noir",
    label: "Noir",
    descripcion: "Negro profundo, dorado y marfil",
    familia: "clasica",
    primary: "#141312",
    accent: "#8A6A2F",
    secondary: "#A98B4A",
    background: "#EFEDE7",
    conservar: CLASICAS_CONSERVAR.noir,
  },
  {
    id: "tinta",
    label: "Tinta",
    descripcion: "Azul marino, gris y papel frío",
    familia: "clasica",
    primary: "#14202E",
    accent: "#1E4E79",
    secondary: "#5A7FA0",
    background: "#E8EEF2",
    conservar: CLASICAS_CONSERVAR.tinta,
  },
  {
    id: "rose",
    label: "Rosé",
    descripcion: "Rosa suave, vino y elegancia",
    familia: "clasica",
    primary: "#3A2428",
    accent: "#A34D5D",
    secondary: "#C07E8A",
    background: "#F8EFEE",
    conservar: CLASICAS_CONSERVAR.rose,
  },
  {
    id: "bosque",
    label: "Bosque",
    descripcion: "Oliva, tierra y madera",
    familia: "clasica",
    primary: "#24251A",
    accent: "#5B6B2F",
    secondary: "#8A9557",
    background: "#F0EEE3",
    conservar: CLASICAS_CONSERVAR.bosque,
  },
  {
    id: "pizarra",
    label: "Pizarra",
    descripcion: "Gris niebla, acero y papel frío",
    familia: "estructurada",
    primary: "#191D23",
    accent: "#57707A",
    secondary: "#7B919C",
    background: "#C5BAC4",
  },
  {
    id: "cobalto",
    label: "Cobalto",
    descripcion: "Azul profundo y cielo",
    familia: "estructurada",
    primary: "#0B1F3B",
    accent: "#2563EB",
    secondary: "#60A5FA",
    background: "#F0F7FF",
  },
  {
    id: "lavanda",
    label: "Lavanda",
    descripcion: "Índigo y violeta eléctrico",
    familia: "estructurada",
    primary: "#0D0B2D",
    accent: "#5B4BFF",
    secondary: "#A78BFA",
    background: "#F7F8FF",
  },
  {
    id: "violeta",
    label: "Amatista",
    descripcion: "Violeta profundo y amatista",
    familia: "estructurada",
    primary: "#5B21B6",
    accent: "#8B5CF6",
    secondary: "#C7B3FF",
    background: "#FAF9FF",
  },
  {
    id: "durazno",
    label: "Durazno",
    descripcion: "Ámbar encendido sobre noche",
    familia: "estructurada",
    primary: "#1F1D2B",
    accent: "#FF7A00",
    secondary: "#FFA94D",
    background: "#FFF8EF",
  },
  {
    id: "fucsia",
    label: "Fucsia",
    descripcion: "Rosa intenso y vino",
    familia: "estructurada",
    primary: "#6D0D3F",
    accent: "#EC4899",
    secondary: "#F9A8D4",
    background: "#FFF9FB",
  },
  {
    id: "turquesa",
    label: "Turquesa",
    descripcion: "Verde agua y menta",
    familia: "estructurada",
    primary: "#0B3D3B",
    accent: "#14B8A6",
    secondary: "#99F6E4",
    background: "#F8FFFE",
  },
  {
    id: "aurora",
    label: "Aurora",
    descripcion: "Azul a violeta con rosa",
    familia: "gradiente",
    primary: "#142033",
    accent: "#3B82F6",
    secondary: "#A78BFA",
    background: "#FBFAF7",
    gradientes: ["#3B82F6", "#60A5FA", "#A78BFA", "#FBCFE8"],
  },
  {
    id: "sunset",
    label: "Sunset",
    descripcion: "Naranja a miel",
    familia: "gradiente",
    primary: "#2A1C12",
    accent: "#EA6113",
    secondary: "#FBB931",
    background: "#FFFAF3",
    gradientes: ["#EA6113", "#F88F22", "#FBB931", "#FFE3B3"],
  },
  {
    id: "viola",
    label: "Viola",
    descripcion: "Verde natural con degradé violeta",
    familia: "gradiente",
    primary: "#14261A",
    accent: "#30B155",
    secondary: "#C2DD6C",
    background: "#F7FBF3",
    gradientes: ["#6D1D8E", "#C64DB5", "#FBB86E", "#FFE3B3"],
  },
];

export const PALETAS_POR_ID = new Map<TemaColor, SemillaPaleta>(
  PALETAS.map((paleta) => [paleta.id, paleta]),
);

/** Ids que versiones anteriores guardaban en `localStorage`. */
export const ALIAS_LEGACY: Readonly<Record<string, TemaColor>> = {
  cielo: "tinta",
  ambar: "noir",
  grafito: "noir",
};

export const TEMA_COLOR_DEFAULT: TemaColor = "libreta";

/**
 * Paletas que el catálogo público puede elegir (Opción B, Fase 93).
 *
 * 5 base + 7 estructuradas = 12. Los 3 gradientes (`aurora`, `sunset`,
 * `viola`) quedan **fuera**: un degradé de fondo compite con las fotos de
 * producto. La base acepta exactamente este conjunto (migración
 * `20270138000000_catalogo_paletas.sql`); ampliarlo exige otra migración.
 */
export const IDS_CATALOGO = [
  "libreta",
  "noir",
  "tinta",
  "rose",
  "bosque",
  "pizarra",
  "cobalto",
  "lavanda",
  "violeta",
  "durazno",
  "fucsia",
  "turquesa",
] as const;

export type TemaCatalogoPublico = (typeof IDS_CATALOGO)[number];

export const PALETAS_CATALOGO: readonly SemillaPaleta[] = PALETAS.filter(
  (paleta) => (IDS_CATALOGO as readonly string[]).includes(paleta.id),
);

export function esTemaColor(valor: unknown): valor is TemaColor {
  return typeof valor === "string" && PALETAS_POR_ID.has(valor as TemaColor);
}

/** Normaliza (y migra) el id guardado en el dispositivo. */
export function migrarIdPaleta(valor: unknown): TemaColor | null {
  if (typeof valor !== "string") return null;
  if (esTemaColor(valor)) return valor;
  return ALIAS_LEGACY[valor] ?? null;
}

/* -------------------------------------------------------------------------- */
/* Derivación de tokens                                                       */
/* -------------------------------------------------------------------------- */

function fondosDe(tokens: TokensPaleta): RGB[] {
  return [aRgb(tokens.paper), aRgb(tokens.surface), aRgb(tokens.surface2)];
}

/**
 * Deriva los tokens de una paleta y los hace pasar por `asegurar()`.
 *
 * Día: papel = Background, tarjeta = Background aclarado, `surface-2` =
 * Background con un 6% de Primary. Noche: papel = Primary muy oscurecido.
 * Las paletas clásicas traen `conservar`, que fija los valores actuales: el
 * forzado sólo cambia lo que no llega a AA (hoy pasa con `--ink-3` en Día).
 */
export function tokensDesdePaleta(paleta: SemillaPaleta, modo: ModoPaleta): TokensPaleta {
  const primario = aRgb(paleta.primary);
  const acento = aRgb(paleta.accent);
  const secundario = aRgb(paleta.secondary);
  const fondo = aRgb(paleta.background);
  const conservar = paleta.conservar?.[modo] ?? {};
  const conservarDerivados = paleta.conservarDerivados === true;
  const esDia = modo === "dia";
  const direccion = esDia ? "oscurecer" : "aclarar";

  const paper = esDia ? fondo : mezclar(primario, NEGRO, 0.45);
  const surface = esDia ? mezclar(fondo, BLANCO, 0.58) : mezclar(paper, BLANCO, 0.07);
  const surface2 = esDia ? mezclar(fondo, primario, 0.06) : mezclar(paper, BLANCO, 0.13);

  const base: TokensPaleta = {
    paper: aHex(paper),
    surface: aHex(surface),
    surface2: aHex(surface2),
    ink: aHex(esDia ? asegurar(primario, [paper, surface, surface2], 8, direccion) : mezclar(BLANCO, fondo, 0.1)),
    ink2: aHex(mezclar(esDia ? primario : mezclar(BLANCO, fondo, 0.1), paper, 0.2)),
    ink3: aHex(mezclar(esDia ? primario : mezclar(BLANCO, fondo, 0.1), paper, 0.36)),
    line: aHex(mezclar(paper, primario, esDia ? 0.14 : 0.2)),
    lineStrong: aHex(mezclar(paper, primario, esDia ? 0.24 : 0.3)),
    accent: aHex(acento),
    accentInk: aHex(acento),
    accentSoft: aHex(mezclar(surface, acento, 0.1)),
    secondary: aHex(secundario),
    secondarySoft: aHex(mezclar(surface, secundario, 0.12)),
    secondaryInk: aHex(secundario),
    amber: SENAL_DIA.amber,
    danger: SENAL_DIA.danger,
    success: SENAL_DIA.success,
    // Material: se recalcula más abajo con los tokens ya ajustados.
    shadowInk: aHex(NEGRO),
    glassHi: aHex(BLANCO),
    neuHi: aHex(BLANCO),
    neuLo: aHex(NEGRO),
  };

  const tokens: TokensPaleta = { ...base, ...conservar };
  const fondos = fondosDe(tokens);
  const surfaceRgb = aRgb(tokens.surface);
  const paperRgb = aRgb(tokens.paper);

  tokens.ink = aHex(asegurar(tokens.ink, fondos, OBJETIVOS.ink, direccion));
  tokens.ink2 = aHex(asegurar(tokens.ink2, fondos, OBJETIVOS.ink2, direccion));
  tokens.ink3 = aHex(asegurar(tokens.ink3, fondos, OBJETIVOS.ink3, direccion));

  // Acento: el mismo token se usa como texto y como relleno de botón, así que
  // tiene que cerrar contra los fondos y contra su propio "soft" (chip).
  tokens.accent = aHex(asegurar(tokens.accent, fondos, OBJETIVOS.accent, direccion));
  const tintes = esDia ? [0.1, 0.07, 0.05, 0.03] : [0.2, 0.14, 0.1, 0.06];
  const accentSoftRgb = tinteConContraste(
    aRgb(tokens.accent),
    surfaceRgb,
    OBJETIVOS.accent,
    tintes,
  );
  if (!conservarDerivados) tokens.accentSoft = aHex(accentSoftRgb);
  const accentSoftFinalRgb = aRgb(tokens.accentSoft);
  tokens.accentInk = aHex(
    asegurar(
      tokens.accentInk,
      [...fondos, accentSoftFinalRgb],
      OBJETIVOS.accentInk,
      direccion,
    ),
  );

  // Secundaria: relleno decorativo + texto AA, también sobre su chip.
  const secondarySoftRgb = cuantizar(
    mezclar(surfaceRgb, aRgb(tokens.secondary), esDia ? 0.12 : 0.18),
  );
  tokens.secondarySoft = aHex(secondarySoftRgb);
  tokens.secondaryInk = aHex(
    asegurar(
      tokens.secondaryInk,
      [...fondos, secondarySoftRgb],
      OBJETIVOS.secondaryInk,
      direccion,
    ),
  );

  if (!conservarDerivados) {
    tokens.line = aHex(mezclar(paperRgb, aRgb(tokens.ink), esDia ? 0.14 : 0.2));
    tokens.lineStrong = aHex(mezclar(paperRgb, aRgb(tokens.ink), esDia ? 0.24 : 0.3));
  }

  // Señales: se afinan por paleta (sobre Pizarra el ámbar y el peligro fijos fallaban).
  const senal = esDia
    ? { ...SENAL_DIA, ...paleta.senales?.dia }
    : { ...SENAL_NOCHE, ...paleta.senales?.noche };
  const fondosSenal = [aRgb(tokens.paper), aRgb(tokens.surface), aRgb(tokens.surface2)];
  tokens.amber = aHex(asegurar(senal.amber, fondosSenal, OBJETIVOS.senal, direccion));
  tokens.danger = aHex(asegurar(senal.danger, fondosSenal, OBJETIVOS.senal, direccion));
  tokens.success = aHex(asegurar(senal.success, fondosSenal, OBJETIVOS.senal, direccion));

  /* ----------------------------------------------------------------------
   * Material (E4): sombras, vidrio y relieve tintados con la paleta.
   *
   * Antes `--neu-hi` era blanco puro, `--neu-lo` negro puro y el filo del
   * vidrio blanco puro; sobre paletas tintadas (Fucsia o Violeta Noche) eso
   * se veía gris y ajeno al tema. Ahora cada modo deriva su propio material.
   * -------------------------------------------------------------------- */
  const inkRgb = aRgb(tokens.ink);
  const paperRgbFinal = aRgb(tokens.paper);
  const accentRgb = aRgb(tokens.accent);

  // Sombra: Día, tinta oscurecida; Noche, el acento apagado (la sombra negra
  // pura desaparece sobre papeles tintados).
  tokens.shadowInk = aHex(
    esDia ? mezclar(NEGRO, inkRgb, 0.18) : mezclar(NEGRO, accentRgb, 0.16),
  );
  // Filo de luz del vidrio: Día, blanco con la superficie; Noche, acento claro.
  tokens.glassHi = aHex(
    esDia ? mezclar(BLANCO, surfaceRgb, 0.22) : mezclar(BLANCO, accentRgb, 0.3),
  );
  // Relieve: el brillo sigue al papel (Día) o al acento (Noche)…
  tokens.neuHi = aHex(
    esDia ? mezclar(BLANCO, surfaceRgb, 0.35) : mezclar(BLANCO, accentRgb, 0.22),
  );
  // …y la sombra del relieve queda por debajo del papel en los dos modos.
  tokens.neuLo = aHex(
    esDia ? mezclar(NEGRO, inkRgb, 0.3) : mezclar(NEGRO, paperRgbFinal, 0.45),
  );

  return tokens;
}

/* -------------------------------------------------------------------------- */
/* Emisión de CSS                                                             */
/* -------------------------------------------------------------------------- */

/** Orden y nombre CSS de cada token. */
const CAMPOS_CSS: ReadonlyArray<[keyof TokensPaleta, string]> = [
  ["paper", "--paper"],
  ["surface", "--surface"],
  ["surface2", "--surface-2"],
  ["ink", "--ink"],
  ["ink2", "--ink-2"],
  ["ink3", "--ink-3"],
  ["line", "--line"],
  ["lineStrong", "--line-strong"],
  ["accent", "--accent"],
  ["accentInk", "--accent-ink"],
  ["accentSoft", "--accent-soft"],
  ["secondary", "--secondary"],
  ["secondarySoft", "--secondary-soft"],
  ["secondaryInk", "--secondary-ink"],
  ["amber", "--amber"],
  ["danger", "--danger"],
  ["success", "--success"],
  ["shadowInk", "--shadow-ink"],
  ["glassHi", "--glass-hi-color"],
  ["neuHi", "--neu-hi"],
  ["neuLo", "--neu-lo"],
];

function cuerpoCss(tokens: TokensPaleta, paleta: SemillaPaleta): string[] {
  const lineas: string[] = [];
  for (const [campo, nombre] of CAMPOS_CSS) {
    lineas.push(`  ${nombre}: ${triplete(tokens[campo])};`);
  }
  if (paleta.gradientes) {
    paleta.gradientes.forEach((parada, indice) => {
      lineas.push(`  --grad-${indice + 1}: ${triplete(parada)};`);
    });
  }
  return lineas;
}

const CABECERA = `/*
 * paletas.css — GENERADO, no editar a mano.
 *
 * Fuente: src/lib/paletas.ts
 * Regenerar: npm run paletas:css
 *
 * Cada paleta define Día (\`:root[data-tema="x"]\`) y Noche
 * (\`:root.dark[data-tema="x"]\`). Los valores de texto ya vienen ajustados
 * para cumplir AA contra paper, surface y surface-2 (>= 4.6 ink/ink-3/accent,
 * >= 6.0 ink-2, >= 7.0 accent-ink). El test tests/paletasContraste.test.ts
 * verifica el contraste y que este archivo coincida con el generador.
 */
`;

/** Fragmento CSS de una paleta (Día + Noche). */
export function cssDePaleta(paleta: SemillaPaleta): string {
  const dia = tokensDesdePaleta(paleta, "dia");
  const noche = tokensDesdePaleta(paleta, "noche");
  return [
    `/* ${paleta.label} — Día */`,
    `:root[data-tema="${paleta.id}"] {`,
    ...cuerpoCss(dia, paleta),
    `}`,
    "",
    `/* ${paleta.label} — Noche */`,
    `:root.dark[data-tema="${paleta.id}"] {`,
    ...cuerpoCss(noche, paleta),
    `}`,
    "",
  ].join("\n");
}

/**
 * Catálogo público (Opción A).
 *
 * El catálogo no tiene un shell propio: el `body` queda fuera del wrapper, así
 * que los tokens se aplican en `body:has([data-catalogo-tema][data-catalogo-modo])`
 * (uno por paleta y por modo). Antes esos bloques estaban escritos a mano en
 * `globals.css` (279 líneas, con los valores viejos y sin material); ahora
 * salen del mismo `tokensDesdePaleta` que el resto de la app.
 *
 * El modo es explícito (`TemaCatalogo` siempre escribe `data-catalogo-modo`),
 * por eso alcanza con 2 bloques por paleta y desaparece el caso especial de
 * Noir en Día.
 */
export function cssDePaletaCatalogo(paleta: SemillaPaleta): string {
  const bloques = (["dia", "noche"] as const).map((modo) => {
    const tokens = tokensDesdePaleta(paleta, modo);
    const etiqueta = modo === "dia" ? "Día" : "Noche";
    const lineas = [
      `  color-scheme: ${modo === "dia" ? "light" : "dark"};`,
      ...cuerpoCss(tokens, paleta),
    ];

    return [
      `/* Catálogo · ${paleta.label} — ${etiqueta} */`,
      `body:has([data-catalogo-tema="${paleta.id}"][data-catalogo-modo="${modo}"]) {`,
      ...lineas,
      `}`,
      "",
    ].join("\n");
  });

  return bloques.join("\n");
}

const CABECERA_CATALOGO = `/* ==========================================================================
 * Catálogo público — mismas paletas, mismo generador.
 *
 * El wrapper del catálogo no tiene tokens propios: viven en el body para que
 * el fondo, el footer y las tarjetas usen exactamente el mismo tema. El modo
 * siempre está presente (\`data-catalogo-modo="dia|noche"\`).
 * ========================================================================== */
`;

/** Contenido completo de `src/app/paletas.css`. */
export function generarCssPaletas(): string {
  const bloques = PALETAS.map((paleta) => cssDePaleta(paleta)).join("\n");
  const catalogo = PALETAS_CATALOGO.map((paleta) =>
    cssDePaletaCatalogo(paleta),
  ).join("\n");

  return `${CABECERA}\n${bloques}\n${CABECERA_CATALOGO}\n${catalogo}`.replace(
    /\n{3,}/g,
    "\n\n",
  );
}
