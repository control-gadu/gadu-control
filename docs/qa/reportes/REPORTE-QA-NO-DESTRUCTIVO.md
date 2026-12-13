# REPORTE QA NO-DESTRUCTIVO — FASE 38

**Fecha:** 2026-11-15  
**Modalidad:** auditoría estática + simulación de flujos sobre el código y el seed QA local.  
**Regla respetada:** no se modificaron datos de producción, no se ejecutaron scripts destructivos y no se hicieron escrituras contra Supabase.

> **Aclaración:** no se ejecutó un Lighthouse real contra una URL de staging autenticada. Los puntajes de abajo son **estimaciones basadas en el código**, el build de Next.js y los assets PWA. Para un número oficial hay que correr Lighthouse contra staging.

---

## 1. Resumen ejecutivo

La app está **bien encaminada para una demo con inversores**:

- PWA instalable, manifest válido e íconos en 192/512.
- Buen uso de App Router, code splitting por ruta y fuentes locales.
- Indicador de conexión y cola local para seguir operando sin red.
- Roles separados en navegación y RLS; la empleada no ve Balance ni caja.
- Búsquedas y RPCs parametrizadas; los inputs no se interpretan como HTML.
- El comprobante escapa nombres y notas antes de construir el HTML.

**Riesgo principal:** la app **no abre desde cero sin Internet**, aunque el usuario tenga sesión y datos locales. El middleware y `AuthGate` validan la sesión contra Supabase con `getUser()`, por lo que un arranque en frío offline termina en login. Una vez abierta, sí se puede seguir cargando una venta local.

**Veredicto:** **apta para demo/staging**; antes de producción conviene resolver el arranque offline y pulir performance de imágenes.

---

## 2. Puntaje estimado de Lighthouse

| Categoría | Estimado | Nivel |
|---|---:|---|
| **Performance** | **82 / 100** | 🟢 Bueno |
| **PWA** | **78 / 100** | 🟡 Instalable, con reservas offline |
| **Accessibility** | **84 / 100** | 🟢 Bueno |
| **Best Practices** | **90 / 100** | 🟢 Bueno |

### 2.1 Performance — base de la estimación

**A favor**

- Next.js App Router genera chunks por ruta.
- Build actual: shared JS de **103 kB** y catálogo público de **238 kB** de First Load.
- Fuentes locales `.woff2`, sin pedidos a Google Fonts.
- `ImagenConRespaldo` usa `<img>` nativo con `loading="lazy"` y `decoding="async"` por defecto.
- Service Worker cachea shell y estáticos.
- Catálogo público con filtros en cliente: cambiar búsqueda/categoría no vuelve a pegarle al servidor.

**A mejorar**

- Las imágenes del catálogo no usan `next/image` ni `srcset`; no hay versiones responsive ni AVIF/WebP automáticos.
- El catálogo público carga un bundle cliente relativamente grande para búsqueda y filtros.
- Modales y hojas no se cargan con `next/dynamic`; podrían diferirse.
- Las fotos de Supabase Storage no las cachea el Service Worker (sólo cachea estáticos del mismo origen).
- El LCP del catálogo puede depender de una foto externa grande.

**Impacto esperado:** LCP aceptable en WiFi, pero mejorable en 4G y en catálogos con muchas fotos.

### 2.2 PWA — base de la estimación

**A favor**

- `public/manifest.json` es válido:
  - `name`, `short_name`, `start_url`, `scope`, `display`.
  - `theme_color` y `background_color`.
  - shortcuts a Hoy, Nueva venta y Clientas.
- Íconos verificados:
  - `icon-192x192.png` → **192×192**.
  - `icon-512x512.png` → **512×512**.
  - `icon-maskable-512x512.png` → **512×512 maskable**.
  - `apple-touch-icon.png` → **180×180**.
- Service Worker con shell, runtime cache, `offline.html` y estrategia network-first para navegación.
- `sw.js` con `Cache-Control: no-cache` y `Service-Worker-Allowed: /`.

**A mejorar**

- No hay screenshots en el manifest; no impide instalar, pero mejora el prompt.
- El Service Worker no cachea imágenes de Supabase Storage.
- **Arranque offline:** el middleware ejecuta `supabase.auth.getUser()` y `AuthGate` también. Sin red, la validación falla y el usuario va a login aunque tenga sesión local.
- El shortcut “Nueva venta” está disponible para todos los perfiles instalados, aunque el rol no pueda operar esa ruta.

### 2.3 Accesibilidad — base de la estimación

**A favor**

- Más de **170** usos de `aria-label`/`aria-hidden` en componentes de interfaz.
- Botones de icono con nombre accesible (volver, notificaciones, limpiar búsqueda).
- `focus-ring` consistente en controles.
- Targets de 44px o más en navegación y acciones principales.
- `aria-live="polite"` en el estado de sincronización.
- Formularios con `label`/`htmlFor`.
- Imágenes con texto alternativo y respaldo monograma.

**A revisar**

- Contraste de `text-ink-3` sobre fondos claros en textos secundarios.
- Badges con emoji (“🔥 Más vendido”) dependen del lector de pantalla.
- Algunas tablas no declaran `scope="col"`.
- El modal de notificaciones y las hojas necesitan revisión manual de foco atrapado y retorno de foco.
- Validar contraste real de `amber` sobre `amber-soft`.

---

## 3. Matriz de visibilidad por rol

| Elemento / acción | Admin (dueña) | Empleada | Revendedora |
|---|---:|---:|---:|
| Inicio / Hoy | ✅ | ✅ | ✅ |
| Clientes | ✅ todos | ✅ todos | ✅ solo los suyos |
| Ventas | ✅ todas | ✅ todas | ✅ solo las suyas |
| Catálogo privado | ✅ | ✅ | ✅ solo lectura |
| Editar productos | ✅ | ✅ | ❌ |
| Ver precio de costo | ✅ | ❌ | ❌ |
| Crear venta | ✅ | ✅ | ✅ en su flujo de revendedora |
| Balance / Bóveda | ✅ | ❌ | ❌ |
| Liquidación Revendedoras | ✅ dentro de Balance | ❌ | ❌ |
| Cierre de caja | ✅ | ❌ | ❌ |
| Mi rendimiento | ❌ | ❌ | ✅ |
| Superadmin | ❌ | ❌ | ❌ |
| “Nueva venta” en catálogo público | ❌ | ❌ | ❌ |

### Evidencia

- [`navAcceso.ts`](src/lib/navAcceso.ts): `/admin` solo para `["admin"]`; `/rendimiento` solo para `["revendedor"]`.
- [`accesoActual.ts`](src/lib/accesoActual.ts):
  - `puedeVerBalance()` → solo admin.
  - `puedeEditarProductos()` → admin/empleado.
  - `puedeVerContabilidad()` → solo admin.
- [`/productos`](src/app/productos/page.tsx): el costo y el margen se renderizan solo si `esAdmin`.
- [`/admin`](src/app/admin/page.tsx): guarda `acceso.verBalance` antes de montar la Bóveda.
- [`AccesoProvider.tsx`](src/components/auth/AccesoProvider.tsx): expone `verBalance`, `verContabilidad`, `editarProductos`, `crearClientes`, `cobrar`.
- El catálogo público no tiene CTA de “Nueva venta”; sólo compartir y comprar por WhatsApp.

### Observación de rol

En el rail privado, [`rail-nav.tsx`](src/components/layout/rail-nav.tsx) muestra **“Nueva venta” a cualquier rol distinto de superadmin**, incluida la revendedora. Esto es coherente con el flujo de referidos de la Fase 35, pero **contradice literalmente** el requisito “Revendedora: NO debe ver Nueva venta en el catálogo de Paula (solo lectura)” si se interpreta el rail privado.

**Decisión recomendada:** definir si la revendedora puede cargar ventas propias. Si sí, dejar el botón pero rotularlo “Cargar mi venta”; si no, ocultarlo por rol y dejar sólo el link de referido.

---

## 4. Simulación Offline

### 4.1 Con la app ya abierta

| Escenario | Resultado |
|---|---|
| Se corta la red | ✅ `SyncBadge` muestra **“Sin conexión”** en ámbar |
| Se carga un cliente | ✅ Se escribe en IndexedDB |
| Se crea una venta local | ✅ Se guarda en Dexie y en `sync_queue` |
| Se registra un pago | ✅ Se guarda localmente |
| Vuelve la red | ✅ `window online` dispara `sincronizarAhora()` |
| Hay cola pendiente | ✅ Se muestra “N elementos por enviar” |
| Falla el envío | ✅ Queda en cola con reintentos/backoff; luego `failed` visible |

**Evidencia**

- [`sync-badge.tsx`](src/components/layout/sync-badge.tsx):
  - escucha `online`/`offline`;
  - al volver online ejecuta `sincronizarAhora()`;
  - `aria-live="polite"`.
- [`useData.ts`](src/hooks/useData.ts): las escrituras van a Dexie y encolan operaciones.
- [`syncEngine.ts`](src/db/syncEngine.ts): cola con reintentos y backoff.

### 4.2 Arranque en frío offline — **hallazgo crítico**

Si el usuario cierra la app o recarga sin Internet:

1. El middleware intenta validar la cookie con `supabase.auth.getUser()`.
2. Sin red, la llamada falla.
3. Redirige a `/login`.
4. `AuthGate` también usa `getSupabaseUserConTiempo()`, que llama a `getUser()` contra el servidor.
5. La libreta no se monta.

**Resultado:** el shell y los datos están en el dispositivo, pero **el usuario no puede entrar a verlos** hasta recuperar Internet.

**Severidad:** **Alta** para la promesa “offline-first”.

**Recomendación:** permitir un modo offline controlado:
- recordar la última sesión validada y su negocio;
- permitir abrir la libreta en modo lectura/local;
- mantener las escrituras en cola;
- validar nuevamente al recuperar red;
- nunca permitir acciones de administración/contabilidad offline.

### 4.3 Catálogo público offline

El catálogo público es server-rendered. Si se abre por primera vez sin red, no hay datos. Si ya se visitó, el Service Worker puede servir el shell, pero las fotos de Supabase Storage no están en caché.

**Recomendación:** cachear respuestas de catálogo y fotos bajo una política stale-while-revalidate, o dejar un estado offline claro.

---

## 5. Validación de inputs y sanitización

| Caso | Resultado | Detalle |
|---|---|---|
| `<script>alert(1)</script>` en búsqueda de clientes | ✅ Seguro | Se usa filtro local y React escapa el texto |
| `<script>alert(1)</script>` en búsqueda de catálogo | ✅ Seguro | `filtrarCatalogo` compara strings; no usa HTML |
| `%_` en búsqueda local | ✅ Seguro | Se trata como texto literal; no hay SQL |
| `%_` en auditoría | ✅ Seguro | `limpiarTexto()` elimina `%`, `,`, `(`, `)`, `*` |
| RPC de catálogo | ✅ Parametrizado | `supabase.rpc(nombre, { p_slug, ... })` |
| RPC de comisiones/liquidaciones | ✅ Parametrizado | Objetos con parámetros, no SQL concatenado |
| Comprobante / ticket | ✅ Escapado | `escapeHtml()` antes de `innerHTML` |
| Redirect post-login | ✅ Seguro | `rutaSegura()` bloquea `://`, `//`, backslashes y saltos de línea |

No se encontraron usos de `dangerouslySetInnerHTML` con datos de usuario. El único script inline es el de tema en `layout.tsx`, generado por la app.

**Riesgo residual:** las búsquedas locales no tienen límite de longitud; un texto extremadamente largo puede afectar la UI. Se recomienda `maxLength` de 80–120 en inputs de búsqueda.

---

## 6. Bugs y fricciones

### A-01 — Alta — Arranque offline bloqueado

**Qué pasa:** recargar la app sin red lleva a login aunque haya sesión local.  
**Dónde:** `middleware.ts` + `AuthGate.tsx` + `getSupabaseUserConTiempo()`.  
**Impacto:** rompe la expectativa offline-first en el momento más importante.  
**Fix:** fallback de sesión local de corta duración con revalidación al reconectar.

### M-01 — Media — “Nueva venta” visible para revendedora en el rail

**Qué pasa:** el botón se muestra a todo rol distinto de superadmin.  
**Dónde:** `rail-nav.tsx`, `puedeCrearVenta = rol !== "superadmin"`.  
**Impacto:** contradice la matriz de roles si la revendedora debe ser solo lectura.  
**Fix:** gate por `puedeCobrar()` o etiqueta específica “Cargar mi venta”.

### M-02 — Media — Imágenes sin optimización responsive

**Qué pasa:** `<img>` nativo sin `srcset` ni formatos modernos.  
**Dónde:** `ImagenConRespaldo`.  
**Impacto:** LCP y consumo de datos en catálogos grandes.  
**Fix:** `next/image` para Storage, o proxy con `width`/`quality` y `srcset`.

### B-01 — Baja — Service Worker no cachea fotos de Supabase

**Qué pasa:** el catálogo puede abrir sin fotos offline.  
**Dónde:** `sw.js`, sólo cachea mismo origen.  
**Fix:** runtime cache de `*.supabase.co/storage/...` con TTL.

### B-02 — Baja — Contraste y emojis en badges

**Qué pasa:** textos secundarios y badges con emoji dependen del contexto.  
**Fix:** revisar contraste AA y usar íconos SVG accesibles en lugar de emojis.

### B-03 — Baja — Sin screenshots en manifest

No impide instalar; mejora la presentación del prompt PWA.

---

## 7. Recomendaciones UI/UX para conversión y velocidad

1. **Arreglar el arranque offline** antes de promocionar la PWA como offline-first.
2. **Optimizar la foto principal del catálogo** con `srcset`, compresión y prioridad de carga.
3. **Diferir modales y hojas** con `next/dynamic` para bajar el JS inicial del catálogo.
4. **Cachear imágenes de Storage** en el Service Worker.
5. **Agregar un banner de instalación** claro y un estado “Guardado en este dispositivo”.
6. **Reforzar el CTA de compra por WhatsApp** con horario de atención y respuesta estimada.
7. **Mostrar “Mi rendimiento”** en el rail de la revendedora con un badge de saldo pendiente.
8. **Unificar el lenguaje**: “Sin conexión” vs “Modo Offline”; elegir uno y usarlo en toda la app.
9. **Revisar contraste AA** en `text-ink-3`, `amber` y badges.
10. **Medir Lighthouse real** contra staging con una sesión de admin, empleada y revendedora.

---

## 8. Conclusión

| Pregunta | Respuesta |
|---|---|
| ¿Apta para demo con inversores? | **Sí**, con las salvedades de offline y performance de imágenes |
| ¿Apta para producción hoy? | **Todavía no**; resolver arranque offline y decidir permiso de “Nueva venta” para revendedoras |
| ¿Se modificaron datos de producción? | **No** |
| ¿Se ejecutaron acciones destructivas? | **No** |
| ¿Los inputs están sanitizados? | **Sí** en búsquedas, RPCs y comprobantes |

**Próximo paso sugerido:** correr Lighthouse real contra staging y repetir la simulación offline con DevTools en modo “Offline” sobre una sesión ya abierta y sobre una recarga completa, para confirmar A-01.
