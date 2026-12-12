import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { urlHttpsSegura } from "../src/lib/marca.ts";

/**
 * D — salto entre SuperAdmins de GADU Control y GADU Turnos.
 *
 * La URL de Turnos es configuración, nunca una ruta inventada. El enlace no
 * lleva identidad ni tokens: solo `origen=control` para atribución.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const marca = leer("src/lib/marca.ts");
const layout = leer("src/app/superadmin/layout.tsx");
const superadminPage = leer("src/app/superadmin/page.tsx");

test("la URL de SuperAdmin exige https y no acepta credenciales", () => {
  assert.equal(
    urlHttpsSegura("https://turnos.test/superadmin/"),
    "https://turnos.test/superadmin",
  );
  assert.equal(urlHttpsSegura("  https://turnos.test  "), "https://turnos.test");
  assert.equal(urlHttpsSegura("http://turnos.test/superadmin"), null);
  assert.equal(urlHttpsSegura("javascript:alert(1)"), null);
  assert.equal(urlHttpsSegura("https://user:pass@turnos.test"), null);
  assert.equal(urlHttpsSegura("turnos.test/superadmin"), null);
  assert.equal(urlHttpsSegura(""), null);
  assert.equal(urlHttpsSegura(null), null);
});

test("MARCA expone la URL de SuperAdmin solo desde su variable", () => {
  assert.match(marca, /NEXT_PUBLIC_GADU_TURNOS_SUPERADMIN_URL/);
  assert.match(marca, /turnosSuperadminUrl: urlHttpsSegura/);
});

test("el layout enlaza a Turnos con origen y sin datos de sesión", () => {
  assert.match(layout, /MARCA\.turnosSuperadminUrl/);
  assert.match(
    layout,
    /urlConOrigen\(MARCA\.turnosSuperadminUrl, "control", null\)/,
  );
  assert.equal((layout.match(/target="_blank"/g) ?? []).length, 2);
  assert.equal((layout.match(/rel="noopener noreferrer"/g) ?? []).length, 2);
  assert.doesNotMatch(layout, /href=\{[^}]*(email|uid|jwt|token|next)/i);
});

test("la navegación interna preserva origen=turnos en escritorio y móvil", () => {
  assert.match(layout, /rutaConOrigen\(href, "turnos"\) \?\? href/);
  assert.match(layout, /const hrefConOrigen = desdeTurnos/);
  assert.equal(
    (layout.match(/href=\{hrefConOrigen\}/g) ?? []).length,
    2,
    "los dos navs deben usar el href con origen",
  );
});

test("el banner de vuelta solo aparece con origen=turnos", () => {
  assert.match(
    layout,
    /origenDeBusqueda\(window\.location\.search\) === "turnos"/,
  );
  assert.match(layout, /Llegaste desde el SuperAdmin de GADU Turnos/);
  assert.match(layout, /Volver al SuperAdmin de GADU Turnos/);
  assert.match(layout, /role="status"/);
});

test("/superadmin conserva el origen al redirigir a overview", () => {
  assert.match(superadminPage, /normalizarOrigenGadu\(consulta\.origen\)/);
  assert.match(
    superadminPage,
    /redirect\(origen \? `\/superadmin\/overview\?origen=\$\{origen\}` : "\/superadmin\/overview"\)/,
  );
  assert.match(superadminPage, /searchParams/);
});
