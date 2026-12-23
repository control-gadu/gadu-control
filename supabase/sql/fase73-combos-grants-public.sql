-- ============================================================================
-- FASE 73 — COMBOS: GRANTS PÚBLICOS PARA PANEL Y VIDRIERA
-- ============================================================================
-- Concede permisos de lectura sobre las tablas de combos y productos_equipo
-- a los roles anon y authenticated, para que el panel de combos y el respaldo
-- de la vidriera pública puedan consultar directamente las tablas cuando la
-- RPC catalogo_combos no esté disponible.
--
-- IDEMPOTENTE: los GRANT son idempotentes en PostgreSQL.
-- ============================================================================

begin;

grant usage on schema public to anon, authenticated;

grant select on public.combos to anon, authenticated;
grant select on public.combo_items to anon, authenticated;
grant select on public.productos_equipo to anon, authenticated;

commit;
