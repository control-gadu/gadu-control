import { test } from "node:test";
import assert from "node:assert/strict";

import {
  decidirArranqueOffline,
  esRutaOfflineBloqueada,
  esRutaOfflinePermitida,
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
