-- ============================================================================
-- GADU CONTROL - BLOQUE F - SUPERADMIN / SEGURIDAD
-- ============================================================================
-- Contenido: Fases 21, 22, 23, 25, 26, 32.1, 67, 68, 88, 99 y Tanda 2 A1/A6/C1/C2/C4.
-- Orden estricto de ejecucion (cada parte asume las anteriores).
-- Pegar COMPLETO en el SQL Editor de Supabase y ejecutar una sola vez.
--
-- Que habilita:
--   * Panel superadmin: actividad reciente, salud por negocio y registro de accesos.
--   * Soporte con consentimiento (solicitudes + codigos de 6 digitos por RPC).
--   * Boveda de contabilidad con PIN bcrypt y limite de intentos.
--   * RLS de eventos promocionales y de inversiones/presupuestos.
--   * Notificaciones, auditoria de altas/bajas y leads.
--   * Endurecimiento: RLS de usuarios, bootstrap de superadmin y search_path fijo.
--
-- ZONAS PROTEGIDAS - LEER ANTES DE EJECUTAR
--   * gastos: NO se toca (esa migracion no pertenece a este bloque).
--   * cash_closures (caja): la PARTE 9 hace UNA LECTURA (count) dentro de
--     resumen_cuenta() para el panel de soporte. No escribe, no altera schema,
--     no crea triggers. Esta marcada con ADVERTENCIA y hay variante segura
--     en el ANEXO.
--   * balance: no se toca.
--   * /productos y NuevoProductoModal.tsx: no se tocan.
--   * src/db/syncEngine.ts: no se toca.
--
-- Correccion incluida respecto del repo:
--   * PARTE 11 (pin_hardening): las funciones se recreaban con
--     search_path = public, pg_temp y llaman crypt()/gen_salt() que viven en
--     el esquema extensions de Supabase. Se corrige a
--     search_path = public, extensions, pg_temp para no romper la boveda.
--
-- Idempotente: CREATE TABLE/INDEX IF NOT EXISTS, ADD COLUMN IF NOT EXISTS,
-- CREATE OR REPLACE FUNCTION, DROP POLICY/TRIGGER IF EXISTS.
-- ============================================================================

-- ============================================================================
-- PARTE 1 - Actividad reciente del superadmin (F21)
-- Archivo origen: supabase/migrations/20261209000000_actividad_superadmin.sql
-- ============================================================================
-- ============================================================================
-- FASE 21 — ACTIVIDAD RECIENTE PARA EL SUPERADMIN
-- ============================================================================
-- Devuelve los últimos movimientos de negocios, billetera y ventas.
-- Solo superadmin. No expone datos personales de clientas: los eventos de venta
-- muestran negocio + monto, no nombre de la clienta.
-- ============================================================================

begin;

create or replace function public.admin_actividad_reciente(p_limit int default 6)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit int := greatest(1, least(coalesce(p_limit, 6), 20));
    v_eventos jsonb;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin', 'eventos', '[]'::jsonb);
    end if;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', e.id,
                'tipo', e.tipo,
                'titulo', e.titulo,
                'detalle', e.detalle,
                'monto', e.monto,
                'fecha', e.fecha
            )
            order by e.fecha desc
        ),
        '[]'::jsonb
    )
      into v_eventos
      from (
          select n.id, 'negocio'::text as tipo,
                 n.nombre_negocio as titulo,
                 'Nuevo negocio registrado'::text as detalle,
                 null::numeric as monto,
                 n.creado_en as fecha
            from public.negocios n
          union all
          select b.id,
                 'billetera'::text as tipo,
                 coalesce(n.nombre_negocio, 'Negocio') as titulo,
                 case b.tipo
                     when 'recarga' then 'Recarga de billetera'
                     else 'Movimiento de billetera'
                 end as detalle,
                 b.monto,
                 b.creado_en as fecha
            from public.billetera_movimientos b
            left join public.negocios n on n.id = b.negocio_id
          union all
          select v.id,
                 'venta'::text as tipo,
                 coalesce(n.nombre_negocio, 'Negocio') as titulo,
                 'Venta procesada'::text as detalle,
                 v.total,
                 v.created_at as fecha
            from public.ventas v
            left join public.negocios n on n.id = v.negocio_id
         order by fecha desc
         limit v_limit
      ) e;

    return jsonb_build_object('ok', true, 'eventos', v_eventos);
end;
$fn$;

comment on function public.admin_actividad_reciente(int) is
    'Fase 21: últimos eventos agregados (negocios, billetera y ventas) para el feed del superadmin. Sin datos personales de clientas.';

revoke all on function public.admin_actividad_reciente(int) from public;
revoke all on function public.admin_actividad_reciente(int) from anon;
grant execute on function public.admin_actividad_reciente(int) to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 2 - Ultima actividad por negocio / health score (F22)
-- Archivo origen: supabase/migrations/20261210000000_salud_negocios.sql
-- ============================================================================
-- ============================================================================
-- FASE 22 — ÚLTIMA ACTIVIDAD POR NEGOCIO (HEALTH SCORE)
-- ============================================================================
-- Devuelve negocio_id + última actividad (venta, recarga o alta del negocio).
-- Sólo superadmin. No expone clientes ni datos personales.
-- ============================================================================

begin;

create or replace function public.admin_negocios_salud()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocios jsonb;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin', 'negocios', '[]'::jsonb);
    end if;

    select jsonb_agg(
               jsonb_build_object(
                   'negocio_id', n.id,
                   'ultima_actividad',
                   greatest(
                       n.creado_en,
                       coalesce(
                           (select max(v.created_at::timestamptz)
                              from public.ventas v
                             where v.negocio_id = n.id),
                           n.creado_en
                       ),
                       coalesce(
                           (select max(b.creado_en)
                              from public.billetera_movimientos b
                             where b.negocio_id = n.id),
                           n.creado_en
                       )
                   )
               )
               order by n.creado_en, n.id
           )
      into v_negocios
      from public.negocios n;

    return jsonb_build_object('ok', true, 'negocios', coalesce(v_negocios, '[]'::jsonb));
end;
$fn$;

comment on function public.admin_negocios_salud() is
    'Fase 22: última actividad agregada por negocio para el semáforo de salud. Sólo superadmin.';

revoke all on function public.admin_negocios_salud() from public;
revoke all on function public.admin_negocios_salud() from anon;
grant execute on function public.admin_negocios_salud() to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 3 - Registro de accesos para la duenia (F23)
-- Archivo origen: supabase/migrations/20261211000000_registro_accesos.sql
-- ============================================================================
-- ============================================================================
-- FASE 23 — REGISTRO DE ACCESOS PARA LA DUEÑA
-- ============================================================================
-- La dueña puede ver SOLO los accesos de soporte/impersonación dirigidos a su
-- propia cuenta. No puede leer el audit_log global ni datos de otros negocios.
-- ============================================================================

begin;

create or replace function public.mi_registro_accesos(p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid    uuid := auth.uid();
    v_email  text;
    v_limit  int := greatest(1, least(coalesce(p_limit, 50), 100));
    v_eventos jsonb;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion', 'eventos', '[]'::jsonb);
    end if;

    select lower(btrim(u.email))
      into v_email
      from auth.users u
     where u.id = v_uid;

    if v_email is null then
        return jsonb_build_object('ok', true, 'eventos', '[]'::jsonb);
    end if;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', e.id,
                'creado_en', e.creado_en,
                'accion', e.accion,
                'actor_email', e.actor_email
            )
            order by e.creado_en desc
        ),
        '[]'::jsonb
    )
      into v_eventos
      from (
          select a.id, a.creado_en, a.accion, a.actor_email
            from public.audit_log a
           where a.accion in (
                     'impersonacion_inicio',
                     'impersonacion_fin',
                     'soporte_ver_cuenta'
                 )
             and a.entidad_email is not null
             and lower(btrim(a.entidad_email)) = v_email
           order by a.creado_en desc
           limit v_limit
      ) e;

    return jsonb_build_object('ok', true, 'eventos', v_eventos);
end;
$fn$;

comment on function public.mi_registro_accesos(int) is
    'Fase 23: eventos de soporte/impersonación dirigidos a la cuenta logueada. Sólo su propio email; no expone el audit_log global.';

revoke all on function public.mi_registro_accesos(int) from public;
revoke all on function public.mi_registro_accesos(int) from anon;
grant execute on function public.mi_registro_accesos(int) to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 4 - Soporte con consentimiento: solicitudes_soporte + RPCs (F25)
-- Archivo origen: supabase/migrations/20261213000000_soporte_consentimiento.sql
-- ============================================================================
-- ============================================================================
-- FASE 25 — SOPORTE CON CONSENTIMIENTO
-- ============================================================================
-- El superadmin NO puede impersonar sin que la dueña genere un código de 6
-- dígitos. Todo el flujo queda auditado.
-- ============================================================================

begin;

create table if not exists public.solicitudes_soporte (
    id uuid primary key default gen_random_uuid(),
    negocio_id uuid not null references public.negocios(id) on delete cascade,
    superadmin_id uuid not null,
    motivo text not null,
    codigo_6_digitos text,
    tipo_acceso text check (tipo_acceso in ('lectura', 'escritura')),
    estado text not null default 'pendiente'
        check (estado in ('pendiente', 'aprobado', 'rechazado')),
    creado_en timestamptz not null default timezone('utc'::text, now()),
    expira_en timestamptz,
    usado_en timestamptz
);

create index if not exists idx_solicitudes_soporte_negocio
    on public.solicitudes_soporte (negocio_id, creado_en desc);

create index if not exists idx_solicitudes_soporte_superadmin
    on public.solicitudes_soporte (superadmin_id, creado_en desc);

-- La tabla no se escribe directo: sólo por RPCs SECURITY DEFINER.
alter table public.solicitudes_soporte enable row level security;

drop policy if exists ss_select_dueno_o_super on public.solicitudes_soporte;
create policy ss_select_dueno_o_super on public.solicitudes_soporte
    for select using (
        public.es_superadmin()
        or exists (
            select 1
            from public.miembros_negocio m
            where m.negocio_id = solicitudes_soporte.negocio_id
              and m.usuario_id = auth.uid()
              and m.rol = 'admin'
              and m.activo
        )
    );

-- Impersonaciones: guardar el tipo de acceso y la solicitud que lo autorizó.
alter table public.impersonaciones
    add column if not exists solicitud_id uuid,
    add column if not exists tipo_acceso text;

-- ----------------------------------------------------------------------------
-- Crear solicitud (superadmin).
-- ----------------------------------------------------------------------------
create or replace function public.crear_solicitud_soporte(
    p_negocio_id uuid,
    p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_id uuid;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    if length(btrim(coalesce(p_motivo, ''))) < 3 then
        return jsonb_build_object('ok', false, 'motivo', 'motivo_corto');
    end if;

    -- Una solicitud pendiente por negocio, para no inundar a la dueña.
    select s.id into v_id
      from public.solicitudes_soporte s
     where s.negocio_id = p_negocio_id
       and s.estado = 'pendiente'
       and s.creado_en > timezone('utc'::text, now()) - interval '30 minutes'
     order by s.creado_en desc
     limit 1;

    if v_id is null then
        insert into public.solicitudes_soporte
            (negocio_id, superadmin_id, motivo)
        values
            (p_negocio_id, v_self, btrim(p_motivo))
        returning id into v_id;
    end if;

    return jsonb_build_object(
        'ok', true,
        'solicitud_id', v_id,
        'estado', 'pendiente'
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Crear solicitud desde una cuenta (compatibilidad con el selector de Soporte).
-- Resuelve el negocio del dueño o de la membresía admin.
-- ----------------------------------------------------------------------------
create or replace function public.crear_solicitud_soporte_por_usuario(
    p_target_user_id uuid,
    p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select n.id into v_negocio
      from public.negocios n
     where n.dueno_id = p_target_user_id
     order by n.creado_en
     limit 1;

    if v_negocio is null then
        select m.negocio_id into v_negocio
          from public.miembros_negocio m
         where m.usuario_id = p_target_user_id
           and m.rol = 'admin'
           and m.activo
         order by m.creado_en
         limit 1;
    end if;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    return public.crear_solicitud_soporte(v_negocio, p_motivo);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Solicitudes visibles para la dueña.
-- ----------------------------------------------------------------------------
create or replace function public.mis_solicitudes_soporte()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_eventos jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion', 'solicitudes', '[]'::jsonb);
    end if;

    select m.negocio_id into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', true, 'solicitudes', '[]'::jsonb);
    end if;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', s.id,
                'motivo', s.motivo,
                'estado', s.estado,
                'tipo_acceso', s.tipo_acceso,
                'creado_en', s.creado_en,
                'expira_en', s.expira_en
            )
            order by s.creado_en desc
        ),
        '[]'::jsonb
    )
      into v_eventos
      from public.solicitudes_soporte s
     where s.negocio_id = v_negocio
       and s.estado = 'pendiente'
       and s.creado_en > timezone('utc'::text, now()) - interval '30 minutes';

    return jsonb_build_object('ok', true, 'solicitudes', v_eventos);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- La dueña aprueba y genera el código de 6 dígitos.
-- ----------------------------------------------------------------------------
create or replace function public.generar_codigo_soporte(
    p_solicitud_id uuid,
    p_tipo_acceso text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_solicitud public.solicitudes_soporte%rowtype;
    v_codigo text;
    v_expira timestamptz := timezone('utc'::text, now()) + interval '15 minutes';
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_tipo_acceso not in ('lectura', 'escritura') then
        return jsonb_build_object('ok', false, 'motivo', 'tipo_invalido');
    end if;

    select * into v_solicitud
      from public.solicitudes_soporte s
     where s.id = p_solicitud_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    if not exists (
        select 1
          from public.miembros_negocio m
         where m.negocio_id = v_solicitud.negocio_id
           and m.usuario_id = v_self
           and m.rol = 'admin'
           and m.activo
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if v_solicitud.estado <> 'pendiente' then
        return jsonb_build_object('ok', false, 'motivo', 'ya_procesada');
    end if;

    -- Código de 6 dígitos, incluyendo ceros a la izquierda.
    v_codigo := lpad((floor(random() * 1000000))::int::text, 6, '0');

    update public.solicitudes_soporte s
       set codigo_6_digitos = v_codigo,
           tipo_acceso = p_tipo_acceso,
           estado = 'aprobado',
           expira_en = v_expira,
           usado_en = null
     where s.id = p_solicitud_id;

    return jsonb_build_object(
        'ok', true,
        'solicitud_id', p_solicitud_id,
        'codigo_6_digitos', v_codigo,
        'tipo_acceso', p_tipo_acceso,
        'expira_en', v_expira
    );
end;
$fn$;

grant select on public.solicitudes_soporte to authenticated;

revoke all on function public.crear_solicitud_soporte(uuid, text) from public;
revoke all on function public.crear_solicitud_soporte_por_usuario(uuid, text) from public;
revoke all on function public.mis_solicitudes_soporte() from public;
revoke all on function public.generar_codigo_soporte(uuid, text) from public;

grant execute on function public.crear_solicitud_soporte(uuid, text) to authenticated;
grant execute on function public.crear_solicitud_soporte_por_usuario(uuid, text) to authenticated;
grant execute on function public.mis_solicitudes_soporte() to authenticated;
grant execute on function public.generar_codigo_soporte(uuid, text) to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 5 - Boveda de contabilidad: PIN + hash bcrypt (F26)
-- Archivo origen: supabase/migrations/20261214000000_boveda_pin.sql
-- ============================================================================
-- ============================================================================
-- FASE 26 — BÓVEDA DE CONTABILIDAD (PIN + BIOMETRÍA)
-- ============================================================================
-- El PIN se guarda hasheado con bcrypt (pgcrypto). Nunca en texto plano.
-- ============================================================================

begin;

create extension if not exists pgcrypto;

alter table public.negocios
    add column if not exists pin_seguridad text;

comment on column public.negocios.pin_seguridad is
    'Hash bcrypt del PIN de la Bóveda de Contabilidad. NULL = todavía no configurado.';

-- ----------------------------------------------------------------------------
-- Estado del PIN (para saber si mostrar "crear" o "desbloquear").
-- ----------------------------------------------------------------------------
create or replace function public.estado_pin_seguridad()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_pin text;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select n.id, n.pin_seguridad
      into v_negocio, v_pin
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo
     order by n.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    return jsonb_build_object(
        'ok', true,
        'has_pin', v_pin is not null
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Crear/actualizar PIN (solo dueña/admin).
-- ----------------------------------------------------------------------------
create or replace function public.actualizar_pin_seguridad(p_nuevo_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_pin text := btrim(coalesce(p_nuevo_pin, ''));
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if v_pin !~ '^[0-9]{4,6}$' then
        return jsonb_build_object('ok', false, 'motivo', 'pin_invalido');
    end if;

    select n.id into v_negocio
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo
     order by n.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    update public.negocios
       set pin_seguridad = crypt(v_pin, gen_salt('bf')),
           actualizado_en = timezone('utc'::text, now())
     where id = v_negocio;

    return jsonb_build_object('ok', true);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Verificar PIN.
-- ----------------------------------------------------------------------------
create or replace function public.verificar_pin_seguridad(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_hash text;
    v_pin text := btrim(coalesce(p_pin, ''));
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select n.id, n.pin_seguridad
      into v_negocio, v_hash
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo
     order by n.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if v_hash is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_pin');
    end if;

    if v_pin !~ '^[0-9]{4,6}$' then
        return jsonb_build_object('ok', false, 'motivo', 'pin_invalido');
    end if;

    if crypt(v_pin, v_hash) = v_hash then
        return jsonb_build_object('ok', true, 'valido', true);
    end if;

    return jsonb_build_object('ok', false, 'motivo', 'pin_incorrecto', 'valido', false);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Datos mínimos para recuperación por email.
-- La dueña autenticada obtiene su propio email; el frontend dispara el envío
-- de Supabase Auth y luego permite definir un nuevo PIN.
-- ----------------------------------------------------------------------------
create or replace function public.email_recuperacion_pin()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_email text;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select u.email into v_email
      from auth.users u
     where u.id = v_self;

    if v_email is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_email');
    end if;

    return jsonb_build_object('ok', true, 'email', v_email);
end;
$fn$;

revoke all on function public.estado_pin_seguridad() from public;
revoke all on function public.actualizar_pin_seguridad(text) from public;
revoke all on function public.verificar_pin_seguridad(text) from public;
revoke all on function public.email_recuperacion_pin() from public;

grant execute on function public.estado_pin_seguridad() to authenticated;
grant execute on function public.actualizar_pin_seguridad(text) to authenticated;
grant execute on function public.verificar_pin_seguridad(text) to authenticated;
grant execute on function public.email_recuperacion_pin() to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 6 - Fix boveda: pgcrypto en extensions + search_path (F32.1)
-- Archivo origen: supabase/migrations/20261220000000_boveda_pgcrypto.sql
-- ============================================================================
-- ============================================================================
-- FASE 32.1 — FIX BÓVEDA: pgcrypto EN extensions + SEARCH PATH
-- ============================================================================
-- Error original: function gen_salt(unknown) does not exist.
-- Causa: las funciones de la bóveda tenían search_path = public, pg_temp y
--        pgcrypto vive en el esquema extensions de Supabase.
--
-- Ejecutar después de la Fase 26.
-- ============================================================================

begin;

create schema if not exists extensions;

-- En Supabase pgcrypto ya existe en extensions. Si no existe, se crea ahí.
create extension if not exists pgcrypto with schema extensions;

alter function public.actualizar_pin_seguridad(text)
    set search_path = public, extensions, pg_temp;

alter function public.verificar_pin_seguridad(text)
    set search_path = public, extensions, pg_temp;

-- Diagnóstico: ambas funciones deben mostrar public, extensions, pg_temp.
select p.proname, p.proconfig
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
   and p.proname in ('actualizar_pin_seguridad', 'verificar_pin_seguridad')
 order by p.proname;

commit;


-- ============================================================================
-- PARTE 7 - Cierre de acceso directo a codigos de soporte (F67)
-- Archivo origen: supabase/migrations/20270108000000_soporte_seguridad.sql
-- ============================================================================
-- ============================================================================
-- FASE 67 — CIERRE DE ACCESO DIRECTO A CÓDIGOS DE SOPORTE
-- ============================================================================
-- `solicitudes_soporte` tenía `grant select` para `authenticated`. La RLS
-- dejaba leer al superadmin TODAS las filas, incluida `codigo_6_digitos`:
-- eso permitía saltarse el consentimiento de la dueña leyendo el código desde
-- la API en vez de recibirlo de ella.
--
-- La app no lee la tabla directo: usa las RPC `mis_solicitudes_soporte`,
-- `generar_codigo_soporte` y `crear_solicitud_soporte`, todas SECURITY DEFINER.
-- Por eso se revoca el acceso directo y se deja sólo la vía RPC.
--
-- Además, las funciones tenían el EXECUTE por defecto de PUBLIC: `anon` podía
-- invocarlas y recibir un JSON de "no_superadmin" o "sin_sesion". Se revoca
-- PUBLIC/anon y queda sólo authenticated (más service_role para tareas
-- internas). La autorización real sigue dentro de cada función.
--
-- IDEMPOTENTE. No toca gastos, caja, balance ni sync.
-- ============================================================================

begin;

-- 1. Ninguna vía directa a la tabla (ni siquiera SELECT de metadata/código).
revoke all on public.solicitudes_soporte from anon, authenticated;

-- 2. Las 4 RPC de soporte: sólo authenticated y service_role.
revoke execute on function public.crear_solicitud_soporte(uuid, text)
    from public, anon, authenticated;
revoke execute on function public.crear_solicitud_soporte_por_usuario(uuid, text)
    from public, anon, authenticated;
revoke execute on function public.mis_solicitudes_soporte()
    from public, anon, authenticated;
revoke execute on function public.generar_codigo_soporte(uuid, text)
    from public, anon, authenticated;

grant execute on function public.crear_solicitud_soporte(uuid, text)
    to authenticated, service_role;
grant execute on function public.crear_solicitud_soporte_por_usuario(uuid, text)
    to authenticated, service_role;
grant execute on function public.mis_solicitudes_soporte()
    to authenticated, service_role;
grant execute on function public.generar_codigo_soporte(uuid, text)
    to authenticated, service_role;

comment on table public.solicitudes_soporte is
    'Solicitudes de soporte con consentimiento. Sin acceso directo: sólo RPCs SECURITY DEFINER. El código de 6 dígitos no se expone por SELECT.';

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 8 - RLS de inversiones + anti-abuso en soporte y sondeos (F68)
-- Archivo origen: supabase/migrations/20270109000000_seguridad_antiabuso.sql
-- ============================================================================
-- ============================================================================
-- FASE 68 — RLS DE INVERSIONES + ANTI-ABUSO EN SOPORTE Y SONDEOS
-- ============================================================================
-- 1. Presupuestos y pagos de inversión: sólo la dueña (admin del negocio) los
--    puede leer. Una empleada ya no recibe estas filas por API.
-- 2. Código de soporte: generación con UUID criptográfico + contador de
--    intentos (máximo 5). Al agotarse, la solicitud queda rechazada.
-- 3. Sondeos: registro de voto por clave de dispositivo/IP para evitar votos
--    repetidos, más validación de opción y clave.
--
-- No toca gastos, caja, balance ni sync. IDEMPOTENTE.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. RLS: presupuestos y pagos sólo para la dueña
-- ----------------------------------------------------------------------------
drop policy if exists presupuestos_select_staff on public.presupuestos_inversion;
drop policy if exists presupuestos_select_admin on public.presupuestos_inversion;
create policy presupuestos_select_admin on public.presupuestos_inversion
    for select using (public.es_admin_negocio(negocio_id));

drop policy if exists pagos_select_staff on public.presupuesto_pagos;
drop policy if exists pagos_select_admin on public.presupuesto_pagos;
create policy pagos_select_admin on public.presupuesto_pagos
    for select using (public.es_admin_negocio(negocio_id));

-- ----------------------------------------------------------------------------
-- 2. Código de soporte: intentos + generación segura
-- ----------------------------------------------------------------------------
alter table public.solicitudes_soporte
    add column if not exists intentos_soporte integer not null default 0;

alter table public.solicitudes_soporte
    drop constraint if exists solicitudes_soporte_intentos_validos;
alter table public.solicitudes_soporte
    add constraint solicitudes_soporte_intentos_validos
    check (intentos_soporte >= 0 and intentos_soporte <= 100);

/**
 * Incrementa el contador de intentos fallidos. Sólo lo llama la Edge Function
 * con service_role. A los `p_max` (5 por defecto) la solicitud se rechaza.
 */
create or replace function public.registrar_intento_soporte(
    p_solicitud_id uuid,
    p_max          integer default 5
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_max      integer := greatest(1, least(10, coalesce(p_max, 5)));
    v_intentos integer;
begin
    update public.solicitudes_soporte
       set intentos_soporte = intentos_soporte + 1
     where id = p_solicitud_id
       and estado = 'aprobado'
       and usado_en is null
    returning intentos_soporte into v_intentos;

    if v_intentos is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
    end if;

    if v_intentos >= v_max then
        update public.solicitudes_soporte
           set estado = 'rechazado'
         where id = p_solicitud_id
           and estado = 'aprobado'
           and usado_en is null;
    end if;

    return jsonb_build_object(
        'ok', true,
        'intentos', v_intentos,
        'restantes', greatest(0, v_max - v_intentos),
        'bloqueado', v_intentos >= v_max
    );
end;
$fn$;

revoke all on function public.registrar_intento_soporte(uuid, integer) from public;
revoke execute on function public.registrar_intento_soporte(uuid, integer) from anon, authenticated;
grant execute on function public.registrar_intento_soporte(uuid, integer) to service_role;

-- Reemplaza la generación con random() por un UUID criptográfico.
create or replace function public.generar_codigo_soporte(
    p_solicitud_id uuid,
    p_tipo_acceso text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self     uuid := auth.uid();
    v_solicitud public.solicitudes_soporte%rowtype;
    v_codigo   text;
    v_expira   timestamptz := timezone('utc'::text, now()) + interval '15 minutes';
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_tipo_acceso not in ('lectura', 'escritura') then
        return jsonb_build_object('ok', false, 'motivo', 'tipo_invalido');
    end if;

    select * into v_solicitud
      from public.solicitudes_soporte s
     where s.id = p_solicitud_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    if not exists (
        select 1
          from public.miembros_negocio m
         where m.negocio_id = v_solicitud.negocio_id
           and m.usuario_id = v_self
           and m.rol = 'admin'
           and m.activo
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if v_solicitud.estado <> 'pendiente' then
        return jsonb_build_object('ok', false, 'motivo', 'ya_procesada');
    end if;

    -- 28 bits de un UUID v4 (criptográfico), normalizados a 6 dígitos.
    v_codigo := lpad(
        (
            abs(
                (
                    'x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7)
                )::bit(28)::integer
            ) % 1000000
        )::text,
        6,
        '0'
    );

    update public.solicitudes_soporte s
       set codigo_6_digitos = v_codigo,
           tipo_acceso = p_tipo_acceso,
           estado = 'aprobado',
           expira_en = v_expira,
           usado_en = null,
           intentos_soporte = 0
     where s.id = p_solicitud_id;

    return jsonb_build_object(
        'ok', true,
        'solicitud_id', p_solicitud_id,
        'codigo_6_digitos', v_codigo,
        'tipo_acceso', p_tipo_acceso,
        'expira_en', v_expira
    );
end;
$fn$;

revoke all on function public.generar_codigo_soporte(uuid, text) from public;
revoke execute on function public.generar_codigo_soporte(uuid, text) from anon;
grant execute on function public.generar_codigo_soporte(uuid, text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Sondeos: un voto por clave (dispositivo o IP) y por sondeo
-- ----------------------------------------------------------------------------
create table if not exists public.demanda_votos_registro (
    id           uuid primary key default gen_random_uuid(),
    sondeo_id    uuid not null references public.demanda_sondeos(id) on delete cascade,
    clave_hash   text not null,
    creado_en    timestamptz not null default now(),
    constraint demanda_votos_registro_unico unique (sondeo_id, clave_hash)
);

create index if not exists idx_demanda_votos_registro_sondeo
    on public.demanda_votos_registro (sondeo_id, creado_en desc);

alter table public.demanda_votos_registro enable row level security;
revoke all on public.demanda_votos_registro from anon, authenticated;

-- Lectura pública del sondeo activo. Se reemplaza también acá para corregir
-- el índice de votos en instalaciones que ya tenían la Fase 64 aplicada.
create or replace function public.catalogo_sondeo_activo(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
    v_sondeo     record;
    v_opciones   jsonb;
begin
    select n.id
      into v_negocio_id
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is null then
        return null;
    end if;

    select id, pregunta, opciones, votos
      into v_sondeo
      from public.demanda_sondeos
     where negocio_id = v_negocio_id
       and activo
     order by creado_en desc
     limit 1;

    if not found then
        return null;
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'texto', o.value,
                       'votos', coalesce((v_sondeo.votos->>((o.ord - 1)::int))::int, 0)
                   )
                   order by o.ord
               ),
               '[]'::jsonb
           )
      into v_opciones
      from jsonb_array_elements_text(v_sondeo.opciones) with ordinality as o(value, ord);

    return jsonb_build_object(
        'id', v_sondeo.id,
        'pregunta', v_sondeo.pregunta,
        'opciones', v_opciones,
        'total', coalesce(
            (select sum(x::int) from jsonb_array_elements_text(v_sondeo.votos) as t(x)),
            0
        )
    );
end;
$fn$;

revoke all on function public.catalogo_sondeo_activo(text) from public;
grant execute on function public.catalogo_sondeo_activo(text) to anon, authenticated;

-- La firma cambia: la versión de 2 argumentos se elimina para no dejar una
-- puerta vieja sin dedupe.
drop function if exists public.votar_sondeo(uuid, integer);

create or replace function public.votar_sondeo(
    p_sondeo_id uuid,
    p_opcion    integer,
    p_clave     text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_opciones jsonb;
    v_votos    jsonb;
    v_clave    text;
    v_cabeceras jsonb;
    v_filas    integer;
begin
    select opciones, votos
      into v_opciones, v_votos
      from public.demanda_sondeos
     where id = p_sondeo_id
       and activo
     for update;

    if not found then
        raise exception 'El sondeo no está disponible.' using errcode = 'P0002';
    end if;

    if p_opcion is null or p_opcion < 0 or p_opcion >= jsonb_array_length(v_opciones) then
        raise exception 'Opción inválida.' using errcode = '22023';
    end if;

    v_clave := nullif(btrim(coalesce(p_clave, '')), '');
    if v_clave is null then
        v_cabeceras := coalesce(
            nullif(current_setting('request.headers', true), '')::jsonb,
            '{}'::jsonb
        );
        v_clave := nullif(
            concat_ws(
                '|',
                nullif(v_cabeceras->>'x-forwarded-for', ''),
                nullif(v_cabeceras->>'x-real-ip', ''),
                nullif(v_cabeceras->>'user-agent', '')
            ),
            ''
        );
    end if;

    -- Sin clave ni cabeceras (por ejemplo, una prueba SQL): se permite un solo
    -- voto por sondeo, no se abre la puerta a votos ilimitados.
    if v_clave is null then
        v_clave := 'sin-identidad';
    end if;
    v_clave := left(v_clave, 256);

    insert into public.demanda_votos_registro (sondeo_id, clave_hash)
    values (p_sondeo_id, md5(v_clave))
    on conflict (sondeo_id, clave_hash) do nothing;

    get diagnostics v_filas = row_count;
    if v_filas = 0 then
        raise exception 'Ya votaste en este sondeo.' using errcode = '23505';
    end if;

    begin
        v_votos := jsonb_set(
            v_votos,
            array[p_opcion::text],
            to_jsonb(coalesce((v_votos->>p_opcion)::int, 0) + 1),
            false
        );

        update public.demanda_sondeos
           set votos = v_votos,
               actualizado_en = now()
         where id = p_sondeo_id;

        return jsonb_build_object('ok', true, 'votos', v_votos);
    exception when others then
        delete from public.demanda_votos_registro
         where sondeo_id = p_sondeo_id
           and clave_hash = md5(v_clave);
        raise;
    end;
end;
$fn$;

revoke all on function public.votar_sondeo(uuid, integer, text) from public;
revoke execute on function public.votar_sondeo(uuid, integer, text) from anon, authenticated;
grant execute on function public.votar_sondeo(uuid, integer, text) to anon, authenticated, service_role;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 9 - Notificaciones, leads y auditoria (F88)
-- Archivo origen: supabase/migrations/20270133000000_notificaciones_auditoria.sql
-- ADVERTENCIA: esta parte LEE public.cash_closures (solo count, sin escritura).
--              Ver variante segura en el ANEXO si se prefiere no tocarla.
-- ============================================================================
-- ============================================================================
-- Fase 88 · Notificaciones, leads y auditoría
--
-- Qué agrega:
--   1. Triggers de auditoría para las altas/cambios que importan al panel:
--      usuario (auth.users, con fallback si el rol no puede), negocio,
--      miembros del equipo y solicitudes de acceso (leads).
--   2. RPC `admin_novedades()` para el badge/card del Superadmin (una sola
--      consulta cacheada 5 min en el navegador).
--   3. RPC `admin_auditoria()` con cursor por id y filtro por acción/texto.
--   4. `resumen_cuenta` v2: ya no depende de la tabla legacy `public.usuarios`.
--   5. `purgar_auditoria()` manual/cron con retención de 365 días.
--
-- No toca datos de negocio, gastos, caja, balance ni sync. Aditiva e
-- idempotente: si el trigger de auth.users no se puede crear (permisos del
-- entorno), la migración continúa y `negocio_alta` queda como proxy.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Índices de apoyo para novedades y auditoría.
-- ----------------------------------------------------------------------------
create index if not exists idx_negocios_creado
    on public.negocios (creado_en desc);
create index if not exists idx_miembros_negocio_creado
    on public.miembros_negocio (creado_en desc);
create index if not exists idx_audit_accion_creado
    on public.audit_log (accion, creado_en desc);

-- ----------------------------------------------------------------------------
-- 1. Alta de usuario (auth.users). Best-effort: si no hay permisos, sigue.
-- ----------------------------------------------------------------------------
create or replace function public.audit_auth_usuario()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
    ) values (
        new.id,
        new.email,
        'usuario_alta',
        'auth_usuarios',
        new.id::text,
        new.email,
        jsonb_build_object(
            'proveedor', coalesce(new.raw_app_meta_data->>'provider', '')
        )
    );

    return new;
end;
$fn$;

do $do$
begin
    if to_regclass('auth.users') is null then
        raise notice 'Fase 88: no existe auth.users; queda negocios como proxy.';
        return;
    end if;

    if exists (
        select 1
          from pg_trigger
         where tgname = 'trg_audit_auth_usuario'
           and tgrelid = 'auth.users'::regclass
    ) then
        return;
    end if;

    execute 'create trigger trg_audit_auth_usuario
             after insert on auth.users
             for each row execute function public.audit_auth_usuario()';
exception
    when others then
        raise notice 'Fase 88: no se pudo crear el trigger en auth.users (%). Se usa negocio_alta como proxy.', sqlerrm;
end;
$do$;

-- ----------------------------------------------------------------------------
-- 2. Negocios: alta y cambios de moneda / nombre.
-- ----------------------------------------------------------------------------
create or replace function public.audit_negocios()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_actor_email text;
    v_dueno_email text;
begin
    select email into v_actor_email from auth.users where id = auth.uid();
    select email into v_dueno_email from auth.users where id = new.dueno_id;

    if tg_op = 'INSERT' then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'negocio_alta', 'negocios', new.id::text, v_dueno_email,
            jsonb_build_object(
                'slug', new.slug,
                'moneda', new.moneda,
                'moneda_confirmada', new.moneda_confirmada_en is not null
            )
        );
        return new;
    end if;

    if new.moneda is distinct from old.moneda then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'negocio_moneda', 'negocios', new.id::text, v_dueno_email,
            jsonb_build_object(
                'moneda_anterior', old.moneda,
                'moneda_nueva', new.moneda
            )
        );
    end if;

    if new.nombre_negocio is distinct from old.nombre_negocio then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'negocio_renombrado', 'negocios', new.id::text, v_dueno_email,
            jsonb_build_object(
                'nombre_anterior', old.nombre_negocio,
                'nombre_nuevo', new.nombre_negocio
            )
        );
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_audit_negocios on public.negocios;
create trigger trg_audit_negocios
    after insert or update on public.negocios
    for each row execute function public.audit_negocios();

-- ----------------------------------------------------------------------------
-- 3. Miembros del equipo: alta, rol, baja y reactivación.
-- ----------------------------------------------------------------------------
create or replace function public.audit_miembros_negocio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_actor_email text;
    v_entidad_email text;
begin
    select email into v_actor_email from auth.users where id = auth.uid();

    if tg_op = 'DELETE' then
        select email into v_entidad_email from auth.users where id = old.usuario_id;
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'miembro_baja', 'miembros_negocio',
            old.negocio_id::text || ':' || old.usuario_id::text, v_entidad_email,
            jsonb_build_object(
                'rol', old.rol,
                'negocio_id', old.negocio_id,
                'activo', false
            )
        );
        return old;
    end if;

    select email into v_entidad_email from auth.users where id = new.usuario_id;

    if tg_op = 'INSERT' then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'miembro_alta', 'miembros_negocio',
            new.negocio_id::text || ':' || new.usuario_id::text, v_entidad_email,
            jsonb_build_object(
                'rol', new.rol,
                'activo', new.activo,
                'negocio_id', new.negocio_id
            )
        );
        return new;
    end if;

    if new.rol is distinct from old.rol then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'miembro_rol', 'miembros_negocio',
            new.negocio_id::text || ':' || new.usuario_id::text, v_entidad_email,
            jsonb_build_object(
                'rol_anterior', old.rol,
                'rol_nuevo', new.rol,
                'negocio_id', new.negocio_id
            )
        );
    end if;

    if new.activo is distinct from old.activo then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email,
            case when new.activo then 'miembro_reactivado' else 'miembro_baja' end,
            'miembros_negocio',
            new.negocio_id::text || ':' || new.usuario_id::text, v_entidad_email,
            jsonb_build_object(
                'rol', new.rol,
                'negocio_id', new.negocio_id,
                'activo', new.activo
            )
        );
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_audit_miembros_negocio on public.miembros_negocio;
create trigger trg_audit_miembros_negocio
    after insert or update or delete on public.miembros_negocio
    for each row execute function public.audit_miembros_negocio();

-- ----------------------------------------------------------------------------
-- 4. Solicitudes de acceso (leads): alta, estado y conversión.
-- ----------------------------------------------------------------------------
create or replace function public.audit_solicitudes_acceso()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_actor_email text;
    v_entidad_email text;
begin
    select email into v_actor_email from auth.users where id = auth.uid();

    if tg_op = 'INSERT' then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'lead_alta', 'solicitudes_acceso', new.id::text, null,
            jsonb_build_object(
                'rubro', new.rubro,
                'equipo', new.equipo,
                'origen', new.origen,
                'estado', new.estado
            )
        );
        return new;
    end if;

    if new.user_id is not null and old.user_id is null then
        select email into v_entidad_email from auth.users where id = new.user_id;
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'lead_convertido', 'solicitudes_acceso',
            new.id::text, v_entidad_email,
            jsonb_build_object('estado', new.estado)
        );
    end if;

    if new.estado is distinct from old.estado then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'lead_estado', 'solicitudes_acceso',
            new.id::text, null,
            jsonb_build_object(
                'estado_anterior', old.estado,
                'estado_nuevo', new.estado
            )
        );
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_audit_solicitudes_acceso on public.solicitudes_acceso;
create trigger trg_audit_solicitudes_acceso
    after insert or update on public.solicitudes_acceso
    for each row execute function public.audit_solicitudes_acceso();

-- ----------------------------------------------------------------------------
-- 5. Novedades del Superadmin (una sola consulta, cacheada en el navegador).
-- ----------------------------------------------------------------------------
create or replace function public.admin_novedades(p_dias integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias  integer := greatest(1, least(coalesce(p_dias, 7), 365));
    v_desde timestamptz := timezone('utc', now()) - make_interval(days => v_dias);
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'negocios', (
            select count(*) from public.negocios n where n.creado_en >= v_desde
        ),
        'usuarios', (
            select count(*)
              from public.audit_log a
             where a.accion = 'usuario_alta'
               and a.creado_en >= v_desde
        ),
        'empleadas', (
            select count(*)
              from public.miembros_negocio m
             where m.rol = 'empleado'
               and m.activo
               and m.creado_en >= v_desde
        ),
        'revendedoras', (
            select count(*)
              from public.miembros_negocio m
             where m.rol = 'revendedor'
               and m.activo
               and m.creado_en >= v_desde
        ),
        'leads_nuevos', (
            select count(*)
              from public.solicitudes_acceso s
             where s.creado_en >= v_desde
        ),
        'leads_pendientes', (
            select count(*)
              from public.solicitudes_acceso s
             where s.estado = 'nuevo'
        ),
        'leads_convertidos', (
            select count(*)
              from public.solicitudes_acceso s
             where s.estado = 'convertido'
               and s.actualizado_en >= v_desde
        ),
        'ultimos', (
            select coalesce(
                       jsonb_agg(
                           jsonb_build_object(
                               'id', u.id,
                               'accion', u.accion,
                               'entidad_email', u.entidad_email,
                               'creado_en', u.creado_en
                           )
                           order by u.creado_en desc, u.id desc
                       ),
                       '[]'::jsonb
                   )
              from (
                  select a.id, a.accion, a.entidad_email, a.creado_en
                    from public.audit_log a
                   order by a.creado_en desc, a.id desc
                   limit 5
              ) u
        )
    );
end;
$fn$;

revoke all on function public.admin_novedades(integer) from public;
grant execute on function public.admin_novedades(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Auditoría paginada por cursor (id descendente).
-- ----------------------------------------------------------------------------
create or replace function public.admin_auditoria(
    p_accion   text default null,
    p_texto    text default null,
    p_limit    integer default 50,
    p_antes_de bigint default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit  integer := greatest(1, least(coalesce(p_limit, 50), 100));
    v_texto  text := nullif(
        regexp_replace(coalesce(p_texto, ''), '[%_(),*''";]', '', 'g'),
        ''
    );
    v_hay    boolean;
    v_filas  jsonb;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select count(*) > v_limit
      into v_hay
      from (
          select a.id
            from public.audit_log a
           where (p_accion is null or p_accion = '' or a.accion = p_accion)
             and (p_antes_de is null or a.id < p_antes_de)
             and (
                 v_texto is null
                 or a.entidad_email ilike v_texto || '%'
                 or a.actor_email ilike v_texto || '%'
                 or a.accion ilike v_texto || '%'
                 or a.entidad ilike v_texto || '%'
             )
           order by a.id desc
           limit v_limit + 1
      ) x;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', t.id,
                       'creado_en', t.creado_en,
                       'actor_email', t.actor_email,
                       'accion', t.accion,
                       'entidad', t.entidad,
                       'entidad_email', t.entidad_email,
                       'app_id', t.app_id,
                       'detalle', t.detalle
                   )
                   order by t.id desc
               ),
               '[]'::jsonb
           )
      into v_filas
      from (
          select a.id, a.creado_en, a.actor_email, a.accion, a.entidad,
                 a.entidad_email, a.app_id, a.detalle
            from public.audit_log a
           where (p_accion is null or p_accion = '' or a.accion = p_accion)
             and (p_antes_de is null or a.id < p_antes_de)
             and (
                 v_texto is null
                 or a.entidad_email ilike v_texto || '%'
                 or a.actor_email ilike v_texto || '%'
                 or a.accion ilike v_texto || '%'
                 or a.entidad ilike v_texto || '%'
             )
           order by a.id desc
           limit v_limit
      ) t;

    return jsonb_build_object('ok', true, 'eventos', v_filas, 'hay_mas', v_hay);
end;
$fn$;

revoke all on function public.admin_auditoria(text, text, integer, bigint) from public;
grant execute on function public.admin_auditoria(text, text, integer, bigint) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Resumen de cuenta v2 (sin depender de public.usuarios).
-- ----------------------------------------------------------------------------
create or replace function public.resumen_cuenta(target uuid, motivo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_resultado      jsonb;
    v_email          text;
    v_creado         timestamptz;
    v_nombre         text;
    v_negocio_id     uuid;
    v_negocio_nombre text;
    v_rol            text;
begin
    if not public.es_superadmin() then
        raise exception 'Solo un superadmin puede ver el resumen de una cuenta'
            using errcode = '42501';
    end if;

    if motivo is null or length(btrim(motivo)) < 3 then
        raise exception 'Indicá un motivo (mínimo 3 caracteres) para ver esta cuenta'
            using errcode = '22023';
    end if;

    select u.email, u.created_at
      into v_email, v_creado
      from auth.users u
     where u.id = target;

    if v_email is null then
        raise exception 'No encontramos esa cuenta' using errcode = 'P0002';
    end if;

    select p.nombre into v_nombre
      from public.profiles p
     where p.id = target;

    select n.id, n.nombre_negocio
      into v_negocio_id, v_negocio_nombre
      from public.negocios n
     where n.dueno_id = target
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is not null then
        v_rol := 'admin';
    else
        select m.negocio_id, n.nombre_negocio, m.rol
          into v_negocio_id, v_negocio_nombre, v_rol
          from public.miembros_negocio m
          join public.negocios n on n.id = m.negocio_id
         where m.usuario_id = target
           and m.activo
         order by m.creado_en, m.id
         limit 1;
    end if;

    select jsonb_build_object(
        'user_id', target,
        'email', v_email,
        'nombre', coalesce(
            nullif(btrim(v_nombre), ''),
            nullif(split_part(v_email, '@', 1), '')
        ),
        'negocio_nombre', v_negocio_nombre,
        'rol', v_rol,
        'app_id', null,
        'creado_en', v_creado,
        'clientes', (
            select count(*) from public.clientes c where c.negocio_id = v_negocio_id
        ),
        'productos', (
            select count(*) from public.productos p where p.negocio_id = v_negocio_id
        ),
        'ventas', (
            select count(*) from public.ventas v where v.negocio_id = v_negocio_id
        ),
        'cuotas', (
            select count(*) from public.cuotas q where q.negocio_id = v_negocio_id
        ),
        'pagos', (
            select count(*) from public.pagos g where g.negocio_id = v_negocio_id
        ),
        'cierres', (
            select count(*) from public.cash_closures cc where cc.negocio_id = v_negocio_id
        )
    ) into v_resultado;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
    ) values (
        auth.uid(),
        (select email from auth.users where id = auth.uid()),
        'soporte_ver_cuenta',
        'usuarios',
        target::text,
        v_email,
        jsonb_build_object('motivo', btrim(motivo))
    );

    return v_resultado;
end;
$fn$;

revoke all on function public.resumen_cuenta(uuid, text) from public;
grant execute on function public.resumen_cuenta(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Purga manual de auditoría (365 días por defecto; nunca automática).
-- ----------------------------------------------------------------------------
create or replace function public.purgar_auditoria(p_dias integer default 365)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias     integer := greatest(90, least(coalesce(p_dias, 365), 3650));
    v_borrados integer;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    delete from public.audit_log a
     where a.creado_en < timezone('utc', now()) - make_interval(days => v_dias);

    get diagnostics v_borrados = row_count;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'borrados', v_borrados
    );
end;
$fn$;

revoke all on function public.purgar_auditoria(integer) from public;
grant execute on function public.purgar_auditoria(integer) to authenticated;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 10 - RLS reproducible para public.usuarios (Tanda 2 C4)
-- Archivo origen: supabase/migrations/20270141000000_hardening_usuarios_rls.sql
-- ============================================================================
-- ============================================================================
-- Tanda 2 · C4 — RLS reproducible para public.usuarios
--
-- La tabla es legacy y no estaba definida en las migraciones del repo. Esta
-- migración:
--   - completa columnas faltantes sin borrar datos;
--   - activa RLS;
--   - deja 4 políticas: leer lo propio, leer todo como superadmin,
--     autoalta como usuario común y actualización solo superadmin;
--   - niega DELETE a clientes.
--
-- Antes de aplicar en producción, correr C4.0 para confirmar columnas,
-- duplicados, huérfanos y nombres de políticas existentes.
-- ============================================================================

begin;

create table if not exists public.usuarios (
    user_id          uuid primary key references auth.users(id) on delete cascade,
    email            text,
    nombre           text,
    negocio_nombre   text,
    telefono         text,
    rol              text not null default 'user',
    app_id           uuid,
    creado_en        timestamptz not null default now(),
    actualizado_en   timestamptz not null default now()
);

alter table public.usuarios
    add column if not exists email text,
    add column if not exists nombre text,
    add column if not exists negocio_nombre text,
    add column if not exists telefono text,
    add column if not exists rol text default 'user',
    add column if not exists app_id uuid,
    add column if not exists creado_en timestamptz default now(),
    add column if not exists actualizado_en timestamptz default now();

-- Falla temprano y con un mensaje claro si la tabla legacy está inconsistente.
do $usuarios_check$
begin
    if exists (select 1 from public.usuarios where user_id is null) then
        raise exception 'public.usuarios tiene filas con user_id NULL; limpiar antes de aplicar RLS';
    end if;

    if exists (
        select 1
          from public.usuarios
         group by user_id
        having count(*) > 1
    ) then
        raise exception 'public.usuarios tiene user_id duplicados; limpiar antes de aplicar RLS';
    end if;
end
$usuarios_check$;

create unique index if not exists usuarios_user_id_key
    on public.usuarios (user_id);

alter table public.usuarios enable row level security;

revoke all on public.usuarios from anon, public;
revoke delete on public.usuarios from authenticated;
grant select, insert, update on public.usuarios to authenticated;

-- Se reemplazan todas las políticas conocidas para que no quede una permisiva
-- vieja sumando por OR.
do $usuarios_policies$
declare
    v_policy record;
begin
    for v_policy in
        select policyname
          from pg_policies
         where schemaname = 'public'
           and tablename = 'usuarios'
    loop
        execute format('drop policy %I on public.usuarios', v_policy.policyname);
    end loop;
end
$usuarios_policies$;

create policy usuarios_select_propio
    on public.usuarios
    for select
    to authenticated
    using (user_id = auth.uid());

create policy usuarios_select_super
    on public.usuarios
    for select
    to authenticated
    using (public.es_superadmin());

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
    using (public.es_superadmin())
    with check (public.es_superadmin());

-- El rol se valida sin bloquear la migración si hay datos legacy inválidos.
-- Después de limpiar esos datos, ejecutar:
--   alter table public.usuarios validate constraint usuarios_rol_valido;
alter table public.usuarios
    drop constraint if exists usuarios_rol_valido;

alter table public.usuarios
    add constraint usuarios_rol_valido
    check (rol in ('superadmin', 'admin', 'user'))
    not valid;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 11 - PIN de seguridad y limite de intentos (Tanda 2 C1/A7) - search_path corregido
-- Archivo origen: supabase/migrations/20270141010000_pin_hardening.sql
-- ============================================================================
-- ============================================================================
-- Tanda 2 · C1/A7 — PIN de seguridad y límite de intentos
--
-- - Agrega `pin_intentos` (sin acceso directo para clientes).
-- - Bloquea 15 minutos después de 5 intentos fallidos.
-- - Reinicia el contador al acertar o al cambiar el PIN.
-- - Restringe la lectura directa de `negocios.pin_seguridad` y
--   `negocios.pin_contabilidad`; los RPC SECURITY DEFINER siguen funcionando.
--
-- No elimina `pin_contabilidad` en esta pasada: queda para una migración
-- posterior, después de backup y verificación.
-- ============================================================================

begin;

create table if not exists public.pin_intentos (
  negocio_id      uuid not null references public.negocios(id) on delete cascade,
  usuario_id      uuid not null references auth.users(id) on delete cascade,
  intentos        integer not null default 0,
  bloqueado_hasta timestamptz,
  actualizado_en  timestamptz not null default now(),
  primary key (negocio_id, usuario_id)
);

alter table public.pin_intentos enable row level security;
revoke all on public.pin_intentos from public, anon, authenticated;

comment on table public.pin_intentos is
  'Intentos fallidos de PIN por negocio y administradora; solo accesible por RPC SECURITY DEFINER.';

create or replace function public.verificar_pin_seguridad(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $fn$
declare
    v_self            uuid := auth.uid();
    v_negocio         uuid;
    v_hash            text;
    v_pin             text := btrim(coalesce(p_pin, ''));
    v_intentos        integer := 0;
    v_bloqueado_hasta timestamptz;
    v_restantes       integer;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select n.id, n.pin_seguridad
      into v_negocio, v_hash
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo
     order by n.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if v_hash is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_pin');
    end if;

    if v_pin !~ '^[0-9]{4,6}$' then
        return jsonb_build_object('ok', false, 'motivo', 'pin_invalido');
    end if;

    -- Fila única por negocio/admin. El FOR UPDATE serializa intentos concurrentes.
    insert into public.pin_intentos (negocio_id, usuario_id, intentos, actualizado_en)
    values (v_negocio, v_self, 0, now())
    on conflict (negocio_id, usuario_id) do nothing;

    select intentos, bloqueado_hasta
      into v_intentos, v_bloqueado_hasta
      from public.pin_intentos
     where negocio_id = v_negocio
       and usuario_id = v_self
       for update;

    if v_bloqueado_hasta is not null and v_bloqueado_hasta > now() then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'pin_bloqueado',
            'valido', false,
            'reintentar_en_segundos', greatest(
                1,
                ceil(extract(epoch from (v_bloqueado_hasta - now())))::integer
            )
        );
    end if;

    if v_bloqueado_hasta is not null and v_bloqueado_hasta <= now() then
        v_intentos := 0;
        update public.pin_intentos
           set intentos = 0,
               bloqueado_hasta = null,
               actualizado_en = now()
         where negocio_id = v_negocio
           and usuario_id = v_self;
    end if;

    if crypt(v_pin, v_hash) = v_hash then
        delete from public.pin_intentos
         where negocio_id = v_negocio
           and usuario_id = v_self;
        return jsonb_build_object('ok', true, 'valido', true);
    end if;

    v_intentos := coalesce(v_intentos, 0) + 1;

    if v_intentos >= 5 then
        v_bloqueado_hasta := now() + interval '15 minutes';
        update public.pin_intentos
           set intentos = v_intentos,
               bloqueado_hasta = v_bloqueado_hasta,
               actualizado_en = now()
         where negocio_id = v_negocio
           and usuario_id = v_self;

        return jsonb_build_object(
            'ok', false,
            'motivo', 'pin_bloqueado',
            'valido', false,
            'reintentar_en_segundos', 900
        );
    end if;

    update public.pin_intentos
       set intentos = v_intentos,
           bloqueado_hasta = null,
           actualizado_en = now()
     where negocio_id = v_negocio
       and usuario_id = v_self;

    v_restantes := greatest(0, 5 - v_intentos);
    return jsonb_build_object(
        'ok', false,
        'motivo', 'pin_incorrecto',
        'valido', false,
        'restantes', v_restantes
    );
end;
$fn$;

create or replace function public.actualizar_pin_seguridad(p_nuevo_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $fn$
declare
    v_self   uuid := auth.uid();
    v_negocio uuid;
    v_pin    text := btrim(coalesce(p_nuevo_pin, ''));
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if v_pin !~ '^[0-9]{4,6}$' then
        return jsonb_build_object('ok', false, 'motivo', 'pin_invalido');
    end if;

    select n.id into v_negocio
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo
     order by n.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    update public.negocios
       set pin_seguridad = crypt(v_pin, gen_salt('bf')),
           actualizado_en = timezone('utc'::text, now())
     where id = v_negocio;

    delete from public.pin_intentos
     where negocio_id = v_negocio
       and usuario_id = v_self;

    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.verificar_pin_seguridad(text) from public;
revoke all on function public.verificar_pin_seguridad(text) from anon;
grant execute on function public.verificar_pin_seguridad(text) to authenticated;

revoke all on function public.actualizar_pin_seguridad(text) from public;
revoke all on function public.actualizar_pin_seguridad(text) from anon;
grant execute on function public.actualizar_pin_seguridad(text) to authenticated;

-- El cliente ya no puede leer directamente las columnas del PIN. Se conceden
-- solo las columnas seguras de `negocios`; las RPC SECURITY DEFINER conservan
-- acceso completo como propietarias de la tabla.
revoke select on public.negocios from public, anon, authenticated;

do $grants$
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
$grants$;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 12 - RLS real para eventos promocionales (Tanda 2 A1)
-- Archivo origen: supabase/migrations/20270141020000_eventos_rls.sql
-- ============================================================================
-- ============================================================================
-- Tanda 2 · A1 — RLS real para eventos promocionales
--
-- Las políticas anteriores usaban auth.role() como si devolviera el rol de
-- negocio (admin/empleado). En Supabase devuelve el rol PostgreSQL/JWT
-- (authenticated/anon), por lo que nunca autorizaban al personal real.
--
-- Se reemplazan por:
--   - admin: CRUD completo;
--   - empleado: lectura, alta de borradores y edición de borradores;
--   - sin DELETE para empleados.
-- ============================================================================

begin;

alter table public.eventos_promocionales enable row level security;
alter table public.evento_productos enable row level security;

revoke all on public.eventos_promocionales from public, anon;
revoke all on public.evento_productos from public, anon;
grant select, insert, update, delete on public.eventos_promocionales to authenticated;
grant select, insert, update, delete on public.evento_productos to authenticated;

do $eventos_policies$
declare
    v_policy record;
begin
    for v_policy in
        select tablename, policyname
          from pg_policies
         where schemaname = 'public'
           and tablename in ('eventos_promocionales', 'evento_productos')
    loop
        execute format(
            'drop policy %I on public.%I',
            v_policy.policyname,
            v_policy.tablename
        );
    end loop;
end
$eventos_policies$;

create policy eventos_admin_all
    on public.eventos_promocionales
    for all
    to authenticated
    using (public.es_admin_negocio(negocio_id))
    with check (public.es_admin_negocio(negocio_id));

create policy eventos_empleado_select
    on public.eventos_promocionales
    for select
    to authenticated
    using (public.rol_en_negocio(negocio_id) = 'empleado');

create policy eventos_empleado_insert
    on public.eventos_promocionales
    for insert
    to authenticated
    with check (
        public.rol_en_negocio(negocio_id) = 'empleado'
        and activo = false
        and aprobado = false
    );

create policy eventos_empleado_update
    on public.eventos_promocionales
    for update
    to authenticated
    using (
        public.rol_en_negocio(negocio_id) = 'empleado'
        and activo = false
        and aprobado = false
    )
    with check (
        public.rol_en_negocio(negocio_id) = 'empleado'
        and activo = false
        and aprobado = false
    );

create policy evento_productos_admin_all
    on public.evento_productos
    for all
    to authenticated
    using (
        exists (
            select 1
              from public.eventos_promocionales e
             where e.id = evento_productos.evento_id
               and public.es_admin_negocio(e.negocio_id)
        )
    )
    with check (
        exists (
            select 1
              from public.eventos_promocionales e
             where e.id = evento_productos.evento_id
               and public.es_admin_negocio(e.negocio_id)
        )
    );

create policy evento_productos_empleado_select
    on public.evento_productos
    for select
    to authenticated
    using (
        exists (
            select 1
              from public.eventos_promocionales e
             where e.id = evento_productos.evento_id
               and public.rol_en_negocio(e.negocio_id) = 'empleado'
        )
    );

create policy evento_productos_empleado_insert
    on public.evento_productos
    for insert
    to authenticated
    with check (
        exists (
            select 1
              from public.eventos_promocionales e
             where e.id = evento_productos.evento_id
               and public.rol_en_negocio(e.negocio_id) = 'empleado'
               and e.activo = false
               and e.aprobado = false
        )
    );

create policy evento_productos_empleado_update
    on public.evento_productos
    for update
    to authenticated
    using (
        exists (
            select 1
              from public.eventos_promocionales e
             where e.id = evento_productos.evento_id
               and public.rol_en_negocio(e.negocio_id) = 'empleado'
               and e.activo = false
               and e.aprobado = false
        )
    )
    with check (
        exists (
            select 1
              from public.eventos_promocionales e
             where e.id = evento_productos.evento_id
               and public.rol_en_negocio(e.negocio_id) = 'empleado'
               and e.activo = false
               and e.aprobado = false
        )
    );

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 13 - search_path fijo en handle_new_user (Tanda 2 A6)
-- Archivo origen: supabase/migrations/20270141030000_hardening_search_path.sql
-- ============================================================================
-- ============================================================================
-- Tanda 2 · A6 — search_path fijo en handle_new_user
--
-- La función trigger se ejecuta con SECURITY DEFINER en cada alta de
-- auth.users. Sin search_path fijo puede resolver objetos de un esquema no
-- confiable. Se fija public + pg_temp.
-- ============================================================================

begin;

alter function public.handle_new_user()
    set search_path = public, pg_temp;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 14 - Bootstrap seguro de superadmin (Tanda 2 C2)
-- Archivo origen: supabase/migrations/20270141040000_superadmin_bootstrap.sql
-- ============================================================================
-- ============================================================================
-- Tanda 2 · C2 — Bootstrap seguro de superadmin
--
-- `reclamar_superadmin()` deja de ser un auto-reclamo abierto. Solo una cuenta
-- cuyo email coincida con la allowlist de `superadmin_bootstrap` puede
-- reclamar el primer superadmin, y solo mientras no exista uno.
--
-- Después de aplicar esta migración, insertar manualmente el email autorizado:
--   insert into public.superadmin_bootstrap (id, email)
--   values (true, 'duena@ejemplo.com')
--   on conflict (id) do update set email = excluded.email;
--
-- La tabla no tiene grants ni políticas para clientes.
-- ============================================================================

begin;

create table if not exists public.superadmin_bootstrap (
    id boolean primary key default true check (id = true),
    email text not null,
    actualizado_en timestamptz not null default now()
);

alter table public.superadmin_bootstrap enable row level security;
revoke all on public.superadmin_bootstrap from public, anon, authenticated;

comment on table public.superadmin_bootstrap is
  'Allowlist de bootstrap para reclamar el primer superadmin. Solo se modifica desde SQL Editor.';

create or replace function public.reclamar_superadmin()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid              uuid := auth.uid();
    v_email_actor      text;
    v_email_permitido  text;
    v_email_db         text;
    v_existe           boolean;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    -- Serializa dos reclamos simultáneos.
    perform pg_advisory_xact_lock(74219);

    select lower(btrim(email))
      into v_email_permitido
      from public.superadmin_bootstrap
     where id = true;

    if v_email_permitido is null then
        return jsonb_build_object('ok', false, 'motivo', 'bootstrap_no_configurado');
    end if;

    v_email_actor := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
    if v_email_actor = '' or v_email_actor <> v_email_permitido then
        return jsonb_build_object('ok', false, 'motivo', 'bootstrap_no_autorizado');
    end if;

    select exists (
        select 1
          from public.usuarios
         where rol = 'superadmin'
    ) into v_existe;

    if v_existe then
        return jsonb_build_object('ok', false, 'motivo', 'ya_existe_superadmin');
    end if;

    select email into v_email_db
      from auth.users
     where id = v_uid;

    insert into public.usuarios (user_id, email, nombre, rol)
    values (v_uid, coalesce(v_email_db, v_email_actor), null, 'superadmin')
    on conflict (user_id) do update
        set rol = 'superadmin',
            actualizado_en = now();

    return jsonb_build_object('ok', true, 'motivo', 'reclamado');
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

revoke all on function public.reclamar_superadmin() from public;
revoke all on function public.reclamar_superadmin() from anon;
grant execute on function public.reclamar_superadmin() to authenticated;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 15 - audit_negocios: salida temprana en UPDATE sin cambios (F99)
-- Archivo origen: supabase/migrations/20270141060000_audit_negocios_early_return.sql
-- ============================================================================
-- ============================================================================
-- FASE 99 — audit_negocios: salida temprana en UPDATE sin cambios auditables
-- ============================================================================
-- Problema: `trg_audit_negocios` corre en cada INSERT/UPDATE de `negocios` y,
-- antes de mirar si cambió algo, hacía dos `select` a `auth.users` (actor y
-- dueño). Guardar la identidad del negocio ya cuesta 2 lecturas extra aunque
-- no se registre ningún evento.
--
-- Esta migración reemplaza la función con una salida temprana: si es UPDATE y
-- ni `moneda` ni `nombre_negocio` cambiaron, no lee `auth.users` ni escribe.
--
-- Aditivo e idempotente: `create or replace function`, sin tocar datos ni el
-- trigger (que ya apunta a esta función).
-- ============================================================================

begin;

create or replace function public.audit_negocios()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_actor_email text;
    v_dueno_email text;
begin
    -- Salida temprana: UPDATE sin cambios auditables.
    if tg_op = 'UPDATE'
       and new.moneda is not distinct from old.moneda
       and new.nombre_negocio is not distinct from old.nombre_negocio then
        return new;
    end if;

    select email into v_actor_email from auth.users where id = auth.uid();
    select email into v_dueno_email from auth.users where id = new.dueno_id;

    if tg_op = 'INSERT' then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'negocio_alta', 'negocios', new.id::text, v_dueno_email,
            jsonb_build_object(
                'slug', new.slug,
                'moneda', new.moneda,
                'moneda_confirmada', new.moneda_confirmada_en is not null
            )
        );
        return new;
    end if;

    if new.moneda is distinct from old.moneda then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'negocio_moneda', 'negocios', new.id::text, v_dueno_email,
            jsonb_build_object(
                'moneda_anterior', old.moneda,
                'moneda_nueva', new.moneda
            )
        );
    end if;

    if new.nombre_negocio is distinct from old.nombre_negocio then
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, entidad_email, detalle
        ) values (
            auth.uid(), v_actor_email, 'negocio_renombrado', 'negocios', new.id::text, v_dueno_email,
            jsonb_build_object(
                'nombre_anterior', old.nombre_negocio,
                'nombre_nuevo', new.nombre_negocio
            )
        );
    end if;

    return new;
end;
$fn$;

commit;


-- ============================================================================
-- ANEXO - PUNTOS SENSIBLES Y VARIANTE SEGURA
-- ============================================================================
-- 1) public.cash_closures (caja) - PARTE 9 (F88)
--    La funcion public.resumen_cuenta(uuid, text) incluye:
--        'cierres', (select count(*) from public.cash_closures cc
--                     where cc.negocio_id = v_negocio_id)
--    Es SOLO LECTURA. No modifica la tabla ni sus politicas.
--
--    Variante segura (si se prefiere no leer caja desde soporte), reemplazar
--    ese bloque por un cero:
--        'cierres', 0
--    El panel seguira funcionando; solo muestra 0 cierres.
--
-- 2) public.gastos
--    NO se toca en este bloque. La unica migracion que crea/define gastos es
--    20261224000000_gastos_proveedores.sql (Fase 47) y quedo fuera de los
--    bloques de operacion y seguridad a proposito.
--
-- 3) public.productos
--    Solo aparece en conteos de lectura dentro de RPCs de auditoria/notificacion.
--    No se alteran columnas, politicas ni triggers de productos en este bloque.
--    La ruta /productos y NuevoProductoModal.tsx no se tocan.
-- ============================================================================