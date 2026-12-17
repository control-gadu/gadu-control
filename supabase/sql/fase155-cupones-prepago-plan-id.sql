-- ============================================================================
-- Fase 155 · Reparación de cupones_prepago.plan_id
-- ============================================================================
-- La Fase 80 ya declara esta columna. Esta migración de reparación la garantiza
-- en las bases que no la tengan, porque admin_trafico_catalogo_global la usa
-- (c.plan_id) y su ausencia provoca "column c.plan_id does not exist".
--
-- Reparación idempotente y aditiva: no toca datos ni funciones.
-- Espejo: supabase/sql/fase155-cupones-prepago-plan-id.sql
-- ============================================================================

begin;

alter table public.cupones_prepago add column if not exists plan_id uuid references public.planes(id) on delete set null;

comment on column public.cupones_prepago.plan_id is
    'Plan que activa el código al canjearse (null = solo suma días/saldo).';

notify pgrst, 'reload schema';

commit;
