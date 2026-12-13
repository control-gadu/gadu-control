# REPORTE QA E2E — Paula M control

**Fecha:** 2026-11-15  
**Entorno:** PostgreSQL 17 local (`mt_fin`, puerto `55432`)  
**Alcance:** seed aislado “Boutique QA Test”, roles, ventas, pagos, comisiones y cierre de caja.  
**Datos de producción:** no se tocaron.

---

## 1. Resumen ejecutivo

El flujo principal de la plataforma **pasó la prueba E2E local**:

- Se creó un tenant QA aislado.
- Se cargaron 10 productos, 10 clientes, 10 ventas, cuotas y pagos.
- Las políticas RLS separaron correctamente admin, empleada y revendedoras.
- La comisión de la revendedora se calculó sobre `ventas.creado_por`.
- El cierre de caja registró correctamente una diferencia de `-$500`.

**Resultado:** el sistema está **listo para una demo controlada con inversores**.  
**No está listo para producción sin resolver** la ambigüedad de cuentas que pertenecen a más de un negocio (ver hallazgo M-01).

---

## 2. Matriz de pruebas

| Flujo | Resultado | Evidencia |
|---|---|---|
| Creación del tenant QA | **PASÓ** | `Boutique QA Test`, UUID `b0000000-0000-4000-8000-0000000000b1` |
| Carga de 10 productos | **PASÓ** | 10 productos, etiquetas, ofertas y stock variado |
| Carga de 10 clientes | **PASÓ** | 10 clientes repartidos entre 4 cuentas |
| 5 ventas de contado | **PASÓ** | 5 ventas con cuota y pago total |
| 5 ventas a crédito | **PASÓ** | 5 ventas con 3 cuotas y pagos parciales |
| Admin ve todo el tenant | **PASÓ** | 10 clientes / 10 ventas / 1 cierre |
| Empleada ve catálogo y ventas | **PASÓ** | 10 clientes / 10 ventas |
| Empleada no ve cierre de caja | **PASÓ** | 0 cierres visibles |
| Revendedora 1 solo ve lo suyo | **PASÓ** | 3 clientes / 3 ventas |
| Revendedora 2 solo ve lo suyo | **PASÓ** | 3 clientes / 3 ventas |
| Comisión de revendedora | **PASÓ** | Ventas `$165.000` → comisión `$16.500` al 10% |
| Monto a transferir | **PASÓ** | `$148.500` |
| Saldo pendiente inicial | **PASÓ** | `$148.500` |
| Cierre de caja con faltante | **PASÓ** | Sistema `$166.666,67`; real `$166.166,67`; diferencia `-$500` |
| Productos con oferta/etiquetas | **PASÓ** | Varios productos con `etiquetas` y `precio_oferta` |
| RLS de caja para empleada/rev | **PASÓ** | 0 filas visibles |

### Consulta de verificación

```sql
-- Ejecutada en transacción y sin persistir cambios
BEGIN;
-- Admin
-- Empleada
-- Rev1
-- Rev2
ROLLBACK;
```

Resultado:

```text
TODO OK — Admin 10/10/1, Empleada 10/10/0,
Rev1 3/3, Rev2 3/3, comisión 16500, caja -500.
```

---

## 3. Datos generados

### Tenant

| Campo | Valor |
|---|---|
| Nombre | Boutique QA Test |
| Slug | `boutique-qa-test` |
| UUID | `b0000000-0000-4000-8000-0000000000b1` |
| Dueña | `paula@test.local` |
| Empleada | `empleada@test.local` |
| Revendedora 1 | `revendedora@test.local` — 15% |
| Revendedora 2 | `otra@test.local` — 10% |

### Productos

10 productos en categorías:

- Vestidos
- Carteras
- Blusas
- Pantalones
- Perfumes
- Accesorios
- Faldas
- Sweaters
- Deportivo

Incluyen:

- etiquetas `nuevo`, `oferta`, `temporada`, `mas_vendido`;
- `precio_oferta`;
- `guia_talles`;
- stock variado, incluido un producto sin stock.

### Clientes

10 clientes:

- 2 creados por la dueña.
- 2 creados por la empleada.
- 3 creados por la revendedora 1.
- 3 creados por la revendedora 2.

### Ventas

- 5 ventas de contado.
- 5 ventas a crédito.
- 10 ítems de venta.
- Cuotas para todas las ventas.
- Pagos totales para contado y parciales para crédito.

### Cierre de caja

| Concepto | Valor |
|---|---|
| Total cobrado | `$166.666,67` |
| Efectivo sistema | `$166.666,67` |
| Efectivo real | `$166.166,67` |
| Diferencia | `-$500,00` |

---

## 4. Bugs o fricciones encontradas

### M-01 — Media — RPC de comisión ambigua con cuentas multi-negocio

`calcular_rendimiento_revendedora(p_revendedora_id)` busca la primera membresía activa de la persona. Si una cuenta pertenece a más de un negocio, puede calcular el rendimiento del negocio equivocado.

**Impacto:** en la prueba, la revendedora 1 tenía una membresía anterior de otro tenant y devolvió `$5.000` en vez de los `$120.000` del tenant QA.

**Recomendación:** agregar un parámetro opcional `p_negocio_id` o pasar el negocio actual desde el `AccesoProvider`.

### B-01 — Baja — El seed requiere cuentas QA preexistentes

El script no crea usuarios de `auth.users`; usa cuatro emails configurables que deben existir en Supabase Auth.

**Impacto:** si no existen, el script aborta con un mensaje claro y no modifica nada.

**Recomendación:** documentar la creación de esas cuentas QA o usar la Auth Admin API.

### B-02 — Baja — Cierre de caja de QA simplificado

El seed carga un cierre con diferencia fija de `-$500` para probar la UI y la persistencia. No recalcula automáticamente el efectivo real a partir del detalle de métodos de pago.

**Impacto:** suficiente para QA visual y de persistencia; no reemplaza una prueba contable completa.

### B-03 — Baja — Stock del seed no se descuenta automáticamente

El seed carga ventas e ítems, pero no simula el descuento de stock que hace la app al vender.

**Impacto:** no afecta RLS, ventas, pagos ni comisiones; puede confundir si se comparan cantidades de inventario.

---

## 5. Recomendaciones

### Antes de una demo con inversores

1. Usar las cuentas QA dedicadas y ejecutar el seed solo en un proyecto de staging.
2. Verificar visualmente:
   - catálogo público con etiquetas y ofertas;
   - ficha con guía de talles e Instagram;
   - `/rendimiento` como revendedora;
   - `Balance → Liquidación Revendedoras` como dueña.
3. Renderizar el cierre de caja y revisar la diferencia `-$500`.

### Antes de producción

1. Resolver **M-01** con contexto explícito de negocio.
2. Definir que una revendedora solo pueda tener una membresía activa, o permitir varias con selector.
3. Probar con cuentas reales creadas por Auth; nunca insertar usuarios directo en `auth.users` desde SQL.
4. Repetir el E2E contra staging, no contra producción.
5. Hacer backup antes de ejecutar cualquier seed.

---

## 6. Archivos de la prueba

- Seed: [`supabase/sql/fase37-qa-seed.sql`](../supabase/sql/fase37-qa-seed.sql)
- Verificación: [`supabase/tests/local/210_qa_e2e_verificacion.sql`](../supabase/tests/local/210_qa_e2e_verificacion.sql)

### Cómo ejecutar

```powershell
# Cambiar los 4 emails del seed por cuentas QA existentes.
psql -h 127.0.0.1 -p 55432 -U postgres -d mt_fin `
  -v ON_ERROR_STOP=1 -f supabase/sql/fase37-qa-seed.sql

psql -h 127.0.0.1 -p 55432 -U postgres -d mt_fin `
  -v ON_ERROR_STOP=1 -f supabase/tests/local/210_qa_e2e_verificacion.sql
```

En Supabase: ejecutar el seed desde **SQL Editor** de un proyecto **staging**, después de crear las cuatro cuentas QA.

---

## 7. Conclusión

**¿Pasó todas las pruebas?**  
Sí, para el flujo E2E definido: tenant, catálogo, clientes, ventas de contado/crédito, pagos, comisiones, RLS y cierre de caja.

**¿Está listo para lanzamiento?**  
Listo para demo/staging. Antes de producción debe corregirse la ambigüedad multi-negocio de la RPC de comisión y formalizarse la creación de cuentas QA.
