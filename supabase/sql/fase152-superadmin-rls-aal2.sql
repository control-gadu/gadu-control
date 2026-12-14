-- ============================================================================
-- GADU Control — Fase 152 · RLS AAL2 para usuarios y auditoría
-- ============================================================================
-- Cierra la deuda de políticas viejas con `es_superadmin()` (AAL1) que podían
-- sumarse por OR a las políticas AAL2:
--   * usuarios: lectura/edición/alta/borrado de superadmin;
--   * audit_log: lectura/escritura de superadmin.
--
-- Mantiene el acceso propio de `usuarios` (auth.uid() = user_id) y elimina
-- cualquier ruta de superadmin sin segundo factor.
--
-- No toca gastos, caja, balance, syncEngine, catálogo ni P0.1/P0.2/P0.3.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. usuarios
-- ----------------------------------------------------------------------------
do $usuarios$
begin
    if to_regclass('public.usuarios') is null then
        raise notice 'usuarios no existe; se omite el endurecimiento AAL2';
        return;
    end if;

    -- Políticas legacy y actuales, incluidas las que usaban es_superadmin().
    drop policy if exists usuarios_select_own_or_super on public.usuarios;
    drop policy if exists usuarios_update_own_or_super on public.usuarios;
    drop policy if exists usuarios_delete_super on public.usuarios;
    drop policy if exists usuarios_insert_self_sin_rol on public.usuarios;
    drop policy if exists usuarios_select_propio on public.usuarios;
    drop policy if exists usuarios_select_super on public.usuarios;
    drop policy if exists usuarios_insert_propio on public.usuarios;
    drop policy if exists usuarios_update_super on public.usuarios;

    create policy usuarios_select_propio
        on public.usuarios
        for select
        to authenticated
        using (user_id = auth.uid());

    create policy usuarios_select_super
        on public.usuarios
        for select
        to authenticated
        using (public.es_superadmin_aal2());

    create policy usuarios_insert_propio
        on public.usuarios
        for insert
        to authenticated
        with check (
            user_id = auth.uid()
            and rol = 'user'
            and app_id is null
        );

    create policy usuarios_update_super
        on public.usuarios
        for update
        to authenticated
        using (public.es_superadmin_aal2())
        with check (public.es_superadmin_aal2());

    revoke delete on public.usuarios from authenticated;

    comment on policy usuarios_select_super on public.usuarios is
        'Fase 152: superadmin requiere AAL2; el acceso propio sigue por user_id.';
    comment on policy usuarios_update_super on public.usuarios is
        'Fase 152: actualizar usuarios exige AAL2.';
end
$usuarios$;

-- ----------------------------------------------------------------------------
-- 2. audit_log
-- ----------------------------------------------------------------------------
do $auditoria$
begin
    if to_regclass('public.audit_log') is null then
        raise notice 'audit_log no existe; se omite el endurecimiento AAL2';
        return;
    end if;

    drop policy if exists audit_select_super on public.audit_log;
    drop policy if exists audit_insert_super on public.audit_log;

    create policy audit_select_super
        on public.audit_log
        for select
        to authenticated
        using (public.es_superadmin_aal2());

    create policy audit_insert_super
        on public.audit_log
        for insert
        to authenticated
        with check (public.es_superadmin_aal2());

    comment on policy audit_select_super on public.audit_log is
        'Fase 152: auditoría visible sólo para SuperAdmin AAL2.';
    comment on policy audit_insert_super on public.audit_log is
        'Fase 152: escritura directa de auditoría sólo para SuperAdmin AAL2.';
end
$auditoria$;

notify pgrst, 'reload schema';

commit;
