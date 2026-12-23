import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const landing = leer("src/lib/landing.ts");
const landingNube = leer("src/lib/landingNube.ts");

test("LandingConfig expone avisoCatalogo y avisoCatalogoActivo", () => {
  assert.match(landing, /avisoCatalogo: string;/);
  assert.match(landing, /avisoCatalogoActivo: boolean;/);
});

test("LANDING_VACIA inicia aviso inactivo y vacío", () => {
  assert.match(landing, /avisoCatalogo: "",/);
  assert.match(landing, /avisoCatalogoActivo: false,/);
});

test("normalizarLandingConfig lee aviso del catálogo", () => {
  assert.match(landing, /avisoCatalogo: String\(valor\?.avisoCatalogo \?\? ""\),/);
  assert.match(
    landing,
    /avisoCatalogoActivo: valor\?.avisoCatalogoActivo === true,/,
  );
});

test("configDesdeJson lee aviso_catalogo y aviso_catalogo_activo", () => {
  assert.match(landingNube, /avisoCatalogo: texto\(fila\.aviso_catalogo\) \?\? "",/);
  assert.match(
    landingNube,
    /avisoCatalogoActivo: fila\.aviso_catalogo_activo === true,/,
  );
});

test("guardarMiLanding envía aviso_catalogo y aviso_catalogo_activo", () => {
  assert.match(
    landingNube,
    /aviso_catalogo: limpia\.avisoCatalogo,/,
  );
  assert.match(
    landingNube,
    /aviso_catalogo_activo: limpia\.avisoCatalogoActivo,/,
  );
});
