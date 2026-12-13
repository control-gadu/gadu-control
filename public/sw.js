/* GADU Control — Service Worker propio (sin dependencias).
   Estrategias:
   - Navegación: red primero, caché después, offline.html como último recurso.
   - Estáticos (_next/static, fuentes, imágenes): caché primero + revalidación.
   - Resto (RSC/payloads): red primero con respaldo en caché.
   Los datos viven en IndexedDB; el SW sólo se ocupa del shell de la app. */

const VERSION = "cc-v14";
const TIMEOUT_RED_MS = 8000;
const SHELL_CACHE = `credi-shell-${VERSION}`;
const RUNTIME_CACHE = `credi-runtime-${VERSION}`;

/* OJO: `/login` NO va acá. Después de cerrar sesión tiene que pedirse siempre
   a la red: si se sirviera una copia vieja, la PWA podría mostrar la app o
   rebotar al usuario con la sesión anterior. Las rutas de login se manejan
   con `networkFirst(..., usarCache = false)` más abajo. */
const SHELL_ASSETS = [
  "/offline.html",
  "/manifest.json",
  "/fonts/Fraunces-Variable.woff2",
  "/fonts/InstrumentSans-Variable.woff2",
  "/terminos",
  "/aviso-legal",
  "/privacidad",
  "/cookies",
  "/icons/icon-192x192.png",
  "/icons/icon-512x512.png",
  "/icons/apple-touch-icon.png",
  "/logo%20azul%20gadu%20para%20fondo%20blanco.png",
  "/logo%20blanco%20gadu%20para%20fondo%20oscuro.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.allSettled(
        SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: "reload" })).catch(() => undefined)
        )
      );
      // No activar solo: si se actualiza en medio de una navegación, el reload
      // automático puede comerse el clic. La pestaña avisa cuando la persona
      // toca "Actualizar" y recién ahí se activa.
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch (_) {
          /* ignorado */
        }
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

/* Background Sync: el sistema operativo despierta la PWA al reconectar.
   El SW no tiene la sesión de Supabase; avisa a las pestañas abiertas para que
   ejecuten sincronizarAhora() en el cliente. Si no hay pestañas, el aviso se
   pierde y la cola se sube cuando el usuario vuelva a abrir la app. */
self.addEventListener("sync", (event) => {
  if (event.tag !== "pm-sync") return;
  event.waitUntil(
    (async () => {
      const clientes = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      clientes.forEach((cliente) => {
        cliente.postMessage({ type: "PM_SYNC_NOW" });
      });
    })(),
  );
});

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    /\.(?:css|js|mjs|woff2?|ttf|otf|png|jpe?g|webp|avif|svg|ico)$/i.test(url.pathname)
  );
}

/**
 * Assets que nunca cambian (Next hashea el nombre). Para éstos no tiene
 * sentido revalidar: ya están en caché y un `fetch` extra por cada uno, en
 * cada navegación, multiplica requests sin aportar nada.
 */
function esInmutable(url) {
  if (url.pathname.startsWith("/_next/static/")) return true;
  return /[-.][a-f0-9]{8,}\.(?:png|jpe?g|webp|avif|gif|svg)$/i.test(url.pathname);
}

/** El catálogo es dato vivo: se pide a la red y no se guarda en caché. */
function esCatalogo(url) {
  return url.pathname === "/catalogo" || url.pathname.startsWith("/catalogo/");
}

async function cacheFirst(request) {
  const url = new URL(request.url);
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    // Revalidación silenciosa sólo para assets con nombre estable.
    if (!esInmutable(url)) {
      fetch(request)
        .then((response) => {
          if (response && response.ok) cache.put(request, response.clone());
        })
        .catch(() => undefined);
    }
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok) cache.put(request, response.clone());
  return response;
}

async function fetchConTimeout(request, ms = TIMEOUT_RED_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function networkFirst(request, fallbackUrl, usarCache = true) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const preload = await self.registration.navigationPreload?.getState?.();
    const preloaded = preload?.enabled ? await request.preloadResponse : undefined;
    const response = preloaded || (await fetchConTimeout(request));
    // No cachear la redirección a /login cuando no hay sesión: si no, `/`
    // quedaría guardada con el HTML del login.
    if (usarCache && response && response.ok && !response.redirected) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (_) {
    if (usarCache) {
      const cached = await cache.match(request);
      if (cached) return cached;
    }
    if (fallbackUrl) {
      const shell = await caches.open(SHELL_CACHE);
      const offline = await shell.match(fallbackUrl);
      if (offline) return offline;
    }
    return new Response("Sin conexión", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/sw.js") return;

  if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  const isNavigation =
    request.mode === "navigate" || request.headers.get("accept")?.includes("text/html");
  const isRsc = request.headers.get("RSC") === "1";

  // Login, registro e invitaciones por link: SIEMPRE red (nunca caché). Los
  // links de invitación llevan un token: no deben quedar guardados en el
  // dispositivo ni servirse desde una copia vieja a otra cuenta.
  // El catálogo también queda fuera de caché: es dato vivo (stock/precios) y
  // guardarlo suma Disk IO y puede mostrar información desactualizada.
  const esRutaSinCache =
    url.pathname === "/login" ||
    url.pathname === "/registro" ||
    url.pathname === "/invitacion" ||
    url.pathname.startsWith("/invitacion/");

  const usarCache = !esRutaSinCache && !esCatalogo(url);

  if (isRsc) {
    // Un payload RSC no es HTML: si la red falla, devolvemos 503 sin caché y
    // sin offline.html para que Next pueda resolver el error (o hacer reload),
    // en vez de dejar la pantalla anterior congelada.
    event.respondWith(networkFirst(request, null, false));
    return;
  }

  if (isNavigation) {
    event.respondWith(networkFirst(request, "/offline.html", usarCache));
    return;
  }

  if (esRutaSinCache) {
    event.respondWith(networkFirst(request, "/offline.html", false));
  }
});
