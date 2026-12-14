import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  VALOR_FILTRADO,
  beforeBreadcrumbSentry,
  beforeSendSentry,
  sentryDsnParaScope,
} from "../src/lib/sentrySanitize.ts";
import { opcionesSentry } from "../src/lib/sentryOpciones.ts";
import { initSentry } from "../src/lib/sentry.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

test("beforeSend elimina tokens, cabeceras, códigos, PII y env", () => {
  const secreto = "no-debe-salir-123";
  const evento = {
    message: `Bearer ${secreto} y JWT eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.firma`,
    request: {
      headers: {
        authorization: `Bearer ${secreto}`,
        cookie: `session=${secreto}`,
        "x-api-key": secreto,
        "x-gadu-secret": secreto,
        "x-forwarded-for": "203.0.113.5",
        "user-agent": "GADU-Test/1.0",
      },
      url: `https://control.example/api?token=${secreto}&code=654321&safe=1`,
      data: {
        pin: "1234",
        p_pin: "1234",
        codigo_6_digitos: "654321",
        safe: "ok",
      },
      env: { SUPABASE_SERVICE_ROLE_KEY: secreto },
      cookies: { session: secreto },
    },
    extra: {
      access_token: secreto,
      refreshToken: secreto,
      impersonacionId: "imp-1",
      codigo: "654321",
      amount: 100,
    },
    user: { email: "persona@example.com", ip_address: "203.0.113.5" },
    breadcrumbs: [
      {
        category: "fetch",
        data: { authorization: `Bearer ${secreto}`, safe: "ok" },
        message: `Bearer ${secreto}`,
      },
    ],
    tags: { soporte: secreto, modulo: "ventas" },
  };

  const resultado = beforeSendSentry(evento);

  assert.equal(resultado.request.headers.authorization, VALOR_FILTRADO);
  assert.equal(resultado.request.headers.cookie, VALOR_FILTRADO);
  assert.equal(resultado.request.headers["x-api-key"], VALOR_FILTRADO);
  assert.equal(resultado.request.headers["x-gadu-secret"], VALOR_FILTRADO);
  assert.equal(resultado.request.headers["x-forwarded-for"], VALOR_FILTRADO);
  assert.equal(resultado.request.headers["user-agent"], "GADU-Test/1.0");
  assert.equal(resultado.request.data.pin, VALOR_FILTRADO);
  assert.equal(resultado.request.data.p_pin, VALOR_FILTRADO);
  assert.equal(resultado.request.data.codigo_6_digitos, VALOR_FILTRADO);
  assert.equal(resultado.request.data.safe, "ok");
  assert.equal(resultado.request.env, undefined);
  assert.equal(resultado.request.cookies, VALOR_FILTRADO);
  assert.equal(resultado.extra.access_token, VALOR_FILTRADO);
  assert.equal(resultado.extra.refreshToken, VALOR_FILTRADO);
  assert.equal(resultado.extra.impersonacionId, VALOR_FILTRADO);
  assert.equal(resultado.extra.codigo, VALOR_FILTRADO);
  assert.equal(resultado.extra.amount, 100);
  assert.equal(resultado.user, undefined);
  assert.equal(resultado.tags.soporte, VALOR_FILTRADO);
  assert.equal(resultado.tags.modulo, "ventas");
  assert.equal(resultado.breadcrumbs[0].data.authorization, VALOR_FILTRADO);
  assert.equal(resultado.breadcrumbs[0].data.safe, "ok");
  assert.equal(resultado.breadcrumbs[0].message, `Bearer ${VALOR_FILTRADO}`);

  const serializado = JSON.stringify(resultado);
  assert.doesNotMatch(serializado, new RegExp(secreto));
  assert.doesNotMatch(serializado, /persona@example\.com/);
  assert.doesNotMatch(serializado, /203\.0\.113\.5/);
  assert.doesNotMatch(serializado, /654321/);
  assert.match(resultado.request.url, /token=%5BFiltered%5D|token=\[Filtered\]/);
  assert.match(resultado.request.url, /safe=1/);
  assert.doesNotMatch(serializado, /eyJhbGciOiJIUzI1NiJ9/);
});

test("beforeSend filtra cuerpos JSON en string y mensajes JSON", () => {
  const data = JSON.stringify({
    pin: "1234",
    access_token: "secreto",
    email: "a@b.com",
  });
  const conData = beforeSendSentry({ request: { data } });
  const dataSaneada = JSON.parse(conData.request.data);

  assert.equal(dataSaneada.pin, VALOR_FILTRADO);
  assert.equal(dataSaneada.access_token, VALOR_FILTRADO);
  assert.equal(dataSaneada.email, VALOR_FILTRADO);
  assert.doesNotMatch(conData.request.data, /1234|secreto|a@b\.com/);

  const message = JSON.stringify({
    p_pin: "4321",
    codigo_6_digitos: "654321",
    telefono: "3515550000",
  });
  const conMensaje = beforeSendSentry({ message });
  const mensajeSaneado = JSON.parse(conMensaje.message);

  assert.equal(mensajeSaneado.p_pin, VALOR_FILTRADO);
  assert.equal(mensajeSaneado.codigo_6_digitos, VALOR_FILTRADO);
  assert.equal(mensajeSaneado.telefono, VALOR_FILTRADO);
  assert.doesNotMatch(conMensaje.message, /4321|654321|3515550000/);
});

test("beforeSend aplica regex clave:valor si el JSON llega truncado", () => {
  const truncado = '{"pin":"1234","access_token":"secreto","safe":"ok"';
  const resultado = beforeSendSentry({ request: { data: truncado } });

  assert.match(resultado.request.data, /"pin":"\[Filtered\]"/);
  assert.match(resultado.request.data, /"access_token":"\[Filtered\]"/);
  assert.match(resultado.request.data, /"safe":"ok"/);
  assert.doesNotMatch(resultado.request.data, /1234|secreto/);
});

test("beforeBreadcrumb sanean datos sensibles sin tocar los comunes", () => {
  const breadcrumb = beforeBreadcrumbSentry({
    category: "ui.click",
    message: "clic en Guardar",
    data: {
      access_token: "secreto",
      soporteId: "soporte-1",
      ruta: "/ventas",
    },
  });

  assert.equal(breadcrumb.data.access_token, VALOR_FILTRADO);
  assert.equal(breadcrumb.data.soporteId, VALOR_FILTRADO);
  assert.equal(breadcrumb.data.ruta, "/ventas");
  assert.equal(breadcrumb.message, "clic en Guardar");
});

test("sin DSN Sentry queda deshabilitado y no se inicializa", () => {
  assert.equal(sentryDsnParaScope("client", {}), undefined);
  assert.equal(sentryDsnParaScope("server", {}), undefined);
  assert.equal(sentryDsnParaScope("edge", {}), undefined);
  assert.equal(opcionesSentry("client", {}), null);
  assert.equal(opcionesSentry("server", {}), null);
  assert.equal(opcionesSentry("edge", {}), null);

  const sentry = leer("src/lib/sentry.ts");
  assert.match(sentry, /const opciones = opcionesSentry\(scope\)/);
  assert.match(sentry, /if \(!opciones\) return false/);
});

test("initSentry tolera la ausencia de DSN sin romper la app", () => {
  const publico = process.env.NEXT_PUBLIC_SENTRY_DSN;
  const privado = process.env.SENTRY_DSN;
  delete process.env.NEXT_PUBLIC_SENTRY_DSN;
  delete process.env.SENTRY_DSN;

  try {
    assert.equal(initSentry("client"), false);
    assert.equal(initSentry("server"), false);
    assert.equal(initSentry("edge"), false);
  } finally {
    if (publico === undefined) delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    else process.env.NEXT_PUBLIC_SENTRY_DSN = publico;
    if (privado === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = privado;
  }
});

test("la configuración no hardcodea el DSN y habilita el ingest en CSP", () => {
  const nextConfig = leer("next.config.mjs");
  const sentryConfig = leer("src/lib/sentryOpciones.ts");

  assert.doesNotMatch(nextConfig, /https:\/\/[^"'\s]+@[^"'\s]+\/\d+/);
  assert.doesNotMatch(sentryConfig, /https:\/\/[^"'\s]+@[^"'\s]+\/\d+/);
  assert.match(
    nextConfig,
    /connect-src[^;]*https:\/\/\*\.ingest\.sentry\.io/,
  );
});

test("con DSN se conecta la sanitización en beforeSend y environment", () => {
  const dsn = "https://public@sentry.example/1";
  const opciones = opcionesSentry("server", {
    SENTRY_DSN: dsn,
    VERCEL_ENV: "production",
  });

  assert.ok(opciones);
  assert.equal(opciones.dsn, dsn);
  assert.equal(opciones.environment, "production");
  assert.equal(opciones.sendDefaultPii, false);
  assert.equal(opciones.beforeSend, beforeSendSentry);
  assert.equal(opciones.beforeBreadcrumb, beforeBreadcrumbSentry);

  assert.equal(
    sentryDsnParaScope("client", { SENTRY_DSN: dsn }),
    undefined,
    "el cliente no debe leer el DSN privado",
  );
  assert.equal(
    sentryDsnParaScope("client", { NEXT_PUBLIC_SENTRY_DSN: dsn }),
    dsn,
  );
});
