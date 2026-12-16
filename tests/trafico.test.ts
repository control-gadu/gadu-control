import { test } from "node:test";
import assert from "node:assert/strict";

import {
  esEventoTrafico,
  esFaltaSql,
  etiquetaDia,
  formatearDuracion,
  formatearTasa,
  maximoSerie,
  mensajeRpcNoOk,
  parseTraficoAdmin,
  parseTraficoGlobal,
  parseTraficoNegocio,
  parseTraficoSuperadmin,
  resumenEmbudo,
  tasaConversion,
  type TotalesTrafico,
} from "../src/lib/trafico.ts";
import {
  DEDUPE_TTL_MS,
  claveVisita,
  claveVista,
  marcarRegistrado,
  permiteRegistrar,
  type AlmacenDedupe,
} from "../src/lib/traficoLocal.ts";

/**
 * Contrato puro de tráfico del catálogo (Fase 83).
 *
 * No toca Supabase: valida el parser de las RPC, las tasas del embudo y el
 * dedupe local de visitas/vistas.
 */

const ADMIN = {
  ok: true,
  dias: 7,
  desde: "2026-11-18",
  totales: {
    visitas: 100,
    vistas_producto: 40,
    clics_whatsapp: 10,
    clics_compartir: 2,
    compartidos: 2,
    guardados: 7,
    sesiones_tiempo: 20,
    segundos_total: 600,
  },
  serie: [
    {
      dia: "2026-11-19",
      visitas: 20,
      vistas_producto: 8,
      clics_whatsapp: 2,
      clics_compartir: 0,
      compartidos: 0,
      guardados: 2,
      sesiones_tiempo: 4,
      segundos_total: 120,
    },
    {
      dia: "2026-11-18",
      visitas: 30,
      vistas_producto: 12,
      clics_whatsapp: 3,
      clics_compartir: 1,
      compartidos: 1,
      guardados: 3,
      sesiones_tiempo: 8,
      segundos_total: 240,
    },
  ],
  top_productos: [
    {
      producto_id: "11111111-1111-4111-8111-111111111111",
      nombre: "Cartera roja",
      categoria: "Accesorios",
      imagen_url: null,
      precio_venta: 120000,
      vistas: 25,
      guardados: 5,
      compartidos: 2,
      clics_whatsapp: 3,
    },
    {
      producto_id: "22222222-2222-4222-8222-222222222222",
      nombre: "Set de minis",
      categoria: null,
      imagen_url: "/catalogo/set-1.jpg",
      precio_venta: 50000,
      vistas: 10,
      guardados: 1,
      compartidos: 0,
      clics_whatsapp: 1,
    },
  ],
  top_horas: [
    { hora: 18, visitas: 40, sesiones: 40 },
    { hora: 12, visitas: 25, sesiones: 25 },
  ],
  ventas: 4,
};

const TOTALES: TotalesTrafico = {
  visitas: 100,
  vistasProducto: 40,
  clicsWhatsapp: 10,
  clicsCompartir: 2,
  compartidos: 2,
  guardados: 7,
  sesionesTiempo: 20,
  segundosTotal: 600,
  promedioSegundos: 30,
  clics: 12,
  ventas: 4,
};

test("parsea la respuesta de la dueña y ordena la serie por día", () => {
  const trafico = parseTraficoAdmin(ADMIN);
  assert.ok(trafico);
  assert.equal(trafico?.dias, 7);
  assert.equal(trafico?.desde, "2026-11-18");
  assert.equal(trafico?.totales.visitas, 100);
  assert.equal(trafico?.totales.clics, 12, "clics = whatsapp + compartir");
  assert.equal(trafico?.totales.guardados, 7);
  assert.equal(trafico?.totales.promedioSegundos, 30);
  assert.deepEqual(
    trafico?.serie.map((punto) => punto.dia),
    ["2026-11-18", "2026-11-19"],
    "la serie se ordena del más viejo al más nuevo",
  );
  assert.equal(trafico?.topProductos.length, 2);
  assert.equal(trafico?.topProductos[0].vistas, 25);
  assert.equal(trafico?.topProductos[0].guardados, 5);
  assert.equal(trafico?.topProductos[1].categoria, null);
  assert.equal(trafico?.topHoras[0].hora, 18);
  assert.equal(trafico?.topHoras[0].visitas, 40);
});

test("tolera array, string JSON y camelCase", () => {
  const desdeArray = parseTraficoAdmin([ADMIN]);
  assert.equal(desdeArray?.totales.visitas, 100);

  const desdeString = parseTraficoAdmin(JSON.stringify(ADMIN));
  assert.equal(desdeString?.totales.vistasProducto, 40);

  const camel = parseTraficoAdmin({
    ok: true,
    dias: 30,
    totales: {
      visitas: 5,
      vistasProducto: 3,
      clicsWhatsapp: 1,
      clicsCompartir: 0,
    },
    serie: [{ dia: "2026-11-20", visitas: 5, vistasProducto: 3 }],
    topProductos: [{ productoId: "abc", nombre: "X", vistas: 2 }],
  });
  assert.equal(camel?.totales.vistasProducto, 3);
  assert.equal(camel?.serie[0].vistasProducto, 3);
  assert.equal(camel?.topProductos[0].productoId, "abc");
});

test("descarta basura y respuestas sin ok", () => {
  assert.equal(parseTraficoAdmin(null), null);
  assert.equal(parseTraficoAdmin("no es json"), null);
  assert.equal(parseTraficoAdmin({ ok: false, motivo: "no_autorizado" }), null);
  assert.equal(parseTraficoAdmin({ ok: true }), null);
  assert.equal(
    parseTraficoSuperadmin({ ok: true, serie: [null, { visitas: 3 }], top_negocios: [{}] }),
    null,
    "sin datos mínimos no se puede armar el modelo",
  );
});

test("parsea el tráfico global del superadmin", () => {
  const trafico = parseTraficoSuperadmin({
    ok: true,
    dias: 30,
    totales: { visitas: 900, vistas_producto: 300, clics_whatsapp: 50, clics_compartir: 10 },
    serie: [{ dia: "2026-11-20", visitas: 900 }],
    top_negocios: [
      { negocio_id: "n-1", nombre: "Couture", visitas: 500, clics: 30 },
      { negocio_id: "n-2", nombre: "Otra", visitas: 400, clics: 20 },
    ],
  });
  assert.ok(trafico);
  assert.equal(trafico?.totales.clics, 60);
  assert.equal(trafico?.topNegocios.length, 2);
  assert.equal(trafico?.topNegocios[0].nombre, "Couture");
});

test("parsea la analítica global con cuenta, catálogo, plan y GADU", () => {
  const global = parseTraficoGlobal({
    ok: true,
    dias: 30,
    desde: "2026-11-01",
    total_negocios: 2,
    totales: {
      visitas: 100,
      vistas_producto: 40,
      clics_whatsapp: 10,
      clics_compartir: 2,
      compartidos: 2,
      guardados: 7,
      sesiones_tiempo: 20,
      segundos_total: 600,
    },
    serie: [{ dia: "2026-11-20", visitas: 30, sesiones_tiempo: 5, segundos_total: 150 }],
    top_horas: [{ hora: 18, visitas: 40, sesiones: 40 }],
    negocios: [
      {
        negocio_id: "11111111-1111-4111-8111-111111111111",
        nombre: "Couture",
        slug: "couture",
        dueno: {
          user_id: "22222222-2222-4222-8222-222222222222",
          email: "ana@test.com",
          nombre: "Ana",
          telefono: "11 5555-0101",
        },
        redes: { instagram: "@couture", facebook: null, tiktok: null },
        plan: {
          codigo: "premium",
          nombre: "Founder",
          es_lifetime: true,
          estado: "activo",
        },
        productos: { cargados: 10, publicados: 8 },
        metricas: {
          visitas: 80,
          vistas: 30,
          guardados: 6,
          compartidos: 2,
          whatsapp: 8,
          segundos: 480,
          sesiones_tiempo: 16,
        },
        gadu: {
          codigo: "GADU-ABC2345",
          plan_codigo: "premium",
          activo: true,
          expira_en: "2027-01-01T00:00:00Z",
        },
      },
    ],
  });

  assert.ok(global);
  assert.equal(global?.totalNegocios, 2);
  assert.equal(global?.totales.guardados, 7);
  assert.equal(global?.topHoras[0].hora, 18);
  assert.equal(global?.negocios.length, 1);
  assert.equal(global?.negocios[0].plan.esLifetime, true);
  assert.equal(global?.negocios[0].productos.publicados, 8);
  assert.equal(global?.negocios[0].metricas.promedioSegundos, 30);
  assert.equal(global?.negocios[0].gadu?.codigo, "GADU-ABC2345");
});

test("parsea la ficha de negocio y conserva la serie", () => {
  const detalle = parseTraficoNegocio({
    ok: true,
    dias: 7,
    desde: "2026-11-14",
    negocio: {
      negocio_id: "11111111-1111-4111-8111-111111111111",
      nombre: "Couture",
      plan: { nombre: "Pro", es_lifetime: false, estado: "activo" },
      productos: { cargados: 4, publicados: 3 },
      metricas: { visitas: 10, vistas: 5, guardados: 1, compartidos: 1, whatsapp: 2 },
    },
    serie: [{ dia: "2026-11-15", visitas: 4, guardados: 1 }],
    top_productos: [{ producto_id: "p-1", nombre: "Cartera", vistas: 3, guardados: 1 }],
    top_horas: [{ hora: 10, visitas: 4, sesiones: 4 }],
    ventas: 1,
  });

  assert.ok(detalle);
  assert.equal(detalle?.negocio.plan.nombre, "Pro");
  assert.equal(detalle?.negocio.metricas.guardados, 1);
  assert.equal(detalle?.serie[0].visitas, 4);
  assert.equal(detalle?.topProductos[0].guardados, 1);
  assert.equal(detalle?.ventas, 1);
});

test("formatea duraciones legibles", () => {
  assert.equal(formatearDuracion(0), "0 s");
  assert.equal(formatearDuracion(45), "45 s");
  assert.equal(formatearDuracion(125), "2 min 05 s");
  assert.equal(formatearDuracion(3_600), "1 h");
  assert.equal(formatearDuracion(3_900), "1 h 5 min");
});

test("tasas del embudo y totales en cero", () => {
  assert.equal(tasaConversion(10, 40), 0.25);
  assert.equal(tasaConversion(1, 3), 0.3333);
  assert.equal(tasaConversion(5, 0), null);
  assert.equal(tasaConversion(Number.NaN, 10), null);

  const embudo = resumenEmbudo(TOTALES);
  assert.equal(embudo.vistasPorVisita, 0.4);
  assert.equal(embudo.clicsPorVista, 0.25);
  assert.equal(embudo.ventasPorClic, 0.4);

  const vacio = resumenEmbudo({
    visitas: 0,
    vistasProducto: 0,
    clicsWhatsapp: 0,
    clicsCompartir: 0,
    compartidos: 0,
    guardados: 0,
    sesionesTiempo: 0,
    segundosTotal: 0,
    promedioSegundos: 0,
    clics: 0,
    ventas: 0,
  });
  assert.deepEqual(vacio, {
    vistasPorVisita: 0,
    clicsPorVista: 0,
    ventasPorClic: 0,
  });
});

test("formato de tasa y de día", () => {
  assert.equal(formatearTasa(0.25), "25,0 %");
  assert.equal(formatearTasa(null), "—");
  assert.equal(etiquetaDia("2026-11-05"), "05/11");
  assert.equal(etiquetaDia("raro"), "raro");
});

test("máximo de la serie para escalar barras", () => {
  const serie = [
    {
      dia: "2026-11-18",
      visitas: 3,
      vistasProducto: 1,
      clicsWhatsapp: 0,
      clicsCompartir: 0,
      compartidos: 0,
      guardados: 0,
      sesionesTiempo: 0,
      segundosTotal: 0,
      promedioSegundos: 0,
    },
    {
      dia: "2026-11-19",
      visitas: 9,
      vistasProducto: 2,
      clicsWhatsapp: 1,
      clicsCompartir: 0,
      compartidos: 0,
      guardados: 1,
      sesionesTiempo: 2,
      segundosTotal: 60,
      promedioSegundos: 30,
    },
  ];
  assert.equal(maximoSerie(serie, "visitas"), 9);
  assert.equal(maximoSerie(serie, "vistasProducto"), 2);
  assert.equal(maximoSerie([], "visitas"), 0);
});

test("reconoce sólo eventos válidos de tráfico", () => {
  assert.equal(esEventoTrafico("visita"), true);
  assert.equal(esEventoTrafico("click_compartir"), true);
  assert.equal(esEventoTrafico("vista"), true);
  assert.equal(esEventoTrafico("click_whatsapp"), true);
  assert.equal(esEventoTrafico("compra"), false);
  assert.equal(esEventoTrafico(null), false);
});

function almacenFalso(): AlmacenDedupe & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => {
      datos.set(clave, valor);
    },
  };
}

test("el dedupe permite una visita por sesión y respeta el TTL", () => {
  const almacen = almacenFalso();
  const ahora = 1_000_000_000_000;
  const clave = claveVisita("couture");

  assert.equal(permiteRegistrar(almacen, clave, ahora), true);
  marcarRegistrado(almacen, clave, ahora);
  assert.equal(permiteRegistrar(almacen, clave, ahora + 1000), false);
  assert.equal(
    permiteRegistrar(almacen, clave, ahora + DEDUPE_TTL_MS - 1),
    false,
    "antes del TTL no vuelve a contar",
  );
  assert.equal(
    permiteRegistrar(almacen, clave, ahora + DEDUPE_TTL_MS),
    true,
    "al vencer el TTL vuelve a contar",
  );
});

test("el dedupe de vistas es por producto y no rompe sin storage", () => {
  const almacen = almacenFalso();
  marcarRegistrado(almacen, claveVista("p-1"), 1000);

  assert.equal(permiteRegistrar(almacen, claveVista("p-1"), 2000), false);
  assert.equal(permiteRegistrar(almacen, claveVista("p-2"), 2000), true);
  assert.equal(permiteRegistrar(null, claveVista("p-1"), 2000), true);

  const roto: AlmacenDedupe = {
    getItem() {
      throw new Error("bloqueado");
    },
    setItem() {
      throw new Error("bloqueado");
    },
  };
  assert.equal(permiteRegistrar(roto, "clave", 1000), true);
  assert.doesNotThrow(() => marcarRegistrado(roto, "clave", 1000));
});

test("esFaltaSql: RPC ausente vs. error interno de columna, permiso o relación", () => {
  const rpc = "admin_trafico_catalogo_global";

  // La RPC no existe: PostgREST sin función en el schema cache.
  assert.equal(
    esFaltaSql(
      `Could not find the function public.${rpc}(p_dias) in the schema cache`,
      "PGRST202",
    ),
    true,
  );
  // La RPC no existe: PostgreSQL undefined_function.
  assert.equal(
    esFaltaSql(`function public.${rpc}(integer) does not exist`, "42883"),
    true,
  );
  // Sin código, la firma de PostgREST alcanza para detectar la RPC ausente.
  assert.equal(
    esFaltaSql(
      `Could not find the function public.${rpc}(p_dias) in the schema cache`,
    ),
    true,
  );
  // Otra RPC de tráfico también se reconoce.
  assert.equal(
    esFaltaSql(
      "function public.admin_trafico_negocio(uuid, integer) does not exist",
      "42883",
    ),
    true,
  );

  // La RPC existe pero falla por una columna: debe mostrarse el detalle real.
  assert.equal(
    esFaltaSql("column s.fecha_visible_hasta does not exist", "42703"),
    false,
  );
  // La RPC existe pero el usuario no tiene permiso.
  assert.equal(
    esFaltaSql(
      "permission denied for function public.admin_trafico_catalogo_global(integer)",
      "42501",
    ),
    false,
  );
  // La RPC existe pero falta una tabla del cuerpo.
  assert.equal(
    esFaltaSql(
      'relation "public.catalogo_trafico_horario" does not exist',
      "42P01",
    ),
    false,
  );
  // 42883 de una función auxiliar, no de la RPC llamada.
  assert.equal(
    esFaltaSql("function public.es_superadmin_aal2() does not exist", "42883"),
    false,
  );
  assert.equal(esFaltaSql("column s.fecha_visible_hasta does not exist"), false);
  assert.equal(esFaltaSql("No hay conexión", "08006"), false);
});

test("mensajeRpcNoOk muestra el motivo real y no se confunde con falta de SQL", () => {
  // ok:false no significa que falte la RPC: existe y rechazó la operación.
  assert.equal(esFaltaSql("no_autorizado"), false);
  assert.equal(esFaltaSql("La RPC respondió ok=false: motivo no_autorizado."), false);

  const noAutorizado = mensajeRpcNoOk({
    ok: false,
    motivo: "no_autorizado",
  });
  assert.ok(noAutorizado);
  assert.match(noAutorizado, /ok=false/);
  assert.match(noAutorizado, /no_autorizado/);
  assert.match(noAutorizado, /AAL2/);

  const conDetalle = mensajeRpcNoOk({
    ok: false,
    motivo: "error_interno",
    detalle: 'relation "public.catalogo_trafico_horario" does not exist',
  });
  assert.ok(conDetalle);
  assert.match(conDetalle, /motivo error_interno/);
  assert.match(conDetalle, /Detalle: relation/);

  assert.equal(mensajeRpcNoOk({ ok: true, motivo: "no_autorizado" }), null);
  assert.equal(mensajeRpcNoOk("no es json"), null);
});
