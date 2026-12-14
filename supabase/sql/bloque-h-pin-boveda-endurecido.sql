-- ============================================================================
-- GADU CONTROL - BLOQUE H - PIN DE BOVEDA ENDURECIDO (defensa en profundidad)
-- ============================================================================
-- Contexto (auditoria A-01):
--   * La lectura directa de `negocios.pin_seguridad` y `negocios.pin_contabilidad`
--     YA fue cerrada por la migracion Tanda 2 C1/A7
--     (20270141010000_pin_hardening.sql), que revoca SELECT de tabla y concede
--     SELECT solo por columnas seguras.
--   * Este bloque NO repite el bug: reafirma esa restriccion de forma
--     idempotente y suma defensa en profundidad sobre ESCRITURA y LIMPIEZA del
--     legado `pin_contabilidad`.
--
-- Que hace:
--   1. Verifica que existan las funciones y columnas esperadas.
--   2. Reafirma: ningun cliente (anon/authenticated) puede SELECT de tabla en
--      `negocios`; se conceden SELECT por columna sin las columnas pin_*.
--   3. Restringe INSERT/UPDATE/DELETE de tabla y concede por columna sin pin_*.
--      Asi el hash solo se escribe por `actualizar_pin_seguridad()` (SECURITY
--      DEFINER), nunca por un UPDATE directo del cliente.
--   4. Si `pin_contabilidad` (texto plano legado) existe y TODAS sus filas son
--      NULL, la elimina. Si queda algun valor, NO borra nada: avisa por NOTICE
--      para que se revise/backup antes.
--   5. Deja consultas de verificacion (solo lectura) al final.
--
-- NO TOCA: gastos, cash_closures (caja), balance, /productos,
--          NuevoProductoModal.tsx ni src/db/syncEngine.ts.
-- Idempotente. Ejecutar en el SQL Editor de Supabase (staging primero).
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Preflight: funciones y columnas
-- ----------------------------------------------------------------------------
do $preflight$
begin
    if to_regprocedure('public.verificar_pin_seguridad(text, uuid)') is null then
        raise exception 'Falta public.verificar_pin_seguridad(text, uuid). Aplicar antes 20270141900000_boveda_pin_por_negocio.sql.';
    end if;
    if to_regprocedure('public.actualizar_pin_seguridad(text, uuid)') is null then
        raise exception 'Falta public.actualizar_pin_seguridad(text, uuid). Aplicar antes 20270141900000_boveda_pin_por_negocio.sql.';
    end if;
    if to_regclass('public.pin_intentos') is null then
        raise exception 'Falta public.pin_intentos. Aplicar antes la Tanda 2 C1/A7.';
    end if;
    if not exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'negocios'
           and column_name = 'pin_seguridad'
    ) then
        raise exception 'Falta negocios.pin_seguridad. Revisar el esquema antes de aplicar este bloque.';
    end if;
end
$preflight$;

-- ----------------------------------------------------------------------------
-- 2. SELECT: reafirmar restriccion por columnas (sin pin_*)
-- ----------------------------------------------------------------------------
revoke select on public.negocios from public, anon, authenticated;

do $select_grants$
declare
    v_columna record;
begin
    for v_columna in
        select column_name
          from information_schema.columns
         where table_schema = 'public'
           and table_name = 'negocios'
           and column_name not in ('pin_seguridad', 'pin_contabilidad')
    loop
        execute format(
            'grant select (%I) on public.negocios to authenticated',
            v_columna.column_name
        );
    end loop;
end
$select_grants$;

-- ----------------------------------------------------------------------------
-- 3. ESCRITURA: solo por columnas seguras; el PIN se cambia por RPC
-- ----------------------------------------------------------------------------
revoke insert, update, delete on public.negocios from anon, authenticated;

do $write_grants$
declare
    v_columna record;
begin
    for v_columna in
        select column_name
          from information_schema.columns
         where table_schema = 'public'
           and table_name = 'negocios'
           and column_name not in ('pin_seguridad', 'pin_contabilidad')
    loop
        execute format(
            'grant insert (%I) on public.negocios to authenticated',
            v_columna.column_name
        );
        execute format(
            'grant update (%I) on public.negocios to authenticated',
            v_columna.column_name
        );
    end loop;
end
$write_grants$;

-- ----------------------------------------------------------------------------
-- 4. Legado pin_contabilidad: borrar solo si no tiene ningun valor
-- ----------------------------------------------------------------------------
do $legacy_pin$
declare
    v_valores bigint;
begin
    if exists (
        select 1 from information_schema.columns
         where table_schema = 'public' and table_name = 'negocios'
           and column_name = 'pin_contabilidad'
    ) then
        execute 'select count(*) from public.negocios where pin_contabilidad is not null'
           into v_valores;

        if v_valores = 0 then
            execute 'alter table public.negocios drop column pin_contabilidad';
            raise notice 'pin_contabilidad eliminada: no tenia valores.';
        else
            raise notice 'pin_contabilidad conserva % fila(s) con valor. NO se elimina automaticamente: hacer backup y decidir a mano.', v_valores;
        end if;
    else
        raise notice 'pin_contabilidad no existe: nada que limpiar.';
    end if;
end
$legacy_pin$;

commit;

notify pgrst, 'reload schema';

-- ============================================================================
-- VERIFICACION (SOLO LECTURA) - correr despues del bloque
-- ============================================================================
-- a) Privilegios de tabla: authenticated/anon NO deben tener SELECT/INSERT/
--    UPDATE/DELETE a nivel tabla.
select grantee, privilege_type
  from information_schema.table_privileges
 where table_schema = 'public'
   and table_name = 'negocios'
   and grantee in ('anon', 'authenticated')
 order by grantee, privilege_type;

-- b) Privilegios por columna sobre pin_*: no debe aparecer ninguna fila.
select grantee, column_name, privilege_type
  from information_schema.column_privileges
 where table_schema = 'public'
   and table_name = 'negocios'
   and grantee in ('anon', 'authenticated')
   and column_name in ('pin_seguridad', 'pin_contabilidad')
 order by grantee, column_name;

-- c) El PIN solo es accesible por las RPC esperadas (SECURITY DEFINER).
select p.proname, p.prosecdef as security_definer,
       pg_get_function_identity_arguments(p.oid) as argumentos
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('estado_pin_seguridad', 'actualizar_pin_seguridad', 'verificar_pin_seguridad')
 order by p.proname;

-- d) pin_contabilidad ya no existe o quedó con valores (revisar NOTICE previo).
select exists (
         select 1 from information_schema.columns
          where table_schema = 'public' and table_name = 'negocios'
            and column_name = 'pin_contabilidad'
       ) as pin_contabilidad_existe;

-- ============================================================================
-- ROLLBACK (si hiciera falta, manual y con criterio)
-- ============================================================================
-- Este bloque no crea tablas ni borra datos salvo `pin_contabilidad` cuando
-- todas sus filas son NULL. Para volver atras los permisos:
--   grant select, insert, update, delete on public.negocios to authenticated;
--   grant select on public.negocios to anon;
-- (No recomendado: reabre la lectura del hash a todo miembro del negocio.)
