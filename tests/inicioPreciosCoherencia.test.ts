import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const planesLanding = leer("src/components/landing/planes-landing.tsx");
const comerciales = leer("src/lib/planesComerciales.ts");

test("el comentario del tarifario ya no anuncia el viejo USD 50 / 100 / 150", () => {
  assert.doesNotMatch(comerciales, /USD 50 \/ 100 \/ 150/);
  assert.match(comerciales, /Tarifario estándar: USD 0 \/ 35 \/ 70/);
  assert.match(comerciales, /precioArs: 35_000/);
  assert.match(comerciales, /precioArs: 70_000/);
});

test("/inicio resume Pro con precioMensualPro(contador, planPro), no con la tarifa de lista a secas", () => {
  assert.match(
    inicio,
    /import \{ precioMensualPro \} from "@\/lib\/planProLanding";/,
  );
  assert.match(
    inicio,
    /const precioPro = planPro \? precioMensualPro\(contador, planPro\) : null;/,
  );
  assert.match(inicio, /formatMoney\(precioPro \?\? planPro\.precioArs\)/);
  assert.doesNotMatch(inicio, /formatMoney\(planPro\.precioArs\)/);
});

test("PlanesLanding y el resumen de /inicio comparten el helper del cupo vigente", () => {
  assert.match(
    planesLanding,
    /import \{ planConTramo, precioMensualPro \} from "@\/lib\/planProLanding";/,
  );
  assert.match(
    planesLanding,
    /esPro && contador \? precioMensualPro\(contador, plan\) : null/,
  );
  assert.match(
    planesLanding,
    /planConTramo\(plan, precioTramo, contador\?\.precioUsd \?\? null\)/,
  );
});
