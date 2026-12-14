import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (ruta: string) =>
  readFileSync(new URL(`../${ruta}`, import.meta.url), "utf8");

const useData = leer("src/hooks/useData.ts");
const pagina = leer("src/app/productos/page.tsx");

function bloqueEliminarIndividual(): string {
  const inicio = useData.indexOf("export async function eliminarProductoLocal");
  const fin = useData.indexOf("export async function anularPagoLocal", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  return useData.slice(inicio, fin);
}

test("F-03: eliminarProductoLocal es admin-only y encola la fila completa", () => {
  const bloque = bloqueEliminarIndividual();

  assert.match(bloque, /Solo la dueña o un admin puede dar de baja productos/);
  assert.match(bloque, /db\.productos\.get\(productoId\)/);
  assert.match(bloque, /\.\.\.actual/);
  assert.match(bloque, /activo: false/);
  assert.match(bloque, /updated_at: new Date\(\)\.toISOString\(\)/);
  assert.match(bloque, /db\.productos\.put\(actualizado\)/);
  assert.match(bloque, /encolarOperacion\(/);
  assert.match(bloque, /productoSinCostoParaCola\(actualizado\)/);
  assert.match(bloque, /intentarSincronizarEnSegundoPlano\(\)/);
  assert.doesNotMatch(
    bloque,
    /encolarOperacion\("productos",\s*"UPDATE",\s*productoId,\s*\{\s*activo:\s*false\s*\}\)/,
  );
});

test("F-04: la baja individual está oculta y bloqueada para no-admin", () => {
  const inicioPedir = pagina.indexOf("const pedirEliminar = async");
  const finPedir = pagina.indexOf("const problemasCatalogo", inicioPedir);
  assert.ok(inicioPedir >= 0 && finPedir > inicioPedir);
  assert.match(
    pagina.slice(inicioPedir, finPedir),
    /if \(!esAdmin\) return;/,
  );

  const inicioConfirmar = pagina.indexOf("const confirmarEliminacion = async");
  const finConfirmar = pagina.indexOf("const toggleSeleccion", inicioConfirmar);
  assert.ok(inicioConfirmar >= 0 && finConfirmar > inicioConfirmar);
  assert.match(
    pagina.slice(inicioConfirmar, finConfirmar),
    /if \(!aEliminar \|\| !esAdmin\) return;/,
  );

  const inicioBoton = pagina.indexOf(
    'onClick={() => void pedirEliminar(producto)}',
  );
  assert.ok(inicioBoton > 0);
  const contexto = pagina.slice(Math.max(0, inicioBoton - 600), inicioBoton);
  assert.match(contexto, /\{esAdmin \? \(/);
});

test("F-10: /productos usa el fallback con esPruebaPro", () => {
  assert.match(pagina, /limiteProductosFallback\(/);
  assert.match(pagina, /suscripcion\?\.esPruebaPro === true/);
  assert.doesNotMatch(
    pagina,
    /const limiteFallback\s*=\s*planCodigo === "premium"/,
  );
});

test("F-12: la papelera expone carga y la vista muestra skeleton", () => {
  const inicio = useData.indexOf("export function useProductosPapelera");
  const fin = useData.indexOf("/** Historial completo de ventas", inicio);
  assert.ok(inicio >= 0 && fin > inicio);
  const hook = useData.slice(inicio, fin);

  assert.match(hook, /productos: Producto\[\]/);
  assert.match(hook, /isLoading: boolean/);
  assert.match(hook, /useDexieLiveQueryWithTimeout<Producto\[\]>/);
  assert.match(hook, /productos: data \?\? \[\]/);
  assert.match(hook, /isLoading,/);

  assert.match(pagina, /isLoading: cargandoPapelera/);
  assert.match(
    pagina,
    /\{cargandoPapelera \? \(\s*<ListSkeleton rows=\{4\} \/>\s*\) : productosPapelera\.length === 0 \? \(/,
  );
  assert.match(pagina, /La papelera está vacía/);
});
