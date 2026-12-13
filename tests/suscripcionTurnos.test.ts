import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * P1.10-B — contexto de Turnos en /suscripcion.
 *
 * No hay runner DOM: se protege el cableado del cliente y la ausencia de PII
 * en los hrefs de contexto. La lógica pura de allowlist/URLs vive en
 * `turnosContexto.test.ts`.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const pagina = leer("src/app/suscripcion/page.tsx");
const contratar = leer("src/components/suscripcion/contratar-plan.tsx");

test("/suscripcion detecta origen por query y por puente activo", () => {
  assert.match(pagina, /origenDeBusqueda\(searchParams\)/);
  assert.match(pagina, /leerPuente\(\)/);
  assert.match(pagina, /puente\?\.origen === "turnos"/);
  assert.match(pagina, /setOrigenActivo/);
});

test("/suscripcion muestra retorno a Turnos sin datos de sesión", () => {
  assert.match(pagina, /urlTurnosDesdeControl\(MARCA\.turnosUrl\)/);
  assert.match(pagina, /Volver a GADU Turnos/);
  assert.match(pagina, /role="status"/);
  assert.match(pagina, /target="_blank"/);
  assert.match(pagina, /rel="noopener noreferrer"/);
});

test("/suscripcion conserva el origen en el back y en el tarifario", () => {
  assert.match(pagina, /backHref=\{hrefConOrigen\("\/inicio"\)\}/);
  assert.match(pagina, /<ContratarPlan[\s\S]*origen=\{origenActivo\}/);
  assert.match(contratar, /rutaConOrigen\("\/inicio#precios", origen\)/);
});

test("los enlaces de contexto no agregan email, UID, JWT, token ni slug", () => {
  const hrefs = [...pagina.matchAll(/href=\{([^}]+)\}/g)].map(
    (match) => match[1],
  );
  const contexto = hrefs.filter((href) =>
    /urlVolverTurnos|hrefConOrigen|whatsapp/.test(href),
  );
  assert.ok(contexto.length > 0);
  for (const href of contexto) {
    assert.doesNotMatch(
      href,
      /email|uid|jwt|token|slug|cuenta|negocio/i,
      `href con datos sensibles: ${href}`,
    );
  }
});
