import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ARS_POR_USD_REFERENCIA,
  PLANES_COMERCIALES,
  PRECIO_MINIMO_USD,
  combinarPlanes,
  descuentoPeriodo,
  etiquetaDuracion,
  etiquetaLimites,
  pisoArs,
  planCumplePiso,
  precioPeriodo,
} from "../src/lib/planesComerciales.ts";

/**
 * Contrato del tarifario Freemium / Pro / Premium y del SQL fase98.
 */

const raiz = new URL("../", import.meta.url);

function leer(ruta: string): string {
  return readFileSync(new URL(ruta, raiz), "utf8");
}

test("hay tres planes: Freemium, Pro y Premium", () => {
  assert.deepEqual(
    PLANES_COMERCIALES.map((plan) => plan.nombre),
    ["Freemium", "Pro", "Premium"],
  );
  assert.deepEqual(
    PLANES_COMERCIALES.map((plan) => plan.precioArs),
    [0, 35_000, 70_000],
  );
  assert.deepEqual(
    PLANES_COMERCIALES.map((plan) => plan.precioUsdRef),
    [0, 35, 70],
  );
});

test("cada plan tiene sus topes de productos y equipo", () => {
  const [freemium, pro, premium] = PLANES_COMERCIALES;
  assert.deepEqual(
    [
      freemium.limiteProductos,
      freemium.limiteEmpleados,
      freemium.limiteRevendedores,
      freemium.liberaLanding,
    ],
    [30, 1, 1, false],
  );
  assert.deepEqual(
    [
      pro.limiteProductos,
      pro.limiteEmpleados,
      pro.limiteRevendedores,
      pro.liberaLanding,
    ],
    [300, 2, 2, true],
  );
  assert.deepEqual(
    [
      premium.limiteProductos,
      premium.limiteEmpleados,
      premium.limiteRevendedores,
      premium.liberaLanding,
    ],
    [1_000, 10, 10, true],
  );
});

test("Pro limita temas/diseños y Premium los tiene completos", () => {
  const [, pro, premium] = PLANES_COMERCIALES;
  assert.equal(pro.temasLanding.length, 3);
  assert.equal(pro.disenosLanding.length, 3);
  assert.equal(premium.temasLanding.length, 12);
  assert.equal(premium.disenosLanding.length, 8);
});

test("el Plan Freemium no paga el piso comercial; los pagos sí", () => {
  const [freemium, pro, premium] = PLANES_COMERCIALES;
  assert.equal(PRECIO_MINIMO_USD, 25);
  assert.equal(pisoArs(), 25_000);

  assert.equal(planCumplePiso(freemium), true);
  assert.ok(pro.precioUsdRef >= PRECIO_MINIMO_USD);
  assert.ok(premium.precioUsdRef >= PRECIO_MINIMO_USD);
  assert.ok(pro.precioArs >= pisoArs());
  assert.ok(premium.precioArs >= pisoArs());
  assert.equal(planCumplePiso({ ...pro, precioArs: 0 }), false);
  assert.equal(planCumplePiso({ ...pro, precioArs: 20_000 }), false);
});

test("el precio en ARS es coherente con el ancla USD de los planes pagos", () => {
  for (const plan of PLANES_COMERCIALES.filter((item) => item.precioArs > 0)) {
    assert.equal(
      plan.precioArs,
      plan.precioUsdRef * ARS_POR_USD_REFERENCIA,
      `${plan.nombre}: $ ${plan.precioArs} ≠ USD ${plan.precioUsdRef} × ${ARS_POR_USD_REFERENCIA}`,
    );
  }
});

test("los períodos del Freemium son gratis y los pagos mantienen descuentos", () => {
  const [freemium, pro, premium] = PLANES_COMERCIALES;
  assert.deepEqual(
    freemium.periodos.map((periodo) => periodo.precioArs),
    [0, 0, 0, 0],
  );
  assert.deepEqual(
    pro.periodos.map((periodo) => periodo.precioArs),
    [35_000, 99_750, 191_100, 357_000],
  );
  assert.deepEqual(
    premium.periodos.map((periodo) => periodo.precioArs),
    [70_000, 199_500, 382_200, 714_000],
  );
  assert.equal(precioPeriodo(pro, 90), 99_750);
  assert.equal(precioPeriodo(pro, 180), 191_100);
  assert.equal(descuentoPeriodo(pro, 180), 0.09);
  assert.equal(etiquetaDuracion(30), "1 mes (30 días)");
});

test("las etiquetas usan singular y plural correctos", () => {
  assert.equal(
    etiquetaLimites(PLANES_COMERCIALES[0]),
    "30 productos · 1 empleada · 1 revendedora",
  );
  assert.equal(
    etiquetaLimites(PLANES_COMERCIALES[2]),
    "1000 productos · 10 empleadas · 10 revendedoras",
  );
});

test("la migración de Pro actualiza el tope a 300 productos", () => {
  const sql = leer(
    "supabase/migrations/20270141920000_plan_pro_300_productos.sql",
  );

  assert.match(sql, /set limite_productos = 300/);
  assert.match(sql, /coalesce\(v_plan_pro\.limite_productos, 300\)/);
  assert.match(sql, /where codigo = 'pro'/);
  assert.match(sql, /f4_aplicar_credito_json/);
});

test("sin datos de la nube, no se inventa un tarifario hardcodeado", () => {
  assert.deepEqual(combinarPlanes(null), []);
  assert.deepEqual(combinarPlanes([]), []);
});

test("si la base trae solo planes legacy sin código, no se publica un tarifario viejo", () => {
  const legacy = combinarPlanes([
    {
      nombre: "Emprendedor",
      precioArs: 25_650,
      limiteEmpleados: 1,
      limiteRevendedores: 2,
      diasDuracion: 30,
    },
  ]);

  assert.deepEqual(legacy, []);
});

test("combinarPlanes cruza Pro de la base y conserva sus topes", () => {
  const planes = combinarPlanes([
    {
      nombre: "Pro",
      precioArs: 35_000,
      limiteEmpleados: 2,
      limiteRevendedores: 2,
      limiteProductos: 300,
      liberaLanding: true,
      temasLanding: ["libreta", "noir", "rose"],
      disenosLanding: ["clasico", "editorial"],
      diasDuracion: 30,
    },
  ]);

  assert.equal(planes.length, 1);
  assert.equal(planes[0].nombre, "Pro");
  assert.equal(planes[0].precioArs, 35_000);
  assert.equal(planes[0].limiteProductos, 300);
  assert.equal(planes[0].liberaLanding, true);
});

test("la landing ya no hardcodea precios viejos ni 15 días", () => {
  const pagina = leer("src/app/inicio/page.tsx");
  assert.match(pagina, /combinarPlanes/);
  assert.match(pagina, /cargarPlanesLanding/);
  assert.match(pagina, /export const dynamic = "force-dynamic"/);
  assert.doesNotMatch(
    pagina,
    /\$\s*7\.000|\$\s*15\.000|\$\s*30\.000|\$\s*50\.000|\$\s*100\.000|\$\s*150\.000/,
  );
  assert.doesNotMatch(pagina, /DIAS_PRUEBA|15 días gratis|prueba de 15/i);
});

test("los consumidores públicos no usan precios de respaldo", () => {
  const inicio = leer("src/app/inicio/page.tsx");
  const demo = leer("src/app/demo/page.tsx");
  const registro = leer("src/app/registro/page.tsx");
  const planes = leer("src/lib/planesComerciales.ts");
  const planesLanding = leer("src/components/landing/planes-landing.tsx");

  for (const [nombre, contenido] of [
    ["inicio", inicio],
    ["demo", demo],
    ["registro", registro],
  ] as const) {
    assert.doesNotMatch(
      contenido,
      /35_000|70_000|35\.000|70\.000/,
      `${nombre} no debe publicar precios hardcodeados`,
    );
  }
  assert.doesNotMatch(planes, /return base/);
  assert.match(planes, /if \(!planesNube \|\| planesNube\.length === 0\) return \[\]/);
  assert.match(planesLanding, /Tarifario no disponible/);
  assert.match(planesLanding, /No pudimos leer los precios vigentes/);
});

test("fase98 prepara los tres planes, topes y landing", () => {
  const sql = leer("supabase/sql/fase98-planes-freemium-pro-premium.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists codigo text/);
  assert.match(plano, /add column if not exists limite_productos integer/);
  assert.match(plano, /add column if not exists libera_landing boolean/);
  assert.match(plano, /add column if not exists temas_landing jsonb/);
  assert.match(plano, /add column if not exists disenos_landing jsonb/);
  assert.match(plano, /drop constraint if exists planes_precio_usd_rango/);
  assert.match(
    plano,
    /precio_usd = 0 and lower\(coalesce\(codigo, ''\)\) = 'freemium'/,
  );
  assert.match(plano, /precio_usd >= 1000 and precio_usd <= 5000000/);
  assert.match(plano, /'freemium', 'freemium', 0, null, 1, 1, 30, false/);
  assert.match(plano, /'pro', 'pro', 35000, 35, 2, 2, 100, true/);
  assert.match(plano, /'premium', 'premium', 70000, 70, 10, 10, 1000, true/);
  assert.match(plano, /where s\.estado = 'trial'/);
  assert.match(plano, /create trigger trg_f98_limite_productos/);
  assert.match(plano, /create or replace function public\.admin_marcar_plan/);
  assert.match(plano, /create or replace function public\.landing_publica/);
  assert.match(plano, /v_plan\.libera_landing/);
  assert.doesNotMatch(plano, /delete from public\.planes|truncate/i);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración formal es idéntica al SQL del editor", () => {
  const editor = leer("supabase/sql/fase73-precios-planes.sql");
  const migracion = leer(
    "supabase/migrations/20270118000000_precios_planes.sql",
  );
  assert.equal(migracion.trim(), editor.trim());
});

test("la RPC pública de planes devuelve solo datos comerciales", () => {
  const sql = leer("supabase/sql/fase76-planes-publicos.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /create or replace function public\.planes_publicos\(\)/);
  assert.match(plano, /security definer/);
  assert.match(plano, /grant execute on function public\.planes_publicos\(\) to anon, authenticated/);
  assert.doesNotMatch(plano, /select \*/);
  assert.doesNotMatch(plano, /p\.id|created_at|user_id/);
  assert.match(plano, /where coalesce\(p\.activo, true\) = true/);
});

test("la migración 76 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270121000000_planes_publicos.sql").trim(),
    leer("supabase/sql/fase76-planes-publicos.sql").trim(),
  );
});

test("el contenido de la landing solo se lee por RPC y exige superadmin", () => {
  const sql = leer("supabase/sql/fase77-contenido-landing.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /create table if not exists public\.contenido_landing/);
  assert.match(plano, /revoke all on table public\.contenido_landing from anon, authenticated/);
  assert.match(plano, /contenido_landing_publico\(\)/);
  assert.match(plano, /grant execute on function public\.contenido_landing_publico\(\) to anon, authenticated/);
  assert.match(plano, /contenido_landing_admin\(\)/);
  assert.match(plano, /guardar_contenido_landing/);
  assert.match(plano, /if not public\.es_superadmin\(\)/);
  assert.match(plano, /youtube_video_id ~ '\^\[a-za-z0-9_-\]\{11\}\$'/);
  assert.doesNotMatch(plano, /grant select on table public\.contenido_landing/);
});

test("la migración 77 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270122000000_contenido_landing.sql").trim(),
    leer("supabase/sql/fase77-contenido-landing.sql").trim(),
  );
});

test("la migración 80 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270128000000_videos_landing.sql").trim(),
    leer("supabase/sql/fase80-videos-landing.sql").trim(),
  );
});

test("la Fase 80 agrega la lista de videos y exige superadmin para escribir", () => {
  const sql = leer("supabase/sql/fase80-videos-landing.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists videos jsonb not null default '\[\]'::jsonb/);
  // Compatibilidad: el video legacy se copia como primero de la lista.
  assert.match(plano, /update public\.contenido_landing/);
  assert.match(plano, /jsonb_build_array\(/);
  assert.match(plano, /youtube_video_id is not null/);
  // Lectura pública de la lista (la tabla sigue sin acceso directo).
  assert.match(plano, /contenido_landing_videos_publico\(\)/);
  assert.match(
    plano,
    /grant execute on function public\.contenido_landing_videos_publico\(\) to anon, authenticated/,
  );
  // Escritura: sólo superadmin y tope de 3.
  assert.match(plano, /guardar_videos_landing\(p_videos jsonb\)/);
  assert.match(plano, /if not public\.es_superadmin\(\)/);
  assert.match(plano, /jsonb_array_length\(v_bruto\) > 3/);
  assert.match(plano, /demasiados_videos/);
  assert.doesNotMatch(plano, /grant select on table public\.contenido_landing/);
});

test("la Fase 78 agrega precios por plazo y RPCs de superadmin", () => {
  const sql = leer("supabase/sql/fase78-planes-periodos.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists precios_periodos jsonb/);
  assert.match(plano, /precios_periodos = jsonb_build_object/);
  assert.match(plano, /'180', round\(p\.precio_usd \* 6 \* 0\.91\)/);
  assert.match(plano, /not in \('30', '90', '180', '365'\)/);
  assert.match(plano, /p_precios ->> '180'/);
  assert.match(plano, /drop function if exists public\.planes_publicos\(\)/);
  assert.match(plano, /precios_periodos jsonb/);
  assert.match(plano, /planes_periodos_admin\(\)/);
  assert.match(plano, /guardar_plan_periodos\(/);
  assert.match(plano, /if not public\.es_superadmin\(\)/);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración 78 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270123000000_planes_periodos.sql").trim(),
    leer("supabase/sql/fase78-planes-periodos.sql").trim(),
  );
});

test("la Fase 79 guarda el detalle del rubro sin cambiar el contrato viejo", () => {
  const sql = leer("supabase/sql/fase79-rubro-detalle.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists rubro_detalle text/);
  assert.match(plano, /registrar_solicitud_acceso_detalle\(/);
  assert.match(plano, /grant execute on function public\.registrar_solicitud_acceso_detalle/);
  assert.match(plano, /to anon, authenticated/);
  assert.match(plano, /motivo', 'rubro_detalle'/);
});

test("la migración 79 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270124000000_rubro_detalle.sql").trim(),
    leer("supabase/sql/fase79-rubro-detalle.sql").trim(),
  );
});

test("la Fase 80 permite códigos prepago con plan", () => {
  const sql = leer("supabase/sql/fase80-cupones-con-plan.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists plan_id uuid/);
  assert.match(plano, /admin_generar_cupon_plan\(/);
  assert.match(plano, /insert into public\.cupones_prepago/);
  assert.match(plano, /plan_id = case/);
  assert.match(plano, /coalesce\(v_cupon\.plan_id, s\.plan_id\)/);
  assert.match(plano, /when coalesce\(s\.es_lifetime, false\) then s\.plan_id/);
  assert.match(plano, /grant execute on function public\.admin_generar_cupon_plan/);
});

test("la migración 80 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270125000000_cupones_con_plan.sql").trim(),
    leer("supabase/sql/fase80-cupones-con-plan.sql").trim(),
  );
});

test("la Fase 81 agrega la matriz de descuentos y la RPC v2", () => {
  const sql = leer("supabase/sql/fase81-descuentos-periodos.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists descuentos_periodos jsonb/);
  assert.match(plano, /'120', round\(p\.precio_usd \* 4 \* 0\.92\)/);
  assert.match(plano, /descuentos_periodos = jsonb_build_object/);
  assert.match(plano, /planes_periodos_admin_v2\(\)/);
  assert.match(plano, /guardar_plan_periodos_v2\(/);
  assert.match(plano, /p_descuentos ->> v_clave/);
  assert.match(plano, /descuentos_periodos jsonb/);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración 81 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270126000000_descuentos_periodos.sql").trim(),
    leer("supabase/sql/fase81-descuentos-periodos.sql").trim(),
  );
});

test("la migración 83 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270129000000_trafico_catalogo.sql").trim(),
    leer("supabase/sql/fase83-trafico-catalogo.sql").trim(),
  );
});

test("la Fase 83 agrega contadores diarios y tráfico sin datos personales", () => {
  const sql = leer("supabase/sql/fase83-trafico-catalogo.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  // Contadores por día (nunca una fila por evento).
  assert.match(plano, /create table if not exists public\.catalogo_trafico_diario/);
  assert.match(plano, /create table if not exists public\.producto_vistas_diarias/);
  assert.match(plano, /primary key \(negocio_id, dia\)/);
  assert.match(plano, /primary key \(producto_id, dia\)/);

  // Registro público con eventos whitelisteados y producto validado.
  assert.match(plano, /registrar_evento_catalogo\(/);
  assert.match(
    plano,
    /v_evento not in \('visita', 'vista', 'click_whatsapp', 'click_compartir'\)/,
  );
  assert.match(plano, /grant execute on function public\.registrar_evento_catalogo\(text, text, uuid\) to anon, authenticated/);

  // Lecturas: dueña y superadmin, con topes.
  assert.match(plano, /trafico_catalogo_admin\(/);
  assert.match(plano, /admin_trafico_saas\(/);
  assert.match(plano, /if not public\.es_superadmin\(\)/);
  assert.match(plano, /limit 5/);
  assert.match(plano, /limit 10/);

  // Retención y privacidad: sin columnas de IP, user-agent ni cookies.
  assert.match(plano, /limpiar_trafico_antiguo\(/);
  assert.doesNotMatch(
    plano,
    /(^|\s)(ip|user_agent|cookie|fingerprint)\s+(text|inet|uuid|jsonb)/,
  );
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración 84 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270130000000_solicitudes_estado.sql").trim(),
    leer("supabase/sql/fase84-solicitudes-estado.sql").trim(),
  );
});

test("la Fase 84 cambia estado y notas sólo con superadmin", () => {
  const sql = leer("supabase/sql/fase84-solicitudes-estado.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /actualizar_solicitud_acceso\(/);
  // Guarda de rol: misma que la RPC de lectura de la Fase 75.
  assert.match(plano, /if not public\.es_superadmin\(\)/);
  assert.match(plano, /errcode = '42501'/);

  // Validación de estados (los cuatro del check de la tabla).
  assert.match(
    plano,
    /v_estado not in \('nuevo', 'contactado', 'convertido', 'descartado'\)/,
  );
  // Tope de notas y conservación explícita de `null`.
  assert.match(plano, /char_length\(coalesce\(v_notas, ''\)\) > 500/);
  assert.match(plano, /case when p_notas is null then s\.notas else v_notas end/);
  assert.match(plano, /actualizado_en = timezone\('utc'::text, now\(\)\)/);

  // Permisos: sólo authenticated puede ejecutarla; la tabla sigue cerrada.
  assert.match(
    plano,
    /grant execute on function public\.actualizar_solicitud_acceso\(uuid, text, text\) to authenticated/,
  );
  assert.match(
    plano,
    /revoke all on function public\.actualizar_solicitud_acceso\(uuid, text, text\) from public/,
  );
  assert.doesNotMatch(plano, /grant (update|insert|delete|all) on table public\.solicitudes_acceso/);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración 85 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270131000000_moneda_negocio.sql").trim(),
    leer("supabase/sql/fase85-moneda-negocio.sql").trim(),
  );
});

test("la migración 87 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270132000000_moneda_onboarding.sql").trim(),
    leer("supabase/sql/fase87-moneda-onboarding.sql").trim(),
  );
});

test("la Fase 87 agrega la confirmación de moneda sin tocar datos", () => {
  const sql = leer("supabase/sql/fase87-moneda-onboarding.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(
    plano,
    /add column if not exists moneda_confirmada_en timestamptz/,
  );
  assert.match(plano, /comment on column public\.negocios\.moneda_confirmada_en/);
  // Backfill de los negocios existentes, sin borrar ni reescribir la moneda.
  assert.match(
    plano,
    /update public\.negocios set moneda_confirmada_en = coalesce\(moneda_confirmada_en, timezone\('utc', now\(\)\)\)/,
  );
  assert.doesNotMatch(plano, /delete from|truncate|drop column/i);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración 88 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270133000000_notificaciones_auditoria.sql").trim(),
    leer("supabase/sql/fase88-notificaciones-auditoria.sql").trim(),
  );
});

test("la Fase 88 audita equipo, negocios y leads sin tocar datos", () => {
  const sql = leer("supabase/sql/fase88-notificaciones-auditoria.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  // Triggers nuevos sobre las tablas correctas.
  assert.match(plano, /create trigger trg_audit_negocios/);
  assert.match(plano, /create trigger trg_audit_miembros_negocio/);
  assert.match(plano, /create trigger trg_audit_solicitudes_acceso/);
  assert.match(plano, /after insert on auth\.users/);
  assert.match(plano, /exception when others then/);

  // RPCs de novedades y auditoría, con guard de superadmin.
  assert.match(plano, /create or replace function public\.admin_novedades/);
  assert.match(plano, /create or replace function public\.admin_auditoria/);
  assert.match(plano, /create or replace function public\.purgar_auditoria/);
  assert.match(plano, /if not public\.es_superadmin\(\) then/);

  // Resumen v2 sin la tabla legacy y purga manual.
  assert.match(plano, /from auth\.users u/);
  assert.doesNotMatch(plano, /from public\.usuarios u/);
  assert.match(plano, /make_interval\(days => v_dias\)/);
  assert.doesNotMatch(plano, /grant (update|delete) on table public\.audit_log/i);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la Fase 85 agrega la moneda del negocio y la expone en el catálogo", () => {
  const sql = leer("supabase/sql/fase85-moneda-negocio.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists moneda text not null default 'ars'/);
  assert.match(
    plano,
    /check \(moneda in \('ars', 'usd', 'mxn', 'clp', 'cop', 'uyu', 'pen', 'brl'\)\)/,
  );
  // El JSON público del negocio gana `moneda` para que el catálogo formatee.
  assert.match(plano, /catalogo_negocio_json\(/);
  assert.match(plano, /'moneda',\s+coalesce\(v_negocio\.moneda, 'ars'\)/);
  assert.match(
    plano,
    /grant execute on function public\.catalogo_negocio_json\(uuid\) to anon, authenticated/,
  );
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("combinarPlanes usa los plazos activos de la base", () => {
  const planes = combinarPlanes([
    {
      nombre: "Pro",
      precioArs: 50_000,
      limiteEmpleados: 2,
      limiteRevendedores: 2,
      limiteProductos: 100,
      liberaLanding: true,
      diasDuracion: 30,
      plazos: [30, 60, 365],
      preciosPeriodos: {
        "30": 50_000,
        "60": 97_000,
        "365": 510_000,
      },
    },
  ]);

  assert.equal(planes.length, 1);
  assert.deepEqual(
    planes[0].periodos.map((periodo) => periodo.dias),
    [30, 60, 365],
  );
  assert.deepEqual(
    planes[0].periodos.map((periodo) => periodo.precioArs),
    [50_000, 97_000, 510_000],
  );
  assert.equal(etiquetaDuracion(60), "2 meses (60 días)");
});

test("la migración 89 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270134000000_planes_plazos.sql").trim(),
    leer("supabase/sql/fase89-planes-plazos.sql").trim(),
  );
});

test("la Fase 89 elimina el plazo 120 y agrega el catálogo de plazos", () => {
  const sql = leer("supabase/sql/fase89-planes-plazos.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /create table if not exists public\.planes_plazos/);
  assert.match(plano, /delete from public\.planes_plazos where dias = 120/);
  assert.match(plano, /precios_periodos = coalesce\(p\.precios_periodos, '\{\}'::jsonb\) - '120'/);
  assert.match(plano, /create or replace function public\.admin_set_plazo/);
  assert.match(plano, /create or replace function public\.admin_agregar_plazo/);
  assert.match(plano, /create or replace function public\.admin_editar_plazo/);
  assert.match(plano, /create or replace function public\.admin_eliminar_plazo/);
  assert.match(plano, /create or replace function public\.admin_eliminar_plan/);
  assert.match(plano, /con_suscripciones/);
  assert.match(plano, /'plazos', \(/);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración 90 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270135000000_devoluciones_ventas.sql").trim(),
    leer("supabase/sql/fase90-devoluciones-ventas.sql").trim(),
  );
});

test("la Fase 90 devuelve stock y audita sin borrar ventas", () => {
  const sql = leer("supabase/sql/fase90-devoluciones-ventas.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /add column if not exists devuelta_en timestamptz/);
  assert.match(plano, /add column if not exists devolucion_items jsonb/);
  assert.match(plano, /create or replace function public\.registrar_devolucion/);
  assert.match(plano, /security definer/);
  assert.match(plano, /stock_actual = p\.stock_actual \+ v_cantidad/);
  assert.match(plano, /producto_ajeno/);
  assert.match(plano, /p\.negocio_id = v_venta\.negocio_id/);
  assert.match(plano, /trg_venta_item_producto_negocio/);
  assert.match(plano, /insert into public\.audit_log/);
  assert.match(plano, /grant execute on function public\.registrar_devolucion/);
  assert.doesNotMatch(plano, /delete from public\.ventas|truncate/i);
  assert.doesNotMatch(plano, /oculto\s*=|activo\s*=/);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});

test("la migración 92 es idéntica al SQL del editor", () => {
  assert.equal(
    leer("supabase/migrations/20270137000000_tenencia_revendedoras.sql").trim(),
    leer("supabase/sql/fase92-tenencia-revendedoras.sql").trim(),
  );
});

test("la Fase 92 crea tenencia por revendedora sin tocar el stock total", () => {
  const sql = leer("supabase/sql/fase92-tenencia-revendedoras.sql");
  const plano = sql.toLowerCase().replace(/\s+/g, " ");

  assert.match(plano, /create table if not exists public\.tenencia_movimientos/);
  assert.match(plano, /create table if not exists public\.tenencia_saldos/);
  assert.match(plano, /enable row level security/);
  assert.match(
    plano,
    /revoke all on table public\.tenencia_movimientos from anon, authenticated/,
  );
  assert.match(plano, /create trigger trg_tenencia_venta_item/);
  assert.match(plano, /after insert on public\.venta_items/);
  assert.match(plano, /create or replace function public\.asignar_tenencia/);
  assert.match(plano, /create or replace function public\.devolver_tenencia/);
  assert.match(plano, /create or replace function public\.admin_tenencias/);
  assert.match(plano, /security definer/);
  // El trigger descuenta tenencia, nunca el stock total.
  assert.doesNotMatch(plano, /update public\.productos/);
  // Regresión Fase 92: el excluded.cantidad del trigger viene negativo, así que
  // el saldo se actualiza sumándolo (restarlo lo incrementaba por error).
  assert.match(plano, /\+ excluded\.cantidad/);
  assert.doesNotMatch(plano, /- excluded\.cantidad/);
  assert.match(plano, /notify pgrst, 'reload schema'/);
});
