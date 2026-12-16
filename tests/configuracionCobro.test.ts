import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("la configuración de cobro vive en SQL y migración espejo", () => {
  const sql = leer("supabase/sql/fase101-configuracion-cobro.sql");
  const migracion = leer(
    "supabase/migrations/20270141080000_configuracion_cobro.sql",
  );

  assert.equal(sql, migracion);
  assert.match(sql, /create table if not exists public\.configuracion_plataforma/);
  assert.match(sql, /datos_cobro_plataforma\(\)/);
  assert.match(sql, /admin_guardar_configuracion_cobro/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /notify pgrst, 'reload schema';/);
});

test("el superadmin puede editar alias, CBU, WhatsApp y mensaje", () => {
  const page = leer("src/app/superadmin/configuracion/page.tsx");
  const card = leer("src/components/superadmin/configuracion-cobro-card.tsx");

  assert.match(page, /ConfiguracionCobroCard/);
  assert.match(card, /config-alias/);
  assert.match(card, /config-cbu/);
  assert.match(card, /config-whatsapp/);
  assert.match(card, /config-mensaje/);
});

test("el mensaje de upgrade incluye alias y link cuando se pasan", () => {
  const planPro = leer("src/lib/planPro.ts");

  assert.match(planPro, /alias\?:/);
  assert.match(planPro, /linkSuperadmin\?:/);
  assert.match(planPro, /linkActivacionSuperadmin/);
  assert.match(planPro, /Transferí el pago al alias/);
  assert.match(planPro, /Link de activación:/);
});

test("el detalle de superadmin lee plan/origen y ofrece copiar el link", () => {
  const detalle = leer("src/app/superadmin/negocios/[id]/detalle-negocio.tsx");

  assert.match(detalle, /useSearchParams/);
  assert.match(detalle, /planSugerido/);
  assert.match(detalle, /origen/);
  assert.match(detalle, /Copiar link de activación/);
});

test("Founder mantiene landing y plan premium en la UI", () => {
  const pagina = leer("src/app/mi-pagina/page.tsx");

  assert.match(pagina, /const esFounder =/);
  assert.match(pagina, /esFounder\s*\?\s*"premium"/);
  assert.match(pagina, /const liberaLanding = esFounder/);
});

test("Founder no ve los botones de contratación de plan", () => {
  const pagina = leer("src/app/mi-pagina/page.tsx");
  const productos = leer("src/app/productos/page.tsx");

  assert.match(
    pagina,
    /\{!esFounder \? \(\s*<Button[\s\S]{0,180}Ver planes/,
  );
  assert.match(
    productos,
    /\{!esFounder && nombrePlan\.toLowerCase\(\) !== "premium" \? \(\s*<button[\s\S]{0,500}Mejorar plan/,
  );
});
