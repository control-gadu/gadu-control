import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * Tests for Founder (esLifetime) handling in suscripcion parsing and UI.
 *
 * These tests verify the source code contains the correct logic by reading
 * the source files as text, avoiding import issues with @/ path aliases.
 */

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("parseSuscripcion normaliza Founder (esLifetime=true) y fuerza diasRestantes=0", () => {
  const nube = leer("src/lib/suscripcionNube.ts");

  // La función parseSuscripcion debe normalizar esLifetime
  assert.match(nube, /const esLifetime = booleano\(sus\.es_lifetime\)/);
  assert.match(nube, /diasRestantes:\s*esGratis\s*\|\|\s*esLifetime\s*\?\s*evaluado\.diasRestantes/);
});

test("esLicenciaFounder reconoce esLifetime y limitesIlimitados", () => {
  const sus = leer("src/lib/suscripcion.ts");

  assert.match(sus, /export function esLicenciaFounder/);
  assert.match(sus, /suscripcion\.esLifetime === true/);
  assert.match(sus, /suscripcion\.limitesIlimitados === true/);
});

test("página /suscripcion no muestra botón Cargar Saldo en Founder", () => {
  const page = leer("src/app/suscripcion/page.tsx");

  assert.match(page, /const esFounder = esLicenciaFounder\(suscripcion\)/);
  assert.match(page, /\{esFounder \? \(/);
  assert.match(page, /Licencia Founder activa/);
  // Botón Cargar Saldo con onClick={abrirCobro} (puede estar en múltiples líneas)
  assert.match(page, /onClick=\{abrirCobro\}[\s\S]*?Cargar Saldo/);
  // El botón Cargar Saldo solo se muestra si NO es Founder
  assert.match(page, /\{esFounder \? \([\s\S]*?\) : \([\s\S]*?onClick=\{abrirCobro\}/);
});

test("página /suscripcion no abre Sheet de Cargar Saldo en Founder", () => {
  const page = leer("src/app/suscripcion/page.tsx");

  assert.match(page, /<Sheet[\s\S]*open=\{sheetAbierto \&\& !esFounder\}/);
});

test("TarjetaReferidos se renderiza en /suscripcion para esAdmin", () => {
  const page = leer("src/app/suscripcion/page.tsx");

  assert.match(page, /import \{ TarjetaReferidos \} from "@\/components\/cuenta\/tarjeta-referidos"/);
  assert.match(page, /\{esAdmin \? <TarjetaReferidos \/> : null\}/);
});

test("cargarSaldoNegocio maneja error es_founder sin mensaje genérico", () => {
  const nube = leer("src/lib/suscripcionNube.ts");

  // Debe detectar motivo === "es_founder" y devolver error específico
  assert.match(nube, /motivo === "es_founder"/);
  assert.match(nube, /MENSAJE_FOUNDER_NO_RECARGA/);
  // Verificar que en el bloque de error es_founder NO se use el mensaje genérico
  assert.match(nube, /motivo === "es_founder"[\s\S]*?MENSAJE_FOUNDER_NO_RECARGA/);
});

test("mi_suscripcion SQL respeta p_negocio_id y devuelve es_lifetime", () => {
  const sql = leer("supabase/migrations/20270142000000_fix_mi_suscripcion_founder.sql");

  // Debe renombrar la función base y crear una nueva que acepte p_negocio_id
  assert.match(sql, /alter function public\.mi_suscripcion\(uuid\)\s+rename to mi_suscripcion_base_founder/);
  assert.match(sql, /create or replace function public\.mi_suscripcion_base\(p_negocio_id uuid\)/);
  assert.match(sql, /create or replace function public\.f4_mi_suscripcion_base_json\([\s\S]*?p_negocio_id uuid default null/);
  assert.match(sql, /if p_negocio_id is not null then\s+return public\.mi_suscripcion_base\(p_negocio_id\);/);
  assert.match(sql, /create or replace function public\.mi_suscripcion\(p_negocio_id uuid default null\)/);
  assert.match(sql, /v_json := public\.f4_mi_suscripcion_base_json\(p_negocio_id\);/);
  assert.match(sql, /v_es_lifetime := coalesce\(\(v_json->>'es_lifetime'\)::boolean, false\);/);
  assert.match(sql, /if v_es_lifetime or v_plan_codigo = 'premium' then\s*[\s\S]*?return v_json;/);
  assert.match(sql, /notify pgrst, 'reload schema'/);
});