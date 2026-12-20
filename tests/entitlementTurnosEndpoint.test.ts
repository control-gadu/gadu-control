import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CABECERA_FIRMA,
  CABECERA_SECRETO,
  CABECERA_TIMESTAMP,
  ENV_LEGADO_V1,
  MAX_CUERPO_BYTES,
  MARGEN_RELOJ_SEGUNDOS,
  MIN_SECRETO,
  dentroDeVentana,
  entitlementARespuesta,
  firmaEsperada,
  firmaValida,
  legadoV1Habilitado,
  normalizarEmail,
  parsearCuerpo,
  respuestaRechazo,
  secretoConfigurado,
  segundosDe,
  verificarSecreto,
} from "../src/lib/entitlementTurnosServer.ts";
import { construirEntitlementTurnos } from "../src/lib/entitlementTurnos.ts";

/**
 * Fase 118 Â· Endpoint servidor a servidor del entitlement.
 *
 * Cubre el canal (secreto + timestamp + HMAC), el saneo del contrato y las
 * piezas de despliegue (route, migraciÃ³n, espejo, docs y .env.example).
 */

const SECRETO = "secreto-de-prueba-con-largo-suficiente";
const UUID = "11111111-1111-4111-8111-111111111111";

const raiz = new URL("../", import.meta.url);
const leer = (ruta: string) => readFileSync(new URL(ruta, raiz), "utf8");

// â”€â”€ Canal: secreto â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

test("el secreto se compara completo y en tiempo constante", () => {
  assert.equal(verificarSecreto(SECRETO, SECRETO), true);
  assert.equal(verificarSecreto(`  ${SECRETO}  `, SECRETO), true);
  assert.equal(verificarSecreto(`${SECRETO}x`, SECRETO), false);
  assert.equal(verificarSecreto(SECRETO.slice(0, -1), SECRETO), false);
  assert.equal(verificarSecreto("", SECRETO), false);
  assert.equal(verificarSecreto(null, SECRETO), false);
});

test("secretoConfigurado exige largo mÃ­nimo y recorta espacios", () => {
  const previo = process.env.GADU_INTERNAL_SECRET;
  try {
    process.env.GADU_INTERNAL_SECRET = `  ${SECRETO}  `;
    assert.equal(secretoConfigurado(), SECRETO);

    process.env.GADU_INTERNAL_SECRET = "corto";
    assert.equal(secretoConfigurado(), null);

    process.env.GADU_INTERNAL_SECRET = "x".repeat(MIN_SECRETO);
    assert.equal(secretoConfigurado(), "x".repeat(MIN_SECRETO));

    delete process.env.GADU_INTERNAL_SECRET;
    assert.equal(secretoConfigurado(), null);
  } finally {
    if (previo === undefined) delete process.env.GADU_INTERNAL_SECRET;
    else process.env.GADU_INTERNAL_SECRET = previo;
  }
});

test("el modo v1 sin HMAC está apagado salvo flag explícito", () => {
  const previo = process.env[ENV_LEGADO_V1];
  try {
    delete process.env[ENV_LEGADO_V1];
    assert.equal(legadoV1Habilitado(), false);

    process.env[ENV_LEGADO_V1] = "false";
    assert.equal(legadoV1Habilitado(), false);

    process.env[ENV_LEGADO_V1] = "1";
    assert.equal(legadoV1Habilitado(), false);

    process.env[ENV_LEGADO_V1] = " true ";
    assert.equal(legadoV1Habilitado(), true);
  } finally {
    if (previo === undefined) delete process.env[ENV_LEGADO_V1];
    else process.env[ENV_LEGADO_V1] = previo;
  }
});

// â”€â”€ Canal: timestamp â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

test("segundosDe acepta solo enteros Unix razonables", () => {
  assert.equal(segundosDe("1765500000"), 1765500000);
  assert.equal(segundosDe(" 1765500000 "), 1765500000);
  assert.equal(segundosDe(""), null);
  assert.equal(segundosDe("1765500000.5"), null);
  assert.equal(segundosDe("1e9"), null);
  assert.equal(segundosDe("-1"), null);
  assert.equal(segundosDe("abc"), null);
  assert.equal(segundosDe(null), null);
});

test("la ventana de reloj es de cinco minutos", () => {
  const ahora = 1_800_000_000_000; // ms
  const segundos = ahora / 1000;
  assert.equal(MARGEN_RELOJ_SEGUNDOS, 300);
  assert.equal(dentroDeVentana(segundos, ahora), true);
  assert.equal(dentroDeVentana(segundos - 299, ahora), true);
  assert.equal(dentroDeVentana(segundos + 299, ahora), true);
  assert.equal(dentroDeVentana(segundos - 301, ahora), false);
  assert.equal(dentroDeVentana(segundos + 301, ahora), false);
  assert.equal(dentroDeVentana(null, ahora), false);
});

// â”€â”€ Canal: HMAC â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

test("la firma es HMAC-SHA256 de timestamp.cuerpo y detecta alteraciones", () => {
  const timestamp = "1765500000";
  const cuerpo = '{"email":"a@b.com"}';
  const firma = firmaEsperada(SECRETO, timestamp, cuerpo);

  assert.match(firma, /^[0-9a-f]{64}$/);
  assert.equal(firmaEsperada(SECRETO, timestamp, cuerpo), firma);

  assert.equal(
    firmaValida({ secreto: SECRETO, timestamp, firma, cuerpo }),
    true,
  );
  assert.equal(
    firmaValida({
      secreto: SECRETO,
      timestamp,
      firma: firma.toUpperCase(),
      cuerpo,
    }),
    true,
  );

  // Cuerpo, timestamp o secreto distintos invalidad la firma.
  assert.equal(
    firmaValida({
      secreto: SECRETO,
      timestamp,
      firma,
      cuerpo: '{"email":"otro@b.com"}',
    }),
    false,
  );
  assert.equal(
    firmaValida({ secreto: SECRETO, timestamp: "1765500001", firma, cuerpo }),
    false,
  );
  assert.equal(
    firmaValida({ secreto: `${SECRETO}-otro`, timestamp, firma, cuerpo }),
    false,
  );
  assert.equal(
    firmaValida({ secreto: SECRETO, timestamp, firma: null, cuerpo }),
    false,
  );
});

test("el nombre de las cabeceras es estable", () => {
  assert.equal(CABECERA_SECRETO, "x-gadu-secret");
  assert.equal(CABECERA_TIMESTAMP, "x-gadu-timestamp");
  assert.equal(CABECERA_FIRMA, "x-gadu-signature");
});

// â”€â”€ Cuerpo â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

test("normalizarEmail limpia y valida", () => {
  assert.equal(normalizarEmail("  JUAN.Perez@Ejemplo.COM "), "juan.perez@ejemplo.com");
  assert.equal(normalizarEmail(""), null);
  assert.equal(normalizarEmail("a@b"), null);
  assert.equal(normalizarEmail("a b@c.com"), null);
  assert.equal(normalizarEmail("@c.com"), null);
  assert.equal(normalizarEmail("a@b.c"), null);
  assert.equal(normalizarEmail("a".repeat(330) + "@b.com"), null);
  assert.equal(normalizarEmail(42), null);
  assert.equal(normalizarEmail(null), null);
});

test("parsearCuerpo acepta el contrato mÃ­nimo y normaliza", () => {
  const resultado = parsearCuerpo(
    JSON.stringify({ email: "Duenia@Gmail.com", salon_id: UUID.toUpperCase() }),
  );
  assert.equal(resultado.ok, true);
  if (!resultado.ok) return;
  assert.equal(resultado.cuerpo.email, "duenia@gmail.com");
  assert.equal(resultado.cuerpo.salonId, UUID);
});

test("parsearCuerpo tolera salon_id invÃ¡lido pero no un email invÃ¡lido", () => {
  const sinSalon = parsearCuerpo(
    JSON.stringify({ email: "a@b.com", salon_id: "no-es-uuid" }),
  );
  assert.equal(sinSalon.ok, true);
  if (sinSalon.ok) assert.equal(sinSalon.cuerpo.salonId, null);

  const sinEmail = parsearCuerpo(JSON.stringify({ salon_id: UUID }));
  assert.equal(sinEmail.ok, false);
  if (!sinEmail.ok) assert.match(sinEmail.detalle, /Email/);
});

test("parsearCuerpo rechaza JSON roto, arrays y cuerpos enormes", () => {
  const roto = parsearCuerpo("{email:");
  assert.equal(roto.ok, false);

  const array = parsearCuerpo("[1,2,3]");
  assert.equal(array.ok, false);

  const vacio = parsearCuerpo("   ");
  assert.equal(vacio.ok, false);

  const grande = parsearCuerpo(
    JSON.stringify({ email: "a@b.com", relleno: "x".repeat(MAX_CUERPO_BYTES) }),
  );
  assert.equal(grande.ok, false);
  if (!grande.ok) assert.match(grande.detalle, /grande/);
});

test("respuestaRechazo no inventa campos", () => {
  assert.deepEqual(respuestaRechazo("secreto_invalido"), {
    ok: false,
    motivo: "secreto_invalido",
  });
  assert.deepEqual(respuestaRechazo("firma_invalida", "detalle"), {
    ok: false,
    motivo: "firma_invalida",
    error: "detalle",
  });
  assert.deepEqual(respuestaRechazo("firma_requerida"), {
    ok: false,
    motivo: "firma_requerida",
  });
});

// â”€â”€ Saneo del contrato â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const AHORA = new Date("2026-12-11T12:00:00.000Z");

function founder() {
  const entitlement = construirEntitlementTurnos(
    { subject: UUID, plan: "founder", source: "founder" },
    AHORA,
  );
  assert.equal(entitlement.ok, true);
  return entitlement;
}

test("entitlementARespuesta devuelve solo el contrato permitido en snake_case", () => {
  const respuesta = entitlementARespuesta(founder());

  assert.deepEqual(Object.keys(respuesta).sort(), [
    "es_pro",
    "features",
    "issued_at",
    "negocio_id",
    "ok",
    "plan",
    "pro",
    "source",
    "subject",
    "trial",
    "trial_hasta",
    "valid_until",
    "version",
  ]);

  assert.equal(respuesta.ok, true);
  assert.equal(respuesta.version, 1);
  assert.equal(respuesta.plan, "founder");
  assert.equal(respuesta.pro, true);
  assert.equal(respuesta.trial, false);
  assert.equal(respuesta.valid_until, null);
  assert.equal(respuesta.es_pro, true);
  assert.deepEqual(respuesta.features, { turnos_pro: true });

  // Nada de precios, cupos, CBU, pagos ni clientes.
  for (const prohibido of [
    "precio",
    "precio_pactado_ars",
    "cupo",
    "cupo_numero",
    "cbu",
    "alias_cobro",
    "pago",
    "pagos",
    "cliente",
    "clientes",
    "email",
  ]) {
    assert.equal(prohibido in respuesta, false, `no debe exponer ${prohibido}`);
  }
});

test("la prueba viaja como pro + trial con la fecha exacta", () => {
  const hasta = "2026-12-26T12:00:00.000Z";
  const entitlement = construirEntitlementTurnos(
    {
      subject: UUID,
      plan: "pro",
      source: "trial",
      validUntil: hasta,
      trialHasta: hasta,
    },
    AHORA,
  );
  assert.equal(entitlement.ok, true);

  const respuesta = entitlementARespuesta(entitlement);
  assert.equal(respuesta.plan, "pro");
  assert.equal(respuesta.trial, true);
  assert.equal(respuesta.source, "trial");
  assert.equal(respuesta.valid_until, hasta);
  assert.equal(respuesta.trial_hasta, hasta);
  assert.equal(respuesta.es_pro, true);
});

test("freemium y vencidos no habilitan Pro", () => {
  const freemium = construirEntitlementTurnos(
    { subject: UUID, plan: "freemium", source: "freemium" },
    AHORA,
  );
  assert.equal(freemium.ok, true);
  assert.equal(entitlementARespuesta(freemium).es_pro, false);

  const vencido = construirEntitlementTurnos(
    {
      subject: UUID,
      plan: "pro",
      source: "paid",
      validUntil: "2026-12-01T12:00:00.000Z",
    },
    AHORA,
  );
  assert.equal(vencido.ok, true);
  const respuesta = entitlementARespuesta(vencido);
  assert.equal(respuesta.plan, "freemium");
  assert.equal(respuesta.es_pro, false);
  assert.deepEqual(respuesta.features, { turnos_pro: false });
});

test("los errores del contrato conservan motivo y detalle", () => {
  assert.deepEqual(entitlementARespuesta({ ok: false, motivo: "sin_negocio" }), {
    ok: false,
    motivo: "sin_negocio",
  });
  assert.deepEqual(
    entitlementARespuesta({
      ok: false,
      motivo: "error",
      error: "sin_vinculacion",
    }),
    { ok: false, motivo: "error", error: "sin_vinculacion" },
  );
});

// â”€â”€ Piezas de despliegue â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

test("la route es nodejs, solo POST y nunca cachea", () => {
  const route = leer("src/app/api/gadu/entitlement-turnos/route.ts");

  assert.match(route, /export const runtime = "nodejs"/);
  assert.match(route, /export const dynamic = "force-dynamic"/);
  assert.match(route, /export async function POST/);
  assert.match(route, /Allow: "POST"/);
  assert.match(route, /Cache-Control": "no-store"/);
  assert.match(route, /verificarSecreto\(/);
  assert.match(route, /firmaValida\(/);
  assert.match(route, /legadoV1Habilitado\(/);
  assert.match(route, /firma_requerida/);
  assert.match(route, /parsearCuerpo\(/);
  assert.match(route, /entitlementARespuesta\(/);
  // La route no toca la service_role ni variables de entorno: eso vive en el
  // mÃ³dulo servidor, que ademÃ¡s llama a la RPC.
  assert.doesNotMatch(route, /SUPABASE_SERVICE_ROLE_KEY|process\.env/);
  assert.doesNotMatch(route, /createClient/);
});

test("la migraciÃ³n 118 y su espejo son idÃ©nticas", () => {
  const migracion = leer(
    "supabase/migrations/20270141540000_entitlement_turnos_por_email.sql",
  );
  const espejo = leer("supabase/sql/fase118-entitlement-turnos-por-email.sql");
  assert.equal(migracion, espejo);
});

test("la SQL exige email confirmado y deja la RPC por email solo a service_role", () => {
  const sql = leer(
    "supabase/migrations/20270141540000_entitlement_turnos_por_email.sql",
  );

  assert.match(sql, /create or replace function public\._entitlement_turnos_de\(p_uid uuid\)/);
  assert.match(sql, /from auth\.users u/);
  assert.match(sql, /u\.email_confirmed_at is not null/);
  assert.match(sql, /u\.deleted_at is null/);
  assert.match(sql, /lower\(u\.email\) = v_email/);

  assert.match(sql, /revoke all on function public\._entitlement_turnos_de\(uuid\)/);
  assert.match(
    sql,
    /revoke all on function public\.entitlement_turnos_por_email\(text\)\s+from public, anon, authenticated;/,
  );
  assert.match(
    sql,
    /grant execute on function public\.entitlement_turnos_por_email\(text\)\s+to service_role;/,
  );
  assert.match(sql, /grant execute on function public\.mi_entitlement_turnos\(\) to authenticated;/);

  // La RPC vieja sigue delegando y sin sesiÃ³n devuelve el mismo motivo.
  assert.match(sql, /return public\._entitlement_turnos_de\(v_uid\);/);
  assert.match(sql, /'motivo', 'sin_sesion'/);
  assert.match(sql, /'motivo', 'sin_negocio'/);
  assert.match(sql, /'error', 'sin_vinculacion'/);

  // Ninguna clave sensible dentro de los jsonb de respuesta.
  assert.doesNotMatch(
    sql,
    /'(precio|precio_pactado_ars|cupo|cupo_numero|cbu|alias_cobro|pago|pagos|cliente|clientes|email)'/,
  );
});

test("docs y .env.example documentan el canal", () => {
  const docs = leer("docs/entitlement-turnos.md");
  assert.match(docs, /email verificado/i);
  assert.match(docs, /HMAC/i);
  assert.match(docs, /GADU_ALLOW_LEGACY_V1/);
  assert.match(docs, /entitlement_turnos_por_email/);
  assert.match(docs, /service_role/);

  const env = leer(".env.example");
  assert.match(env, /GADU_INTERNAL_SECRET/);
  assert.match(env, /GADU_ALLOW_LEGACY_V1=false/);
  assert.match(env, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("PUENTE-1: los rechazos loguean sólo el motivo, sin email, body ni headers", () => {
  const route = leer("src/app/api/gadu/entitlement-turnos/route.ts");

  assert.match(
    route,
    /function avisarRechazo\(motivo: string\): void \{\s*console\.warn\("\[gadu\/entitlement-turnos\] rechazo:", motivo\);\s*\}/,
  );

  for (const motivo of [
    "metodo_no_permitido",
    "no_configurado",
    "secreto_invalido",
    "timestamp_invalido",
    "firma_invalida",
    "firma_requerida",
    "sin_sql",
  ]) {
    assert.ok(
      route.includes(`avisarRechazo("${motivo}")`),
      `falta log del motivo ${motivo}`,
    );
  }
  assert.ok(
    (route.match(/avisarRechazo\("cuerpo_invalido"\)/g) ?? []).length >= 3,
    "cuerpo_invalido debe loguearse en lectura, tamaño y parseo",
  );

  const helper = route.slice(
    route.indexOf("function avisarRechazo"),
    route.indexOf("export async function GET"),
  );
  assert.doesNotMatch(helper, /email|body|header|authorization|secreto/i);
});

test("PUENTE-1: sin_sql no expone error crudo y el éxito loguea sólo plan/pro/trial", () => {
  const route = leer("src/app/api/gadu/entitlement-turnos/route.ts");

  assert.match(
    route,
    /if \(entitlement\.motivo === "sin_sql"\) \{[\s\S]*?avisarRechazo\("sin_sql"\);[\s\S]*?return json\(\{ ok: false, motivo: "sin_sql" \}, 503\);/,
  );
  assert.doesNotMatch(route, /entitlement\.error/);

  assert.match(
    route,
    /console\.info\("\[gadu\/entitlement-turnos\] ok", \{\s*plan: entitlement\.plan,\s*pro: entitlement\.pro,\s*trial: entitlement\.trial,\s*\}\);/,
  );
  assert.doesNotMatch(route, /console\.info\([^)]*email/i);
  assert.doesNotMatch(route, /subject/);
});

test("el endpoint acepta control_negocio_id opcional y lo pasa a la RPC", () => {
  const route = leer("src/app/api/gadu/entitlement-turnos/route.ts");
  // El endpoint pasa controlNegocioId a consultarEntitlementPorEmail
  assert.match(route, /consultarEntitlementPorEmail\(/);
  assert.match(route, /cuerpo\.cuerpo\.controlNegocioId/);
});

test("el body acepta controlNegocioId o control_negocio_id con validación UUID", () => {
  const server = leer("src/lib/entitlementTurnosServer.ts");
  // Acepta ambas formas del campo
  assert.match(server, /fila\.control_negocio_id/);
  assert.match(server, /fila\.controlNegocioId/);
  // Valida el formato UUID y rechaza inválidos
  assert.match(server, /!UUID\.test\(negocio\)/);
  assert.match(server, /negocio_id inválido/);
});

test("docs documenta control_negocio_id como opcional", () => {
  const docs = leer("docs/entitlement-turnos.md");
  assert.match(docs, /control_negocio_id.*opcional/i);
  assert.match(docs, /negocio más antiguo/i);
  assert.match(docs, /42501/);
});
