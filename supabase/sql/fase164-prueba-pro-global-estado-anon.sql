-- ============================================================================
-- GADU CONTROL — FASE 164 · PRUEBA PRO: LECTURA PÚBLICA DEL FLAG GLOBAL
-- ============================================================================
-- La landing pública (/inicio) es un Server Component sin sesión: usa la anon
-- key para consultar prueba_pro_global_estado() y decidir si muestra la oferta
-- de prueba Pro de 15 días. La RPC sólo devuelve { ok, habilitada } (sin PII),
-- por eso se habilita EXECUTE para anon. Sigue siendo SECURITY DEFINER/stable.
--
-- Si esta migración no está aplicada, la lectura anon falla y la landing cae a
-- fail-closed (no muestra la oferta); nunca promete la prueba por defecto.
--
-- Requisitos: 162 (función prueba_pro_global_estado).
-- Espejo: supabase/sql/fase164-prueba-pro-global-estado-anon.sql
-- ============================================================================

begin;

grant execute on function public.prueba_pro_global_estado() to anon;

comment on function public.prueba_pro_global_estado() is
    'Fase 162/164: estado global de la prueba Pro de 15 días. Lectura pública (authenticated y anon), sólo booleano sin PII.';

commit;

notify pgrst, 'reload schema';
