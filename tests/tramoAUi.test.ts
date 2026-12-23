import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const panel = leer("src/components/ventas/cliente-del-pedido.tsx");
const ventaNueva = leer("src/app/ventas/nueva/page.tsx");
const useData = leer("src/hooks/useData.ts");
const modal = leer("src/components/cobros/RegistrarPagoModal.tsx");
const webauthn = leer("src/lib/webauthnBoveda.ts");
const biometriaConfig = leer("src/components/perfil/biometria-config.tsx");

test("WhatsApp: onInput y Extraer leen el valor nativo con fallback inline", () => {
  assert.match(panel, /onInput=\{\(evento\) =>/);
  assert.match(panel, /onChange=\{\(evento\) => \{/);
  assert.match(panel, /tomarMensajeNativo\(evento\.currentTarget\.value\)/);
  assert.match(panel, /const nativo = textareaMensajeRef\.current\?\.value;/);
  assert.match(panel, /setAvisoPortapapeles\(aviso\)/);
  assert.match(panel, /setAvisoPortapapeles\(null\)/);
  assert.match(panel, /aria-describedby=\{/);
  assert.match(panel, /Mantener → Pegar/);
});

test("alta de cliente: clienteListoDelPedido limpia, ambos caminos avanzan y hay Guardar igual", () => {
  const inicio = ventaNueva.indexOf("const clienteListoDelPedido");
  assert.ok(inicio >= 0, "falta el helper clienteListoDelPedido");
  const fin = ventaNueva.indexOf("const subtotalProductos", inicio);
  assert.ok(fin > inicio);
  const helper = ventaNueva.slice(inicio, fin);

  assert.match(helper, /setClienteId\(cliente\.id\)/);
  assert.match(helper, /setDatosCompradorPedido\(DATOS_COMPRADOR_VACIO\)/);
  assert.match(helper, /if \(items\.length > 0\) setPaso\(2\)/);
  assert.match(ventaNueva, /onClienteListo=\{clienteListoDelPedido\}/);
  assert.match(
    ventaNueva,
    /setModalClienteAbierto\(false\);\s*clienteListoDelPedido\(cliente\);/,
  );
  assert.match(
    panel,
    /coincidencias\.length > 0 \? "Guardar igual" : "Guardar en Clientes"/,
  );
  assert.match(panel, /variant=\{coincidencias\.length > 0 \? "outline" : "primary"\}/);
});

test("reservas: valida cantidad/línea y conserva las fallidas con reintento", () => {
  assert.match(ventaNueva, /const problemaReservasEnVenta = useMemo\(/);
  assert.match(ventaNueva, /reservadoPorProducto/);
  assert.match(ventaNueva, /if \(linea\.cantidad < cantidadReservada\)/);
  assert.match(ventaNueva, /if \(!convertida\) fallidas\.push\(reserva\.id\)/);
  assert.match(ventaNueva, /setConversionPendiente\(\{/);
  assert.match(ventaNueva, /setReservasEnVenta\(fallidas\)/);
  assert.match(ventaNueva, /const reintentarConversionReservas = async \(\) => \{/);
  assert.match(ventaNueva, /Reintentar conversión/);
  assert.match(ventaNueva, /if \(conversionPendiente\) return;/);
  assert.match(ventaNueva, /!conversionPendiente/);
});

test("WebAuthn: autenticador de plataforma real y errores diferenciados", () => {
  assert.match(webauthn, /isUserVerifyingPlatformAuthenticatorAvailable/);
  assert.match(webauthn, /export async function autenticadorPlataformaDisponible/);
  assert.match(webauthn, /await autenticadorPlataformaDisponible\(\)/);
  assert.match(webauthn, /nombre === "NotAllowedError"/);
  assert.match(webauthn, /motivo: "not_allowed"/);
  assert.match(webauthn, /motivo: "credencial_invalida"/);
  assert.match(webauthn, /motivo: "sin_credencial"/);
  assert.match(biometriaConfig, /autenticadorPlataformaDisponible/);
  assert.match(biometriaConfig, /errorPin/);
  assert.match(biometriaConfig, /Reintentar estado del PIN/);
});

test("cobro: usa devuelto_total, dispara sync tras la transacción y avisa demora", () => {
  const inicio = useData.indexOf("export async function registrarPagoCuotaLocal");
  const fin = useData.indexOf(
    "export async function reprogramarCuotaLocal",
    inicio,
  );
  assert.ok(inicio >= 0 && fin > inicio);
  const cuerpo = useData.slice(inicio, fin);

  assert.match(cuerpo, /venta\.devuelto_total \?\? undefined/);
  assert.match(cuerpo, /const resultado = await db\.transaction\(/);
  const cierre = cuerpo.lastIndexOf("  });");
  const sync = cuerpo.indexOf("intentarSincronizarEnSegundoPlano();");
  assert.ok(cierre >= 0 && sync > cierre, "el sync debe dispararse tras cerrar la transacción");
  assert.match(cuerpo, /intentarSincronizarEnSegundoPlano\(\);\s*return resultado;/);

  assert.match(modal, /const \[demoraRegistro, setDemoraRegistro\]/);
  assert.match(modal, /5_000/);
  assert.match(modal, /setDemoraRegistro\(true\)/);
  assert.match(modal, /Pasaron más de 5 segundos/);
  assert.match(modal, /disabled=\{Boolean\(errorMonto\) \|\| isSubmitting\}/);
});
