/**
 * Escala de captura del comprobante.
 *
 * El comprobante se descarga como PNG. En escritorio conviene 3–4× para que se
 * vea nítido; en móvil 3–4× genera un canvas enorme y html2canvas puede tardar
 * varios segundos. En pantallas chicas usamos 2× para que la vista previa
 * aparezca rápido.
 *
 * Módulo puro para poder testearlo con `node --test`.
 */

export const RECIBO_ANCHO_BASE = 500;

export function escalaParaCaptura(
  anchoVista = 1024,
  densidadPixel = 1,
): number {
  const ancho = Number(anchoVista);
  const dpr = Number(densidadPixel);
  const anchoSeguro = Number.isFinite(ancho) && ancho > 0 ? ancho : 1024;
  const dprSeguro = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;

  const esMovil = anchoSeguro < 640;
  const minimo = esMovil ? 2 : 3;
  const maximo = esMovil ? 2 : 4;

  return Math.min(maximo, Math.max(minimo, Math.ceil(dprSeguro)));
}
