-- ============================================================================
-- P1.6 · ATENDIÓ SEPARADO DEL LINK DE COMISIÓN
-- ============================================================================
-- Contexto:
--   La UI de "Nueva venta" usaba el mismo estado "Atendió" para llenar
--   `origen_ref`. `origen_ref` es la atribución del link (`?ref=`) que sí
--   comisiona para revendedoras. Resultado: elegir a una revendedora en
--   "Atendió" la hacía comisionar aunque la venta no viniera de su link, y
--   "Ventas por link" se contaminaba con la dueña.
--
-- Solución:
--   1. Agregar `ventas.atendio_id`, referencia interna sin comisión.
--   2. La UI guarda "Atendió" en `atendio_id` y deja `origen_ref` únicamente
--      para el `?ref=` real.
--   3. Limpiar `origen_ref` histórico cuando era el mismo `creado_por`
--      (el default viejo "Atendió: dueña").
--
-- La comisión sigue siendo `creado_por OR origen_ref`; al dejar de meter
-- "Atendió" en `origen_ref`, deja de comisionar por una atención manual.
--
-- No toca gastos, caja, balance, syncEngine, catálogo ni P1.1–P1.5.
-- ============================================================================

begin;

alter table public.ventas
    add column if not exists atendio_id uuid
        references auth.users(id) on delete set null;

comment on column public.ventas.atendio_id is
    'P1.6: miembro que atendió la venta. Referencia interna; no atribuye link ni comisión.';

create index if not exists idx_ventas_negocio_atendio
    on public.ventas (negocio_id, atendio_id)
    where atendio_id is not null;

-- El default viejo copiaba la dueña a origen_ref. Si origen_ref es el mismo
-- creador, no era un link real: se limpia para no contaminar "Ventas por link".
update public.ventas
   set origen_ref = null
 where origen_ref is not null
   and creado_por is not null
   and origen_ref = creado_por;

notify pgrst, 'reload schema';

commit;
