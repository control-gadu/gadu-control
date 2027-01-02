import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  ETIQUETA_ROL,
  ROLES_NEGOCIO,
  deserializarAcceso,
  esAdmin,
  esEmpleado,
  esGestorCatalogo,
  esRevendedor,
  normalizarRolEfectivo,
  normalizarRolNegocio,
  puedeCobrar,
  puedeCrearClientes,
  puedeEditarProductos,
  puedeGestionarCombos,
  puedeVerBalance,
  puedeVerContabilidad,
  puedeVerPrecioCosto,
  serializarAcceso,
  type Acceso,
} from "../src/lib/accesoActual.ts";
import {
  ROLES_LIBRETA,
  navPermitida,
  rutaInicioPara,
  rutaPermitida,
} from "../src/lib/navAcceso.ts";
import { etiquetaRol, rolInvitables } from "../src/lib/negocio.ts";
import { etiquetaRolInvitacion } from "../src/lib/invitaciones.ts";
import { etiquetaMiembro } from "../src/app/admin/equipo/equipoPanel.ts";
import { etiquetaRolGenero } from "../src/lib/rolGenero.ts";
import {
  puedeInvitarRol,
  type Suscripcion,
} from "../src/lib/suscripcion.ts";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const enumSql = leer("supabase/migrations/20270142180000_gestor_catalogo_enum.sql");
const permisosSql = leer(
  "supabase/migrations/20270142180001_gestor_catalogo_permisos.sql",
);

const accesoBase: Acceso = {
  userId: "11111111-1111-4111-8111-111111111111",
  email: "gestor@test.local",
  nombre: "Gestor",
  rol: "gestor_catalogo",
  negocioId: "22222222-2222-4222-8222-222222222222",
  nombreNegocio: "Negocio de prueba",
  activo: true,
  fuente: "nube",
  consultadoEn: "2027-01-02T00:00:00.000Z",
};

test("gestor_catalogo se normaliza como rol de negocio", () => {
  assert.equal(normalizarRolNegocio("gestor_catalogo"), "gestor_catalogo");
  assert.equal(normalizarRolEfectivo("gestor_catalogo"), "gestor_catalogo");
  assert.ok(ROLES_NEGOCIO.includes("gestor_catalogo"));
  assert.equal(ETIQUETA_ROL.gestor_catalogo, "Gestor de catálogo");
  assert.equal(esGestorCatalogo("gestor_catalogo"), true);
  assert.equal(esAdmin("gestor_catalogo"), false);
  assert.equal(esEmpleado("gestor_catalogo"), false);
  assert.equal(esRevendedor("gestor_catalogo"), false);
});

test("gestor_catalogo sólo suma edición de catálogo, no caja ni clientes", () => {
  assert.equal(puedeEditarProductos("gestor_catalogo"), true);
  assert.equal(puedeCobrar("gestor_catalogo"), false);
  assert.equal(puedeCrearClientes("gestor_catalogo"), false);
  assert.equal(puedeVerBalance("gestor_catalogo"), false);
  assert.equal(puedeVerContabilidad("gestor_catalogo"), false);
  assert.equal(puedeGestionarCombos("gestor_catalogo", "pro", true), false);
});

test("ver_precio_costo es lectura: dueña siempre, gestor sólo con permiso", () => {
  assert.equal(puedeVerPrecioCosto("admin", false), true);
  assert.equal(puedeVerPrecioCosto("gestor_catalogo", true), true);
  assert.equal(puedeVerPrecioCosto("gestor_catalogo", false), false);
  assert.equal(puedeVerPrecioCosto("gestor_catalogo", undefined), false);
  assert.equal(puedeVerPrecioCosto("empleado", true), false);
  assert.equal(puedeVerPrecioCosto("revendedor", true), false);
  assert.equal(puedeVerPrecioCosto("superadmin", true), false);
  assert.equal(puedeVerPrecioCosto(null, true), false);
});

test("el permiso de costo viaja en la caché offline sin escalar a otros roles", () => {
  const cacheado = deserializarAcceso(
    serializarAcceso({ ...accesoBase, verPrecioCosto: true }),
  );
  assert.equal(cacheado?.verPrecioCosto, true);
  assert.equal(cacheado?.rol, "gestor_catalogo");

  const sinPermiso = deserializarAcceso(
    serializarAcceso({ ...accesoBase }),
  );
  assert.equal(sinPermiso?.verPrecioCosto, false);
});

test("gestor_catalogo sólo ve Catálogo y no hereda la libreta ni Balance", () => {
  assert.deepEqual([...ROLES_LIBRETA], ["admin", "empleado", "revendedor"]);
  assert.deepEqual(navPermitida("gestor_catalogo"), ["/productos"]);
  assert.equal(rutaInicioPara("gestor_catalogo"), "/productos");
  assert.equal(rutaPermitida("gestor_catalogo", "/productos"), true);
  assert.equal(rutaPermitida("gestor_catalogo", "/productos/abc"), true);
  assert.equal(rutaPermitida("gestor_catalogo", "/perfil"), true);

  for (const prohibida of [
    "/",
    "/clientes",
    "/ventas",
    "/admin",
    "/mi-pagina",
    "/rendimiento",
    "/combos",
  ]) {
    assert.equal(
      rutaPermitida("gestor_catalogo", prohibida),
      false,
      `${prohibida} no es del gestor de catálogo`,
    );
  }
});

test("etiquetas e invitación reconocen gestor_catalogo", () => {
  assert.equal(etiquetaRol("gestor_catalogo"), "Gestor de catálogo");
  assert.equal(rolInvitables("gestor_catalogo"), true);
  assert.equal(etiquetaRolInvitacion("gestor_catalogo"), "Gestor de catálogo");
  assert.equal(
    etiquetaMiembro({ rol: "gestor_catalogo", esDueno: false }, "f"),
    "Gestor de catálogo",
  );
  assert.equal(
    etiquetaRolGenero("gestor_catalogo", "f"),
    "Gestor de catálogo",
  );
});

test("el cupo del plan cuenta al gestor junto a las empleadas", () => {
  const suscripcion = {
    limites: { empleados: 2, revendedores: 2 },
    uso: { administradores: 1, empleados: 2, revendedores: 0 },
  } as unknown as Suscripcion;

  assert.deepEqual(puedeInvitarRol(suscripcion, "empleado"), {
    permitido: false,
    limite: 2,
    usados: 2,
    restantes: 0,
  });
  assert.deepEqual(puedeInvitarRol(suscripcion, "gestor_catalogo"), {
    permitido: false,
    limite: 2,
    usados: 2,
    restantes: 0,
  });
  assert.equal(puedeInvitarRol(suscripcion, "revendedor").permitido, true);
});

test("SQL: enum separado y sin adelantar permisos en la migración A", () => {
  assert.match(
    enumSql,
    /alter type public\.rol_negocio add value if not exists 'gestor_catalogo';/,
  );
  assert.doesNotMatch(enumSql, /create\s+(or\s+replace\s+)?function/i);
  assert.doesNotMatch(enumSql, /alter\s+table/i);
  assert.doesNotMatch(
    permisosSql,
    /alter type public\.rol_negocio add value/i,
  );
});

test("SQL: permiso, vista enmascarada, RLS sin DELETE y guarda del dueño", () => {
  assert.match(
    permisosSql,
    /add column if not exists ver_precio_costo boolean not null default false;/,
  );
  assert.match(
    permisosSql,
    /create or replace function public\.puede_ver_precio_costo_negocio\(p_negocio_id uuid\)/,
  );
  assert.match(
    permisosSql,
    /when public\.puede_ver_precio_costo_negocio\(p\.negocio_id\)\s+then p\.precio_costo/,
  );
  assert.match(permisosSql, /revoke select on public\.productos from authenticated;/);
  assert.match(permisosSql, /c\.column_name <> 'precio_costo'/);
  assert.match(
    permisosSql,
    /create policy mt_productos_select_gestor_catalogo on public\.productos\s+for select using \(public\.rol_en_negocio\(negocio_id\) = 'gestor_catalogo'\);/,
  );
  assert.match(
    permisosSql,
    /create policy mt_productos_insert_gestor_catalogo on public\.productos\s+for insert with check/,
  );
  assert.match(
    permisosSql,
    /create policy mt_productos_update_gestor_catalogo on public\.productos\s+for update/,
  );
  assert.doesNotMatch(
    permisosSql,
    /create policy[^;]*for delete[^;]*gestor_catalogo/i,
  );
  assert.match(
    permisosSql,
    /create or replace function public\.otorgar_precio_costo_gestor\(/,
  );
  assert.match(
    permisosSql,
    /not public\.es_dueno_negocio\(new\.negocio_id\)/,
  );
  assert.match(
    permisosSql,
    /create or replace function public\.f10_puede_escribir_foto\(p_name text\)/,
  );
});

test("SQL: invitaciones y cupo aceptan gestor_catalogo como staff", () => {
  assert.match(
    permisosSql,
    /alter table public\.invitaciones_pendientes[\s\S]{0,500}'gestor_catalogo'::public\.rol_negocio/,
  );
  assert.match(
    permisosSql,
    /if v_rol not in \('empleado', 'revendedor', 'gestor_catalogo'\) then/,
  );
  assert.match(
    permisosSql,
    /v_es_staff := v_rol in \('empleado', 'gestor_catalogo'\);/,
  );
  assert.match(
    permisosSql,
    /v_es_staff := p_rol in \('empleado', 'gestor_catalogo'\);/,
  );
  assert.match(
    permisosSql,
    /count\(\*\) filter \(where m\.rol in \('empleado', 'gestor_catalogo'\)\)/,
  );
  assert.match(permisosSql, /'ver_precio_costo', m\.ver_precio_costo/);
});

test("caché local y UI del costo usan el permiso nuevo sin dar escritura", () => {
  const sync = leer("src/db/syncEngine.ts");
  const pagina = leer("src/app/productos/page.tsx");
  const modal = leer("src/components/productos/NuevoProductoModal.tsx");
  const provider = leer("src/components/auth/AccesoProvider.tsx");

  assert.match(
    sync,
    /puedeVerPrecioCosto\(acceso\.rol, acceso\.verPrecioCosto\)/,
  );
  assert.match(sync, /const omitirCosto = Boolean\(acceso && !esAdmin\(acceso\.rol\)\);/);
  assert.match(pagina, /costoFaltante\(producto, verPrecioCosto\)/);
  assert.match(pagina, /\{!verPrecioCosto \? \(/);
  assert.match(modal, /\{verPrecioCosto \? \(/);
  assert.match(modal, /readOnly=\{!esAdmin\}/);
  assert.match(modal, /precio_costo: esAdmin\s*\? costoNumero/);
  assert.match(provider, /verPrecioCosto: puedeVerPrecioCosto\(rol, acceso\?\.verPrecioCosto\)/);
});
