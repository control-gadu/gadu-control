import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const banner = leer("src/components/catalogo/banner-aviso-catalogo.tsx");

test("banner solo renderiza si activo y texto no vacío", () => {
  assert.match(banner, /activo === true && Boolean\(textoLimpio\)/);
  assert.match(banner, /if \(!debeMostrar\) return null;/);
});

test("banner descarta por sesión con clave por slug", () => {
  assert.match(
    banner,
    /const claveDescartado = `pm\.catalogo\.aviso\.descartado\.\${slug}`;/,
  );
  assert.match(banner, /sessionStorage\.setItem\(claveDescartado, "1"\)/);
});

test("banner respeta modo día/noche", () => {
  assert.match(banner, /const esNoche = modo === "noche";/);
  assert.match(banner, /bg-amber-900\/20/);
  assert.match(banner, /bg-amber-soft/);
});
