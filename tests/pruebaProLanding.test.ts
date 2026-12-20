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
 * Fase 164 — la landing pública lee el flag global de la prueba Pro.
 *
 * Sin flag encendido no se promete la prueba como disponible de entrada;
 * el camino base es catálogo gratuito (30 productos) + vista previa privada,
 * con activación directa del Plan Pro.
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

test("la landing pasa el flag al FAQ y decide la oferta con un condicional", () => {
  assert.match(
    inicio,
    /import \{ cargarPruebaProHabilitada \} from "@\/lib\/pruebaProGlobalServidor"/,
  );
  assert.match(inicio, /Promise\.all\(\[[\s\S]*cargarPruebaProHabilitada\(\)/);
  assert.match(inicio, /preguntasComerciales\(planes, pruebaProHabilitada\)/);
  assert.match(inicio, /\{pruebaProHabilitada \? \(/);
  assert.match(
    inicio,
    /La prueba Pro de 15 días no está disponible por ahora: se habilita\s+por etapas, según disponibilidad/,
  );
  assert.match(inicio, /La prueba opt-in de 15 días está habilitada/);

  // Ya no hay una promesa incondicional de la prueba en el bloque de precios.
  assert.doesNotMatch(
    inicio,
    /¿Querés probar Pro\? La prueba opt-in de 15 días no cambia tu plan/,
  );
});

test("la entrada base y las reglas reales de la prueba están en la landing", () => {
  assert.match(inicio, /catálogo gratuito base de hasta 30 productos/);
  assert.match(inicio, /vista previa privada/);
  assert.match(inicio, /activá\s+directo el Plan Pro/);
  assert.match(inicio, /hasta 100 productos/);
  assert.match(inicio, /una sola vez por negocio/);
  assert.match(inicio, /no aplica a cuentas Founder ni a beneficios anuales/);
  assert.match(inicio, /se habilita por etapas, según disponibilidad/);
  assert.match(inicio, /Al vencer volvés a Freemium/);
  assert.match(inicio, /landing se despublica conservando tus datos/);
  assert.match(inicio, /quedan pausados sin borrarse/);
});

test("Fase 164 habilita EXECUTE anon para la lectura booleana del flag", () => {
  assert.match(
    migracion,
    /grant execute on function public\.prueba_pro_global_estado\(\) to anon;/i,
  );
  assert.equal(migracion, espejo);
  assert.match(migracion, /notify pgrst, 'reload schema';/i);
});

test("auditoría: /[slug], /demo y legal.ts no mencionan la prueba Pro", () => {
  for (const fuente of [slug, demo, legal]) {
    assert.doesNotMatch(fuente, /prueba Pro|prueba opt-in|15 días de Pro/i);
  }
});
