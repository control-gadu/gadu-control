-- ============================================================================
-- GADU CONTROL - QA SIMULADOS - LIMPIEZA SEGURA (solo datos con prefijo qa-)
-- ============================================================================
-- Objetivo: borrar TODO lo creado por los 6 perfiles simulados sin tocar
-- datos reales, sin modificar esquema y sin dejar basura.
--
-- Convencion obligatoria de los datos de prueba:
--   * Email de Auth:        qa-<perfil>@qa.local   (ej. qa-c1@qa.local)
--   * Negocio:              nombre_negocio LIKE 'qa-%'  y  slug LIKE 'qa-%'
--   * Lead de /registro:    solicitudes_acceso.origen = 'qa-simulados'
--
-- ZONAS PROTEGIDAS
--   * No hay DELETE directo sobre public.gastos ni public.cash_closures.
--     Al borrar la fila del negocio qa- al final, las FK ON DELETE CASCADE
--     arrastran SOLO las filas de ese tenant de prueba (caja/gastos de QA).
--   * No se toca balance (no existe tabla), /productos, NuevoProductoModal.tsx
--     ni src/db/syncEngine.ts.
--
-- USO
--   1) Ejecutar SOLO en el proyecto de staging (gadu-control QA).
--   2) Revisar la seccion 0 (conteos) antes de confirmar.
--   3) Correr completo. Si algo falla, el BEGIN/COMMIT revierte todo.
-- ============================================================================


-- ============================================================================
-- 0) DRY-RUN: conteos de lo que se va a borrar (solo lectura)
-- ============================================================================
select 'negocios qa-'            as objeto, count(*) as filas
  from public.negocios
 where slug like 'qa-%' or nombre_negocio like 'qa-%'
union all
select 'usuarios auth qa-',      count(*)
  from auth.users where email like 'qa-%@%'
union all
select 'miembros_negocio qa-',   count(*)
  from public.miembros_negocio
 where negocio_id in (select id from public.negocios where slug like 'qa-%' or nombre_negocio like 'qa-%')
union all
select 'productos qa-',          count(*)
  from public.productos
 where negocio_id in (select id from public.negocios where slug like 'qa-%' or nombre_negocio like 'qa-%')
union all
select 'clientes qa-',           count(*)
  from public.clientes
 where negocio_id in (select id from public.negocios where slug like 'qa-%' or nombre_negocio like 'qa-%')
union all
select 'ventas qa-',             count(*)
  from public.ventas
 where negocio_id in (select id from public.negocios where slug like 'qa-%' or nombre_negocio like 'qa-%')
union all
select 'solicitudes_acceso qa-', count(*)
  from public.solicitudes_acceso
 where origen = 'qa-simulados' or nombre like 'qa-%'
order by objeto;


begin;

-- ============================================================================
-- 1) IDs de trabajo (tablas temporales, se borran solas al COMMIT)
-- ============================================================================
drop table if exists pg_temp.qa_neg;
create temp table qa_neg on commit drop as
select id
  from public.negocios
 where slug like 'qa-%' or nombre_negocio like 'qa-%';

drop table if exists pg_temp.qa_usr;
create temp table qa_usr on commit drop as
select id
  from auth.users
 where email like 'qa-%@%';

do $qa_guard$
declare
    v_neg integer;
    v_usr integer;
begin
    select count(*) into v_neg from qa_neg;
    select count(*) into v_usr from qa_usr;

    raise notice 'QA simulados -> negocios: %, usuarios auth: %', v_neg, v_usr;

    if v_neg = 0 and v_usr = 0 then
        raise exception 'No hay datos qa- para limpiar. Abortado sin cambios.';
    end if;
end
$qa_guard$;

-- ============================================================================
-- 2) Catálogo, promos, combos, favoritos, radar, testeos y tenencia
-- ============================================================================
delete from public.testeo_mensajes
 where negocio_id in (select id from qa_neg);

delete from public.testeo_reacciones
 where negocio_id in (select id from qa_neg);

delete from public.testeo_items
 where negocio_id in (select id from qa_neg);

delete from public.testeos
 where negocio_id in (select id from qa_neg);

delete from public.demanda_votos_registro
 where sondeo_id in (
       select id from public.demanda_sondeos
        where negocio_id in (select id from qa_neg)
 );

delete from public.demanda_sondeos
 where negocio_id in (select id from qa_neg);

delete from public.demanda_busquedas
 where negocio_id in (select id from qa_neg);

delete from public.combo_items
 where negocio_id in (select id from qa_neg);

delete from public.combos
 where negocio_id in (select id from qa_neg);

delete from public.favoritos_producto
 where negocio_id in (select id from qa_neg);

delete from public.promociones_relampago
 where negocio_id in (select id from qa_neg);

delete from public.tenencia_movimientos
 where negocio_id in (select id from qa_neg);

delete from public.tenencia_saldos
 where negocio_id in (select id from qa_neg);

delete from public.liquidaciones_revendedoras
 where negocio_id in (select id from qa_neg);

-- ============================================================================
-- 3) Analitica del catalogo (F83/F108)
-- ============================================================================
delete from public.catalogo_trafico_horario
 where negocio_id in (select id from qa_neg);

delete from public.catalogo_trafico_diario
 where negocio_id in (select id from qa_neg);

delete from public.producto_vistas_diarias
 where negocio_id in (select id from qa_neg);

-- ============================================================================
-- 4) Soporte, PIN y cupones
-- ============================================================================
delete from public.solicitudes_soporte
 where negocio_id in (select id from qa_neg);

delete from public.pin_intentos
 where negocio_id in (select id from qa_neg);

delete from public.cupones_prepago
 where negocio_id in (select id from qa_neg);

-- ============================================================================
-- 5) Operacion: pagos -> cuotas -> items -> ventas -> clientes -> productos
--    (orden obligatorio por la FK RESTRICT ventas.cliente_id)
-- ============================================================================
delete from public.pagos
 where negocio_id in (select id from qa_neg);

delete from public.cuotas
 where negocio_id in (select id from qa_neg);

delete from public.venta_items
 where negocio_id in (select id from qa_neg);

delete from public.ventas
 where negocio_id in (select id from qa_neg);

delete from public.clientes
 where negocio_id in (select id from qa_neg);

delete from public.productos
 where negocio_id in (select id from qa_neg);

-- ============================================================================
-- 6) Suscripcion, billetera y equipo
-- ============================================================================
delete from public.billetera_movimientos
 where negocio_id in (select id from qa_neg);

delete from public.suscripciones
 where negocio_id in (select id from qa_neg);

delete from public.miembros_negocio
 where negocio_id in (select id from qa_neg);

-- ============================================================================
-- 7) Negocio (arrastra por FK las filas de caja/gastos del tenant qa-)
-- ============================================================================
delete from public.negocios
 where id in (select id from qa_neg);

-- ============================================================================
-- 8) Leads de /registro y auditoria
-- ============================================================================
delete from public.solicitudes_acceso
 where origen = 'qa-simulados' or nombre like 'qa-%';

delete from public.audit_log
 where actor_email like 'qa-%@%'
    or entidad_email like 'qa-%@%'
    or (entidad = 'negocios' and entidad_id in (select id::text from qa_neg))
    or (entidad = 'suscripcion' and entidad_id in (select id::text from qa_neg));

-- ============================================================================
-- 9) Perfiles y cuentas de Auth
--    auth.users puede fallar por FKs historicas sin CASCADE: en ese caso se
--    avisa por NOTICE y la transaccion NO se cae; borrar esas cuentas desde
--    Authentication -> Users del dashboard.
-- ============================================================================
delete from public.usuarios
 where user_id in (select id from qa_usr);

delete from public.profiles
 where id in (select id from qa_usr);

do $qa_auth$
begin
    delete from auth.users where id in (select id from qa_usr);
exception when others then
    raise notice 'No se pudieron borrar todas las cuentas auth.users (%). Borrarlas desde el dashboard de Authentication.', sqlerrm;
end
$qa_auth$;

-- ============================================================================
-- 10) Almacenamiento (opcional): fotos subidas por los perfiles qa-
--     Ejecutar aparte, con el negocio aun identificable por slug.
-- ============================================================================
-- delete from storage.objects
--  where bucket_id = 'productos'
--    and (storage.foldername(name))[1] in (
--          select id::text from public.negocios
--           where slug like 'qa-%' or nombre_negocio like 'qa-%'
--        );

commit;

-- ============================================================================
-- 11) Verificacion posterior: todo debe quedar en 0
-- ============================================================================
select 'negocios qa-' as objeto, count(*) as filas
  from public.negocios
 where slug like 'qa-%' or nombre_negocio like 'qa-%'
union all
select 'usuarios auth qa-', count(*)
  from auth.users where email like 'qa-%@%'
union all
select 'solicitudes_acceso qa-', count(*)
  from public.solicitudes_acceso
 where origen = 'qa-simulados' or nombre like 'qa-%'
union all
select 'productos huerfanos qa-', count(*)
  from public.productos
 where negocio_id is null
order by objeto;
