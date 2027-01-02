-- ============================================================================
-- Fase 175 · Rol gestor_catalogo (parte 1: alta del valor en el enum)
-- ============================================================================
-- Este archivo se aplica ANTES de 20270142180001_gestor_catalogo_permisos.sql.
-- PostgreSQL permite agregar el valor dentro de una transacción, pero no usarlo
-- hasta que esa transacción haga COMMIT. Por eso el enum va en una migración
-- separada y el resto de los objetos que lo mencionan viven en la siguiente.
--
-- No amplía ningún permiso por sí solo: las políticas nuevas y el helper que
-- habilitan el rol están en la migración siguiente.
-- ============================================================================

begin;

alter type public.rol_negocio add value if not exists 'gestor_catalogo';

notify pgrst, 'reload schema';

commit;
