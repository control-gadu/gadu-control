-- ============================================================================
-- GADU CONTROL - BLOQUE E - OPERACION / EQUIPO
-- ============================================================================
-- Contenido: Fases 28, 35, 36, 59, 66, 71, 84, 90, 92 y Tanda 2 C1.
-- Orden estricto de ejecucion (cada parte asume las anteriores).
-- Pegar COMPLETO en el SQL Editor de Supabase y ejecutar una sola vez.
--
-- Que habilita:
--   * Empleadas pueden crear/editar productos (RLS de servidor).
--   * Atribucion de ventas por link (?ref=) y referidos.
--   * Comisiones, rendimiento y liquidaciones de revendedoras.
--   * Gestion de la duenia: proveedores, presupuestos de inversion y sus pagos.
--   * Reprogramacion de cuotas con historial de acuerdos.
--   * Estado y notas de las solicitudes de acceso (superadmin).
--   * Devoluciones trazables de ventas y tenencia/consignacion de stock.
--   * Endurecimiento RLS de devoluciones, venta_items y tenencia.
--
-- ZONAS PROTEGIDAS - LEER ANTES DE EJECUTAR
--   gastos, cash_closures (caja) y balance NO se tocan en este bloque.
--   La migracion 20261224000000_gastos_proveedores (F47) quedo EXCLUIDA a
--   proposito: es la que crea public.gastos. Ver el ANEXO al final.
--   Tampoco se toca src/db/syncEngine.ts, la ruta /productos ni
--   NuevoProductoModal.tsx.
--
-- Idempotente: CREATE TABLE/INDEX IF NOT EXISTS, ADD COLUMN IF NOT EXISTS,
-- CREATE OR REPLACE FUNCTION, DROP POLICY/TRIGGER IF EXISTS.
-- ============================================================================

-- ============================================================================
-- PARTE 1 - RLS de productos para empleadas (F28) - OPCIONAL: solo permisos de servidor, no toca la UI /productos
-- Archivo origen: supabase/migrations/20261215000000_productos_empleados.sql
-- ============================================================================
-- ============================================================================
-- FASE 28 — PRODUCTOS PARA EMPLEADAS
-- ============================================================================
-- La política de UPDATE ya existía. Faltaba INSERT para que la empleada pueda
-- crear productos desde la app (el sync usa `upsert`, que necesita INSERT).
-- ============================================================================

begin;

drop policy if exists mt_productos_insert_empleado on public.productos;
create policy mt_productos_insert_empleado on public.productos
    for insert
    with check (public.rol_en_negocio(negocio_id) = 'empleado');

drop policy if exists mt_productos_update_empleado on public.productos;
create policy mt_productos_update_empleado on public.productos
    for update
    using (public.rol_en_negocio(negocio_id) = 'empleado')
    with check (public.rol_en_negocio(negocio_id) = 'empleado');

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 2 - Atribucion de ventas y referidos (F35): ventas.origen/ref + helpers
-- Archivo origen: supabase/migrations/20261217000000_referidos.sql
-- ============================================================================
-- ============================================================================
-- FASE 35 — ATRIBUCIÓN DE VENTAS Y REFERIDOS
-- ============================================================================
-- Cada venta guarda quién la cargó. El catálogo público puede resolver el
-- WhatsApp de la revendedora que compartió el link.
-- ============================================================================

begin;

alter table public.ventas
    add column if not exists creado_por uuid;

update public.ventas
   set creado_por = user_id
 where creado_por is null;

alter table public.ventas
    alter column creado_por set default auth.uid();

create index if not exists idx_ventas_negocio_creado_por
    on public.ventas (negocio_id, creado_por);

comment on column public.ventas.creado_por is
    'Cuenta que cargó la venta (dueña, empleada o revendedora).';

-- ----------------------------------------------------------------------------
-- Teléfono público de la revendedora/vendedora de un negocio.
-- Devuelve NULL si no es miembro activo del negocio o no tiene teléfono.
-- ----------------------------------------------------------------------------
create or replace function public.obtener_telefono_vendedor(
    p_slug text,
    p_ref uuid
)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce(p.telefono, u.telefono)
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = p_ref
       and m.activo = true
      left join public.profiles p on p.id = p_ref
      left join lateral (
          select u.telefono
            from public.usuarios u
           where u.user_id = p_ref
           order by u.creado_en, u.id
           limit 1
      ) u on true
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
       and p_ref is not null
     limit 1
$fn$;

-- Nombre visible para el saludo de WhatsApp.
create or replace function public.obtener_nombre_vendedor(
    p_slug text,
    p_ref uuid
)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce(
               nullif(btrim(p.nombre), ''),
               nullif(btrim(u.nombre), ''),
               nullif(split_part(coalesce(u.email, ''), '@', 1), '')
           )
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = p_ref
       and m.activo = true
      left join public.profiles p on p.id = p_ref
      left join lateral (
          select u.nombre, u.email
            from public.usuarios u
           where u.user_id = p_ref
           order by u.creado_en, u.id
           limit 1
      ) u on true
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
       and p_ref is not null
     limit 1
$fn$;

revoke all on function public.obtener_telefono_vendedor(text, uuid) from public;
revoke all on function public.obtener_nombre_vendedor(text, uuid) from public;

grant execute on function public.obtener_telefono_vendedor(text, uuid) to anon, authenticated;
grant execute on function public.obtener_nombre_vendedor(text, uuid) to anon, authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 3 - Comisiones y liquidaciones de revendedoras (F36)
-- Archivo origen: supabase/migrations/20261218000000_comisiones.sql
-- ============================================================================
-- ============================================================================
-- FASE 36 — COMISIONES Y LIQUIDACIONES DE REVENDEDORAS
-- ============================================================================
-- Regla: la clienta paga a la revendedora; ella retiene su comisión y
-- transfiere el neto a la dueña. Todo se calcula sobre ventas.creado_por.
-- ============================================================================

begin;

alter table public.miembros_negocio
    add column if not exists porcentaje_comision numeric(5, 2) not null default 0;

do $chk$
begin
    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.miembros_negocio'::regclass
           and conname = 'miembros_comision_valida'
    ) then
        alter table public.miembros_negocio
            add constraint miembros_comision_valida
            check (porcentaje_comision >= 0 and porcentaje_comision <= 100)
            not valid;
    end if;
end;
$chk$;

create table if not exists public.liquidaciones_revendedoras (
    id uuid primary key default gen_random_uuid(),
    negocio_id uuid not null references public.negocios(id) on delete cascade,
    revendedora_id uuid not null,
    monto_pagado_a_duena numeric(12, 2) not null check (monto_pagado_a_duena > 0),
    fecha timestamptz not null default timezone('utc'::text, now()),
    notas text,
    creado_por uuid not null default auth.uid()
);

create index if not exists idx_liquidaciones_revendedora
    on public.liquidaciones_revendedoras (negocio_id, revendedora_id, fecha desc);

alter table public.liquidaciones_revendedoras enable row level security;

drop policy if exists lr_select_admin_o_rev on public.liquidaciones_revendedoras;
create policy lr_select_admin_o_rev on public.liquidaciones_revendedoras
    for select using (
        public.es_superadmin()
        or public.es_admin_negocio(negocio_id)
        or revendedora_id = auth.uid()
    );

drop policy if exists lr_insert_admin on public.liquidaciones_revendedoras;
create policy lr_insert_admin on public.liquidaciones_revendedoras
    for insert with check (public.es_admin_negocio(negocio_id));

-- ----------------------------------------------------------------------------
-- Rendimiento de una revendedora.
-- ----------------------------------------------------------------------------
create or replace function public.calcular_rendimiento_revendedora(
    p_revendedora_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_pct numeric(5,2) := 0;
    v_nombre text;
    v_email text;
    v_total numeric(12,2) := 0;
    v_comision numeric(12,2) := 0;
    v_neto numeric(12,2) := 0;
    v_pagado numeric(12,2) := 0;
    v_pendiente numeric(12,2) := 0;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id, m.porcentaje_comision
      into v_negocio, v_pct
      from public.miembros_negocio m
     where m.usuario_id = p_revendedora_id
       and m.rol = 'revendedor'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_revendedora');
    end if;

    if v_self <> p_revendedora_id
       and not public.es_admin_negocio(v_negocio)
       and not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    select coalesce(sum(v.total), 0)
      into v_total
      from public.ventas v
     where v.negocio_id = v_negocio
       and v.creado_por = p_revendedora_id
       and coalesce(v.estado, 'activa') <> 'cancelada';

    select coalesce(sum(l.monto_pagado_a_duena), 0)
      into v_pagado
      from public.liquidaciones_revendedoras l
     where l.negocio_id = v_negocio
       and l.revendedora_id = p_revendedora_id;

    v_comision := round(v_total * coalesce(v_pct, 0) / 100, 2);
    v_neto := round(greatest(0, v_total - v_comision), 2);
    v_pendiente := round(greatest(0, v_neto - v_pagado), 2);

    select coalesce(nullif(btrim(p.nombre), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Revendedora'),
           u.email
      into v_nombre, v_email
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = p_revendedora_id;

    return jsonb_build_object(
        'ok', true,
        'revendedora_id', p_revendedora_id,
        'negocio_id', v_negocio,
        'nombre', coalesce(v_nombre, 'Revendedora'),
        'email', v_email,
        'porcentaje_comision', coalesce(v_pct, 0),
        'ventas_totales', v_total,
        'comision', v_comision,
        'monto_a_transferir', v_neto,
        'total_liquidado', v_pagado,
        'saldo_pendiente', v_pendiente
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Rendimiento de todas las revendedoras del negocio (solo dueña).
-- ----------------------------------------------------------------------------
create or replace function public.rendimiento_revendedoras()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_items jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion', 'revendedoras', '[]'::jsonb);
    end if;

    select m.negocio_id into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado', 'revendedoras', '[]'::jsonb);
    end if;

    select coalesce(jsonb_agg(
               public.calcular_rendimiento_revendedora(m.usuario_id)
               order by m.creado_en
           ), '[]'::jsonb)
      into v_items
      from public.miembros_negocio m
     where m.negocio_id = v_negocio
       and m.rol = 'revendedor'
       and m.activo = true;

    return jsonb_build_object('ok', true, 'revendedoras', v_items);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Registrar una transferencia de la revendedora a la dueña.
-- ----------------------------------------------------------------------------
create or replace function public.registrar_liquidacion_revendedora(
    p_revendedora_id uuid,
    p_monto numeric,
    p_notas text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_id uuid;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;
    if p_monto is null or p_monto <= 0 then
        return jsonb_build_object('ok', false, 'motivo', 'monto_invalido');
    end if;
    if not exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = p_revendedora_id
           and m.rol = 'revendedor'
           and m.activo = true
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_revendedora');
    end if;

    insert into public.liquidaciones_revendedoras
        (negocio_id, revendedora_id, monto_pagado_a_duena, notas, creado_por)
    values
        (v_negocio, p_revendedora_id, round(p_monto, 2), nullif(btrim(p_notas), ''), v_self)
    returning id into v_id;

    return jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Historial de liquidaciones de la revendedora logueada.
-- ----------------------------------------------------------------------------
create or replace function public.mis_liquidaciones_revendedora()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_items jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'liquidaciones', '[]'::jsonb);
    end if;

    select coalesce(jsonb_agg(
               jsonb_build_object(
                   'id', l.id,
                   'monto_pagado_a_duena', l.monto_pagado_a_duena,
                   'fecha', l.fecha,
                   'notas', l.notas
               )
               order by l.fecha desc
           ), '[]'::jsonb)
      into v_items
      from public.liquidaciones_revendedoras l
     where l.revendedora_id = v_self;

    return jsonb_build_object('ok', true, 'liquidaciones', v_items);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Actualizar comisión (solo admin del negocio).
-- ----------------------------------------------------------------------------
create or replace function public.actualizar_comision_revendedora(
    p_usuario_id uuid,
    p_porcentaje numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
begin
    if p_porcentaje is null or p_porcentaje < 0 or p_porcentaje > 100 then
        return jsonb_build_object('ok', false, 'motivo', 'porcentaje_invalido');
    end if;

    select m.negocio_id into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    update public.miembros_negocio m
       set porcentaje_comision = round(p_porcentaje, 2)
     where m.negocio_id = v_negocio
       and m.usuario_id = p_usuario_id
       and m.rol = 'revendedor';

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_revendedora');
    end if;

    return jsonb_build_object('ok', true, 'porcentaje_comision', round(p_porcentaje, 2));
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Comisiones por revendedora para la pantalla Mi equipo.
-- ----------------------------------------------------------------------------
create or replace function public.comisiones_equipo()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_items jsonb;
begin
    select m.negocio_id into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'comisiones', '[]'::jsonb);
    end if;

    select coalesce(jsonb_agg(
               jsonb_build_object(
                   'usuario_id', m.usuario_id,
                   'porcentaje_comision', m.porcentaje_comision
               )
           ), '[]'::jsonb)
      into v_items
      from public.miembros_negocio m
     where m.negocio_id = v_negocio
       and m.rol = 'revendedor'
       and m.activo = true;

    return jsonb_build_object('ok', true, 'comisiones', v_items);
end;
$fn$;

revoke all on function public.comisiones_equipo() from public;
grant execute on function public.comisiones_equipo() to authenticated;

revoke all on function public.calcular_rendimiento_revendedora(uuid) from public;
revoke all on function public.rendimiento_revendedoras() from public;
revoke all on function public.registrar_liquidacion_revendedora(uuid, numeric, text) from public;
revoke all on function public.mis_liquidaciones_revendedora() from public;
revoke all on function public.actualizar_comision_revendedora(uuid, numeric) from public;

grant execute on function public.calcular_rendimiento_revendedora(uuid) to authenticated;
grant execute on function public.rendimiento_revendedoras() to authenticated;
grant execute on function public.registrar_liquidacion_revendedora(uuid, numeric, text) to authenticated;
grant execute on function public.mis_liquidaciones_revendedora() to authenticated;
grant execute on function public.actualizar_comision_revendedora(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 4 - Cierre de auditoria A-Z (F59): RPCs de vendedor y rendimiento
-- Archivo origen: supabase/migrations/20261231000000_auditoria_rpc_comisiones.sql
-- ============================================================================
-- ============================================================================
-- FASE 59 — CIERRE DE AUDITORÍA A–Z (PRIVACIDAD + COMISIÓN POR LINK)
-- ============================================================================
-- A1 (privacidad): el teléfono de una empleada ya no se expone por las RPC
--    públicas. Sólo la revendedora tiene teléfono/nombre públicos. En
--    `catalogo_vendedor_json` se conserva el **nombre** de la empleada porque
--    es la referencia interna que viaja en el mensaje ("Link de: …"); el
--    teléfono queda en NULL. En las RPC históricas el nombre también se limita
--    a revendedoras (la empleada no es vendedora pública desde la Fase 54).
--
-- A4 (comisión): una venta cuenta para la revendedora si la cargó ella
--    (`creado_por`) **o** si llegó por su link (`origen_ref`), aunque la haya
--    cargado la dueña. No toca gastos, caja ni balance.
--
-- IDEMPOTENTE: create or replace. No borra datos.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- A1.1 — catalogo_vendedor_json: teléfono sólo si es revendedora
-- ----------------------------------------------------------------------------
create or replace function public.catalogo_vendedor_json(
    p_slug text,
    p_ref uuid
)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select jsonb_build_object(
        'nombre',   coalesce(
            nullif(btrim(p.nombre), ''),
            nullif(btrim(u.nombre), ''),
            nullif(split_part(coalesce(u.email, ''), '@', 1), '')
        ),
        'telefono', case
            when m.rol = 'revendedor' then coalesce(p.telefono, u.telefono)
            else null
        end,
        'rol',      m.rol::text
    )
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = p_ref
       and m.activo = true
      left join public.profiles p
        on p.id = p_ref
      left join lateral (
          select u.telefono, u.nombre, u.email
            from public.usuarios u
           where u.user_id = p_ref
           order by u.creado_en, u.id
           limit 1
      ) u on true
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
       and p_ref is not null
     limit 1
$fn$;

-- ----------------------------------------------------------------------------
-- A1.2 — RPC histórica: teléfono sólo para revendedoras
-- ----------------------------------------------------------------------------
create or replace function public.obtener_telefono_vendedor(
    p_slug text,
    p_ref uuid
)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select case
               when m.rol = 'revendedor' then coalesce(p.telefono, u.telefono)
               else null
           end
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = p_ref
       and m.activo = true
      left join public.profiles p on p.id = p_ref
      left join lateral (
          select u.telefono
            from public.usuarios u
           where u.user_id = p_ref
           order by u.creado_en, u.id
           limit 1
      ) u on true
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
       and p_ref is not null
     limit 1
$fn$;

-- ----------------------------------------------------------------------------
-- A1.3 — RPC histórica: nombre público sólo para revendedoras
-- ----------------------------------------------------------------------------
create or replace function public.obtener_nombre_vendedor(
    p_slug text,
    p_ref uuid
)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select case
               when m.rol = 'revendedor' then coalesce(
                   nullif(btrim(p.nombre), ''),
                   nullif(btrim(u.nombre), ''),
                   nullif(split_part(coalesce(u.email, ''), '@', 1), '')
               )
               else null
           end
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = p_ref
       and m.activo = true
      left join public.profiles p on p.id = p_ref
      left join lateral (
          select u.nombre, u.email
            from public.usuarios u
           where u.user_id = p_ref
           order by u.creado_en, u.id
           limit 1
      ) u on true
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
       and p_ref is not null
     limit 1
$fn$;

-- ----------------------------------------------------------------------------
-- A4 — Rendimiento: creado_por OR origen_ref de la revendedora
-- ----------------------------------------------------------------------------
create or replace function public.calcular_rendimiento_revendedora(
    p_revendedora_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_pct numeric(5,2) := 0;
    v_nombre text;
    v_email text;
    v_total numeric(12,2) := 0;
    v_comision numeric(12,2) := 0;
    v_neto numeric(12,2) := 0;
    v_pagado numeric(12,2) := 0;
    v_pendiente numeric(12,2) := 0;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id, m.porcentaje_comision
      into v_negocio, v_pct
      from public.miembros_negocio m
     where m.usuario_id = p_revendedora_id
       and m.rol = 'revendedor'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_revendedora');
    end if;

    if v_self <> p_revendedora_id
       and not public.es_admin_negocio(v_negocio)
       and not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    -- Fase 59 / A4: cuenta si la cargó ella o si la venta llegó por su link.
    select coalesce(sum(v.total), 0)
      into v_total
      from public.ventas v
     where v.negocio_id = v_negocio
       and (
           v.creado_por = p_revendedora_id
           or v.origen_ref = p_revendedora_id
       )
       and coalesce(v.estado, 'activa') <> 'cancelada';

    select coalesce(sum(l.monto_pagado_a_duena), 0)
      into v_pagado
      from public.liquidaciones_revendedoras l
     where l.negocio_id = v_negocio
       and l.revendedora_id = p_revendedora_id;

    v_comision := round(v_total * coalesce(v_pct, 0) / 100, 2);
    v_neto := round(greatest(0, v_total - v_comision), 2);
    v_pendiente := round(greatest(0, v_neto - v_pagado), 2);

    select coalesce(nullif(btrim(p.nombre), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'Revendedora'),
           u.email
      into v_nombre, v_email
      from auth.users u
      left join public.profiles p on p.id = u.id
     where u.id = p_revendedora_id;

    return jsonb_build_object(
        'ok', true,
        'revendedora_id', p_revendedora_id,
        'negocio_id', v_negocio,
        'nombre', coalesce(v_nombre, 'Revendedora'),
        'email', v_email,
        'porcentaje_comision', coalesce(v_pct, 0),
        'ventas_totales', v_total,
        'comision', v_comision,
        'monto_a_transferir', v_neto,
        'total_liquidado', v_pagado,
        'saldo_pendiente', v_pendiente
    );
end;
$fn$;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 5 - Gestion unificada de la duenia (F66): proveedores, presupuestos y pagos - separado de gastos/caja/balance
-- Archivo origen: supabase/migrations/20270107000000_gestion_duenia.sql
-- ============================================================================
-- ============================================================================
-- FASE 66 — GESTIÓN UNIFICADA DE LA DUEÑA
-- ============================================================================
-- Presupuestos de inversión (con seña/adelanto opcional y pagos parciales por
-- avance), proveedores y depósito. Todo en ARS y separado de `gastos`, caja y
-- balance: no toca contabilidad operativa ni el motor de sync.
--
--   * proveedores: nombre, teléfono y notas por negocio.
--   * presupuestos_inversion: proyecto, monto total, proveedor/depósito, estado.
--   * presupuesto_pagos: seña y avances (monto, fecha, nota).
--
-- Permisos: la dueña administra; admin/empleado pueden leer desde el panel.
-- IDEMPOTENTE.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Tablas
-- ----------------------------------------------------------------------------
create table if not exists public.proveedores (
    id          uuid primary key default gen_random_uuid(),
    negocio_id  uuid not null references public.negocios(id) on delete cascade,
    nombre      text not null,
    telefono    text,
    notas       text,
    activo      boolean not null default true,
    creado_en   timestamptz not null default now(),
    actualizado_en timestamptz not null default now()
);

create unique index if not exists idx_proveedores_negocio_nombre
    on public.proveedores (negocio_id, lower(btrim(nombre)));

create table if not exists public.presupuestos_inversion (
    id            uuid primary key default gen_random_uuid(),
    negocio_id    uuid not null references public.negocios(id) on delete cascade,
    nombre        text not null,
    descripcion   text,
    monto_total   numeric(12, 2) not null check (monto_total > 0),
    proveedor_id  uuid references public.proveedores(id) on delete set null,
    deposito      text,
    estado        text not null default 'activo'
                  check (estado in ('activo', 'completado', 'cancelado')),
    creado_por    uuid,
    creado_en     timestamptz not null default now(),
    actualizado_en timestamptz not null default now()
);

create index if not exists idx_presupuestos_negocio
    on public.presupuestos_inversion (negocio_id, creado_en desc);

create table if not exists public.presupuesto_pagos (
    id             uuid primary key default gen_random_uuid(),
    presupuesto_id uuid not null references public.presupuestos_inversion(id) on delete cascade,
    negocio_id     uuid not null references public.negocios(id) on delete cascade,
    monto          numeric(12, 2) not null check (monto > 0),
    tipo           text not null default 'avance'
                   check (tipo in ('sena', 'avance')),
    fecha          date not null default current_date,
    nota           text,
    creado_por     uuid,
    creado_en      timestamptz not null default now()
);

create index if not exists idx_presupuesto_pagos_presupuesto
    on public.presupuesto_pagos (presupuesto_id, fecha);

-- ----------------------------------------------------------------------------
-- 2. RLS: proveedores lectura del equipo; inversiones sólo dueña
-- ----------------------------------------------------------------------------
alter table public.proveedores enable row level security;
alter table public.presupuestos_inversion enable row level security;
alter table public.presupuesto_pagos enable row level security;

drop policy if exists proveedores_select_staff on public.proveedores;
create policy proveedores_select_staff on public.proveedores
    for select using (public.rol_en_negocio(negocio_id) is not null);

drop policy if exists proveedores_write_admin on public.proveedores;
create policy proveedores_write_admin on public.proveedores
    for all using (public.es_admin_negocio(negocio_id))
    with check (public.es_admin_negocio(negocio_id));

drop policy if exists presupuestos_select_staff on public.presupuestos_inversion;
drop policy if exists presupuestos_select_admin on public.presupuestos_inversion;
create policy presupuestos_select_admin on public.presupuestos_inversion
    for select using (public.es_admin_negocio(negocio_id));

drop policy if exists presupuestos_write_admin on public.presupuestos_inversion;
create policy presupuestos_write_admin on public.presupuestos_inversion
    for all using (public.es_admin_negocio(negocio_id))
    with check (public.es_admin_negocio(negocio_id));

drop policy if exists pagos_select_staff on public.presupuesto_pagos;
drop policy if exists pagos_select_admin on public.presupuesto_pagos;
create policy pagos_select_admin on public.presupuesto_pagos
    for select using (public.es_admin_negocio(negocio_id));

drop policy if exists pagos_write_admin on public.presupuesto_pagos;
create policy pagos_write_admin on public.presupuesto_pagos
    for all using (public.es_admin_negocio(negocio_id))
    with check (public.es_admin_negocio(negocio_id));

-- Lectura para el panel; las altas/ediciones pasan por las RPC (validación).
-- Sólo se permite borrar presupuestos/proveedores desde la UI de la dueña.
revoke insert, update, delete on public.proveedores,
    public.presupuestos_inversion, public.presupuesto_pagos from authenticated;
grant select on public.proveedores, public.presupuestos_inversion,
    public.presupuesto_pagos to authenticated;
grant delete on public.proveedores, public.presupuestos_inversion to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Proveedores
-- ----------------------------------------------------------------------------
create or replace function public.guardar_proveedor(
    p_id         uuid,
    p_negocio_id uuid,
    p_nombre     text,
    p_telefono   text,
    p_notas      text,
    p_activo     boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self   uuid := auth.uid();
    v_id     uuid;
    v_nombre text := btrim(coalesce(p_nombre, ''));
begin
    if v_self is null then
        raise exception 'Iniciá sesión.' using errcode = '42501';
    end if;
    if p_negocio_id is null or not public.es_admin_negocio(p_negocio_id) then
        raise exception 'Sólo la dueña puede gestionar proveedores.' using errcode = '42501';
    end if;
    if char_length(v_nombre) < 2 or char_length(v_nombre) > 120 then
        raise exception 'El nombre del proveedor debe tener entre 2 y 120 caracteres.' using errcode = '22023';
    end if;

    if p_id is null then
        insert into public.proveedores (
            negocio_id, nombre, telefono, notas, activo
        ) values (
            p_negocio_id, v_nombre, nullif(btrim(coalesce(p_telefono, '')), ''),
            nullif(btrim(coalesce(p_notas, '')), ''), coalesce(p_activo, true)
        )
        returning id into v_id;
    else
        update public.proveedores
           set nombre = v_nombre,
               telefono = nullif(btrim(coalesce(p_telefono, '')), ''),
               notas = nullif(btrim(coalesce(p_notas, '')), ''),
               activo = coalesce(p_activo, true),
               actualizado_en = now()
         where id = p_id
           and negocio_id = p_negocio_id
        returning id into v_id;

        if v_id is null then
            raise exception 'No encontramos el proveedor.' using errcode = 'P0002';
        end if;
    end if;

    return jsonb_build_object('ok', true, 'id', v_id);
exception
    when unique_violation then
        raise exception 'Ya existe un proveedor con ese nombre.' using errcode = '22023';
end;
$fn$;

revoke all on function public.guardar_proveedor(uuid, uuid, text, text, text, boolean) from public;
grant execute on function public.guardar_proveedor(uuid, uuid, text, text, text, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Presupuestos (con seña opcional al crear)
-- ----------------------------------------------------------------------------
create or replace function public.guardar_presupuesto(
    p_id           uuid,
    p_negocio_id   uuid,
    p_nombre       text,
    p_descripcion  text,
    p_monto_total  numeric,
    p_sena         numeric,
    p_proveedor_id uuid,
    p_deposito     text,
    p_estado       text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self   uuid := auth.uid();
    v_id     uuid;
    v_nombre text := btrim(coalesce(p_nombre, ''));
    v_total  numeric := coalesce(p_monto_total, 0);
    v_sena   numeric := greatest(0, coalesce(p_sena, 0));
    v_estado text := coalesce(nullif(btrim(p_estado), ''), 'activo');
    v_pagado numeric := 0;
begin
    if v_self is null then
        raise exception 'Iniciá sesión.' using errcode = '42501';
    end if;
    if p_negocio_id is null or not public.es_admin_negocio(p_negocio_id) then
        raise exception 'Sólo la dueña puede gestionar presupuestos.' using errcode = '42501';
    end if;
    if char_length(v_nombre) < 2 or char_length(v_nombre) > 120 then
        raise exception 'El nombre del proyecto debe tener entre 2 y 120 caracteres.' using errcode = '22023';
    end if;
    if v_total <= 0 then
        raise exception 'El monto total debe ser mayor a 0.' using errcode = '22023';
    end if;
    if v_sena > v_total then
        raise exception 'La seña no puede superar el monto total.' using errcode = '22023';
    end if;
    if v_estado not in ('activo', 'completado', 'cancelado') then
        raise exception 'Estado inválido.' using errcode = '22023';
    end if;
    if p_proveedor_id is not null and not exists (
        select 1 from public.proveedores
         where id = p_proveedor_id and negocio_id = p_negocio_id
    ) then
        raise exception 'El proveedor no pertenece al negocio.' using errcode = '22023';
    end if;

    if p_id is null then
        insert into public.presupuestos_inversion (
            negocio_id, nombre, descripcion, monto_total, proveedor_id,
            deposito, estado, creado_por
        ) values (
            p_negocio_id, v_nombre,
            nullif(btrim(coalesce(p_descripcion, '')), ''),
            v_total, p_proveedor_id,
            nullif(btrim(coalesce(p_deposito, '')), ''),
            v_estado, v_self
        )
        returning id into v_id;

        if v_sena > 0 then
            insert into public.presupuesto_pagos (
                presupuesto_id, negocio_id, monto, tipo, nota, creado_por
            ) values (
                v_id, p_negocio_id, v_sena, 'sena', 'Seña inicial', v_self
            );
        end if;
    else
        select coalesce(sum(monto), 0) into v_pagado
          from public.presupuesto_pagos
         where presupuesto_id = p_id;

        if v_total < v_pagado then
            raise exception 'El monto total no puede ser menor a lo ya pagado.' using errcode = '22023';
        end if;

        update public.presupuestos_inversion
           set nombre = v_nombre,
               descripcion = nullif(btrim(coalesce(p_descripcion, '')), ''),
               monto_total = v_total,
               proveedor_id = p_proveedor_id,
               deposito = nullif(btrim(coalesce(p_deposito, '')), ''),
               estado = v_estado,
               actualizado_en = now()
         where id = p_id
           and negocio_id = p_negocio_id
        returning id into v_id;

        if v_id is null then
            raise exception 'No encontramos el presupuesto.' using errcode = 'P0002';
        end if;
    end if;

    return jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;

revoke all on function public.guardar_presupuesto(uuid, uuid, text, text, numeric, numeric, uuid, text, text) from public;
grant execute on function public.guardar_presupuesto(uuid, uuid, text, text, numeric, numeric, uuid, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Pagos parciales
-- ----------------------------------------------------------------------------
create or replace function public.registrar_pago_presupuesto(
    p_presupuesto_id uuid,
    p_monto          numeric,
    p_tipo           text,
    p_fecha          date,
    p_nota           text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_negocio uuid;
    v_total   numeric;
    v_estado  text;
    v_pagado  numeric;
    v_id      uuid;
    v_tipo    text := coalesce(nullif(btrim(p_tipo), ''), 'avance');
begin
    if v_self is null then
        raise exception 'Iniciá sesión.' using errcode = '42501';
    end if;

    select negocio_id, monto_total, estado
      into v_negocio, v_total, v_estado
      from public.presupuestos_inversion
     where id = p_presupuesto_id
     for update;

    if not found then
        raise exception 'No encontramos el presupuesto.' using errcode = 'P0002';
    end if;
    if not public.es_admin_negocio(v_negocio) then
        raise exception 'Sólo la dueña puede registrar pagos.' using errcode = '42501';
    end if;
    if v_estado <> 'activo' then
        raise exception 'El presupuesto no está activo.' using errcode = '22023';
    end if;
    if coalesce(p_monto, 0) <= 0 then
        raise exception 'El monto debe ser mayor a 0.' using errcode = '22023';
    end if;
    if v_tipo not in ('sena', 'avance') then
        raise exception 'Tipo de pago inválido.' using errcode = '22023';
    end if;

    select coalesce(sum(monto), 0) into v_pagado
      from public.presupuesto_pagos
     where presupuesto_id = p_presupuesto_id;

    if v_pagado + p_monto > v_total then
        raise exception 'El pago supera el saldo restante.' using errcode = '22023';
    end if;

    insert into public.presupuesto_pagos (
        presupuesto_id, negocio_id, monto, tipo, fecha, nota, creado_por
    ) values (
        p_presupuesto_id, v_negocio, p_monto, v_tipo,
        coalesce(p_fecha, current_date),
        nullif(btrim(coalesce(p_nota, '')), ''), v_self
    )
    returning id into v_id;

    return jsonb_build_object('ok', true, 'id', v_id);
end;
$fn$;

revoke all on function public.registrar_pago_presupuesto(uuid, numeric, text, date, text) from public;
grant execute on function public.registrar_pago_presupuesto(uuid, numeric, text, date, text) to authenticated;

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 6 - Reprogramacion de cuotas e historial (F71)
-- Archivo origen: supabase/migrations/20270112000000_reprogramacion_cuotas.sql
-- ============================================================================
-- ============================================================================
-- FASE 71 — REPROGRAMACIÓN DE CUOTAS E HISTORIAL DE ACUERDOS
-- ============================================================================
-- Aditivo e idempotente:
--   * cuotas.nota_promesa: nota corta del acuerdo (máx. 120).
--   * cuotas.reprogramada_en: timestamp del último cambio de fecha.
--   * cuotas.historial_reprogramaciones: JSON array con cada evento
--     {id, fecha_original, fecha_nueva, nota, reprogramada_en, reprogramada_por}.
--
-- Se guarda en la misma fila de `cuotas` para que el motor de sync existente
-- lo suba como un UPDATE normal. No toca gastos, caja, balance ni sync.
-- ============================================================================

begin;

alter table public.cuotas
    add column if not exists nota_promesa text;
alter table public.cuotas
    add column if not exists reprogramada_en timestamptz;
alter table public.cuotas
    add column if not exists historial_reprogramaciones jsonb not null default '[]'::jsonb;

do $f71$
begin
    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.cuotas'::regclass
           and conname = 'cuotas_nota_promesa_largo'
    ) then
        alter table public.cuotas
            add constraint cuotas_nota_promesa_largo
            check (nota_promesa is null or char_length(btrim(nota_promesa)) <= 120)
            not valid;
    end if;

    if not exists (
        select 1 from pg_constraint
         where conrelid = 'public.cuotas'::regclass
           and conname = 'cuotas_historial_array'
    ) then
        alter table public.cuotas
            add constraint cuotas_historial_array
            check (jsonb_typeof(historial_reprogramaciones) = 'array')
            not valid;
    end if;
end;
$f71$;

comment on column public.cuotas.nota_promesa is
    'Nota corta de acuerdo/promesa de pago (máx. 120 caracteres).';
comment on column public.cuotas.reprogramada_en is
    'Última reprogramación de la fecha de vencimiento.';
comment on column public.cuotas.historial_reprogramaciones is
    'Array JSON de reprogramaciones: fecha original, nueva fecha, nota y auditoría.';

notify pgrst, 'reload schema';

commit;


-- ============================================================================
-- PARTE 7 - Estado y notas de solicitudes de acceso (F84) - OPCIONAL si ya vino en el Bloque B
-- Archivo origen: supabase/migrations/20270130000000_solicitudes_estado.sql
-- ============================================================================
-- ============================================================================
-- Fase 84 · Estado y notas de las solicitudes de acceso (superadmin)
--
-- La tabla ya tiene `estado`, `notas` y `actualizado_en` (Fase 75). Falta la
-- RPC de escritura: hasta hoy `/superadmin/solicitudes` es solo lectura.
--
--   actualizar_solicitud_acceso(id, estado, notas) -> superadmin
--
-- `p_notas is null` conserva las notas; `''` las borra. `p_estado null`
-- conserva el estado. Devuelve el estado/notas efectivos para confirmar la UI.
-- SIN datos personales nuevos, sin historial por fila. IDEMPOTENTE.
-- ============================================================================

create or replace function public.actualizar_solicitud_acceso(
    p_id     uuid,
    p_estado text default null,
    p_notas  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_estado       text := nullif(lower(btrim(coalesce(p_estado, ''))), '');
    v_notas        text := nullif(btrim(coalesce(p_notas, '')), '');
    v_estado_final text;
    v_notas_final  text;
begin
    if not public.es_superadmin() then
        raise exception 'Solo superadmin' using errcode = '42501';
    end if;

    if p_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'id');
    end if;

    if v_estado is not null
       and v_estado not in ('nuevo', 'contactado', 'convertido', 'descartado') then
        return jsonb_build_object('ok', false, 'motivo', 'estado');
    end if;

    if char_length(coalesce(v_notas, '')) > 500 then
        return jsonb_build_object('ok', false, 'motivo', 'notas');
    end if;

    update public.solicitudes_acceso s
       set estado         = coalesce(v_estado, s.estado),
           notas          = case when p_notas is null then s.notas else v_notas end,
           actualizado_en = timezone('utc'::text, now())
     where s.id = p_id
    returning s.estado, s.notas into v_estado_final, v_notas_final;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    return jsonb_build_object(
        'ok', true,
        'estado', v_estado_final,
        'notas', v_notas_final
    );
end;
$fn$;

revoke all on function public.actualizar_solicitud_acceso(uuid, text, text) from public;
grant execute on function public.actualizar_solicitud_acceso(uuid, text, text) to authenticated;

comment on function public.actualizar_solicitud_acceso(uuid, text, text) is
    'Fase 84: cambia estado y/o notas de una solicitud de acceso; sólo superadmin.';

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 8 - Devoluciones trazables de ventas (F90)
-- Archivo origen: supabase/migrations/20270135000000_devoluciones_ventas.sql
-- ============================================================================
-- ============================================================================
-- Fase 90 · Devoluciones trazables de ventas
--
-- - La venta NO se borra: se marcan columnas de devolución y se conserva el
--   historial de items/pagos/cuotas.
-- - Devolución parcial por item; `estado = 'devuelta'` sólo cuando se devuelve
--   el total de la venta.
-- - El stock vuelve a `productos.stock_actual` sin tocar `oculto` ni `activo`.
-- - RPC online (`security definer`) para que también funcione con revendedoras
--   (que por RLS no pueden actualizar productos).
-- - Todo queda en `audit_log` (Fase 88).
--
-- NO toca gastos, caja, balance, cuotas, pagos ni el motor de sync.
-- ============================================================================

alter table public.ventas
  add column if not exists devuelta_en timestamptz,
  add column if not exists devuelta_por uuid references auth.users(id) on delete set null,
  add column if not exists devolucion_total boolean not null default false,
  add column if not exists devuelto_total numeric(12, 2) not null default 0,
  add column if not exists devolucion_items jsonb not null default '[]'::jsonb;

comment on column public.ventas.devolucion_items is
  'Fase 90: historial de devoluciones (array de entradas por item con fecha, autor, motivo y cantidad).';
comment on column public.ventas.devuelto_total is
  'Fase 90: monto acumulado devuelto de la venta.';

create index if not exists idx_ventas_devuelta
    on public.ventas (negocio_id, devuelta_en)
    where devuelta_en is not null;

create or replace function public.registrar_devolucion(
    p_venta_id uuid,
    p_items jsonb,
    p_motivo text,
    p_clave text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid            uuid := auth.uid();
    v_venta          public.ventas%rowtype;
    v_venta_item     public.venta_items%rowtype;
    v_motivo         text := btrim(coalesce(p_motivo, ''));
    v_clave          text := nullif(btrim(coalesce(p_clave, '')), '');
    v_item           jsonb;
    v_cantidad       integer;
    v_ya_devuelta    integer;
    v_entradas       jsonb;
    v_producto       uuid;
    v_stock_actual   integer;
    v_stock          jsonb := '[]'::jsonb;
    v_monto          numeric := 0;
    v_total          boolean := false;
    v_estado         text;
    v_devuelto_total numeric;
    v_devuelta_en    timestamptz;
    v_devuelta_por   uuid;
    v_entidad_email  text;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select * into v_venta
      from public.ventas
     where id = p_venta_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'venta_no_existe');
    end if;

    if not (
        public.es_admin_negocio(v_venta.negocio_id)
        or public.rol_en_negocio(v_venta.negocio_id) = 'empleado'
        or (
            public.rol_en_negocio(v_venta.negocio_id) = 'revendedor'
            and public.cliente_propio_en_negocio(v_venta.cliente_id, v_venta.negocio_id)
        )
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    -- Idempotencia: si ya se procesó esta clave, devolvemos el estado actual.
    if v_clave is not null and exists (
        select 1
          from jsonb_array_elements(coalesce(v_venta.devolucion_items, '[]'::jsonb)) e
         where e ->> 'clave' = v_clave
    ) then
        return jsonb_build_object(
            'ok', true,
            'idempotente', true,
            'estado', v_venta.estado,
            'devuelto_total', v_venta.devuelto_total,
            'devolucion_total', v_venta.devolucion_total,
            'devuelta_en', v_venta.devuelta_en,
            'devuelta_por', v_venta.devuelta_por,
            'items', coalesce(v_venta.devolucion_items, '[]'::jsonb),
            'productos', '[]'::jsonb
        );
    end if;

    if v_venta.estado in ('cancelada', 'devuelta') then
        return jsonb_build_object('ok', false, 'motivo', 'estado');
    end if;

    if char_length(v_motivo) < 3 or char_length(v_motivo) > 200 then
        return jsonb_build_object('ok', false, 'motivo', 'motivo');
    end if;

    if p_items is null
       or jsonb_typeof(p_items) <> 'array'
       or jsonb_array_length(p_items) = 0
    then
        return jsonb_build_object('ok', false, 'motivo', 'items');
    end if;

    if exists (
        select 1
          from jsonb_array_elements(p_items) e
         group by e ->> 'venta_item_id'
        having count(*) > 1
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'item_duplicado');
    end if;

    v_entradas := coalesce(v_venta.devolucion_items, '[]'::jsonb);

    for v_item in select value from jsonb_array_elements(p_items)
    loop
        v_cantidad := coalesce((v_item ->> 'cantidad')::integer, 0);
        if v_cantidad <= 0 then
            return jsonb_build_object('ok', false, 'motivo', 'cantidad');
        end if;

        select * into v_venta_item
          from public.venta_items
         where id = nullif(v_item ->> 'venta_item_id', '')::uuid
           and venta_id = p_venta_id
           for share;

        if not found then
            return jsonb_build_object('ok', false, 'motivo', 'item_no_existe');
        end if;

        -- Coherencia de tenant del ítem: no confiar solo en el trigger histórico.
        if v_venta_item.negocio_id is distinct from v_venta.negocio_id then
            return jsonb_build_object('ok', false, 'motivo', 'item_ajeno');
        end if;

        -- Aislamiento multitenant: el producto del item tiene que ser del
        -- mismo negocio que la venta. Sin esto, una venta propia podía
        -- apuntar a un producto de otro negocio y esta RPC le tocaba stock.
        if v_venta_item.producto_id is not null and not exists (
            select 1
              from public.productos p
             where p.id = v_venta_item.producto_id
               and p.negocio_id = v_venta.negocio_id
        ) then
            return jsonb_build_object('ok', false, 'motivo', 'producto_ajeno');
        end if;

        select coalesce(sum((e ->> 'cantidad')::integer), 0)
          into v_ya_devuelta
          from jsonb_array_elements(v_entradas) e
         where e ->> 'venta_item_id' = v_venta_item.id::text;

        if v_cantidad > (v_venta_item.cantidad - v_ya_devuelta) then
            return jsonb_build_object('ok', false, 'motivo', 'cantidad_excedida');
        end if;

        v_monto := v_monto + (v_cantidad * v_venta_item.precio_unitario);

        v_entradas := v_entradas || jsonb_build_array(
            jsonb_build_object(
                'clave', v_clave,
                'fecha', timezone('utc'::text, now()),
                'autor', v_uid,
                'motivo', v_motivo,
                'venta_item_id', v_venta_item.id,
                'producto_id', v_venta_item.producto_id,
                'cantidad', v_cantidad,
                'subtotal', v_cantidad * v_venta_item.precio_unitario
            )
        );
    end loop;

    -- Segunda pasada: recién cuando TODO está validado se toca el stock.
    -- Así un error a mitad de camino no deja unidades devueltas sin registrar.
    for v_item in select value from jsonb_array_elements(p_items)
    loop
        v_cantidad := coalesce((v_item ->> 'cantidad')::integer, 0);

        select * into v_venta_item
          from public.venta_items
         where id = nullif(v_item ->> 'venta_item_id', '')::uuid
           and venta_id = p_venta_id
           for share;

        if not found then
            return jsonb_build_object('ok', false, 'motivo', 'item_no_existe');
        end if;

        v_producto := v_venta_item.producto_id;
        if v_producto is not null then
            update public.productos p
               set stock_actual = p.stock_actual + v_cantidad,
                   updated_at = timezone('utc'::text, now())
             where p.id = v_producto
               and p.negocio_id = v_venta.negocio_id
             returning p.stock_actual into v_stock_actual;

            if not found then
                return jsonb_build_object('ok', false, 'motivo', 'producto_ajeno');
            end if;

            v_stock := v_stock || jsonb_build_array(
                jsonb_build_object('id', v_producto, 'stock_actual', v_stock_actual)
            );
        end if;
    end loop;

    -- ¿Ya se devolvió el total de todos los items?
    select coalesce(
               bool_and(
                   coalesce((
                       select sum((e ->> 'cantidad')::integer)
                         from jsonb_array_elements(v_entradas) e
                        where e ->> 'venta_item_id' = vi.id::text
                   ), 0) >= vi.cantidad
               ),
               false
           )
      into v_total
      from public.venta_items vi
     where vi.venta_id = p_venta_id;

    v_estado := case when v_total then 'devuelta' else v_venta.estado end;

    update public.ventas
       set devolucion_items = v_entradas,
           devuelto_total = coalesce(devuelto_total, 0) + v_monto,
           devolucion_total = v_total,
           devuelta_en = case when v_total then timezone('utc'::text, now()) else devuelta_en end,
           devuelta_por = case when v_total then v_uid else devuelta_por end,
           estado = v_estado,
           updated_at = timezone('utc'::text, now())
     where id = p_venta_id
     returning devuelto_total, devuelta_en, devuelta_por
          into v_devuelto_total, v_devuelta_en, v_devuelta_por;

    select email into v_entidad_email from auth.users where id = v_uid;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        v_uid,
        v_entidad_email,
        case when v_total then 'venta_devuelta' else 'venta_devuelta_parcial' end,
        'ventas',
        p_venta_id::text,
        jsonb_build_object(
            'motivo', v_motivo,
            'items', p_items,
            'monto', v_monto,
            'total', v_total
        )
    );

    return jsonb_build_object(
        'ok', true,
        'idempotente', false,
        'estado', v_estado,
        'devuelto_total', v_devuelto_total,
        'devolucion_total', v_total,
        'devuelta_en', v_devuelta_en,
        'devuelta_por', v_devuelta_por,
        'items', v_entradas,
        'productos', v_stock
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Guard de aislamiento: un venta_item no puede apuntar a un producto de otro
-- negocio. Cubre inserts de la app, sync y llamadas REST directas.
-- ----------------------------------------------------------------------------
create or replace function public.fn_venta_item_producto_negocio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_producto_negocio uuid;
    v_venta_negocio    uuid;
begin
    if new.producto_id is null or new.negocio_id is null then
        return new;
    end if;

    -- La venta y el ítem deben pertenecer al mismo negocio.
    select v.negocio_id into v_venta_negocio
      from public.ventas v
     where v.id = new.venta_id;

    if found and v_venta_negocio is distinct from new.negocio_id then
        raise exception 'item_ajeno' using errcode = '23514';
    end if;

    select p.negocio_id into v_producto_negocio
      from public.productos p
     where p.id = new.producto_id;

    -- Producto inexistente: lo rechaza la FK. Producto legacy sin tenant:
    -- se rechaza para no crear ítems sin aislamiento.
    if found and v_producto_negocio is distinct from new.negocio_id then
        raise exception 'producto_ajeno' using errcode = '23514';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_venta_item_producto_negocio on public.venta_items;
create trigger trg_venta_item_producto_negocio
    before insert or update of producto_id, negocio_id on public.venta_items
    for each row execute function public.fn_venta_item_producto_negocio();

revoke all on function public.registrar_devolucion(uuid, jsonb, text, text) from public;
grant execute on function public.registrar_devolucion(uuid, jsonb, text, text) to authenticated;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 9 - Tenencia / consignacion de stock por revendedora (F92)
-- Archivo origen: supabase/migrations/20270137000000_tenencia_revendedoras.sql
-- ============================================================================
-- ============================================================================
-- Fase 92 · Tenencia / consignación de stock por revendedora
--
-- - `tenencia_movimientos`: historial (entrega, venta, devolución, ajuste).
-- - `tenencia_saldos`: saldo actual por negocio + producto + revendedora.
-- - Trigger en `venta_items`: al vender, descuenta la tenencia de la
--   revendedora atribuida. NO toca `productos.stock_actual` (la venta ya lo
--   descuenta en la app).
-- - RPCs `security definer`: asignar, devolver y leer el informe agregado.
-- - Tablas cerradas a anon/authenticated; todo pasa por RPC.
--
-- NO toca gastos, caja, balance, cuotas ni el motor de sync.
-- ============================================================================

create table if not exists public.tenencia_movimientos (
    id            uuid primary key default gen_random_uuid(),
    negocio_id    uuid not null references public.negocios(id) on delete cascade,
    producto_id   uuid not null references public.productos(id) on delete cascade,
    revendedor_id uuid not null references auth.users(id) on delete cascade,
    tipo          text not null
                  check (tipo in ('entrega', 'venta', 'devolucion', 'ajuste')),
    cantidad      integer not null check (cantidad > 0),
    venta_id      uuid references public.ventas(id) on delete set null,
    venta_item_id uuid references public.venta_items(id) on delete set null,
    creado_por    uuid default auth.uid(),
    creado_en     timestamptz not null default timezone('utc'::text, now()),
    nota          text,
    constraint tenencia_mov_venta_unica unique (venta_id, venta_item_id, tipo)
);

create index if not exists idx_tenencia_mov_negocio_producto
    on public.tenencia_movimientos (negocio_id, producto_id);
create index if not exists idx_tenencia_mov_negocio_revendedor
    on public.tenencia_movimientos (negocio_id, revendedor_id);
create index if not exists idx_tenencia_mov_venta
    on public.tenencia_movimientos (venta_id);

create table if not exists public.tenencia_saldos (
    negocio_id     uuid not null references public.negocios(id) on delete cascade,
    producto_id    uuid not null references public.productos(id) on delete cascade,
    revendedor_id  uuid not null references auth.users(id) on delete cascade,
    cantidad       integer not null default 0,
    actualizado_en timestamptz not null default timezone('utc'::text, now()),
    primary key (negocio_id, producto_id, revendedor_id)
);

create index if not exists idx_tenencia_saldos_negocio_producto
    on public.tenencia_saldos (negocio_id, producto_id);
create index if not exists idx_tenencia_saldos_negocio_revendedor
    on public.tenencia_saldos (negocio_id, revendedor_id);

comment on table public.tenencia_movimientos is
    'Fase 92: historial de entregas, ventas y devoluciones de stock en mano por revendedora.';
comment on table public.tenencia_saldos is
    'Fase 92: saldo actual de unidades en mano por producto y revendedora. Puede quedar negativo si se vende sin asignación previa (se marca en el informe).';

alter table public.tenencia_movimientos enable row level security;
alter table public.tenencia_saldos enable row level security;

revoke all on table public.tenencia_movimientos from anon, authenticated;
revoke all on table public.tenencia_saldos from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Venta: descuenta la tenencia de la revendedora atribuida.
--    No toca stock total (la app ya lo descontó al crear la venta).
-- ----------------------------------------------------------------------------
create or replace function public.fn_tenencia_venta_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio  uuid;
    v_creado   uuid;
    v_origen   uuid;
    v_rev      uuid;
begin
    if new.producto_id is null or coalesce(new.cantidad, 0) <= 0 then
        return new;
    end if;

    select v.negocio_id, v.creado_por, v.origen_ref
      into v_negocio, v_creado, v_origen
      from public.ventas v
     where v.id = new.venta_id;

    if not found or v_negocio is null then
        return new;
    end if;

    -- El ítem debe pertenecer al mismo negocio que la venta.
    if new.negocio_id is distinct from v_negocio then
        raise exception 'item_ajeno' using errcode = '23514';
    end if;

    -- Misma atribución que comisiones: primero quien cargó la venta, luego
    -- el link (`origen_ref`). Sólo si es revendedora activa del negocio.
    if v_creado is not null and exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = v_creado
           and m.activo
           and m.rol = 'revendedor'
    ) then
        v_rev := v_creado;
    elsif v_origen is not null and exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = v_origen
           and m.activo
           and m.rol = 'revendedor'
    ) then
        v_rev := v_origen;
    end if;

    if v_rev is null then
        return new;
    end if;

    -- Defensa extra: un item mal formado no debe crear tenencia apuntando a
    -- un producto de otro negocio (el trigger de venta_items lo bloquea antes).
    if not exists (
        select 1
          from public.productos p
         where p.id = new.producto_id
           and p.negocio_id = v_negocio
    ) then
        raise exception 'producto_ajeno' using errcode = '23514';
    end if;

    insert into public.tenencia_movimientos (
        negocio_id, producto_id, revendedor_id, tipo, cantidad,
        venta_id, venta_item_id, creado_por, nota
    ) values (
        v_negocio, new.producto_id, v_rev, 'venta', new.cantidad,
        new.venta_id, new.id, coalesce(auth.uid(), v_creado),
        'Venta registrada'
    )
    on conflict (venta_id, venta_item_id, tipo) do nothing;

    -- `FOUND` queda en false si el ON CONFLICT no insertó (reintento de sync).
    if found then
        insert into public.tenencia_saldos (
            negocio_id, producto_id, revendedor_id, cantidad, actualizado_en
        ) values (
            v_negocio, new.producto_id, v_rev, -new.cantidad, timezone('utc'::text, now())
        )
        on conflict (negocio_id, producto_id, revendedor_id) do update
            set cantidad = public.tenencia_saldos.cantidad + excluded.cantidad,
                actualizado_en = timezone('utc'::text, now());
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_tenencia_venta_item on public.venta_items;
create trigger trg_tenencia_venta_item
    after insert on public.venta_items
    for each row execute function public.fn_tenencia_venta_item();

-- Defensa transversal: ningún movimiento de tenencia puede mezclar negocio,
-- producto, venta o ítem de otro tenant, incluso si se inserta por una vía
-- que no sea los triggers normales.
create or replace function public.fn_tenencia_movimiento_coherente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_producto_negocio uuid;
    v_venta_negocio    uuid;
    v_item_venta       uuid;
    v_item_negocio     uuid;
    v_item_producto    uuid;
begin
    select p.negocio_id into v_producto_negocio
      from public.productos p
     where p.id = new.producto_id;

    if not found or v_producto_negocio is distinct from new.negocio_id then
        raise exception 'producto_ajeno' using errcode = '23514';
    end if;

    if new.venta_id is not null then
        select v.negocio_id into v_venta_negocio
          from public.ventas v
         where v.id = new.venta_id;

        if not found or v_venta_negocio is distinct from new.negocio_id then
            raise exception 'venta_ajena' using errcode = '23514';
        end if;
    end if;

    if new.venta_item_id is not null then
        select vi.venta_id, vi.negocio_id, vi.producto_id
          into v_item_venta, v_item_negocio, v_item_producto
          from public.venta_items vi
         where vi.id = new.venta_item_id;

        if not found
           or v_item_venta is distinct from new.venta_id
           or v_item_negocio is distinct from new.negocio_id
           or v_item_producto is distinct from new.producto_id then
            raise exception 'item_ajeno' using errcode = '23514';
        end if;
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_tenencia_movimiento_coherente on public.tenencia_movimientos;
create trigger trg_tenencia_movimiento_coherente
    before insert on public.tenencia_movimientos
    for each row execute function public.fn_tenencia_movimiento_coherente();

-- ----------------------------------------------------------------------------
-- 2. Entrega de mercadería a una revendedora (no cambia el stock total).
-- ----------------------------------------------------------------------------
create or replace function public.asignar_tenencia(
    p_revendedor_id uuid,
    p_producto_id uuid,
    p_cantidad integer,
    p_nota text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid         uuid := auth.uid();
    v_negocio     uuid;
    v_stock       integer;
    v_en_mano     integer;
    v_disponible  integer;
    v_saldo       integer;
    v_email       text;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select p.negocio_id, p.stock_actual
      into v_negocio, v_stock
      from public.productos p
     where p.id = p_producto_id;

    if not found or v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'producto_no_existe');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if p_cantidad is null or p_cantidad <= 0 then
        return jsonb_build_object('ok', false, 'motivo', 'cantidad');
    end if;

    if not exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = p_revendedor_id
           and m.activo
           and m.rol = 'revendedor'
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_es_revendedora');
    end if;

    select coalesce(sum(s.cantidad), 0)
      into v_en_mano
      from public.tenencia_saldos s
     where s.negocio_id = v_negocio
       and s.producto_id = p_producto_id;

    v_disponible := coalesce(v_stock, 0) - v_en_mano;
    if p_cantidad > v_disponible then
        return jsonb_build_object(
            'ok', false, 'motivo', 'sin_disponible',
            'disponible', v_disponible
        );
    end if;

    insert into public.tenencia_movimientos (
        negocio_id, producto_id, revendedor_id, tipo, cantidad, creado_por, nota
    ) values (
        v_negocio, p_producto_id, p_revendedor_id, 'entrega', p_cantidad,
        v_uid, nullif(btrim(coalesce(p_nota, '')), '')
    );

    insert into public.tenencia_saldos (
        negocio_id, producto_id, revendedor_id, cantidad, actualizado_en
    ) values (
        v_negocio, p_producto_id, p_revendedor_id, p_cantidad, timezone('utc'::text, now())
    )
    on conflict (negocio_id, producto_id, revendedor_id) do update
        set cantidad = public.tenencia_saldos.cantidad + excluded.cantidad,
            actualizado_en = timezone('utc'::text, now())
    returning cantidad into v_saldo;

    select email into v_email from auth.users where id = v_uid;
    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        v_uid, v_email, 'tenencia_entrega', 'tenencia', p_producto_id::text,
        jsonb_build_object(
            'revendedor_id', p_revendedor_id,
            'cantidad', p_cantidad,
            'saldo', v_saldo
        )
    );

    return jsonb_build_object('ok', true, 'saldo', v_saldo);
end;
$fn$;

revoke all on function public.asignar_tenencia(uuid, uuid, integer, text) from public;
grant execute on function public.asignar_tenencia(uuid, uuid, integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Devolución de mercadería sin vender (no cambia el stock total).
-- ----------------------------------------------------------------------------
create or replace function public.devolver_tenencia(
    p_revendedor_id uuid,
    p_producto_id uuid,
    p_cantidad integer,
    p_nota text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid      uuid := auth.uid();
    v_negocio  uuid;
    v_saldo    integer;
    v_nuevo    integer;
    v_email    text;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select p.negocio_id into v_negocio
      from public.productos p
     where p.id = p_producto_id;

    if not found or v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'producto_no_existe');
    end if;

    if not (public.es_admin_negocio(v_negocio) or v_uid = p_revendedor_id) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if p_cantidad is null or p_cantidad <= 0 then
        return jsonb_build_object('ok', false, 'motivo', 'cantidad');
    end if;

    if not exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = p_revendedor_id
           and m.activo
           and m.rol = 'revendedor'
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_es_revendedora');
    end if;

    select s.cantidad into v_saldo
      from public.tenencia_saldos s
     where s.negocio_id = v_negocio
       and s.producto_id = p_producto_id
       and s.revendedor_id = p_revendedor_id;

    if coalesce(v_saldo, 0) < p_cantidad then
        return jsonb_build_object(
            'ok', false, 'motivo', 'sin_tenencia',
            'en_mano', coalesce(v_saldo, 0)
        );
    end if;

    insert into public.tenencia_movimientos (
        negocio_id, producto_id, revendedor_id, tipo, cantidad, creado_por, nota
    ) values (
        v_negocio, p_producto_id, p_revendedor_id, 'devolucion', p_cantidad,
        v_uid, nullif(btrim(coalesce(p_nota, '')), '')
    );

    update public.tenencia_saldos s
       set cantidad = s.cantidad - p_cantidad,
           actualizado_en = timezone('utc'::text, now())
     where s.negocio_id = v_negocio
       and s.producto_id = p_producto_id
       and s.revendedor_id = p_revendedor_id
     returning s.cantidad into v_nuevo;

    select email into v_email from auth.users where id = v_uid;
    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        v_uid, v_email, 'tenencia_devolucion', 'tenencia', p_producto_id::text,
        jsonb_build_object(
            'revendedor_id', p_revendedor_id,
            'cantidad', p_cantidad,
            'saldo', v_nuevo
        )
    );

    return jsonb_build_object('ok', true, 'saldo', v_nuevo);
end;
$fn$;

revoke all on function public.devolver_tenencia(uuid, uuid, integer, text) from public;
grant execute on function public.devolver_tenencia(uuid, uuid, integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Informe agregado para la dueña (una sola consulta, sin N+1).
-- ----------------------------------------------------------------------------
create or replace function public.admin_tenencias(p_negocio_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := coalesce(p_negocio_id, public.negocio_actual());
begin
    if v_negocio is null or not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'productos', coalesce((
            select jsonb_agg(
                       jsonb_build_object(
                           'id', t.id,
                           'nombre', t.nombre,
                           'stock_total', t.stock_total,
                           'en_mano', t.en_mano,
                           'disponible', t.disponible,
                           'revendedoras', t.revendedoras
                       )
                       order by t.nombre
                   )
              from (
                  select
                      p.id,
                      p.nombre,
                      p.stock_actual as stock_total,
                      coalesce(sum(s.cantidad), 0) as en_mano,
                      p.stock_actual - coalesce(sum(s.cantidad), 0) as disponible,
                      coalesce(
                          jsonb_agg(
                              jsonb_build_object(
                                  'revendedor_id', s.revendedor_id,
                                  'nombre', coalesce(
                                      nullif(btrim(pr.nombre), ''),
                                      nullif(split_part(coalesce(pr.email, ''), '@', 1), ''),
                                      'Revendedora'
                                  ),
                                  'cantidad', s.cantidad
                              )
                              order by pr.nombre, s.revendedor_id
                          ) filter (where s.revendedor_id is not null and s.cantidad <> 0),
                          '[]'::jsonb
                      ) as revendedoras
                    from public.productos p
                    left join public.tenencia_saldos s
                      on s.negocio_id = p.negocio_id
                     and s.producto_id = p.id
                    left join public.profiles pr
                      on pr.id = s.revendedor_id
                   where p.negocio_id = v_negocio
                     and (
                         coalesce(p.activo, true) = true
                         or exists (
                             select 1
                               from public.tenencia_saldos s2
                              where s2.negocio_id = p.negocio_id
                                and s2.producto_id = p.id
                                and s2.cantidad <> 0
                         )
                     )
                   group by p.id, p.nombre, p.stock_actual
              ) t
        ), '[]'::jsonb),
        'revendedoras', coalesce((
            select jsonb_agg(
                       jsonb_build_object(
                           'id', m.usuario_id,
                           'nombre', coalesce(
                               nullif(btrim(pr.nombre), ''),
                               nullif(split_part(coalesce(pr.email, ''), '@', 1), ''),
                               'Revendedora'
                           )
                       )
                       order by pr.nombre, m.usuario_id
                   )
              from public.miembros_negocio m
              left join public.profiles pr on pr.id = m.usuario_id
             where m.negocio_id = v_negocio
               and m.activo
               and m.rol = 'revendedor'
        ), '[]'::jsonb)
    );
end;
$fn$;

revoke all on function public.admin_tenencias(uuid) from public;
grant execute on function public.admin_tenencias(uuid) to authenticated;

notify pgrst, 'reload schema';


-- ============================================================================
-- PARTE 10 - Tanda 2 C1 - aislamiento de devoluciones, venta_items y tenencia
-- Archivo origen: supabase/migrations/20270141050000_c1_devoluciones_tenencia.sql
-- ============================================================================
-- ============================================================================
-- Tanda 2 · C1 — Aislamiento de devoluciones, venta_items y tenencia
--
-- Refuerza las funciones existentes de Fase 90 y Fase 92:
--   - valida negocio de cada venta_item contra su venta;
--   - bloquea los ítems durante la devolución;
--   - revalida el producto antes de reponer stock;
--   - impide que la tenencia mezcle producto/venta/ítem de otro negocio.
--
-- Las definiciones de Fase 90 y Fase 92 se mantienen también en sus archivos
-- SQL y migraciones espejo.
-- ============================================================================

begin;
create or replace function public.registrar_devolucion(
    p_venta_id uuid,
    p_items jsonb,
    p_motivo text,
    p_clave text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid            uuid := auth.uid();
    v_venta          public.ventas%rowtype;
    v_venta_item     public.venta_items%rowtype;
    v_motivo         text := btrim(coalesce(p_motivo, ''));
    v_clave          text := nullif(btrim(coalesce(p_clave, '')), '');
    v_item           jsonb;
    v_cantidad       integer;
    v_ya_devuelta    integer;
    v_entradas       jsonb;
    v_producto       uuid;
    v_stock_actual   integer;
    v_stock          jsonb := '[]'::jsonb;
    v_monto          numeric := 0;
    v_total          boolean := false;
    v_estado         text;
    v_devuelto_total numeric;
    v_devuelta_en    timestamptz;
    v_devuelta_por   uuid;
    v_entidad_email  text;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select * into v_venta
      from public.ventas
     where id = p_venta_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'venta_no_existe');
    end if;

    if not (
        public.es_admin_negocio(v_venta.negocio_id)
        or public.rol_en_negocio(v_venta.negocio_id) = 'empleado'
        or (
            public.rol_en_negocio(v_venta.negocio_id) = 'revendedor'
            and public.cliente_propio_en_negocio(v_venta.cliente_id, v_venta.negocio_id)
        )
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    -- Idempotencia: si ya se procesó esta clave, devolvemos el estado actual.
    if v_clave is not null and exists (
        select 1
          from jsonb_array_elements(coalesce(v_venta.devolucion_items, '[]'::jsonb)) e
         where e ->> 'clave' = v_clave
    ) then
        return jsonb_build_object(
            'ok', true,
            'idempotente', true,
            'estado', v_venta.estado,
            'devuelto_total', v_venta.devuelto_total,
            'devolucion_total', v_venta.devolucion_total,
            'devuelta_en', v_venta.devuelta_en,
            'devuelta_por', v_venta.devuelta_por,
            'items', coalesce(v_venta.devolucion_items, '[]'::jsonb),
            'productos', '[]'::jsonb
        );
    end if;

    if v_venta.estado in ('cancelada', 'devuelta') then
        return jsonb_build_object('ok', false, 'motivo', 'estado');
    end if;

    if char_length(v_motivo) < 3 or char_length(v_motivo) > 200 then
        return jsonb_build_object('ok', false, 'motivo', 'motivo');
    end if;

    if p_items is null
       or jsonb_typeof(p_items) <> 'array'
       or jsonb_array_length(p_items) = 0
    then
        return jsonb_build_object('ok', false, 'motivo', 'items');
    end if;

    if exists (
        select 1
          from jsonb_array_elements(p_items) e
         group by e ->> 'venta_item_id'
        having count(*) > 1
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'item_duplicado');
    end if;

    v_entradas := coalesce(v_venta.devolucion_items, '[]'::jsonb);

    for v_item in select value from jsonb_array_elements(p_items)
    loop
        v_cantidad := coalesce((v_item ->> 'cantidad')::integer, 0);
        if v_cantidad <= 0 then
            return jsonb_build_object('ok', false, 'motivo', 'cantidad');
        end if;

        select * into v_venta_item
          from public.venta_items
         where id = nullif(v_item ->> 'venta_item_id', '')::uuid
           and venta_id = p_venta_id
           for share;

        if not found then
            return jsonb_build_object('ok', false, 'motivo', 'item_no_existe');
        end if;

        -- Coherencia de tenant del ítem: no confiar solo en el trigger histórico.
        if v_venta_item.negocio_id is distinct from v_venta.negocio_id then
            return jsonb_build_object('ok', false, 'motivo', 'item_ajeno');
        end if;

        -- Aislamiento multitenant: el producto del item tiene que ser del
        -- mismo negocio que la venta. Sin esto, una venta propia podía
        -- apuntar a un producto de otro negocio y esta RPC le tocaba stock.
        if v_venta_item.producto_id is not null and not exists (
            select 1
              from public.productos p
             where p.id = v_venta_item.producto_id
               and p.negocio_id = v_venta.negocio_id
        ) then
            return jsonb_build_object('ok', false, 'motivo', 'producto_ajeno');
        end if;

        select coalesce(sum((e ->> 'cantidad')::integer), 0)
          into v_ya_devuelta
          from jsonb_array_elements(v_entradas) e
         where e ->> 'venta_item_id' = v_venta_item.id::text;

        if v_cantidad > (v_venta_item.cantidad - v_ya_devuelta) then
            return jsonb_build_object('ok', false, 'motivo', 'cantidad_excedida');
        end if;

        v_monto := v_monto + (v_cantidad * v_venta_item.precio_unitario);

        v_entradas := v_entradas || jsonb_build_array(
            jsonb_build_object(
                'clave', v_clave,
                'fecha', timezone('utc'::text, now()),
                'autor', v_uid,
                'motivo', v_motivo,
                'venta_item_id', v_venta_item.id,
                'producto_id', v_venta_item.producto_id,
                'cantidad', v_cantidad,
                'subtotal', v_cantidad * v_venta_item.precio_unitario
            )
        );
    end loop;

    -- Segunda pasada: recién cuando TODO está validado se toca el stock.
    -- Así un error a mitad de camino no deja unidades devueltas sin registrar.
    for v_item in select value from jsonb_array_elements(p_items)
    loop
        v_cantidad := coalesce((v_item ->> 'cantidad')::integer, 0);

        select * into v_venta_item
          from public.venta_items
         where id = nullif(v_item ->> 'venta_item_id', '')::uuid
           and venta_id = p_venta_id
           for share;

        if not found then
            return jsonb_build_object('ok', false, 'motivo', 'item_no_existe');
        end if;

        v_producto := v_venta_item.producto_id;
        if v_producto is not null then
            update public.productos p
               set stock_actual = p.stock_actual + v_cantidad,
                   updated_at = timezone('utc'::text, now())
             where p.id = v_producto
               and p.negocio_id = v_venta.negocio_id
             returning p.stock_actual into v_stock_actual;

            if not found then
                return jsonb_build_object('ok', false, 'motivo', 'producto_ajeno');
            end if;

            v_stock := v_stock || jsonb_build_array(
                jsonb_build_object('id', v_producto, 'stock_actual', v_stock_actual)
            );
        end if;
    end loop;

    -- ¿Ya se devolvió el total de todos los items?
    select coalesce(
               bool_and(
                   coalesce((
                       select sum((e ->> 'cantidad')::integer)
                         from jsonb_array_elements(v_entradas) e
                        where e ->> 'venta_item_id' = vi.id::text
                   ), 0) >= vi.cantidad
               ),
               false
           )
      into v_total
      from public.venta_items vi
     where vi.venta_id = p_venta_id;

    v_estado := case when v_total then 'devuelta' else v_venta.estado end;

    update public.ventas
       set devolucion_items = v_entradas,
           devuelto_total = coalesce(devuelto_total, 0) + v_monto,
           devolucion_total = v_total,
           devuelta_en = case when v_total then timezone('utc'::text, now()) else devuelta_en end,
           devuelta_por = case when v_total then v_uid else devuelta_por end,
           estado = v_estado,
           updated_at = timezone('utc'::text, now())
     where id = p_venta_id
     returning devuelto_total, devuelta_en, devuelta_por
          into v_devuelto_total, v_devuelta_en, v_devuelta_por;

    select email into v_entidad_email from auth.users where id = v_uid;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        v_uid,
        v_entidad_email,
        case when v_total then 'venta_devuelta' else 'venta_devuelta_parcial' end,
        'ventas',
        p_venta_id::text,
        jsonb_build_object(
            'motivo', v_motivo,
            'items', p_items,
            'monto', v_monto,
            'total', v_total
        )
    );

    return jsonb_build_object(
        'ok', true,
        'idempotente', false,
        'estado', v_estado,
        'devuelto_total', v_devuelto_total,
        'devolucion_total', v_total,
        'devuelta_en', v_devuelta_en,
        'devuelta_por', v_devuelta_por,
        'items', v_entradas,
        'productos', v_stock
    );
end;
$fn$;

-- ----------------------------------------------------------------------------
-- Guard de aislamiento: un venta_item no puede apuntar a un producto de otro
-- negocio. Cubre inserts de la app, sync y llamadas REST directas.
-- ----------------------------------------------------------------------------
create or replace function public.fn_venta_item_producto_negocio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_producto_negocio uuid;
    v_venta_negocio    uuid;
begin
    if new.producto_id is null or new.negocio_id is null then
        return new;
    end if;

    -- La venta y el ítem deben pertenecer al mismo negocio.
    select v.negocio_id into v_venta_negocio
      from public.ventas v
     where v.id = new.venta_id;

    if found and v_venta_negocio is distinct from new.negocio_id then
        raise exception 'item_ajeno' using errcode = '23514';
    end if;

    select p.negocio_id into v_producto_negocio
      from public.productos p
     where p.id = new.producto_id;

    -- Producto inexistente: lo rechaza la FK. Producto legacy sin tenant:
    -- se rechaza para no crear ítems sin aislamiento.
    if found and v_producto_negocio is distinct from new.negocio_id then
        raise exception 'producto_ajeno' using errcode = '23514';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_venta_item_producto_negocio on public.venta_items;
create trigger trg_venta_item_producto_negocio
    before insert or update of producto_id, negocio_id on public.venta_items
    for each row execute function public.fn_venta_item_producto_negocio();
create or replace function public.fn_tenencia_venta_item()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio  uuid;
    v_creado   uuid;
    v_origen   uuid;
    v_rev      uuid;
begin
    if new.producto_id is null or coalesce(new.cantidad, 0) <= 0 then
        return new;
    end if;

    select v.negocio_id, v.creado_por, v.origen_ref
      into v_negocio, v_creado, v_origen
      from public.ventas v
     where v.id = new.venta_id;

    if not found or v_negocio is null then
        return new;
    end if;

    -- El ítem debe pertenecer al mismo negocio que la venta.
    if new.negocio_id is distinct from v_negocio then
        raise exception 'item_ajeno' using errcode = '23514';
    end if;

    -- Misma atribución que comisiones: primero quien cargó la venta, luego
    -- el link (`origen_ref`). Sólo si es revendedora activa del negocio.
    if v_creado is not null and exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = v_creado
           and m.activo
           and m.rol = 'revendedor'
    ) then
        v_rev := v_creado;
    elsif v_origen is not null and exists (
        select 1 from public.miembros_negocio m
         where m.negocio_id = v_negocio
           and m.usuario_id = v_origen
           and m.activo
           and m.rol = 'revendedor'
    ) then
        v_rev := v_origen;
    end if;

    if v_rev is null then
        return new;
    end if;

    -- Defensa extra: un item mal formado no debe crear tenencia apuntando a
    -- un producto de otro negocio (el trigger de venta_items lo bloquea antes).
    if not exists (
        select 1
          from public.productos p
         where p.id = new.producto_id
           and p.negocio_id = v_negocio
    ) then
        raise exception 'producto_ajeno' using errcode = '23514';
    end if;

    insert into public.tenencia_movimientos (
        negocio_id, producto_id, revendedor_id, tipo, cantidad,
        venta_id, venta_item_id, creado_por, nota
    ) values (
        v_negocio, new.producto_id, v_rev, 'venta', new.cantidad,
        new.venta_id, new.id, coalesce(auth.uid(), v_creado),
        'Venta registrada'
    )
    on conflict (venta_id, venta_item_id, tipo) do nothing;

    -- `FOUND` queda en false si el ON CONFLICT no insertó (reintento de sync).
    if found then
        insert into public.tenencia_saldos (
            negocio_id, producto_id, revendedor_id, cantidad, actualizado_en
        ) values (
            v_negocio, new.producto_id, v_rev, -new.cantidad, timezone('utc'::text, now())
        )
        on conflict (negocio_id, producto_id, revendedor_id) do update
            set cantidad = public.tenencia_saldos.cantidad + excluded.cantidad,
                actualizado_en = timezone('utc'::text, now());
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_tenencia_venta_item on public.venta_items;
create trigger trg_tenencia_venta_item
    after insert on public.venta_items
    for each row execute function public.fn_tenencia_venta_item();

-- Defensa transversal: ningún movimiento de tenencia puede mezclar negocio,
-- producto, venta o ítem de otro tenant, incluso si se inserta por una vía
-- que no sea los triggers normales.
create or replace function public.fn_tenencia_movimiento_coherente()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_producto_negocio uuid;
    v_venta_negocio    uuid;
    v_item_venta       uuid;
    v_item_negocio     uuid;
    v_item_producto    uuid;
begin
    select p.negocio_id into v_producto_negocio
      from public.productos p
     where p.id = new.producto_id;

    if not found or v_producto_negocio is distinct from new.negocio_id then
        raise exception 'producto_ajeno' using errcode = '23514';
    end if;

    if new.venta_id is not null then
        select v.negocio_id into v_venta_negocio
          from public.ventas v
         where v.id = new.venta_id;

        if not found or v_venta_negocio is distinct from new.negocio_id then
            raise exception 'venta_ajena' using errcode = '23514';
        end if;
    end if;

    if new.venta_item_id is not null then
        select vi.venta_id, vi.negocio_id, vi.producto_id
          into v_item_venta, v_item_negocio, v_item_producto
          from public.venta_items vi
         where vi.id = new.venta_item_id;

        if not found
           or v_item_venta is distinct from new.venta_id
           or v_item_negocio is distinct from new.negocio_id
           or v_item_producto is distinct from new.producto_id then
            raise exception 'item_ajeno' using errcode = '23514';
        end if;
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_tenencia_movimiento_coherente on public.tenencia_movimientos;
create trigger trg_tenencia_movimiento_coherente
    before insert on public.tenencia_movimientos
    for each row execute function public.fn_tenencia_movimiento_coherente();

-- ----------------------------------------------------------------------------
revoke all on function public.registrar_devolucion(uuid, jsonb, text, text) from public;
grant execute on function public.registrar_devolucion(uuid, jsonb, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';


-- ============================================================================
-- ANEXO - EXCLUIDO A PROPOSITO (ZONA PROTEGIDA: gastos)
-- ============================================================================
-- Archivo: supabase/migrations/20261224000000_gastos_proveedores.sql (Fase 47)
--
-- NO se incluyo en este bloque porque crea y define public.gastos:
--   * create table public.gastos (...)
--   * indices idx_gastos_negocio_fecha / idx_gastos_negocio_activo
--   * RLS habilitado + politicas gastos_select_admin / insert / update / delete
--   * grants a authenticated y revoke a anon
--
-- gastos es zona protegida. Si en algun momento se decide habilitar el
-- modulo de egresos, debe ejecutarse ese archivo por separado, con revision
-- explicita, y nunca desde este consolidado de operacion/equipo.
--
-- Tampoco se incluye ningun cambio sobre cash_closures (caja) ni balance.
-- ============================================================================