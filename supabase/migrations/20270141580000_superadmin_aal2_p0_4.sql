-- ============================================================================
-- P0.4 · AAL2 PENDIENTE: AUDITORÍA Y CONSENTIMIENTO DE SOPORTE
-- ============================================================================
-- Cierra tres puntos de la auditoría E2E:
--
--   1. `audit_log`: lectura y escritura directa exigen `aal2`.
--   2. `solicitudes_soporte`: se refuerza la revocación de acceso directo para
--      `anon`/`authenticated`; el código de 6 dígitos solo se usa por las RPC
--      `security definer` y por el service_role de la Edge.
--   3. `tipo_acceso='lectura'`: no se puede imponer con una sesión magic-link
--      de Supabase sin un proxy/claim adicional. Hasta implementar eso de
--      verdad, la Edge rechaza el modo lectura antes de consumir el código.
--      La UI deja de ofrecer una promesa que no se cumple.
--
-- No toca gastos, caja, balance, syncEngine, catálogo ni P0.1/P0.2/P0.3.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1 · audit_log: AAL2 en lectura y escritura
-- ----------------------------------------------------------------------------
do $audit_aal2$
begin
    if to_regclass('public.audit_log') is null then
        raise notice 'audit_log no existe; se omite el endurecimiento AAL2';
        return;
    end if;

    if exists (
        select 1
          from pg_policies
         where schemaname = 'public'
           and tablename = 'audit_log'
           and policyname = 'audit_select_super'
    ) then
        execute $sql$
            alter policy audit_select_super on public.audit_log
                using (public.es_superadmin_aal2())
        $sql$;
    else
        execute $sql$
            create policy audit_select_super on public.audit_log
                for select using (public.es_superadmin_aal2())
        $sql$;
    end if;

    if exists (
        select 1
          from pg_policies
         where schemaname = 'public'
           and tablename = 'audit_log'
           and policyname = 'audit_insert_super'
    ) then
        execute $sql$
            alter policy audit_insert_super on public.audit_log
                with check (public.es_superadmin_aal2())
        $sql$;
    else
        execute $sql$
            create policy audit_insert_super on public.audit_log
                for insert with check (public.es_superadmin_aal2())
        $sql$;
    end if;
end
$audit_aal2$;

-- ----------------------------------------------------------------------------
-- 2 · solicitudes_soporte: sin SELECT directo para roles de cliente
-- ----------------------------------------------------------------------------
do $soporte_sin_select$
begin
    if to_regclass('public.solicitudes_soporte') is not null then
        execute 'revoke all on public.solicitudes_soporte from anon, authenticated';
    end if;
end
$soporte_sin_select$;

comment on table public.solicitudes_soporte is
    'Consentimiento de soporte. Sin acceso directo para anon/authenticated; las RPC security definer y el service_role son la única vía. El código de 6 dígitos no se expone por SELECT.';

notify pgrst, 'reload schema';

commit;
