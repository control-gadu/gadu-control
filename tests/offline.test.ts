import { test } from "node:test";
import assert from "node:assert/strict";

import {
  MAX_EDAD_ACCESO_OFFLINE_MS,
  accesoOfflineVigente,
  decidirArranqueOffline,
  esRutaOfflineBloqueada,
  esRutaOfflinePermitida,
  sesionOfflineVigente,
} from "../src/lib/offline.ts";

test("rutas de operación local se permiten offline", () => {
  for (const ruta of [
    "/",
    "/clientes/abc",
    "/ventas/nueva",
    "/productos/42",
    "/rendimiento",
    "/cuenta",
    "/perfil",
    "/clientes?filtro=deuda",
  ]) {
    assert.equal(esRutaOfflinePermitida(ruta), true, ruta);
  }
});

test("rutas administrativas, planes y soporte se bloquean offline", () => {
  for (const ruta of [
    "/admin",
    "/admin/reportes",
    "/superadmin",
    "/superadmin/tickets",
    "/mi-pagina",
    "/suscripcion",
    "/soporte",
    "/api/gadu/entitlement-turnos",
  ]) {
    assert.equal(esRutaOfflineBloqueada(ruta), true, ruta);
  }
});

test("arranque offline exige sesión, acceso del usuario y ruta permitida", () => {
  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: true,
      hayAccesoCache: true,
      falloRed: true,
      pathname: "/",
    }),
    "offline",
  );

  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: false,
      hayAccesoCache: true,
      falloRed: true,
      pathname: "/",
    }),
    "login",
  );

  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: true,
      hayAccesoCache: false,
      falloRed: true,
      pathname: "/",
    }),
    "login",
  );

  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: true,
      hayAccesoCache: true,
      falloRed: true,
      pathname: "/admin",
    }),
    "login",
  );

  assert.equal(
    decidirArranqueOffline({
      haySesionLocal: true,
      hayAccesoCache: true,
      falloRed: false,
      pathname: "/",
    }),
    "login",
  );
});

test("el cache offline vence y la sesión local debe estar vigente", () => {
  const ahora = 1_800_000_000_000;
  assert.equal(accesoOfflineVigente(new Date(ahora - 1000).toISOString(), ahora), true);
  assert.equal(
    accesoOfflineVigente(
      new Date(ahora - MAX_EDAD_ACCESO_OFFLINE_MS - 1000).toISOString(),
      ahora,
    ),
    false,
  );
  assert.equal(accesoOfflineVigente(null, ahora), false);
  assert.equal(sesionOfflineVigente(ahora / 1000 + 60, ahora), true);
  assert.equal(sesionOfflineVigente(ahora / 1000 - 60, ahora), false);
  assert.equal(sesionOfflineVigente(null, ahora), false);
});
