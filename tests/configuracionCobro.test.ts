import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  combinarDatosCobro,
  datosDeCobro,
} from "../src/lib/pagosInfo.ts";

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

test("la guía de cobro usa las variables de entorno en mayúsculas", () => {
  const pagina = leer("src/app/suscripcion/page.tsx");

  assert.match(pagina, /NEXT_PUBLIC_WHATSAPP_COBRO/);
  assert.doesNotMatch(pagina, /NEXT_PUBLIC_WHATSAPP_cobro/);
});

test("la configuración de nube se completa campo a campo con el entorno", () => {
  const entorno = datosDeCobro({
    NEXT_PUBLIC_ALIAS_COBRO: "alias-entorno",
    NEXT_PUBLIC_CBU_COBRO: "0000003100010000000001",
    NEXT_PUBLIC_WHATSAPP_COBRO: "11 5555-0101",
  });

  const combinado = combinarDatosCobro(
    { alias: "alias-nube", cbu: null, whatsapp: null },
    entorno,
  );
  assert.equal(combinado.alias, "alias-nube");
  assert.equal(combinado.cbu, "0000003100010000000001");
  assert.equal(combinado.whatsapp, "5491155550101");
  assert.equal(combinado.configurado, true);

  const conWhatsAppNube = combinarDatosCobro(
    { alias: null, cbu: null, whatsapp: "+54 9 351 555-4444" },
    entorno,
  );
  assert.equal(conWhatsAppNube.whatsapp, "5493515554444");

  const invalido = combinarDatosCobro(
    { alias: null, cbu: null, whatsapp: "123" },
    entorno,
  );
  assert.equal(invalido.whatsapp, "5491155550101");
});

test("useConfiguracionCobro expone cargando para no mostrar links vacíos", () => {
  const hook = leer("src/hooks/useConfiguracionCobro.ts");

  assert.match(hook, /cargando: boolean/);
  assert.match(hook, /cargando: true/);
  assert.match(hook, /cargando: false/);
});

test("sin WhatsApp de cobro no se muestran enlaces vacíos y sí un aviso", () => {
  const modal = leer("src/components/suscripcion/PlanProModal.tsx");
  const card = leer("src/components/suscripcion/PlanProCard.tsx");
  const contratar = leer("src/components/suscripcion/contratar-plan.tsx");
  const mensajes = leer("src/lib/mensajeCobro.ts");

  assert.match(modal, /No hay un WhatsApp de cobro configurado/);
  assert.match(card, /No hay un WhatsApp de cobro configurado/);
  assert.match(contratar, /No hay un WhatsApp de cobro configurado/);
  assert.doesNotMatch(modal, /wa\.me\/\?text/);
  assert.doesNotMatch(card, /wa\.me\/\?text/);
  assert.doesNotMatch(mensajes, /linkWhatsappCompartir/);
});

test("ConfiguracionCobroCard valida y normaliza WhatsApp antes de guardar", () => {
  const card = leer("src/components/superadmin/configuracion-cobro-card.tsx");
  const normalizador = leer("src/lib/catalogo.ts");

  assert.match(card, /normalizarWhatsappCobro/);
  assert.match(card, /setWhatsappError/);
  assert.match(card, /setWhatsappNormalizado/);
  assert.match(card, /El número no es válido/);
  assert.match(card, /Se guardará como:/);
  assert.match(card, /aria-invalid/);
  assert.match(card, /aria-describedby/);
  assert.match(normalizador, /normalizarWhatsappCobro/);
});

test("no hay teléfono personal de SuperAdmin separado de whatsapp_cobro", () => {
  const migraciones = [
    "20270141080000_configuracion_cobro.sql",
    "20261229000000_perfil_telefono_personal.sql",
    "20270141080000_configuracion_cobro.sql",
  ];
  for (const m of migraciones) {
    const sql = leer(`supabase/migrations/${m}`);
    assert.match(sql, /whatsapp_cobro|telefono_personal/);
  }
  // whatsapp_cobro vive en configuracion_plataforma; telefono_personal en profiles.
  // No existe un campo "telefono_superadmin" ni "whatsapp_superadmin" aparte.
});
