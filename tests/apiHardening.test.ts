import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("las APIs de eventos no cachean datos autenticados como públicos", () => {
  const lista = leer("src/app/api/admin/eventos/route.ts");
  const detalle = leer("src/app/api/admin/eventos/[id]/route.ts");
  const util = leer("src/lib/apiEventos.ts");

  assert.match(util, /private, no-store/);
  assert.match(lista, /CABECERAS_PRIVADAS/);
  assert.match(detalle, /CABECERAS_PRIVADAS/);
  assert.doesNotMatch(lista, /"Cache-Control": "public"/);
  assert.doesNotMatch(detalle, /"Cache-Control": "public"/);
});

test("la membresía de eventos exige activo y el PUT usa lista blanca", () => {
  const lista = leer("src/app/api/admin/eventos/route.ts");
  const detalle = leer("src/app/api/admin/eventos/[id]/route.ts");
  const util = leer("src/lib/apiEventos.ts");

  assert.match(lista, /\.eq\("activo", true\)/);
  assert.match(detalle, /\.eq\("activo", true\)/);
  assert.match(detalle, /camposEditablesEvento\(body\)/);
  assert.doesNotMatch(detalle, /\.\.\.body\b/);
  assert.doesNotMatch(detalle, /\.\.\.crudo\b/);
  assert.match(util, /CAMPOS_EVENTO_EDITABLES/);
  assert.match(util, /productosPertenecenAlNegocio/);
  assert.match(util, /filtrarProductosDelEvento/);
  assert.match(detalle, /validarEstado/);
  const panel = leer("src/components/admin/EventosAdminPanel.tsx");
  assert.match(panel, /cabecerasEventos/);
  assert.match(panel, /Authorization/);
});

test("el chequeo de superadmin usa usuarios.user_id", () => {
  const demo = leer("src/app/api/superadmin/demo/route.ts");
  const publish = leer("src/app/api/superadmin/demo/publish/route.ts");

  assert.match(demo, /\.eq\("user_id", userId\)/);
  assert.match(publish, /\.eq\("user_id", userId\)/);
  assert.doesNotMatch(demo, /\.eq\("id", userId\)/);
  assert.doesNotMatch(publish, /\.eq\("id", userId\)/);
});

test("el middleware falla cerrado en APIs y permite offline acotado", () => {
  const middleware = leer("src/middleware.ts");

  assert.match(
    middleware,
    /if \(demoro \|\| \(falloRed && pathname\.startsWith\("\/api\/"\)\)\)/,
  );
  assert.match(middleware, /status: 503/);
  assert.match(middleware, /esRutaOfflinePermitida\(pathname\)/);
  assert.doesNotMatch(middleware, /if \(demoro && hayCookie\)/);
});

test("el proxy de imágenes valida redirects, timeout y tamaño", () => {
  const proxy = leer("src/app/api/imagen-remota/route.ts");

  assert.match(proxy, /redirect: "manual"/);
  assert.match(proxy, /MAX_REDIRECTS/);
  assert.match(proxy, /TIMEOUT_MS/);
  assert.match(proxy, /urlPermitida\(siguiente\)/);
  assert.match(proxy, /leerConLimite/);
  assert.match(proxy, /ImagenDemasiadoGrande/);
});
