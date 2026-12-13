# Archivo QA — GADU Control

**Fecha de archivo:** 2026-12-13  
**Motivo:** sacar de `supabase/sql` y de la raíz los reportes, bundles SQL, seeds y tests manuales de QA que no son migraciones correlativas ni forman parte del runtime.

> **No aplicar nada de esta carpeta en producción.**  
> Los `bloque-*` y `fase114` son SQL histórico/manual. Los seeds y tests de esta carpeta son para staging o PostgreSQL local.

## Contenido

### `reportes/`

- `REPORTE-QA-E2E.md` — E2E local de noviembre 2026.
- `REPORTE-QA-NO-DESTRUCTIVO.md` — auditoría estática y estimaciones de noviembre 2026.

Son documentos históricos. Los enlaces relativos internos pueden haber quedado desactualizados al mover los archivos.

### `sql/legacy/`

Bundles SQL manuales, no migraciones:

- `bloque-d-catalogo.sql`
- `bloque-e-operacion-equipo.sql`
- `bloque-f-superadmin-seguridad.sql`
- `bloque-g-pendientes-tope-y-rpcs.sql`
- `fase114-prueba-pro-15-dias.sql` — duplicado legacy; la fuente vigente es `supabase/migrations/20270141300000_prueba_pro_15_dias.sql`.

**No ejecutar.** Pueden redefinir funciones y políticas ya evolucionadas.

### `sql/seeds/`

- `fase37-qa-seed.sql` — tenant aislado “Boutique QA Test”. Solo staging/local.

### `sql/tests/`

- `210_qa_e2e_verificacion.sql` — verificación del seed anterior.
- `500_qa_simulados_cleanup.sql` — limpieza de datos `qa-*`; puede borrar por cascada dentro del tenant QA.
- `501_qa_simulados_seed.sql` — seed de los 6 perfiles simulados.
- `611_prueba_pro.sql` — test SQL local de la prueba Pro.

Los seeds requieren cuentas de Auth existentes y no deben correr en producción.

## Tests unitarios

No se movieron:

- `tests/founderCuentas.test.ts`
- `tests/m2m3Contrato.test.ts`

Siguen en `tests/` y son parte de `npm test`.

## Estado

- Movimiento verificado por SHA-256: los 12 archivos conservaron su hash.
- No se borró ningún archivo.
- No se ejecutó SQL remoto.
