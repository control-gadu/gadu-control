import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const route = leer("src/app/api/superadmin/demo/route.ts");
const publish = leer("src/app/api/superadmin/demo/publish/route.ts");
const editor = leer("src/components/superadmin/demo-editor.tsx");

test("GET del borrador tolera la ausencia de draft sin 500", () => {
  assert.match(route, /\.eq\("publicada", false\)[\s\S]{0,180}\.maybeSingle\(\)/);
  assert.match(route, /return NextResponse\.json\(data \?\? \{\}\)/);
});

test("PUT actualiza el borrador por id o inserta max(version)+1 sin onConflict", () => {
  assert.doesNotMatch(route, /onConflict/);
  assert.doesNotMatch(route, /\.upsert\(/);
  assert.match(route, /\.eq\("id", borrador\.id\)/);
  assert.match(route, /const nuevaVersion =/);
  assert.match(route, /const \{ data: ultimaVersion/);
  assert.match(route, /version: nuevaVersion/);
  assert.match(route, /publicada: false/);
});

test("publish exige borrador y nunca desactiva antes de insertar", () => {
  assert.match(publish, /status: 409/);
  assert.match(publish, /sin_borrador/);
  assert.match(publish, /\.eq\("publicada", false\)[\s\S]{0,180}\.maybeSingle\(\)/);
  assert.match(publish, /\.neq\("id", data\.id\)/);

  const insertPos = publish.indexOf(".insert({");
  const deactivatePos = publish.indexOf("const { error: deactivateError }");
  assert.ok(insertPos >= 0, "debe insertar la nueva versión");
  assert.ok(deactivatePos > insertPos, "debe desactivar después de insertar");
});

test("el editor muestra status/mensaje/código y distingue AAL2", () => {
  assert.match(editor, /leerErrorHttpDemo/);
  assert.match(editor, /response\.status === 403/);
  assert.match(editor, /esAal2/);
  assert.match(editor, /descripcionErrorHttpDemo/);
  assert.match(editor, /HTTP \$\{error\.status\}/);
  assert.match(editor, /tituloErrorHttpDemo\(errorHttp, "cargar el borrador"\)/);
  assert.match(editor, /tituloErrorHttpDemo\(errorHttp, "guardar el borrador"\)/);
  assert.match(editor, /tituloErrorHttpDemo\(errorHttp, "publicar la demo"\)/);
});
