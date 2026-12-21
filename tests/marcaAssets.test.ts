import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const leer = (ruta: string) => readFileSync(join(RAIZ, ruta), "utf8");
const bytes = (ruta: string) => readFileSync(join(RAIZ, ruta));

function dimensionesPng(ruta: string) {
  const buf = bytes(ruta);
  assert.equal(buf.subarray(1, 4).toString("ascii"), "PNG", `${ruta} no es PNG`);
  return {
    ancho: buf.readUInt32BE(16),
    alto: buf.readUInt32BE(20),
    tipoColor: buf[25],
  };
}

function dimensionesJpeg(ruta: string) {
  const buf = bytes(ruta);
  assert.equal(buf[0], 0xff, `${ruta} no es JPEG`);
  assert.equal(buf[1], 0xd8, `${ruta} no es JPEG`);
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marcador = buf[i + 1];
    if (marcador === 0xd8 || marcador === 0x01 || (marcador >= 0xd0 && marcador <= 0xd7)) {
      i += 2;
      continue;
    }
    const largo = buf.readUInt16BE(i + 2);
    const esSof =
      marcador >= 0xc0 &&
      marcador <= 0xcf &&
      marcador !== 0xc4 &&
      marcador !== 0xc8 &&
      marcador !== 0xcc;
    if (esSof) {
      return {
        alto: buf.readUInt16BE(i + 5),
        ancho: buf.readUInt16BE(i + 7),
      };
    }
    i += 2 + largo;
  }
  throw new Error(`${ruta} no tiene marcador SOF`);
}

function tamanosIco(ruta: string) {
  const buf = bytes(ruta);
  assert.equal(buf.readUInt16LE(2), 1, `${ruta} no es un ICO`);
  const cantidad = buf.readUInt16LE(4);
  const tamanos: string[] = [];
  for (let i = 0; i < cantidad; i++) {
    const base = 6 + i * 16;
    const ancho = buf[base] || 256;
    const alto = buf[base + 1] || 256;
    tamanos.push(`${ancho}x${alto}`);
  }
  return tamanos.sort();
}

function recorrer(dir: string, extensiones: RegExp): string[] {
  const salida: string[] = [];
  for (const entrada of readdirSync(join(RAIZ, dir), { withFileTypes: true })) {
    const relativa = join(dir, entrada.name);
    if (entrada.isDirectory()) {
      salida.push(...recorrer(relativa, extensiones));
    } else if (extensiones.test(entrada.name)) {
      salida.push(relativa);
    }
  }
  return salida;
}

test("los assets de marca existen con las dimensiones aprobadas", () => {
  assert.deepEqual(dimensionesPng("public/marca/gadu-control-mark.png"), {
    ancho: 1000,
    alto: 1000,
    tipoColor: 6,
  });
  assert.deepEqual(dimensionesPng("public/icons/apple-touch-icon.png"), {
    ancho: 180,
    alto: 180,
    tipoColor: 2,
  });
  assert.deepEqual(dimensionesPng("public/icons/icon-192x192.png"), {
    ancho: 192,
    alto: 192,
    tipoColor: 2,
  });
  assert.deepEqual(dimensionesPng("public/icons/icon-512x512.png"), {
    ancho: 512,
    alto: 512,
    tipoColor: 2,
  });
  assert.deepEqual(dimensionesPng("public/icons/icon-maskable-512x512.png"), {
    ancho: 512,
    alto: 512,
    tipoColor: 2,
  });
  assert.deepEqual(tamanosIco("public/favicon.ico"), [
    "16x16",
    "32x32",
    "48x48",
  ]);
});

test("la tarjeta comercial OG es un JPG optimizado de 1200×630 (< 300 KB)", () => {
  const ruta = "public/marca/og-gadu-control.jpg";
  assert.equal(existsSync(join(RAIZ, ruta)), true, "falta la tarjeta OG JPG");
  assert.deepEqual(dimensionesJpeg(ruta), { ancho: 1200, alto: 630 });
  const peso = bytes(ruta).length;
  assert.ok(peso < 300 * 1024, `la tarjeta OG pesa ${peso} bytes (tope 300 KB)`);
  assert.equal(
    existsSync(join(RAIZ, "public/marca/og-gadu-control.png")),
    false,
    "no debe quedar la tarjeta PNG anterior",
  );
});

test("MARCA apunta al isotipo y a la tarjeta OG, y ya no hay variantes viejas", () => {
  const marca = leer("src/lib/marca.ts");
  assert.match(marca, /logo: "\/marca\/gadu-control-mark\.png"/);
  assert.match(marca, /logoCompartir: "\/marca\/og-gadu-control\.jpg"/);
  assert.doesNotMatch(marca, /logoDia|logoNoche/);
});

test("LogoGadu renderiza un solo isotipo y usa chip claro en Noche", () => {
  const logo = leer("src/components/layout/logo-gadu.tsx");
  assert.equal((logo.match(/<img\b/g) ?? []).length, 1);
  assert.match(logo, /src=\{MARCA\.logo\}/);
  assert.match(logo, /dark:bg-\[#F4F1E9\]/);
  assert.match(logo, /variant === "noche" && "rounded-xl bg-\[#F4F1E9\] p-1"/);
  assert.doesNotMatch(logo, /MARCA\.logoDia|MARCA\.logoNoche/);
});

test("manifest, layout y SW usan el nuevo juego de marca", () => {
  const manifest = JSON.parse(leer("public/manifest.json")) as {
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
    shortcuts: Array<{ icons: Array<{ src: string }> }>;
  };
  const fuentes = manifest.icons.map((icono) => icono.src);
  assert.deepEqual(fuentes.sort(), [
    "/icons/icon-192x192.png",
    "/icons/icon-512x512.png",
    "/icons/icon-maskable-512x512.png",
  ]);
  assert.equal(fuentes.includes("/icons/gadu-icon.svg"), false);
  for (const shortcut of manifest.shortcuts) {
    for (const icono of shortcut.icons) {
      assert.equal(icono.src, "/icons/icon-192x192.png");
    }
  }

  const layout = leer("src/app/layout.tsx");
  assert.match(layout, /icon:\s*\[/);
  assert.match(layout, /\/favicon\.ico/);
  assert.match(layout, /\/icons\/icon-192x192\.png/);
  assert.match(layout, /\/icons\/icon-512x512\.png/);
  assert.match(layout, /\/icons\/apple-touch-icon\.png/);
  assert.equal(
    (layout.match(/urlPublica\(MARCA\.logoCompartir\)/g) ?? []).length,
    2,
  );

  const inicio = leer("src/app/inicio/page.tsx");
  assert.equal(
    (inicio.match(/urlPublica\(MARCA\.logoCompartir\)/g) ?? []).length,
    2,
  );
  assert.match(inicio, /card: "summary_large_image"/);

  const sw = leer("public/sw.js");
  assert.match(sw, /const VERSION = "cc-v16"/);
  assert.match(sw, /"\/marca\/gadu-control-mark\.png"/);
  assert.doesNotMatch(sw, /logo%20azul|logo%20blanco/);
});

test("las rutas públicas incluyen /marca/", () => {
  const rutas = leer("src/lib/authRoutes.ts");
  assert.match(rutas, /"\/marca\/",/);
});

test("las landings usan la tarjeta OG como fallback y no fuerzan medidas a logos dinámicos", () => {
  for (const pagina of [
    "src/app/[slug]/page.tsx",
    "src/app/catalogo/[slug]/page.tsx",
    "src/app/catalogo/[slug]/[producto_slug]/page.tsx",
  ]) {
    const fuente = leer(pagina);
    assert.match(
      fuente,
      /urlPublica\(MARCA\.logoCompartir\)/,
      `${pagina} no usa la tarjeta OG como fallback`,
    );
  }

  const landing = leer("src/app/[slug]/page.tsx");
  assert.match(landing, /imagenNegocio \? \{\} : \{ width: 1200, height: 630 \}/);
});

test("no quedan referencias a los wordmarks viejos ni a sus archivos", () => {
  const archivos = [
    ...recorrer("src", /\.(ts|tsx|css)$/),
    ...recorrer("public", /\.(html|json|js|css|md)$/),
  ];
  const patronViejo =
    /logoDia|logoNoche|logo%20azul|logo%20blanco|logo azul gadu|logo blanco gadu|gadu-icon\.svg/;
  for (const archivo of archivos) {
    assert.doesNotMatch(
      leer(archivo),
      patronViejo,
      `${archivo} conserva una referencia vieja`,
    );
  }

  assert.equal(
    existsSync(join(RAIZ, "public/logo azul gadu para fondo blanco.png")),
    false,
  );
  assert.equal(
    existsSync(join(RAIZ, "public/logo blanco gadu para fondo oscuro.png")),
    false,
  );
  assert.equal(existsSync(join(RAIZ, "public/icons/gadu-icon.svg")), false);
});
