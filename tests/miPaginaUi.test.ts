import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

/**
 * Contratos de UI de /mi-pagina y landing pública.
 *
 * Sin runner DOM, blindamos las piezas de mayor riesgo: swatches con color,
 * modo Día/Noche del negocio, reseñas opcionales, logo heredado protegido y
 * máximo de 6 destacados.
 */

test("/mi-pagina muestra swatches y respeta el modo del negocio", () => {
  const fuente = leer("src/app/mi-pagina/page.tsx");

  assert.match(fuente, /muestraTemaLanding/);
  assert.match(fuente, /backgroundColor: `rgb\(\$\{muestra\.paper\}\)`/);
  assert.match(fuente, /configEfectiva\.modo/);
  assert.match(fuente, /cambiar\("modo"/);
  assert.match(fuente, /negocio\.modoCatalogo/);
  assert.match(fuente, /aria-label="Previsualizar landing en día o noche"/);
});

test("/mi-pagina permite reseñas opcionales y protege el logo heredado", () => {
  const fuente = leer("src/app/mi-pagina/page.tsx");

  assert.match(fuente, /Mostrar reseñas en mi página/);
  assert.match(fuente, /LANDING_MAX_COMENTARIOS/);
  assert.match(fuente, /googleResenasUrl/);
  assert.match(fuente, /config\.comentarios\.map/);
  assert.match(fuente, /Mostrar carrusel de fotos/);
  assert.match(fuente, /LANDING_MAX_GALERIA/);
  assert.match(fuente, /Botón flotante de WhatsApp/);
  assert.match(fuente, /Preguntas frecuentes/);
  assert.match(fuente, /LANDING_MAX_FAQ/);
  assert.match(fuente, /La portada está cargada desde el dispositivo/);
  assert.match(fuente, /object-top/);
  assert.match(fuente, /sugerencias-direccion/);
  assert.match(fuente, /Av\. Siempreviva 742/);
  assert.match(fuente, /Logo del negocio/);
  assert.match(fuente, /Protegido/);
  // El logo ya no se edita desde la landing.
  assert.doesNotMatch(fuente, /id="landing-logo"/);
  assert.doesNotMatch(fuente, /cambiar\("logoUrl"/);
});

test("el botón flotante reemplaza al formulario inferior y usa saludo", () => {
  const fuente = leer("src/components/landing/consulta-whatsapp.tsx");
  const flotante = leer("src/components/landing/whatsapp-flotante.tsx");
  const editor = leer("src/app/mi-pagina/page.tsx");
  const horarios = leer("src/lib/landing.ts");
  const horariosEditor = leer("src/components/landing/horarios-editor.tsx");

  assert.match(fuente, /telefonoValido/);
  assert.match(fuente, /consulta-telefono/);
  assert.match(fuente, /telefonoCliente/);
  assert.match(flotante, /¡Hola, \$\{comercio\}!/);
  assert.match(flotante, /seccion/);
  assert.match(flotante, /Copiar consulta/);
  assert.match(editor, /HorariosEditor/);
  assert.match(horarios, /Mañana y tarde/);
  assert.match(horariosEditor, /HORAS_HORARIO/);
  assert.match(horariosEditor, /Agregar turno/);
  assert.match(horariosEditor, /Armar turno/);
});

test("la landing pública corta a 6, tiene carruseles y no muestra QR", () => {
  const fuente = leer("src/components/landing/landing-publica-view.tsx");

  assert.match(fuente, /landing\.productos\.slice\(0, 6\)/);
  assert.match(fuente, /<CarruselLanding/);
  assert.match(fuente, /<GaleriaLanding/);
  assert.match(fuente, /<WhatsappFlotante/);
  assert.match(fuente, /<FondoHeroe/);
  assert.doesNotMatch(fuente, /<BienvenidaLanding/);
  assert.doesNotMatch(fuente, /function LogoMarca/);
  assert.match(fuente, /<MapaNegocio/);
  assert.match(fuente, /<PreguntasFrecuentes/);
  assert.doesNotMatch(fuente, /<ConsultaWhatsApp/);
  assert.match(fuente, /if \(!landing\.mostrarResenas\) return null/);
  assert.match(fuente, /if \(!google && comentarios\.length === 0\) return null/);
  assert.match(fuente, /<ResenasLanding/);
  assert.doesNotMatch(fuente, /QrBloque|mostrarQr/);

  const qr = leer("src/components/landing/codigo-qr.tsx");
  assert.match(qr, /AbortSignal\.timeout/);
  assert.doesNotMatch(qr, /window\.open/);
  assert.doesNotMatch(qr, /Abrir imagen del QR/);

  const config = leer("next.config.mjs");
  assert.match(config, /frame-src[^;]*google\.com/);
  assert.match(config, /api\.qrserver\.com/);
});

/* -------------------------------------------------------------------------- */
/* Fase 109: puente con GADU Turnos                                           */
/* -------------------------------------------------------------------------- */

test("/mi-pagina permite conectar la agenda de GADU Turnos", () => {
  const fuente = leer("src/app/mi-pagina/page.tsx");

  assert.match(fuente, /id="landing-turnos"/);
  assert.match(fuente, /cambiar\("urlTurnos"/);
  assert.match(fuente, /urlReservasLanding/);
  assert.match(fuente, /errorUrlTurnos/);
  // El guard de guardado no deja perder un link inválido en silencio.
  assert.match(fuente, /configEfectiva\.urlTurnos\.trim\(\)/);
  assert.match(fuente, /url_invalida/);
  // Aviso de "viniste de GADU Turnos" + limpieza del puente.
  assert.match(fuente, /avisoTurnos/);
  assert.match(fuente, /limpiarPuente/);
  assert.match(fuente, /Viniste de GADU Turnos/);
});

test("la landing pública reserva con un enlace, sin iframe ni dominio fijo", () => {
  const view = leer("src/components/landing/landing-publica-view.tsx");
  const nav = leer("src/components/landing/landing-nav.tsx");

  assert.match(view, /function BotonReserva/);
  assert.match(view, /landing\.urlTurnos/);
  assert.match(view, /Reservar turno/);
  // Abre en otra pestaña, sin incrustar GADU Turnos (la CSP lo bloquea).
  assert.match(view, /rel="noopener noreferrer"/);
  assert.doesNotMatch(view, /<iframe[^>]*turnos/i);
  // El dominio no se hardcodea: cada comercio pega el suyo.
  assert.doesNotMatch(view, /gaduturnos\.vercel\.app/);

  assert.match(nav, /landing\.urlTurnos/);
  assert.match(nav, /lg:inline-flex/);
  assert.match(nav, /CalendarDays/);
});
