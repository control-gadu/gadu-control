import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const inicio = leer("src/app/inicio/page.tsx");
const servidor = leer("src/lib/pruebaProGlobalServidor.ts");
const cacheConfig = leer("src/lib/landingCacheConfig.ts");
const migracion = leer(
  "supabase/migrations/20270142050000_prueba_pro_global_estado_anon.sql",
);
const espejo = leer("supabase/sql/fase164-prueba-pro-global-estado-anon.sql");
const slug = leer("src/app/[slug]/page.tsx");
const demo = leer("src/app/demo/page.tsx");
const legal = leer("src/lib/legal.ts");

/**
 * Fase 164 — el flag global de la prueba Pro sigue existiendo en la app.
 *
 * En producción la prueba no está activa. La landing comercial ya no lee ese
 * flag ni muestra texto condicional que la prometa; el camino base es catálogo
 * gratuito (30 productos) + vista previa privada, con activación directa del
 * Plan Pro.
 */

test("el lector de landing usa la RPC pública con timeout y es fail-closed", () => {
  assert.match(servidor, /getSupabasePublico\(\)/);
  assert.match(servidor, /cliente\.rpc\("prueba_pro_global_estado"\)/);
  assert.match(servidor, /conTimeoutPublico/);
  assert.match(servidor, /if \(!cliente\) return false;/);
  assert.match(servidor, /if \(error\) return false;/);
  // Fase 171: la composición flag && compuerta vive en el parser puro.
  assert.match(servidor, /parseEstadoPruebaPro\(data\)\.disponible/);
  assert.match(
    servidor,
    /import \{ parseEstadoPruebaPro \} from "\.\/pruebaProEstado\.ts";/,
  );
  assert.match(servidor, /\} catch \{\s*return false;\s*\}/);
  assert.match(servidor, /unstable_cache/);
  assert.match(cacheConfig, /PRUEBA_PRO_LANDING_REVALIDATE_SECONDS = 60/);
});

test("la landing ya no lee el flag ni muestra texto condicional de prueba Pro", () => {
  assert.doesNotMatch(
    inicio,
    /cargarPruebaProHabilitada|pruebaProHabilitada|pruebaProGlobalServidor/,
  );
  assert.doesNotMatch(inicio, /prueba Pro|prueba opt-in|15 días/i);
  assert.match(inicio, /preguntasComerciales\(planes\)/);
  assert.doesNotMatch(inicio, /\{pruebaProHabilitada \? \(/);
});

test("la entrada base sigue en la landing y la prueba Pro retirada, fuera", () => {
  assert.match(inicio, /catálogo gratuito base de hasta 30 productos/);
  assert.match(inicio, /vista previa privada/);
  assert.match(inicio, /activá\s+directo el Plan Pro/);
  assert.doesNotMatch(inicio, /hasta 100 productos|60 cupos Pro pagos|Plan Pro pago tiene 300/);
  assert.match(inicio, /¿GADU reemplaza mi WhatsApp\?/);
  assert.match(inicio, /¿Qué pasa si no renuevo, bajo o pauso\?/);
});

test("Fase 164 habilita EXECUTE anon para la lectura booleana del flag", () => {
  assert.match(
    migracion,
    /grant execute on function public\.prueba_pro_global_estado\(\) to anon;/i,
  );
  assert.equal(migracion, espejo);
  assert.match(migracion, /notify pgrst, 'reload schema';/i);
});

test("auditoría: /[slug], /demo, legal.ts y /inicio no mencionan la prueba Pro", () => {
  for (const fuente of [slug, demo, legal, inicio]) {
    assert.doesNotMatch(fuente, /prueba Pro|prueba opt-in|15 días de Pro/i);
  }
});
