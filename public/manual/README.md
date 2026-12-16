# Capturas para el Manual Operativo

Este directorio contiene las capturas de pantalla recomendadas para el Manual Operativo (`/cuenta/manual`).

## Estructura recomendada

```
public/manual/
├── README.md                    # Este archivo
├── primeros-pasos/
│   ├── 01-entrar-google.png
│   ├── 02-invitacion.png
│   ├── 03-instalar-app.png
│   ├── 04-modo-avion.png
│   └── 05-perfil.png
├── roles-permisos/
│   └── tabla-permisos.png
├── duena/
│   ├── 01-radar-dia.png
│   ├── 02-delegar-consulta.png
│   ├── 03-cargar-producto.png
│   ├── 04-ocultar-producto.png
│   ├── 05-combo-promo.png
│   ├── 06-revisar-catalogo.png
│   ├── 07-tenencia.png
│   └── 08-cerrar-dia.png
├── empleada/
│   ├── 01-perfil.png
│   ├── 02-catalogo-dia.png
│   ├── 03-compartir.png
│   ├── 04-cargar-venta.png
│   └── 05-cobrar-devolucion.png
├── revendedora/
│   ├── 01-candado.png
│   ├── 02-compartir-ref.png
│   ├── 03-atender-consulta.png
│   ├── 04-cargar-clientas.png
│   └── 05-rendimiento.png
├── catalogo-publico/
│   ├── 01-entra-sin-cuenta.png
│   ├── 02-favoritos.png
│   ├── 03-armar-consulta.png
│   └── 04-descargar-placa.png
└── seguridad-respaldo/
    ├── 01-semaforo.png
    ├── 02-cerrar-sesion.png
    ├── 03-fotos-csv.png
    ├── 04-respaldar.png
    └── 05-soporte.png

## Especificaciones técnicas

- **Formato:** PNG o WebP
- **Ancho recomendado:** 1080px (para visualización nítida en desktop y móvil)
- **Alto:** Variable según contenido, máximo 1920px
- **Formato de captura:** Pantalla completa de la app en desktop (1280px+) o móvil (390px)
- **Tema:** Capturar en modo Día (claro) y modo Noche (oscuro) si es posible
- **Nomenclatura:** `NN-descripcion-corta.png` (número de paso + descripción corta)

## Capturas por paso (referencia rápida)

### Primeros pasos
1. Pantalla de login con botón Google
2. Invitación `/invitacion/<token>` aceptada
3. Menú "Añadir a pantalla de inicio" (iOS) / "Instalar app" (Android)
4. Catálogo abierto en modo avión
5. Perfil con nombre y WhatsApp completados

### Dueña
1. Radar del Día (ventas, consultas, stock bajo, mensaje)
2. Reenviar mensaje de WhatsApp al chat del negocio
3. Catálogo: crear/editar producto con foto, precio, cuotas, SKU sugerido
4. Producto: icono ojo + vencimiento (indefinido/1 sem/1 mes/fecha)
5. Combo con % sugerido / Promo relámpago 24/48/72h
6. Catálogo: productos en rojo (sin foto/revisión), Radar stock bajo, etiquetas
7. Administración → Tenencia: asignar unidades, ver stock total/tenencia
8. Arqueo de caja: total del día, diferencia, Bóveda PIN/biometría, bloqueo 5 min

### Empleada
1. Perfil: nombre + WhatsApp válido (candado desbloqueado)
2. Catálogo: productos en rojo, "Revisar catálogo" agrupado
3. Botón compartir: link con referencia, crédito del negocio
4. Cargar venta: clienta nueva → volver al chat → confirmar
5. Cobrar cuota / Devolución total/parcial con motivo → stock vuelve

### Revendedora
1. Perfil: nombre + WhatsApp (candado desbloqueado)
2. Compartir catálogo/producto: link con `?ref=<uuid>`
3. Atender consulta: link producto + cantidades + contado/cuotas
4. Cargar clientas y ventas propias
5. Mi Rendimiento: ventas, ganancias, saldo a transferir

### Catálogo público
1. `/catalogo/<slug>` sin cuenta: bienvenida, destacados, combos, categorías
2. Corazón favoritos (guarda en dispositivo, no en nube)
3. Armar consulta: cantidades, comparar Contado vs Cuotas → WhatsApp
4. Descargar placa: Historias 1080×1920 / Feed 1080×1080

### Seguridad y respaldo
1. Semáforo: Verde/Naranja/Rojo + "Sincronizar ahora"
2. Cerrar sesión/borrar datos: esperar verde, bloqueo si pendientes
3. Fotos JPG/PNG ≤5MB; Importar: Actualizar vs Reemplazar
4. Exportar CSV desde Administración → guardar fuera del teléfono
4. Soporte: código 6 dígitos, expira, un uso, consentimiento, no es contraseña

## Uso en el componente

Las capturas se referencian desde el componente `ManualOperativo` como:
```
/manual/primeros-pasos/01-entrar-google.png
/manual/duena/01-radar-dia.png
... etc.
```

El componente renderizador de pasos (por crear) tomará la captura correspondiente al paso numerado y la mostrará junto al texto del paso.