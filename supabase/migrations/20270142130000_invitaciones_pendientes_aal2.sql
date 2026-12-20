-- ============================================================================
-- GADU Control — Fase 174 · Invitaciones pendientes a AAL2
-- ============================================================================
-- Cierra la política de lectura de invitaciones_pendientes para superadmin:
-- antes usaba es_superadmin() (AAL1, solo sesión), ahora exige
-- es_superadmin_aal2() (segundo factor verificado).
-- Así una sesión superadmin sin AAL2 no puede leer emails, roles ni tokens
-- de invitación (`/invitacion/<token>`) de otros negocios.
--
-- No edita migraciones ya publicadas: es un archivo nuevo e idempotente.
-- No toca gastos, caja, balance, src/db/syncEngine.ts, ni tablas de negocio.
-- No se ejecuta contra Supabase remoto en este paso; listo para SQL Editor.
-- ============================================================================

begin;

drop policy if exists f6_inv_pend_select on public.invitaciones_pendientes;

create policy f6_inv_pend_select
    on public.invitaciones_pendientes
    for select
    to authenticated
    using (
        public.es_admin_negocio(negocio_id)
        or public.es_superadmin_aal2()
    );

comment on policy f6_inv_pend_select on public.invitaciones_pendientes is
    'Fase 174: lectura de invitaciones pendientes; superadmin requiere AAL2 (es_superadmin_aal2), no solo es_superadmin (AAL1).';

notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- Bloque de verificación de solo lectura (correr en SQL Editor tras aplicar):
-- Esperado: f6_inv_pend_select usa es_superadmin_aal2() y la función existe.
-- ============================================================================

select policyname, cmd, qual
  from pg_policies
 where schemaname = 'public'
   and tablename = 'invitaciones_pendientes'
   and policyname = 'f6_inv_pend_select';

select proname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname = 'es_superadmin_aal2';
