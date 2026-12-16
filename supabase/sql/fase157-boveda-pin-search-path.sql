-- ============================================================================
-- FASE 157 — BÓVEDA: pgcrypto en el search_path de las RPC de PIN
-- ============================================================================
-- Las versiones vigentes de verificar_pin_seguridad/actualizar_pin_seguridad
-- declaran `search_path = public, pg_temp`, pero en Supabase pgcrypto vive en
-- el esquema `extensions`. Eso provoca "function crypt(text, text) does not
-- exist" al verificar el PIN y errores equivalentes con gen_salt al crearlo.
--
-- Esta migración restaura `extensions` en el search_path de las dos RPC,
-- sin tocar sus cuerpos, permisos ni el search_path global de la base.
-- Espejo: supabase/sql/fase157-boveda-pin-search-path.sql
-- ============================================================================

begin;

create schema if not exists extensions;

-- En Supabase pgcrypto ya existe normalmente en extensions. Si faltara, se
-- crea allí; el search_path de las funciones lo incluye más abajo.
create extension if not exists pgcrypto with schema extensions;

alter function public.verificar_pin_seguridad(text, uuid)
    set search_path = public, extensions, pg_temp;

alter function public.actualizar_pin_seguridad(text, uuid)
    set search_path = public, extensions, pg_temp;

notify pgrst, 'reload schema';

commit;
