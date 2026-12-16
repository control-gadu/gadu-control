/**
 * Recorte 4:5 de fotos de producto.
 *
 * Todo el cálculo vive acá (sin React ni DOM) para poder probarlo con
 * `node --test`. El ajuste no depende de la pantalla:
 *
 * - `zoom` va de 1 (cover: el recorte más grande 4:5 que entra en la foto, sin
 *   huecos) a 4.
 * - `x` e `y` están normalizados en [-1, 1]. 0 centra el encuadre; ±1 lo lleva
 *   al borde del margen disponible en la foto fuente para ese eje. Si un eje no
 *   tiene margen (la foto ya entra justa en ese sentido), el valor se ignora.
 *
 * El rectángulo que devuelve `rectanguloRecorte` está en píxeles de la imagen
 * fuente y siempre mide 4:5.
 */

export const ASPECTO_RECORTE = 4 / 5;
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;

export interface DimensionesImagen {
  ancho: number;
  alto: number;
}

export interface AjusteRecorte {
  zoom: number;
  /** -1 = borde izquierdo del margen, 0 = centrado, 1 = borde derecho. */
  x: number;
  /** -1 = borde superior del margen, 0 = centrado, 1 = borde inferior. */
  y: number;
}

export const AJUSTE_RECORTE_INICIAL: AjusteRecorte = {
  zoom: ZOOM_MIN,
  x: 0,
  y: 0,
};

/** Ancho máximo (px) del archivo que se genera al confirmar. */
const SALIDA_MAX_ANCHO = 1080;

function esNumeroFinito(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor);
}

function limitar(valor: number, minimo: number, maximo: number): number {
  if (valor < minimo) return minimo;
  if (valor > maximo) return maximo;
  return valor;
}

function limitarUnidad(valor: unknown): number {
  if (typeof valor !== "number" || Number.isNaN(valor)) return 0;
  return limitar(valor, -1, 1);
}

function medidasValidas(
  dimensiones: DimensionesImagen | null | undefined,
): DimensionesImagen | null {
  if (!dimensiones || typeof dimensiones !== "object") return null;
  const { ancho, alto } = dimensiones;
  if (!esNumeroFinito(ancho) || !esNumeroFinito(alto)) return null;
  if (ancho <= 0 || alto <= 0) return null;
  return { ancho, alto };
}

function rectanguloVacio(): { x: number; y: number; ancho: number; alto: number } {
  return { x: 0, y: 0, ancho: 0, alto: 0 };
}

/** Lleva cualquier zoom a [ZOOM_MIN, ZOOM_MAX]. NaN o valores raros → 1. */
export function limitarZoom(valor: number): number {
  if (typeof valor !== "number" || Number.isNaN(valor)) return ZOOM_MIN;
  return limitar(valor, ZOOM_MIN, ZOOM_MAX);
}

/**
 * Devuelve un ajuste completo y seguro: zoom dentro de rango y x/y en [-1, 1].
 * Acepta objetos parciales o nulos sin compartir referencias con la entrada.
 */
export function limitarAjusteRecorte(
  ajuste: Partial<AjusteRecorte> | null | undefined,
): AjusteRecorte {
  const fuente: Partial<AjusteRecorte> =
    ajuste && typeof ajuste === "object" ? ajuste : {};
  return {
    zoom: limitarZoom(fuente.zoom ?? ZOOM_MIN),
    x: limitarUnidad(fuente.x),
    y: limitarUnidad(fuente.y),
  };
}

/**
 * Rectángulo de recorte 4:5 en píxeles de la foto fuente.
 *
 * Con zoom 1 es un "cover": se usa el ancho o el alto completo (el que límite)
 * y se recorta la dimensión sobrante. Cada incremento de zoom achica el
 * rectángulo proporcionalmente. `x` e `y` recorren el margen que sobra.
 *
 * Dimensiones inválidas → rectángulo vacío. Nunca devuelve negativos ni NaN.
 */
export function rectanguloRecorte(
  dimensiones: DimensionesImagen,
  ajuste: AjusteRecorte,
): { x: number; y: number; ancho: number; alto: number } {
  const medidas = medidasValidas(dimensiones);
  if (!medidas) return rectanguloVacio();

  const {
    zoom,
    x: xNormalizado,
    y: yNormalizado,
  } = limitarAjusteRecorte(ajuste);
  const { ancho: anchoFuente, alto: altoFuente } = medidas;

  // Cover: el mayor rectángulo 4:5 que cabe en la fuente.
  let ancho = Math.min(anchoFuente, altoFuente * ASPECTO_RECORTE) / zoom;
  let alto = ancho / ASPECTO_RECORTE;

  // Por redondeo binario la división puede pasarse un pelo de la fuente.
  // Corregimos para garantizar que el recorte nunca se salga de la imagen.
  if (alto > altoFuente) {
    alto = altoFuente;
    ancho = alto * ASPECTO_RECORTE;
  }
  if (ancho > anchoFuente) {
    ancho = anchoFuente;
    alto = ancho / ASPECTO_RECORTE;
  }
  if (
    !esNumeroFinito(ancho) ||
    !esNumeroFinito(alto) ||
    ancho <= 0 ||
    alto <= 0
  ) {
    return rectanguloVacio();
  }

  const sobraX = Math.max(0, anchoFuente - ancho);
  const sobraY = Math.max(0, altoFuente - alto);
  // 0 → centro, 1 → borde derecho/inferior, -1 → borde izquierdo/superior.
  const x = limitar((sobraX / 2) * (1 + xNormalizado), 0, sobraX);
  const y = limitar((sobraY / 2) * (1 + yNormalizado), 0, sobraY);

  return { x, y, ancho, alto };
}

/**
 * Aplica un arrastre de la foto dentro del marco al ajuste actual.
 *
 * `dxMarco`/`dyMarco` están en píxeles del marco visible y `anchoMarco`/
 * `altoMarco` son sus medidas en esas mismas unidades (normalmente el tamaño
 * CSS del canvas). Arrastrar la imagen hacia la derecha (dx > 0) mueve el
 * encuadre hacia la izquierda en la fuente, como si la foto siguiera al dedo.
 * El resultado siempre queda dentro de [-1, 1] y un eje sin margen no cambia.
 *
 * Entradas inválidas (deltas NaN, marco en cero, dimensiones rotas) devuelven
 * el ajuste saneado sin mover nada.
 */
export function desplazarRecorte(
  ajuste: AjusteRecorte,
  dxMarco: number,
  dyMarco: number,
  dimensiones: DimensionesImagen,
  anchoMarco: number,
  altoMarco: number,
): AjusteRecorte {
  const base = limitarAjusteRecorte(ajuste);
  const medidas = medidasValidas(dimensiones);
  if (!medidas) return base;
  if (!esNumeroFinito(anchoMarco) || anchoMarco <= 0) return base;
  if (!esNumeroFinito(altoMarco) || altoMarco <= 0) return base;

  const rect = rectanguloRecorte(medidas, base);
  if (rect.ancho <= 0 || rect.alto <= 0) return base;

  const dx = esNumeroFinito(dxMarco) ? dxMarco : 0;
  const dy = esNumeroFinito(dyMarco) ? dyMarco : 0;

  const sobraX = Math.max(0, medidas.ancho - rect.ancho);
  const sobraY = Math.max(0, medidas.alto - rect.alto);
  // Medio margen: es lo que recorre x (o y) al pasar de 0 a 1.
  const margenX = sobraX / 2;
  const margenY = sobraY / 2;
  // Cuántos píxeles de la fuente representa cada píxel del marco.
  const escalaX = rect.ancho / anchoMarco;
  const escalaY = rect.alto / altoMarco;

  const x =
    margenX > 0
      ? limitar(base.x - (dx * escalaX) / margenX, -1, 1)
      : base.x;
  const y =
    margenY > 0
      ? limitar(base.y - (dy * escalaY) / margenY, -1, 1)
      : base.y;

  return { zoom: base.zoom, x, y };
}

/**
 * Tamaño en píxeles del recorte que se exporta.
 *
 * - Relación 4:5. El ancho se redondea hacia abajo (así nunca se pasa del
 *   tope ni agranda) y el alto se redondea al entero más cercano.
 * - Por defecto el ancho máximo es 1080 px.
 * - Nunca agranda: si el recorte mide menos que el tope, conserva ese ancho.
 *   La única excepción es el mínimo de 1 px para no generar un canvas vacío.
 * - `rect` se asume 4:5 (es lo que produce `rectanguloRecorte`).
 */
export function dimensionesSalidaRecorte(
  rect: { ancho: number; alto: number },
  maxAncho: number = SALIDA_MAX_ANCHO,
): { ancho: number; alto: number } {
  if (!rect || typeof rect !== "object") return { ancho: 0, alto: 0 };
  if (
    !esNumeroFinito(rect.ancho) ||
    !esNumeroFinito(rect.alto) ||
    rect.ancho <= 0 ||
    rect.alto <= 0
  ) {
    return { ancho: 0, alto: 0 };
  }

  const tope =
    esNumeroFinito(maxAncho) && maxAncho > 0
      ? Math.max(1, Math.floor(maxAncho))
      : SALIDA_MAX_ANCHO;
  const ancho = Math.max(1, Math.min(Math.floor(rect.ancho), tope));
  const alto = Math.max(1, Math.round(ancho / ASPECTO_RECORTE));
  return { ancho, alto };
}
