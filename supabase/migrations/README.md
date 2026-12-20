# Migraciones SQL — orden y timestamps

## Cómo se aplican

El flujo documentado del proyecto es pegar cada migración en el **SQL Editor**
de Supabase (no hay `supabase/config.toml` versionado que configure
`supabase db push`). El orden canónico es el **nombre completo del archivo**
en orden ascendente: primero los 14 dígitos de fecha y, si coinciden, el
sufijo descriptivo.

Los archivos de `supabase/sql/fase*.sql` son espejos manuales; no forman la
cadena de migraciones.

## Timestamps duplicados históricos

Cuatro pares legados comparten los 14 dígitos. Se dejan **con el nombre
actual**: renombrarlos podría hacer que un proyecto que ya los tenga
registrados en `supabase_migrations.schema_migrations` los reporte como
pendientes o los vuelva a ejecutar. El estado real de remoto se consulta antes
de cualquier reparación; este repo no lo asume.

Orden canónico dentro de cada par (por nombre completo):

| Timestamp | Primero | Segundo |
|---|---|---|
| `20270118000000` | `20270118000000_demo_catalogo.sql` | `20270118000000_precios_planes.sql` |
| `20270119000000` | `20270119000000_eventos_promocionales.sql` | `20270119000000_prueba_15_dias.sql` |
| `20270141080000` | `20270141080000_configuracion_cobro.sql` | `20270141080000_fase108_analitica_catalogo.sql` |
| `20270141990000` | `20270141990000_catalogo_publico_solo_verde.sql` | `20270141990000_etiquetas_comerciales.sql` |

Las dos migraciones de cada par son independientes entre sí; el orden
alfabético es el canónico actual. No se agregaron renombres ni migraciones de
reparación en este tramo.

## Regla para migraciones nuevas

1. Usar un timestamp de 14 dígitos **único** y mayor que el máximo existente.
2. No reutilizar prefijos de los pares históricos.
3. Si algún día se pasa a Supabase CLI: antes de `db push`, revisar
   `schema_migrations` y definir un baseline/reparación para los cuatro pares;
   no renombrar a ciegas archivos ya aplicados.

`tests/migracionesBase.test.ts` valida que sólo existan esos cuatro duplicados
y que no reaparezcan escapes de shell en los SQL de demo ni el espejo roto de
Founder.
