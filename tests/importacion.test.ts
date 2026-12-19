import { test } from "node:test";
import assert from "node:assert/strict";

import {
  claveFila,
  columnaFaltante,
  detalleErrorImportacion,
  mensajeErrorImportacion,
  normalizarNombreClave,
  planificarImportacion,
  sanitizarDetalle,
  validarFilas,
  valorCuotaExportable,
  type FilaImportada,
  type ProductoExistente,
} from "../src/components/productos/importacion.ts";

/**
 * Planificador de la importación de catálogo (Fase 43).
 *
 * Cubre la decisión pura: validación de filas, match por SKU/nombre y los tres
 * modos (agregar / actualizar / reemplazar). No toca red ni Dexie.
 */

/** Fila cruda con los valores mínimos de un archivo válido. */
function cruda(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    Nombre: "Vestido midi",
    SKU: "VES-1",
    Categoria: "Ropa",
    Descripcion: "Gasa",
    Precio_Venta: "1000",
    Precio_Costo: "500",
    Stock_Actual: "3",
    Imagen_URL: "",
    ...extra,
  };
}

/** Fila ya validada (atajo para los tests del planificador). */
function fila(extra: Partial<FilaImportada> = {}): FilaImportada {
  return {
    fila: 2,
    nombre: "Vestido midi",
    codigo: "VES-1",
    categoria: "Ropa",
    descripcion: "Gasa",
    imagen_url: null,
    precio_venta: 1000,
    precio_cuotas: 1500,
    cantidad_cuotas: 3,
    precio_costo: 500,
    stock_actual: 3,
    ...extra,
  };
}

function existente(extra: Partial<ProductoExistente> = {}): ProductoExistente {
  return {
    id: "p-1",
    nombre: "Vestido midi",
    codigo: "VES-1",
    activo: true,
    categoria: "Ropa",
    descripcion: "Gasa",
    imagen_url: null,
    precio_venta: 1000,
    precio_cuotas: 1500,
    cantidad_cuotas: 3,
    precio_costo: 500,
    stock_actual: 3,
    ...extra,
  };
}

/* -------------------------------------------------------------------------- */
/* Validación de filas                                                        */
/* -------------------------------------------------------------------------- */

test("validarFilas normaliza la fila y el costo solo existe para la duena", () => {
  const admin = validarFilas([cruda()], { esAdmin: true });
  assert.equal(admin.errores.length, 0);
  assert.equal(admin.validas.length, 1);
  assert.equal(admin.validas[0]?.nombre, "Vestido midi");
  assert.equal(admin.validas[0]?.codigo, "VES-1");
  assert.equal(admin.validas[0]?.precio_costo, 500);
  // fila = indice + 2 (el encabezado es la fila 1)
  assert.equal(admin.validas[0]?.fila, 2);

  // Sin permisos, el costo del archivo se ignora.
  const empleada = validarFilas([cruda()], { esAdmin: false });
  assert.equal(empleada.validas[0]?.precio_costo, null);

  // Costo 0 o vacio = no tocar el costo.
  assert.equal(
    validarFilas([cruda({ Precio_Costo: "0" })], { esAdmin: true }).validas[0]
      ?.precio_costo,
    null,
  );
  assert.equal(
    validarFilas([cruda({ Precio_Costo: "" })], { esAdmin: true }).validas[0]
      ?.precio_costo,
    null,
  );
});

test("validarFilas rechaza SKU repetido en el archivo", () => {
  const resultado = validarFilas(
    [cruda({ Nombre: "A" }), cruda({ Nombre: "B" })],
    { esAdmin: true },
  );
  assert.equal(resultado.validas.length, 1);
  assert.equal(resultado.errores.length, 1);
  assert.match(resultado.errores[0]!.motivo, /SKU VES-1 está repetido/);
});

test("validarFilas rechaza precios, stock y nombres invalidos", () => {
  const casos: Array<[Record<string, unknown>, RegExp]> = [
    [{ Nombre: "" }, /falta el Nombre/],
    [{ Precio_Venta: "abc" }, /Precio_Venta/],
    [{ Precio_Venta: "-5" }, /Precio_Venta/],
    [{ Stock_Actual: "1.5" }, /Stock_Actual/],
    [{ Stock_Actual: "-1" }, /Stock_Actual/],
  ];
  for (const [extra, patron] of casos) {
    const resultado = validarFilas([cruda(extra)], { esAdmin: true });
    assert.equal(resultado.validas.length, 0, JSON.stringify(extra));
    assert.equal(resultado.errores.length, 1, JSON.stringify(extra));
    assert.match(resultado.errores[0]!.motivo, patron);
  }
});

test("validarFilas valida el plan N x $M y su coherencia", () => {
  // 3 x 500 = 1500, contado 1000: valido.
  const ok = validarFilas(
    [cruda({ Cantidad_Cuotas: "3", Valor_Cuota: "500" })],
    { esAdmin: true },
  );
  assert.equal(ok.errores.length, 0);
  assert.equal(ok.validas[0]?.cantidad_cuotas, 3);
  assert.equal(ok.validas[0]?.precio_cuotas, 1500);

  // Solo cantidad (sin valor) = error.
  assert.match(
    validarFilas([cruda({ Cantidad_Cuotas: "3" })], { esAdmin: true }).errores[0]!
      .motivo,
    /Cantidad_Cuotas y Valor_Cuota/,
  );

  // Cantidad invalida.
  for (const cantidad of ["0", "-2", "2.5", "49"]) {
    const resultado = validarFilas(
      [cruda({ Cantidad_Cuotas: cantidad, Valor_Cuota: "500" })],
      { esAdmin: true },
    );
    assert.equal(resultado.errores.length, 1, cantidad);
    assert.match(resultado.errores[0]!.motivo, /entero entre 1 y 48/);
  }

  // Total menor al contado.
  assert.match(
    validarFilas([cruda({ Precio_Cuotas: "900" })], { esAdmin: true }).errores[0]!
      .motivo,
    /no puede ser menor al precio de contado/,
  );

  // Total que no coincide con N x M.
  assert.match(
    validarFilas(
      [cruda({ Precio_Cuotas: "1400", Cantidad_Cuotas: "3", Valor_Cuota: "500" })],
      { esAdmin: true },
    ).errores[0]!.motivo,
    /no coincide/,
  );

  // Legado: total solo (sin N) sigue siendo valido.
  const legado = validarFilas([cruda({ Precio_Cuotas: "1200" })], {
    esAdmin: true,
  });
  assert.equal(legado.errores.length, 0);
  assert.equal(legado.validas[0]?.precio_cuotas, 1200);
  assert.equal(legado.validas[0]?.cantidad_cuotas, null);
});

test("valorCuotaExportable hace round-trip con centavos (1000.02 / 3)", () => {
  const valor = valorCuotaExportable(1000.02, 3);
  assert.equal(valor, 333.34);

  const ok = validarFilas(
    [
      cruda({
        Precio_Cuotas: "1000.02",
        Cantidad_Cuotas: "3",
        Valor_Cuota: String(valor),
      }),
    ],
    { esAdmin: true },
  );
  assert.equal(ok.errores.length, 0, ok.errores[0]?.motivo);
  assert.equal(ok.validas[0]?.precio_cuotas, 1000.02);
  assert.equal(ok.validas[0]?.cantidad_cuotas, 3);

  // Seis decimales alcanzan para cualquier total con centavos y N <= 48.
  assert.equal(valorCuotaExportable(1000.01, 3), 333.336667);
  assert.equal(valorCuotaExportable(null, 3), "");
  assert.equal(valorCuotaExportable(1000, 0), "");
});

test("acepta Valor_Cuota entero redondeado de exportaciones viejas", () => {
  const ok = validarFilas(
    [
      cruda({
        Precio_Cuotas: "1000.02",
        Cantidad_Cuotas: "3",
        Valor_Cuota: "333",
      }),
    ],
    { esAdmin: true },
  );
  assert.equal(ok.errores.length, 0, ok.errores[0]?.motivo);
  assert.equal(ok.validas[0]?.precio_cuotas, 1000.02);
  assert.equal(ok.validas[0]?.cantidad_cuotas, 3);

  // Una inconsistencia real sigue siendo error y ahora muestra los importes.
  const malo = validarFilas(
    [
      cruda({
        Precio_Cuotas: "1400",
        Cantidad_Cuotas: "3",
        Valor_Cuota: "500",
      }),
    ],
    { esAdmin: true },
  );
  assert.equal(malo.errores.length, 1);
  assert.match(malo.errores[0]!.motivo, /no coincide/);
  assert.match(malo.errores[0]!.motivo, /1400/);
  assert.match(malo.errores[0]!.motivo, /3 × 500 = 1500/);
});

test("la comparación en centavos acepta el borde flotante 512.06 / 3 / 170.69", () => {
  const ok = validarFilas(
    [
      cruda({
        Precio_Venta: "400",
        Precio_Cuotas: "512.06",
        Cantidad_Cuotas: "3",
        Valor_Cuota: "170.69",
      }),
    ],
    { esAdmin: true },
  );
  assert.equal(ok.errores.length, 0, ok.errores[0]?.motivo);
  assert.equal(ok.validas[0]?.precio_cuotas, 512.06);
  assert.equal(ok.validas[0]?.cantidad_cuotas, 3);
});

/* -------------------------------------------------------------------------- */
/* Claves de match                                                            */
/* -------------------------------------------------------------------------- */

test("la clave usa SKU normalizado y cae al nombre sin acentos", () => {
  assert.equal(claveFila({ codigo: " ves-1 ", nombre: "X" }), "sku:VES-1");
  assert.equal(
    claveFila({ codigo: null, nombre: "Vestido  Midi" }),
    "nombre:vestido midi",
  );
  assert.equal(normalizarNombreClave("Diseno Nandu"), "diseno nandu");
});

/* -------------------------------------------------------------------------- */
/* Modo agregar                                                               */
/* -------------------------------------------------------------------------- */

test("modo agregar: crea nuevos y bloquea si el producto ya existe", () => {
  const nuevo = planificarImportacion({
    filas: [fila({ fila: 2, codigo: "NUEVO-1", nombre: "Bufanda" })],
    existentes: [],
    modo: "agregar",
    conservarStock: true,
    esAdmin: true,
  });
  assert.equal(nuevo.nuevos.length, 1);
  assert.equal(nuevo.nuevos[0]?.payload.stock_actual, 3);
  assert.equal(nuevo.nuevos[0]?.payload.precio_costo, 500);
  assert.equal(nuevo.conflictos.length, 0);

  const porSku = planificarImportacion({
    filas: [fila()],
    existentes: [existente()],
    modo: "agregar",
    conservarStock: true,
    esAdmin: true,
  });
  assert.equal(porSku.nuevos.length, 0);
  assert.equal(porSku.conflictos.length, 1);
  assert.match(porSku.conflictos[0]!.motivo, /ya existe un producto con el SKU VES-1/);

  // Sin SKU, el match es por nombre.
  const porNombre = planificarImportacion({
    filas: [fila({ codigo: null })],
    existentes: [existente({ codigo: null })],
    modo: "agregar",
    conservarStock: true,
    esAdmin: true,
  });
  assert.equal(porNombre.conflictos.length, 1);
  assert.match(porNombre.conflictos[0]!.motivo, /el nombre "Vestido midi"/);
});

/* -------------------------------------------------------------------------- */
/* Modo actualizar                                                            */
/* -------------------------------------------------------------------------- */

test("modo actualizar: pisa precios y conserva el stock por defecto", () => {
  const plan = planificarImportacion({
    filas: [fila({ precio_venta: 1200, stock_actual: 99, precio_costo: 700 })],
    existentes: [existente()],
    modo: "actualizar",
    conservarStock: true,
    esAdmin: true,
  });

  assert.equal(plan.actualizaciones.length, 1);
  const cambio = plan.actualizaciones[0]!;
  assert.equal(cambio.id, "p-1");
  assert.ok(cambio.cambios.includes("Precio de contado"));
  assert.ok(cambio.cambios.includes("Costo"));
  assert.ok(!cambio.cambios.includes("Stock"));
  assert.equal(cambio.payload.stock_actual, undefined);
  assert.equal(cambio.payload.precio_venta, 1200);
  assert.equal(cambio.payload.precio_costo, 700);
  // No se toca activo en este modo.
  assert.equal(cambio.payload.activo, undefined);
});

test("modo actualizar: con conservarStock apagado incluye el stock", () => {
  const plan = planificarImportacion({
    filas: [fila({ stock_actual: 99 })],
    existentes: [existente()],
    modo: "actualizar",
    conservarStock: false,
    esAdmin: true,
  });
  assert.equal(plan.actualizaciones[0]?.payload.stock_actual, 99);
  assert.ok(plan.actualizaciones[0]?.cambios.includes("Stock"));
});

test("modo actualizar: el costo no-admin nunca viaja en el payload", () => {
  const plan = planificarImportacion({
    filas: [fila({ precio_costo: 999 })],
    existentes: [existente()],
    modo: "actualizar",
    conservarStock: true,
    esAdmin: false,
  });
  assert.equal(plan.actualizaciones.length, 0);
  assert.equal(plan.sinCambios, 1);
  // Si hubiera otro cambio, el costo tampoco se incluye.
  const conCambio = planificarImportacion({
    filas: [fila({ precio_costo: 999, precio_venta: 1100 })],
    existentes: [existente()],
    modo: "actualizar",
    conservarStock: true,
    esAdmin: false,
  });
  assert.equal(conCambio.actualizaciones[0]?.payload.precio_costo, undefined);
  assert.ok(!conCambio.actualizaciones[0]?.cambios.includes("Costo"));
});

test("modo actualizar: sin diferencias no escribe nada", () => {
  const plan = planificarImportacion({
    filas: [fila()],
    existentes: [existente()],
    modo: "actualizar",
    conservarStock: true,
    esAdmin: true,
  });
  assert.equal(plan.actualizaciones.length, 0);
  assert.equal(plan.sinCambios, 1);
  assert.equal(plan.resumen.sinCambios, 1);
});

test("modo actualizar: agrega los que no existen", () => {
  const plan = planificarImportacion({
    filas: [fila(), fila({ fila: 3, codigo: "NUEVO-2", nombre: "Cinto" })],
    existentes: [existente()],
    modo: "actualizar",
    conservarStock: true,
    esAdmin: true,
  });
  assert.equal(plan.actualizaciones.length, 0);
  assert.equal(plan.nuevos.length, 1);
  assert.equal(plan.nuevos[0]?.payload.nombre, "Cinto");
});

test("modo actualizar: no borra descripcion ni imagen con celdas vacias", () => {
  const plan = planificarImportacion({
    filas: [fila({ descripcion: null, imagen_url: null, precio_venta: 1200 })],
    existentes: [existente({ imagen_url: "https://foto" })],
    modo: "actualizar",
    conservarStock: true,
    esAdmin: true,
  });
  const payload = plan.actualizaciones[0]!.payload;
  assert.equal(payload.descripcion, undefined);
  assert.equal(payload.imagen_url, undefined);
});

/* -------------------------------------------------------------------------- */
/* Modo reemplazar                                                            */
/* -------------------------------------------------------------------------- */

test("modo reemplazar: desactiva los que no estan y reactiva los del archivo", () => {
  const plan = planificarImportacion({
    filas: [fila({ precio_venta: 1100 })],
    existentes: [
      existente({ activo: false }),
      existente({ id: "p-2", nombre: "Saco viejo", codigo: "SAC-9" }),
      existente({
        id: "p-3",
        nombre: "Ya inactivo",
        codigo: "OFF-1",
        activo: false,
      }),
    ],
    modo: "reemplazar",
    conservarStock: true,
    esAdmin: true,
  });

  // El del archivo se actualiza y se reactiva.
  assert.equal(plan.actualizaciones.length, 1);
  assert.equal(plan.actualizaciones[0]?.payload.activo, true);
  assert.ok(plan.actualizaciones[0]?.cambios.includes("Activo"));

  // Solo se desactivan los activos que no estan en el archivo.
  assert.deepEqual(
    plan.desactivar.map((producto) => producto.id),
    ["p-2"],
  );
  assert.equal(plan.resumen.desactivados, 1);
});

/* -------------------------------------------------------------------------- */
/* Conflictos y errores                                                       */
/* -------------------------------------------------------------------------- */

test("dos filas con la misma clave son conflicto", () => {
  const plan = planificarImportacion({
    filas: [
      fila({ fila: 2, codigo: null, nombre: "Bufanda" }),
      fila({ fila: 3, codigo: null, nombre: "  bufanda " }),
    ],
    existentes: [],
    modo: "agregar",
    conservarStock: true,
    esAdmin: true,
  });
  assert.equal(plan.nuevos.length, 1);
  assert.equal(plan.conflictos.length, 1);
  assert.match(plan.conflictos[0]!.motivo, /repetido en el archivo/);
});

test("mensajeErrorImportacion traduce los errores de Supabase", () => {
  assert.match(
    mensajeErrorImportacion({ code: "23505", message: "duplicate key value" }),
    /SKU/,
  );
  assert.match(
    mensajeErrorImportacion({ code: "42501", message: "permission denied" }),
    /permisos/,
  );
  assert.match(
    mensajeErrorImportacion({ code: "42P01", message: "relation does not exist" }),
    /Falta la tabla/,
  );
  assert.match(
    mensajeErrorImportacion({ code: "23514", message: "check constraint" }),
    /reglas/,
  );
  // Nunca devuelve el mensaje crudo.
  const generico = mensajeErrorImportacion({
    code: "XX000",
    message: "syntax error at or near SELECT",
  });
  assert.doesNotMatch(generico, /SELECT/);
  assert.match(generico, /probá de nuevo/i);
});

test("mensajeErrorImportacion explica el tope del plan P0001 sin culpar a la conexión", () => {
  const tope = mensajeErrorImportacion({
    code: "P0001",
    message: "plan_limite_productos",
    details: "El plan permite 30 productos activos.",
  });
  assert.match(tope, /plan actual/i);
  assert.match(tope, /productos activos/i);
  assert.match(tope, /30/);
  assert.match(tope, /tandas/i);
  assert.doesNotMatch(tope, /conexión|conexion|conectar/i);

  const legacy = mensajeErrorImportacion({
    code: "P0001",
    message: "plan_gratis_limite_productos",
    details: "El plan permite 30 productos activos.",
  });
  assert.match(legacy, /productos activos/i);
  assert.match(legacy, /30/);
  assert.doesNotMatch(legacy, /conexión|conexion|conectar/i);

  // Sin detalle del trigger igual explica el tope en vez de sugerir red.
  const sinDetalle = mensajeErrorImportacion({
    code: "P0001",
    message: "plan_limite_productos",
  });
  assert.match(sinDetalle, /plan actual/i);
  assert.doesNotMatch(sinDetalle, /conexión|conexion|conectar/i);
});

/* -------------------------------------------------------------------------- */
/* Errores de Supabase: columna faltante, detalle sanitizado                  */
/* -------------------------------------------------------------------------- */

test("columnaFaltante reconoce los mensajes de PostgREST y de Postgres", () => {
  assert.equal(
    columnaFaltante({
      code: "PGRST204",
      message:
        "Could not find the 'cantidad_cuotas' column of 'productos' in the schema cache",
    }),
    "cantidad_cuotas",
  );
  assert.equal(
    columnaFaltante({
      code: "42703",
      message: 'column "precio_cuotas" does not exist',
    }),
    "precio_cuotas",
  );
  assert.equal(
    columnaFaltante({
      code: "42703",
      message: "column productos.etiquetas does not exist",
    }),
    "etiquetas",
  );
  // No inventa una columna donde no la hay.
  assert.equal(
    columnaFaltante({ code: "23505", message: "duplicate key value" }),
    null,
  );
  assert.equal(columnaFaltante(null), null);
});

test("una columna faltante explica qué SQL aplicar", () => {
  const cuotas = mensajeErrorImportacion({
    code: "PGRST204",
    message:
      "Could not find the 'cantidad_cuotas' column of 'productos' in the schema cache",
  });
  assert.match(cuotas, /cantidad_cuotas/);
  assert.match(cuotas, /fase42-cantidad-cuotas\.sql/);

  const precio = mensajeErrorImportacion({
    code: "PGRST204",
    message:
      "Could not find the 'precio_cuotas' column of 'productos' in the schema cache",
  });
  assert.match(precio, /precio_cuotas/);
  assert.match(precio, /fase41-precio-cuotas\.sql/);

  // Sin nombre de columna: mensaje genérico de migraciones pendientes.
  const sinNombre = mensajeErrorImportacion({ code: "PGRST204" });
  assert.match(sinNombre, /migraciones pendientes/i);
});

test("los errores de sesión, datos y red tienen mensaje propio", () => {
  assert.match(
    mensajeErrorImportacion({ code: "PGRST301", message: "JWT expired" }),
    /sesión venció/i,
  );
  assert.match(
    mensajeErrorImportacion({ code: "23502", message: 'null value in column "precio_venta" violates not-null constraint' }),
    /precio_venta/,
  );
  assert.match(
    mensajeErrorImportacion({ code: "23503", message: "violates foreign key constraint" }),
    /referencia/i,
  );
  assert.match(
    mensajeErrorImportacion({ code: "22P02", message: "invalid input syntax for type integer" }),
    /formato inválido/i,
  );
  assert.match(
    mensajeErrorImportacion({ code: "57014", message: "canceling statement due to statement timeout" }),
    /tardó demasiado/i,
  );
  assert.match(
    mensajeErrorImportacion({ code: "503", message: "Service Unavailable" }),
    /conectar con Supabase/i,
  );
  // Un código desconocido igual deja rastro.
  assert.match(
    mensajeErrorImportacion({ code: "ZZ999", message: "algo raro" }),
    /código ZZ999/,
  );
});

test("sanitizarDetalle oculta tokens y emails", () => {
  const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.abc";
  const limpio = sanitizarDetalle(
    `fallo con Bearer ${token} y correo clienta@ejemplo.com  `,
  );
  assert.doesNotMatch(limpio, /eyJ/);
  assert.doesNotMatch(limpio, /clienta@ejemplo\.com/);
  assert.match(limpio, /\[token\]/);
  assert.match(limpio, /\[email\]/);
  // No deja espacios repetidos.
  assert.doesNotMatch(limpio, /\s{2,}/);
});

test("detalleErrorImportacion arma el detalle técnico y lo acota", () => {
  const detalle = detalleErrorImportacion({
    code: "PGRST204",
    message: "Could not find the 'cantidad_cuotas' column",
    details: "schema cache desactualizado",
    hint: "aplicá la fase 42",
  });
  assert.match(detalle, /code: PGRST204/);
  assert.match(detalle, /cantidad_cuotas/);
  assert.match(detalle, /hint: aplicá la fase 42/);

  // Sin error no hay detalle.
  assert.equal(detalleErrorImportacion(null), "");

  // Se trunca a 400 caracteres.
  const largo = detalleErrorImportacion({ code: "XX000", message: "x".repeat(800) });
  assert.ok(largo.length <= 400, String(largo.length));
  assert.ok(largo.endsWith("…"));
});
