import assert from "node:assert/strict";
import test from "node:test";

import {
  AJUSTE_RECORTE_INICIAL,
  ASPECTO_RECORTE,
  ZOOM_INICIAL,
  ZOOM_MAX,
  ZOOM_MIN,
  ZOOM_PASO,
  desplazarRecorte,
  dimensionesSalidaRecorte,
  limitarAjusteRecorte,
  limitarZoom,
  rectanguloRecorte,
  type AjusteRecorte,
  type DimensionesImagen,
} from "../src/lib/recorteImagen.ts";

const CERCA = 1e-9;

function casi(actual: number, esperado: number, mensaje = "") {
  assert.ok(
    Math.abs(actual - esperado) <= CERCA,
    `${mensaje ? `${mensaje}: ` : ""}esperaba ${esperado}, recibí ${actual}`,
  );
}

function ajuste(parcial: Partial<AjusteRecorte> = {}): AjusteRecorte {
  return { ...AJUSTE_RECORTE_INICIAL, ...parcial };
}

function verificarEncuadre(dimensiones: DimensionesImagen, rect: {
  x: number;
  y: number;
  ancho: number;
  alto: number;
}) {
  assert.ok(rect.ancho > 0, "el ancho del recorte debe ser positivo");
  assert.ok(rect.alto > 0, "el alto del recorte debe ser positivo");
  assert.ok(rect.x >= 0, "x no puede ser negativo");
  assert.ok(rect.y >= 0, "y no puede ser negativo");
  assert.ok(
    rect.x + rect.ancho <= dimensiones.ancho + CERCA,
    "el recorte se sale por la derecha",
  );
  assert.ok(
    rect.y + rect.alto <= dimensiones.alto + CERCA,
    "el recorte se sale por abajo",
  );
  casi(
    rect.ancho / rect.alto,
    ASPECTO_RECORTE,
    "la relación del recorte debe ser 4:5",
  );
}

test("expone las constantes del recorte 4:5", () => {
  assert.equal(ASPECTO_RECORTE, 4 / 5);
  assert.equal(ZOOM_MIN, 0.5);
  assert.equal(ZOOM_MAX, 4);
  assert.equal(ZOOM_INICIAL, 1);
  assert.deepEqual(AJUSTE_RECORTE_INICIAL, { zoom: 1, x: 0, y: 0 });
});

test("cover en una imagen cuadrada: recorta el alto y centra", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };
  const rect = rectanguloRecorte(dimensiones, AJUSTE_RECORTE_INICIAL);

  casi(rect.ancho, 800);
  casi(rect.alto, 1000);
  casi(rect.x, 100);
  casi(rect.y, 0);
  verificarEncuadre(dimensiones, rect);
});

test("cover en una imagen horizontal: recorta los costados", () => {
  const dimensiones = { ancho: 1600, alto: 900 };
  const rect = rectanguloRecorte(dimensiones, AJUSTE_RECORTE_INICIAL);

  casi(rect.ancho, 720);
  casi(rect.alto, 900);
  casi(rect.x, 440);
  casi(rect.y, 0);
  verificarEncuadre(dimensiones, rect);
});

test("cover en una imagen vertical: recorta arriba y abajo", () => {
  const dimensiones = { ancho: 800, alto: 1200 };
  const rect = rectanguloRecorte(dimensiones, AJUSTE_RECORTE_INICIAL);

  casi(rect.ancho, 800);
  casi(rect.alto, 1000);
  casi(rect.x, 0);
  casi(rect.y, 100);
  verificarEncuadre(dimensiones, rect);
});

test("zoom 1 es cover para cualquier proporción y nunca deja huecos", () => {
  const casos: DimensionesImagen[] = [
    { ancho: 100, alto: 100 },
    { ancho: 100, alto: 200 },
    { ancho: 300, alto: 100 },
    { ancho: 1001, alto: 999 },
    { ancho: 4, alto: 5 },
    { ancho: 1, alto: 1 },
    { ancho: 3840, alto: 2160 },
    { ancho: 1080, alto: 1920 },
  ];

  for (const dimensiones of casos) {
    const rect = rectanguloRecorte(dimensiones, AJUSTE_RECORTE_INICIAL);
    verificarEncuadre(dimensiones, rect);
    casi(rect.ancho, Math.min(dimensiones.ancho, dimensiones.alto * ASPECTO_RECORTE));
    casi(rect.alto, Math.min(dimensiones.alto, dimensiones.ancho / ASPECTO_RECORTE));
  }
});

test("el zoom achica el recorte sin mover el centro", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };

  for (const zoom of [1, 2, 3, 4]) {
    const rect = rectanguloRecorte(dimensiones, ajuste({ zoom }));
    casi(rect.ancho, 800 / zoom, `ancho con zoom ${zoom}`);
    casi(rect.alto, 1000 / zoom, `alto con zoom ${zoom}`);
    casi(rect.x + rect.ancho / 2, 500, `centro x con zoom ${zoom}`);
    casi(rect.y + rect.alto / 2, 500, `centro y con zoom ${zoom}`);
    verificarEncuadre(dimensiones, rect);
  }
});

test("el zoom fuera de rango se limita a [0.5, 4]", () => {
  const dimensiones = { ancho: 1600, alto: 900 };

  assert.deepEqual(
    rectanguloRecorte(dimensiones, ajuste({ zoom: 0.2 })),
    rectanguloRecorte(dimensiones, ajuste({ zoom: 0.5 })),
  );
  assert.deepEqual(
    rectanguloRecorte(dimensiones, ajuste({ zoom: 99 })),
    rectanguloRecorte(dimensiones, ajuste({ zoom: 4 })),
  );
  assert.deepEqual(
    rectanguloRecorte(dimensiones, ajuste({ zoom: Number.NaN })),
    rectanguloRecorte(dimensiones, ajuste({ zoom: 1 })),
  );
});

test("limitarZoom acepta solo valores finitos dentro del rango", () => {
  assert.equal(limitarZoom(Number.NaN), ZOOM_INICIAL);
  assert.equal(limitarZoom(-10), ZOOM_MIN);
  assert.equal(limitarZoom(0), ZOOM_MIN);
  assert.equal(limitarZoom(0.5), 0.5);
  assert.equal(limitarZoom(0.7), 0.7);
  assert.equal(limitarZoom(1), ZOOM_INICIAL);
  assert.equal(limitarZoom(2.5), 2.5);
  assert.equal(limitarZoom(4), ZOOM_MAX);
  assert.equal(limitarZoom(10), ZOOM_MAX);
  assert.equal(limitarZoom(Number.POSITIVE_INFINITY), ZOOM_MAX);
  assert.equal(limitarZoom(Number.NEGATIVE_INFINITY), ZOOM_MIN);
});

test("limitarAjusteRecorte completa y sanea ajustes parciales o nulos", () => {
  assert.deepEqual(limitarAjusteRecorte(null), AJUSTE_RECORTE_INICIAL);
  assert.deepEqual(limitarAjusteRecorte(undefined), AJUSTE_RECORTE_INICIAL);
  assert.deepEqual(limitarAjusteRecorte({}), AJUSTE_RECORTE_INICIAL);
  assert.deepEqual(limitarAjusteRecorte({ zoom: 9 }), {
    zoom: ZOOM_MAX,
    x: 0,
    y: 0,
  });
  assert.deepEqual(
    limitarAjusteRecorte({ zoom: Number.NaN, x: 5, y: -5 }),
    { zoom: ZOOM_INICIAL, x: 1, y: -1 },
  );
  assert.deepEqual(
    limitarAjusteRecorte({
      x: Number.POSITIVE_INFINITY,
      y: Number.NEGATIVE_INFINITY,
    }),
    { zoom: ZOOM_INICIAL, x: 1, y: -1 },
  );
  // Valores por debajo del mínimo se clampean; valores válidos <1 se respetan.
  assert.deepEqual(limitarAjusteRecorte({ zoom: 0.2 }), {
    zoom: ZOOM_MIN,
    x: 0,
    y: 0,
  });
  assert.deepEqual(limitarAjusteRecorte({ zoom: 0.7 }), {
    zoom: 0.7,
    x: 0,
    y: 0,
  });

  const original = { zoom: 2, x: 0.5, y: -0.5 };
  const saneado = limitarAjusteRecorte(original);
  assert.notEqual(saneado, original);
  assert.deepEqual(original, { zoom: 2, x: 0.5, y: -0.5 });
  assert.deepEqual(saneado, original);
});

test("x e y desplazan el encuadre hasta el borde del margen disponible", () => {
  const cuadrada = { ancho: 1000, alto: 1000 };

  casi(rectanguloRecorte(cuadrada, ajuste({ x: 1 })).x, 200);
  casi(rectanguloRecorte(cuadrada, ajuste({ x: -1 })).x, 0);
  // La imagen cuadrada ya usa todo el alto: y no tiene margen.
  casi(rectanguloRecorte(cuadrada, ajuste({ y: 1 })).y, 0);
  casi(rectanguloRecorte(cuadrada, ajuste({ y: -1 })).y, 0);

  const horizontal = { ancho: 1600, alto: 900 };
  const derecha = rectanguloRecorte(horizontal, ajuste({ x: 1 }));
  casi(derecha.x, 880);
  casi(derecha.x + derecha.ancho, 1600);
  casi(rectanguloRecorte(horizontal, ajuste({ x: -1 })).x, 0);
  // La imagen horizontal ya usa todo el alto: y no tiene margen.
  casi(rectanguloRecorte(horizontal, ajuste({ y: 1 })).y, 0);

  const vertical = { ancho: 800, alto: 1200 };
  const abajo = rectanguloRecorte(vertical, ajuste({ y: 1 }));
  casi(abajo.y, 200);
  casi(abajo.y + abajo.alto, 1200);
  casi(rectanguloRecorte(vertical, ajuste({ y: -1 })).y, 0);
  // La imagen vertical ya usa todo el ancho: x no tiene margen.
  casi(rectanguloRecorte(vertical, ajuste({ x: 1 })).x, 0);
});

test("x e y fuera de rango se recortan a [-1, 1]", () => {
  const cuadrada = { ancho: 1000, alto: 1000 };
  assert.deepEqual(
    rectanguloRecorte(cuadrada, { zoom: 99, x: 99, y: -99 }),
    rectanguloRecorte(cuadrada, { zoom: 4, x: 1, y: -1 }),
  );
});

test("cualquier zoom y desplazamiento válidos quedan dentro de la foto", () => {
  const casos: DimensionesImagen[] = [
    { ancho: 1600, alto: 900 },
    { ancho: 800, alto: 1200 },
    { ancho: 1000, alto: 1000 },
    { ancho: 333, alto: 777 },
  ];

  for (const dimensiones of casos) {
    for (const zoom of [1, 1.37, 2.5, 4]) {
      for (const x of [-1, -0.4, 0, 0.8, 1]) {
        for (const y of [-1, 0.3, 1]) {
          verificarEncuadre(
            dimensiones,
            rectanguloRecorte(dimensiones, { zoom, x, y }),
          );
        }
      }
    }
  }
});

test("dimensiones inválidas o ajustes con NaN dan un rectángulo vacío o centrado", () => {
  const invalidas: DimensionesImagen[] = [
    { ancho: 0, alto: 0 },
    { ancho: -100, alto: 200 },
    { ancho: Number.NaN, alto: 100 },
    { ancho: 100, alto: Number.POSITIVE_INFINITY },
    { ancho: Number.NEGATIVE_INFINITY, alto: Number.NaN },
  ];

  for (const dimensiones of invalidas) {
    const rect = rectanguloRecorte(dimensiones, AJUSTE_RECORTE_INICIAL);
    assert.deepEqual(rect, { x: 0, y: 0, ancho: 0, alto: 0 });
    assert.ok(
      Object.values(rect).every(
        (valor) => Number.isFinite(valor) && valor >= 0,
      ),
      "el rectángulo inválido no puede tener NaN ni negativos",
    );
  }

  const cuadrada = { ancho: 1000, alto: 1000 };
  const conNan = rectanguloRecorte(cuadrada, {
    zoom: Number.NaN,
    x: Number.NaN,
    y: Number.NaN,
  });
  assert.deepEqual(
    conNan,
    rectanguloRecorte(cuadrada, AJUSTE_RECORTE_INICIAL),
  );

  const conInfinitos = rectanguloRecorte(cuadrada, {
    zoom: 2,
    x: Number.POSITIVE_INFINITY,
    y: Number.NEGATIVE_INFINITY,
  });
  verificarEncuadre(cuadrada, conInfinitos);
});

test("arrastrar la imagen a la derecha mueve el encuadre a la izquierda", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };
  const inicio = ajuste();
  const antes = rectanguloRecorte(dimensiones, inicio);

  const movido = desplazarRecorte(inicio, 50, 0, dimensiones, 800, 1000);
  casi(movido.x, -0.5);
  casi(movido.y, 0);
  assert.equal(movido.zoom, 1);

  const despues = rectanguloRecorte(dimensiones, movido);
  casi(despues.x, antes.x - 50);
  // La imagen cuadrada no tiene margen vertical con zoom 1.
  casi(despues.y, antes.y);
});

test("el arrastre convierte píxeles del marco a píxeles de la fuente", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };
  const inicio = ajuste({ zoom: 2 });
  const antes = rectanguloRecorte(dimensiones, inicio);

  const movido = desplazarRecorte(inicio, 100, 50, dimensiones, 800, 1000);
  // Marco 800×1000 muestra un recorte de 400×500: cada píxel del marco equivale
  // a medio píxel de la fuente.
  casi(movido.x, -1 / 6);
  casi(movido.y, -0.1);

  const despues = rectanguloRecorte(dimensiones, movido);
  casi(despues.x, antes.x - 50);
  casi(despues.y, antes.y - 25);
});

test("el arrastre respeta los topes y no queda trabado en el borde", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };
  const base = ajuste({ zoom: 2 });

  casi(desplazarRecorte(base, 100000, 0, dimensiones, 800, 1000).x, -1);
  casi(desplazarRecorte(base, -100000, 0, dimensiones, 800, 1000).x, 1);
  casi(desplazarRecorte(base, 0, 100000, dimensiones, 800, 1000).y, -1);
  casi(desplazarRecorte(base, 0, -100000, dimensiones, 800, 1000).y, 1);

  // Estando en el tope, arrastrar en sentido contrario vuelve a mover.
  const destrabado = desplazarRecorte(
    ajuste({ zoom: 2, x: -1 }),
    -40,
    0,
    dimensiones,
    800,
    1000,
  );
  casi(destrabado.x, -1 + 20 / 300);
  assert.ok(destrabado.x > -1);
});

test("un eje sin margen no se mueve y las entradas rotas no cambian el ajuste", () => {
  const base = ajuste();
  const horizontal = { ancho: 1600, alto: 900 };
  const vertical = { ancho: 800, alto: 1200 };

  // Horizontal: no hay margen vertical (el alto ya está completo).
  assert.deepEqual(
    desplazarRecorte(base, 0, 500, horizontal, 720, 900),
    base,
  );
  // Vertical: no hay margen horizontal (el ancho ya está completo).
  assert.deepEqual(
    desplazarRecorte(base, 500, 0, vertical, 800, 1000),
    base,
  );

  // En cambio, el eje que sí tiene margen se mueve.
  casi(desplazarRecorte(base, 100, 0, horizontal, 720, 900).x, -100 / 440);

  // Marco en cero, dimensiones rotas o deltas NaN: no se mueve nada.
  assert.deepEqual(
    desplazarRecorte(base, 100, 100, horizontal, 0, 900),
    base,
  );
  assert.deepEqual(
    desplazarRecorte(base, 100, 100, horizontal, 720, 0),
    base,
  );
  assert.deepEqual(
    desplazarRecorte(base, 100, 100, { ancho: 0, alto: 0 }, 720, 900),
    base,
  );
  assert.deepEqual(
    desplazarRecorte(base, Number.NaN, Number.NaN, horizontal, 720, 900),
    base,
  );
});

test("el arrastre sanea el zoom antes de calcular", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };

  assert.equal(
    desplazarRecorte(
      { zoom: 99, x: 0, y: 0 },
      0,
      0,
      dimensiones,
      800,
      1000,
    ).zoom,
    ZOOM_MAX,
  );
  // NaN o inválido cae en ZOOM_INICIAL (1 = cover), no en el mínimo.
  assert.equal(
    desplazarRecorte(
      { zoom: Number.NaN, x: 0, y: 0 },
      0,
      0,
      dimensiones,
      800,
      1000,
    ).zoom,
    ZOOM_INICIAL,
  );
});

test("la salida es 4:5, no agranda el recorte y respeta el tope de 1080 px", () => {
  assert.deepEqual(dimensionesSalidaRecorte({ ancho: 4000, alto: 5000 }), {
    ancho: 1080,
    alto: 1350,
  });
  assert.deepEqual(dimensionesSalidaRecorte({ ancho: 1080, alto: 1350 }), {
    ancho: 1080,
    alto: 1350,
  });
  assert.deepEqual(dimensionesSalidaRecorte({ ancho: 720, alto: 900 }), {
    ancho: 720,
    alto: 900,
  });
  assert.deepEqual(dimensionesSalidaRecorte({ ancho: 200, alto: 250 }), {
    ancho: 200,
    alto: 250,
  });
});

test("la salida admite otro tope de ancho y valores inválidos no rompen", () => {
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 4000, alto: 5000 }, 540),
    { ancho: 540, alto: 675 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 720, alto: 900 }, 2000),
    { ancho: 720, alto: 900 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 4000, alto: 5000 }, 0),
    { ancho: 1080, alto: 1350 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 4000, alto: 5000 }, Number.NaN),
    { ancho: 1080, alto: 1350 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 4000, alto: 5000 }, -10),
    { ancho: 1080, alto: 1350 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 0, alto: 500 }),
    { ancho: 0, alto: 0 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: -100, alto: 500 }),
    { ancho: 0, alto: 0 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: Number.NaN, alto: 500 }),
    { ancho: 0, alto: 0 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 400, alto: Number.NaN }),
    { ancho: 0, alto: 0 },
  );
  assert.deepEqual(
    dimensionesSalidaRecorte({ ancho: 400, alto: 0 }),
    { ancho: 0, alto: 0 },
  );
});

test("la salida siempre es entera y tiene un mínimo de 1 px", () => {
  assert.deepEqual(dimensionesSalidaRecorte({ ancho: 0.5, alto: 0.625 }), {
    ancho: 1,
    alto: 1,
  });
  assert.deepEqual(dimensionesSalidaRecorte({ ancho: 3, alto: 3.75 }), {
    ancho: 3,
    alto: 4,
  });

  const anchos = [4000, 1081, 1080, 900, 721, 720, 501, 500, 101, 100, 8, 4];
  for (const ancho of anchos) {
    const salida = dimensionesSalidaRecorte({ ancho, alto: ancho * 1.25 });
    assert.ok(Number.isInteger(salida.ancho), "ancho entero");
    assert.ok(Number.isInteger(salida.alto), "alto entero");
    assert.ok(salida.ancho >= 1);
    assert.ok(salida.alto >= 1);
    assert.ok(salida.ancho <= 1080);
    assert.ok(
      salida.ancho <= ancho,
      "la salida no puede ser más ancha que el recorte",
    );
    assert.equal(salida.alto, Math.max(1, Math.round(salida.ancho * 1.25)));
  }

  // Con anchos múltiplos de 4 la relación 4:5 es exacta en píxeles enteros.
  for (const ancho of [4000, 1080, 900, 720, 500, 100, 8, 4]) {
    const salida = dimensionesSalidaRecorte({ ancho, alto: ancho * 1.25 });
    casi(salida.ancho / salida.alto, ASPECTO_RECORTE);
  }
});

test("flujo típico: imagen horizontal con zoom, desplazamiento y salida", () => {
  const dimensiones = { ancho: 1600, alto: 900 };
  const rect = rectanguloRecorte(
    dimensiones,
    ajuste({ zoom: 2, x: 0.5, y: 0 }),
  );

  // Cover 720×900; con zoom 2 queda 360×450. Sobra X = 1240 y sobra Y = 450.
  casi(rect.ancho, 360);
  casi(rect.alto, 450);
  casi(rect.x, 930);
  casi(rect.y, 225);
  verificarEncuadre(dimensiones, rect);

  assert.deepEqual(dimensionesSalidaRecorte(rect), {
    ancho: 360,
    alto: 450,
  });
});

/* -------------------------------------------------------------------------- */
/* Tests para zoom < 1 (ventana virtual con fondo blanco)                     */
/* -------------------------------------------------------------------------- */

test("zoom 0.5 en imagen cuadrada: ventana mayor que la foto, centrada con fondo", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };
  const rect = rectanguloRecorte(dimensiones, ajuste({ zoom: 0.5 }));

  // Base cover 800×1000; con zoom 0.5 → 1600×2000
  casi(rect.ancho, 1600);
  casi(rect.alto, 2000);
  // La ventana excede la foto; x/y negativos indican cuánto fondo queda a cada lado
  casi(rect.x, -300); // (1000 - 1600) / 2
  casi(rect.y, -500); // (1000 - 2000) / 2
  // Relación 4:5
  casi(rect.ancho / rect.alto, ASPECTO_RECORTE);
});

test("zoom 0.7 en imagen horizontal: ventana mayor en Y, menor en X", () => {
  const dimensiones = { ancho: 1600, alto: 900 };
  const rect = rectanguloRecorte(dimensiones, ajuste({ zoom: 0.7 }));

  // Base cover 720×900; con zoom 0.7 → ~1029×1286
  casi(rect.ancho, 720 / 0.7);
  casi(rect.alto, 900 / 0.7);
  // En X la ventana entra en la foto (sobra > 0), en Y excede (sobra < 0)
  const sobraX = dimensiones.ancho - rect.ancho;
  const sobraY = dimensiones.alto - rect.alto;
  casi(rect.x, sobraX / 2);
  casi(rect.y, sobraY / 2);
  // X: positivo (ventana dentro de la foto); Y: negativo (fondo arriba/abajo)
  assert.ok(rect.x > 0, "x positivo: ventana entra en la foto");
  assert.ok(rect.y < 0, "y negativo: fondo arriba/abajo");
  casi(rect.ancho / rect.alto, ASPECTO_RECORTE);
});

test("zoom <1 con desplazamiento: la foto se mueve dentro del fondo", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };
  const rect = rectanguloRecorte(dimensiones, ajuste({ zoom: 0.5, x: 1, y: -1 }));

  // Ventana 1600×2000 centrada → x=-300, y=-500
  // x=1 mueve a la derecha el encuadre (hacia el borde derecho del fondo disponible)
  // rangoX = 600 (1600 - 1000), rango/2 = 300
  // centro = -300, + rango/2 = 0 (borde derecho del fondo)
  // y=-1 mueve hacia arriba (hacia borde superior del fondo)
  // rangoY = 1000 (2000 - 1000), rango/2 = 500
  // centro = -500, - rango/2 = -1000 (borde superior del fondo)
  casi(rect.x, 0);
  casi(rect.y, -1000);
  casi(rect.ancho, 1600);
  casi(rect.alto, 2000);
});

test("arrastre con zoom <1: la foto se mueve dentro del fondo sin salirse", () => {
  const dimensiones = { ancho: 1000, alto: 1000 };
  const base = ajuste({ zoom: 0.5 });
  // Mover 200 px del marco (canvas 720×900)
  const movido = desplazarRecorte(base, 200, 100, dimensiones, 720, 900);

  // Ventana 1600×2000, escala X = 1600/720 ≈ 2.22
  // dx = 200 → dx_foto ≈ 444; margenX = 300 → x cambia en -444/300 ≈ -1.48
  // Clampeado a -1 (tope derecho del fondo)
  assert.ok(movido.x >= -1 && movido.x <= 1);
  assert.equal(movido.zoom, 0.5);
});

test("rectángulo con zoom <1 puede tener x/y negativos y medidas > fuente", () => {
  const dimensiones = { ancho: 800, alto: 1200 };
  const rect = rectanguloRecorte(dimensiones, ajuste({ zoom: 0.6 }));

  // Base cover 800×1000; zoom 0.6 → 1333×1667
  casi(rect.ancho, 800 / 0.6);
  casi(rect.alto, 1000 / 0.6);
  // x negativo (fondo a los lados), y negativo (fondo arriba/abajo)
  assert.ok(rect.x < 0);
  assert.ok(rect.y < 0);
  casi(rect.ancho / rect.alto, ASPECTO_RECORTE);
});

/* -------------------------------------------------------------------------- */
/* Tests para pasos de zoom y centrado                                         */
/* -------------------------------------------------------------------------- */

test("limitarZoom respeta ZOOM_PASO y no cae en ZOOM_MIN ante NaN", () => {
  assert.equal(limitarZoom(1.2), 1.2);
  assert.equal(limitarZoom(1.2 + ZOOM_PASO), 1.3);
  assert.equal(limitarZoom(1.3 - ZOOM_PASO), 1.2);
  assert.equal(limitarZoom(Number.NaN), ZOOM_INICIAL);
});

test("limitarAjusteRecorte clampa zoom a [ZOOM_MIN, ZOOM_MAX] y x/y a [-1, 1]", () => {
  assert.deepEqual(limitarAjusteRecorte({ zoom: 5, x: 5, y: -5 }), {
    zoom: ZOOM_MAX,
    x: 1,
    y: -1,
  });
  assert.deepEqual(limitarAjusteRecorte({ zoom: 0.2, x: -2, y: 2 }), {
    zoom: ZOOM_MIN,
    x: -1,
    y: 1,
  });
});

test("centrar resetea x=0, y=0 manteniendo zoom", () => {
  const inicial = ajuste({ zoom: 2.5, x: 0.5, y: -0.3 });
  const centrado = limitarAjusteRecorte({ zoom: inicial.zoom, x: 0, y: 0 });
  assert.deepEqual(centrado, { zoom: 2.5, x: 0, y: 0 });
});

test("zoom pasos -/+ no superan límites", () => {
  const base = ajuste({ zoom: ZOOM_MIN });
  const subido = limitarAjusteRecorte({ ...base, zoom: base.zoom + ZOOM_PASO });
  assert.equal(subido.zoom, ZOOM_MIN + ZOOM_PASO);

  const techo = ajuste({ zoom: ZOOM_MAX });
  const bajado = limitarAjusteRecorte({ ...techo, zoom: techo.zoom - ZOOM_PASO });
  assert.equal(bajado.zoom, ZOOM_MAX - ZOOM_PASO);

  // Intentar bajar del mínimo clampa
  assert.deepEqual(
    limitarAjusteRecorte({ zoom: ZOOM_MIN - ZOOM_PASO }),
    { zoom: ZOOM_MIN, x: 0, y: 0 },
  );
  // Intentar subir del máximo clampa
  assert.deepEqual(
    limitarAjusteRecorte({ zoom: ZOOM_MAX + ZOOM_PASO }),
    { zoom: ZOOM_MAX, x: 0, y: 0 },
  );
});

test("centrar en 1× (ZOOM_INICIAL) resetea zoom y posición", () => {
  const conZoom = ajuste({ zoom: 3, x: 1, y: -1 });
  const reseteado = limitarAjusteRecorte({ zoom: ZOOM_INICIAL, x: 0, y: 0 });
  assert.deepEqual(reseteado, { zoom: ZOOM_INICIAL, x: 0, y: 0 });
  assert.notDeepEqual(reseteado, conZoom);
});
