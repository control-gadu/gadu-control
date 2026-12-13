-- ============================================================================
-- GADU CONTROL - BLOQUE G - PENDIENTES: TOPE DE PRODUCTOS Y RPCs QUE LA APP USA
-- ============================================================================
-- Version 3:
--   * admin_marcar_lifetime(uuid, boolean, text) garantizada (Fase A) y
--     verificada con to_regprocedure (no por texto de argumentos).
--   * Verificacion de zonas protegidas separa triggers PREEXISTENTES de
--     cash_closures de los que pudiera crear este script (ninguno).
--
-- Contenido: F97/F98 (trigger de tope), Fase A (Founder/Lifetime 3 args),
--            F24 (modulos + cupones), F101 (cobro), F102/F107 (codigos GADU),
--            F108 (admin_trafico_negocio), F98 (admin_marcar_plan) y
--            F89 (admin_eliminar_plan).
--
-- Orden estricto. Pegar COMPLETO en el SQL Editor y ejecutar una sola vez.
--
-- ZONAS PROTEGIDAS
--   * gastos / cash_closures (caja) / balance: NO se tocan. Este bloque no
--     crea ni altera triggers en esas tablas. Unica escritura fuera de su
--     alcance: admin_marcar_plan() inserta en public.billetera_movimientos
--     (billetera prepaga, NO caja ni gastos).
--   * /productos y NuevoProductoModal.tsx: no se tocan.
--   * src/db/syncEngine.ts: no se toca.
--
-- Idempotente: CREATE TABLE/INDEX IF NOT EXISTS, ADD COLUMN IF NOT EXISTS,
-- CREATE OR REPLACE FUNCTION, DROP POLICY/TRIGGER IF EXISTS.
-- ============================================================================

-- ============================================================================
-- PARTE 1 - F97: tope de 30 en plan gratis (trigger historico)
-- Origen: supabase/migrations/20270139000000_plan_pro_landing.sql lineas 61-106
-- Se crea por compatibilidad; la PARTE 2 lo reemplaza por el dinamico.
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 2. Defensa del servidor: tope de 30 productos en Plan Gratis
-- ----------------------------------------------------------------------------
create or replace function public.f97_limite_productos_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan_pro boolean;
    v_total integer;
begin
    if new.negocio_id is null then
        return new;
    end if;

    select coalesce(n.plan_pro, false)
      into v_plan_pro
      from public.negocios n
     where n.id = new.negocio_id;

    if coalesce(v_plan_pro, false) then
        return new;
    end if;

    select count(*)
      into v_total
      from public.productos p
     where p.negocio_id = new.negocio_id;

    if v_total >= 30 then
        raise exception 'plan_gratis_limite_productos'
            using errcode = 'P0001',
                  hint = 'Activá el Plan Pro para cargar más de 30 productos.';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_f97_limite_productos on public.productos;
create trigger trg_f97_limite_productos
    before insert on public.productos
    for each row
    execute function public.f97_limite_productos_plan();
-- ============================================================================
-- PARTE 2 - F98: trigger dinamico de tope por plan (ACTIVO)
-- Origen: supabase/migrations/20270140000000_planes_freemium_pro_premium.sql lineas 486-538
-- Desactiva trg_f97_limite_productos y deja trg_f98_limite_productos.
-- Founder/lifetime sin tope; Freemium 30; Pro 100; Premium 1000.
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 8. Trigger de productos: límite dinámico por plan
-- ----------------------------------------------------------------------------
create or replace function public.f98_limite_productos_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite integer;
    v_total  integer;
    v_es_lifetime boolean;
begin
    if new.negocio_id is null then
        return new;
    end if;

    select coalesce(s.es_lifetime, false), p.limite_productos
      into v_es_lifetime, v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = new.negocio_id
     limit 1;

    -- Founder/Lifetime no tiene tope de productos.
    if coalesce(v_es_lifetime, false) then
        return new;
    end if;

    v_limite := coalesce(v_limite, 30);

    select count(*) into v_total
      from public.productos pr
     where pr.negocio_id = new.negocio_id;

    if v_total >= v_limite then
        raise exception 'plan_limite_productos'
            using errcode = 'P0001',
                  detail = format('El plan permite %s productos activos.', v_limite),
                  hint = 'Pasá a Pro o Premium para cargar más productos.';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_f97_limite_productos on public.productos;
drop trigger if exists trg_f98_limite_productos on public.productos;
create trigger trg_f98_limite_productos
    before insert on public.productos
    for each row
    execute function public.f98_limite_productos_plan();
-- ============================================================================
-- PARTE 3 - F24: tabla cupones_prepago + RLS
-- Origen: supabase/migrations/20261212000000_tools_saas.sql lineas 26-53
-- Soporte de canjear_cupon_prepago. No toca caja.
-- ============================================================================
create table if not exists public.cupones_prepago (
    id uuid primary key default gen_random_uuid(),
    codigo text not null unique,
    dias_duracion integer not null check (dias_duracion > 0),
    monto_saldo numeric(12, 2) not null default 0 check (monto_saldo >= 0),
    usos_totales integer not null default 1 check (usos_totales > 0),
    usos_restantes integer not null default 1 check (usos_restantes >= 0),
    activo boolean not null default true,
    creado_en timestamptz not null default timezone('utc'::text, now())
);

create index if not exists idx_cupones_prepago_codigo
    on public.cupones_prepago (upper(btrim(codigo)));

alter table public.cupones_prepago enable row level security;

drop policy if exists cp_select_superadmin on public.cupones_prepago;
create policy cp_select_superadmin on public.cupones_prepago
    for select using (public.es_superadmin());

drop policy if exists cp_insert_superadmin on public.cupones_prepago;
create policy cp_insert_superadmin on public.cupones_prepago
    for insert with check (public.es_superadmin());

drop policy if exists cp_update_superadmin on public.cupones_prepago;
create policy cp_update_superadmin on public.cupones_prepago
    for update using (public.es_superadmin())
    with check (public.es_superadmin());
-- ============================================================================
-- PARTE 4 - Fase A: admin_marcar_lifetime(uuid, boolean, text) - Founder/Lifetime
-- Origen: supabase/migrations/20261221000000_founders_lifetime.sql lineas 105-224
-- DROP IF EXISTS de la version vieja de 2 argumentos + CREATE de 3 con default null.
-- Atiende llamadas de 2 y 3 argumentos; escribe lifetime_* y audit_log.
-- No toca caja, gastos ni balance.
-- ============================================================================
-- el cliente actual sigue funcionando sin cambios.
-- El DROP+CREATE va dentro de la misma transacción: no hay ventana sin función.
drop function if exists public.admin_marcar_lifetime(uuid, boolean);
drop function if exists public.admin_marcar_lifetime(uuid, boolean, text);

create or replace function public.admin_marcar_lifetime(
    p_negocio_id  uuid,
    p_es_lifetime boolean,
    p_motivo      text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc         public.suscripciones%rowtype;
    v_antes        boolean;
    v_es_lifetime  boolean := coalesce(p_es_lifetime, false);
    v_motivo       text;
    v_otorgado_en  timestamptz;
    v_otorgado_por uuid;
    v_actor_email  text;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id)
    then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
    v_antes := coalesce(v_susc.es_lifetime, false);

    -- Trazabilidad anterior (para el detalle de auditoría al revocar).
    v_otorgado_en  := v_susc.lifetime_otorgado_en;
    v_otorgado_por := v_susc.lifetime_otorgado_por;

    -- Idempotente: mismo estado pedido -> no toca nada y no duplica auditoría.
    if v_antes = v_es_lifetime then
        return jsonb_build_object(
            'ok', true,
            'negocio_id', p_negocio_id,
            'es_lifetime', v_antes,
            'sin_cambios', true,
            'otorgado_en', v_susc.lifetime_otorgado_en,
            'motivo', v_susc.lifetime_motivo
        );
    end if;

    v_motivo := nullif(btrim(coalesce(p_motivo, '')), '');

    if v_es_lifetime then
        update public.suscripciones s
           set es_lifetime = true,
               lifetime_otorgado_en = timezone('utc'::text, now()),
               lifetime_otorgado_por = auth.uid(),
               lifetime_motivo = v_motivo,
               actualizado_en = timezone('utc'::text, now())
         where s.id = v_susc.id
         returning * into v_susc;
    else
        -- Revocar: la historia queda en audit_log, la fila no arrastra datos.
        update public.suscripciones s
           set es_lifetime = false,
               lifetime_otorgado_en = null,
               lifetime_otorgado_por = null,
               lifetime_motivo = null,
               actualizado_en = timezone('utc'::text, now())
         where s.id = v_susc.id
         returning * into v_susc;
    end if;

    -- Auditoría: quién otorgó/revocó, cuándo y por qué (misma transacción).
    select u.email into v_actor_email
      from auth.users u
     where u.id = auth.uid();

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        v_actor_email,
        case when v_es_lifetime then 'founder_activado' else 'founder_revocado' end,
        'suscripcion',
        p_negocio_id::text,
        case when v_es_lifetime then
            jsonb_build_object(
                'motivo', v_motivo,
                'plan_id', v_susc.plan_id,
                'estado', v_susc.estado,
                'fecha_vencimiento', v_susc.fecha_vencimiento,
                'otorgado_en', v_susc.lifetime_otorgado_en
            )
        else
            jsonb_build_object(
                'motivo', v_motivo,
                'otorgado_en_anterior', v_otorgado_en,
                'otorgado_por_anterior', v_otorgado_por
            )
        end
    );

    return jsonb_build_object(
        'ok', true,
        'negocio_id', p_negocio_id,
        'es_lifetime', v_susc.es_lifetime,
        'sin_cambios', false,
        'otorgado_en', v_susc.lifetime_otorgado_en,
        'motivo', v_susc.lifetime_motivo
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

comment on function public.admin_marcar_lifetime(uuid, boolean, text) is
    'Fase A: otorga/revoca la licencia Founder/Lifetime de un negocio (solo superadmin) con motivo, trazabilidad y auditoría. Idempotente y sin cupo de cantidad.';
-- ============================================================================
-- PARTE 5 - F24: admin_actualizar_modulos
-- Origen: supabase/migrations/20261212000000_tools_saas.sql lineas 246-285
-- Actualiza negocios.modulos (feature flags). Solo superadmin.
-- ============================================================================
-- 4. RPC: feature flags por negocio (solo superadmin).
-- ----------------------------------------------------------------------------
create or replace function public.admin_actualizar_modulos(
    p_negocio_id uuid,
    p_modulos jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_modulos jsonb;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_modulos is null or jsonb_typeof(p_modulos) <> 'object' then
        return jsonb_build_object('ok', false, 'motivo', 'modulos_invalidos');
    end if;

    v_modulos := jsonb_build_object(
        'catalogo', coalesce((p_modulos->>'catalogo')::boolean, true),
        'variantes', coalesce((p_modulos->>'variantes')::boolean, true),
        'pitch_mode', coalesce((p_modulos->>'pitch_mode')::boolean, true)
    );

    update public.negocios n
       set modulos = v_modulos,
           actualizado_en = timezone('utc'::text, now())
     where n.id = p_negocio_id;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    return jsonb_build_object('ok', true, 'negocio_id', p_negocio_id, 'modulos', v_modulos);
end;
$fn$;
-- ============================================================================
-- PARTE 6 - F24: admin_generar_cupon
-- Origen: supabase/migrations/20261212000000_tools_saas.sql lineas 287-347
-- Genera cupones PROMO desde Superadmin. Solo superadmin.
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 5. RPC: generar cupón prepago (solo superadmin).
-- ----------------------------------------------------------------------------
create or replace function public.admin_generar_cupon(
    p_dias int,
    p_monto numeric default 0,
    p_usos int default 1
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_codigo text;
    v_id uuid;
    v_intentos int := 0;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;
    if p_dias is null or p_dias <= 0 then
        return jsonb_build_object('ok', false, 'motivo', 'dias_invalidos');
    end if;
    if p_monto is null or p_monto < 0 then
        return jsonb_build_object('ok', false, 'motivo', 'monto_invalido');
    end if;
    if p_usos is null or p_usos <= 0 then
        return jsonb_build_object('ok', false, 'motivo', 'usos_invalidos');
    end if;

    while v_id is null and v_intentos < 8 loop
        v_intentos := v_intentos + 1;
        v_codigo := 'PROMO-' || p_dias || 'D-' ||
            upper(substr(md5(random()::text), 1, 6));
        begin
            insert into public.cupones_prepago
                (codigo, dias_duracion, monto_saldo, usos_totales, usos_restantes, activo)
            values
                (v_codigo, p_dias, p_monto, p_usos, p_usos, true)
            returning id into v_id;
        exception when unique_violation then
            v_id := null;
        end;
    end loop;

    if v_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'error');
    end if;

    return jsonb_build_object(
        'ok', true,
        'id', v_id,
        'codigo', v_codigo,
        'dias_duracion', p_dias,
        'monto_saldo', p_monto,
        'usos_totales', p_usos,
        'usos_restantes', p_usos
    );
end;
$fn$;
-- ============================================================================
-- PARTE 7 - F24: canjear_cupon_prepago (version base; F102 la mejora luego)
-- Origen: supabase/migrations/20261212000000_tools_saas.sql lineas 349-411
-- Acredita saldo/dias al negocio del usuario. No toca caja.
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 6. RPC: canjear cupón (cualquier miembro activo del negocio).
-- ----------------------------------------------------------------------------
create or replace function public.canjear_cupon_prepago(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid uuid := auth.uid();
    v_negocio uuid;
    v_cupon public.cupones_prepago%rowtype;
    v_susc public.suscripciones%rowtype;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select * into v_cupon
      from public.cupones_prepago c
     where upper(btrim(c.codigo)) = upper(btrim(coalesce(p_codigo, '')))
     for update;

    if not found or not v_cupon.activo or v_cupon.usos_restantes <= 0 then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    v_susc := public.f4_asegurar_suscripcion(v_negocio);

    update public.cupones_prepago c
       set usos_restantes = c.usos_restantes - 1,
           activo = case when c.usos_restantes - 1 <= 0 then false else c.activo end
     where c.id = v_cupon.id;

    update public.suscripciones s
       set saldo_disponible = s.saldo_disponible + v_cupon.monto_saldo,
           estado = 'activo',
           fecha_inicio = coalesce(s.fecha_inicio, timezone('utc'::text, now())),
           fecha_vencimiento = greatest(
               coalesce(s.fecha_vencimiento, timezone('utc'::text, now())),
               timezone('utc'::text, now())
           ) + (v_cupon.dias_duracion || ' days')::interval,
           actualizado_en = timezone('utc'::text, now())
     where s.id = v_susc.id
     returning * into v_susc;

    return jsonb_build_object(
        'ok', true,
        'motivo', 'canjeado',
        'dias_agregados', v_cupon.dias_duracion,
        'monto_agregado', v_cupon.monto_saldo,
        'saldo_disponible', v_susc.saldo_disponible,
        'fecha_vencimiento', v_susc.fecha_vencimiento,
        'es_lifetime', v_susc.es_lifetime
    );
end;
$fn$;
-- ============================================================================
-- PARTE 8 - Permisos de F24 (firmas reales)
-- Origen: bloque propio
-- Sin grants huerfanos: usa la firma (uuid, boolean, text) de lifetime.
-- ============================================================================
revoke all on function public.admin_marcar_lifetime(uuid, boolean, text) from public;
revoke all on function public.admin_marcar_lifetime(uuid, boolean, text) from anon;
revoke all on function public.admin_actualizar_modulos(uuid, jsonb) from public;
revoke all on function public.admin_generar_cupon(int, numeric, int) from public;
revoke all on function public.canjear_cupon_prepago(text) from public;

grant execute on function public.admin_marcar_lifetime(uuid, boolean, text) to authenticated;
grant execute on function public.admin_actualizar_modulos(uuid, jsonb) to authenticated;
grant execute on function public.admin_generar_cupon(int, numeric, int) to authenticated;
grant execute on function public.canjear_cupon_prepago(text) to authenticated;
-- ============================================================================
-- PARTE 9 - F101: configuracion de cobro de la plataforma
-- Origen: supabase/migrations/20270141080000_configuracion_cobro.sql lineas 12-111
-- Tabla singleton configuracion_plataforma + datos_cobro_plataforma + admin_guardar_configuracion_cobro.
-- ============================================================================
begin;

create table if not exists public.configuracion_plataforma (
    id                 boolean primary key default true check (id = true),
    alias_pago         text,
    cbu                text,
    whatsapp_cobro     text,
    mensaje_activacion text,
    actualizado_en     timestamptz not null default timezone('utc'::text, now())
);

comment on table public.configuracion_plataforma is
    'Configuración global de cobro y activación. Singleton; acceso solo por RPCs.';

alter table public.configuracion_plataforma enable row level security;
revoke all on public.configuracion_plataforma from public, anon, authenticated;

insert into public.configuracion_plataforma (id)
values (true)
on conflict (id) do nothing;

create or replace function public.datos_cobro_plataforma()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_alias    text;
    v_cbu      text;
    v_whatsapp text;
    v_mensaje  text;
begin
    if auth.uid() is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select alias_pago, cbu, whatsapp_cobro, mensaje_activacion
      into v_alias, v_cbu, v_whatsapp, v_mensaje
      from public.configuracion_plataforma
     where id = true;

    return jsonb_build_object(
        'ok', true,
        'alias', coalesce(v_alias, ''),
        'cbu', coalesce(v_cbu, ''),
        'whatsapp', coalesce(v_whatsapp, ''),
        'mensaje', coalesce(v_mensaje, '')
    );
end;
$fn$;

revoke all on function public.datos_cobro_plataforma() from public;
revoke all on function public.datos_cobro_plataforma() from anon;
grant execute on function public.datos_cobro_plataforma() to authenticated;

create or replace function public.admin_guardar_configuracion_cobro(
    p_alias text,
    p_cbu text,
    p_whatsapp text,
    p_mensaje text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    insert into public.configuracion_plataforma (
        id, alias_pago, cbu, whatsapp_cobro, mensaje_activacion, actualizado_en
    ) values (
        true,
        nullif(left(btrim(coalesce(p_alias, '')), 120), ''),
        nullif(left(btrim(coalesce(p_cbu, '')), 40), ''),
        nullif(left(btrim(coalesce(p_whatsapp, '')), 40), ''),
        nullif(left(btrim(coalesce(p_mensaje, '')), 500), ''),
        timezone('utc'::text, now())
    )
    on conflict (id) do update
       set alias_pago = excluded.alias_pago,
           cbu = excluded.cbu,
           whatsapp_cobro = excluded.whatsapp_cobro,
           mensaje_activacion = excluded.mensaje_activacion,
           actualizado_en = excluded.actualizado_en;

    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.admin_guardar_configuracion_cobro(text, text, text, text) from public;
revoke all on function public.admin_guardar_configuracion_cobro(text, text, text, text) from anon;
grant execute on function public.admin_guardar_configuracion_cobro(text, text, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
-- ============================================================================
-- PARTE 10 - F102: codigos GADU (ciclo 30 visible / 40 real)
-- Origen: supabase/migrations/20270141090000_codigos_gadu.sql lineas 1-564
-- Extiende cupones_prepago y suscripciones; reemplaza canjear_cupon_prepago y mi_suscripcion.
-- ============================================================================
-- ============================================================================
-- Fase 102 · Códigos GADU, ciclo visible 30 días / real 40 días
--
-- Extiende el motor existente de `cupones_prepago`:
--   - códigos GADU-XXXXXXX sin caracteres ambiguos;
--   - código permanente por negocio, reutilizable mes a mes;
--   - ciclo 30 días visibles + 10 días de gracia (40 reales);
--   - renovación sin acumular días libres;
--   - Founder no se toca;
--   - sincroniza negocios.plan_codigo / plan_pro.
--
-- Los códigos PROMO-... existentes siguen funcionando.
-- Idempotente.
-- ============================================================================

begin;

alter table public.cupones_prepago
    add column if not exists negocio_id uuid references public.negocios(id) on delete cascade,
    add column if not exists expira_en timestamptz,
    add column if not exists fecha_ancla timestamptz,
    add column if not exists inicio_ciclo timestamptz,
    add column if not exists visible_hasta timestamptz,
    add column if not exists corte_real timestamptz;

alter table public.suscripciones
    add column if not exists fecha_visible_hasta timestamptz;

comment on column public.cupones_prepago.negocio_id is
    'Código GADU atado al negocio; null en los códigos PROMO históricos.';
comment on column public.cupones_prepago.expira_en is
    'Vencimiento del código (no del ciclo de suscripción).';
comment on column public.suscripciones.fecha_visible_hasta is
    'Fin de los 30 días visibles; fecha_vencimiento sigue siendo el corte real de 40 días.';

-- Compatibilidad: para filas viejas, la fecha visible es la que ya mostraba la app.
update public.suscripciones
   set fecha_visible_hasta = fecha_vencimiento
 where fecha_visible_hasta is null;

-- ----------------------------------------------------------------------------
-- 1. Generador de códigos seguros: 7 caracteres, sin 0/O/1/I.
-- ----------------------------------------------------------------------------
create or replace function public.generar_codigo_gadu()
returns text
language plpgsql
as $fn$
declare
    v_alfa text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    v_codigo text := 'GADU-';
begin
    for i in 1..7 loop
        v_codigo := v_codigo ||
            substr(v_alfa, 1 + floor(random() * length(v_alfa))::integer, 1);
    end loop;
    return v_codigo;
end;
$fn$;

revoke all on function public.generar_codigo_gadu() from public;

-- ----------------------------------------------------------------------------
-- 2. Activar/reiniciar un ciclo GADU sin acumular días.
-- ----------------------------------------------------------------------------
create or replace function public.f_gadu_activar_ciclo(
    p_negocio_id uuid,
    p_cupon_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_cupon    public.cupones_prepago%rowtype;
    v_plan     public.planes%rowtype;
    v_susc     public.suscripciones%rowtype;
    v_ancla    timestamptz;
    v_inicio   timestamptz;
    v_visible  timestamptz;
    v_corte    timestamptz;
begin
    select * into v_cupon
      from public.cupones_prepago
     where id = p_cupon_id
       for update;

    if not found or v_cupon.negocio_id is distinct from p_negocio_id then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    select * into v_susc
      from public.f4_asegurar_suscripcion(p_negocio_id);

    if coalesce(v_susc.es_lifetime, false) then
        return jsonb_build_object(
            'ok', true,
            'motivo', 'es_founder',
            'es_lifetime', true
        );
    end if;

    select p.* into v_plan
      from public.planes p
     where p.id = coalesce(v_cupon.plan_id, v_susc.plan_id);
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'plan_invalido');
    end if;

    -- Opción A: ancla fija del contrato. El siguiente ciclo arranca exactamente
    -- al terminar el ciclo visible anterior. Si se paga durante la gracia, el
    -- nuevo ciclo sigue anclado a esa fecha (no se regala el remanente de los
    -- 10 días). Si ya pasó el corte real, se considera una nueva habilitación.
    if v_cupon.inicio_ciclo is null then
        -- Primer uso: el ancla es la habilitación real, no la fecha en que se
        -- generó el código.
        v_ancla := timezone('utc'::text, now());
        v_inicio := v_ancla;
    elsif v_cupon.fecha_ancla is null
       or (v_cupon.corte_real is not null
           and timezone('utc'::text, now()) > v_cupon.corte_real) then
        v_ancla := timezone('utc'::text, now());
        v_inicio := v_ancla;
    else
        v_ancla := v_cupon.fecha_ancla;
        v_inicio := coalesce(
            v_cupon.visible_hasta,
            v_cupon.inicio_ciclo + interval '30 days',
            timezone('utc'::text, now())
        );
    end if;

    v_visible := v_inicio + interval '30 days';
    v_corte   := v_inicio + interval '40 days';

    update public.cupones_prepago
       set fecha_ancla = v_ancla,
           inicio_ciclo = v_inicio,
           visible_hasta = v_visible,
           corte_real = v_corte,
           expira_en = greatest(
               coalesce(expira_en, v_corte),
               v_corte + interval '30 days'
           ),
           plan_id = v_plan.id
     where id = v_cupon.id;

    update public.suscripciones
       set plan_id = v_plan.id,
           estado = 'activo',
           fecha_inicio = coalesce(fecha_inicio, v_inicio),
           fecha_visible_hasta = v_visible,
           fecha_vencimiento = v_corte,
           actualizado_en = timezone('utc'::text, now())
     where negocio_id = p_negocio_id;

    update public.negocios
       set plan_codigo = v_plan.codigo,
           plan_pro = coalesce(v_plan.libera_landing, false),
           actualizado_en = timezone('utc'::text, now())
     where id = p_negocio_id;

    return jsonb_build_object(
        'ok', true,
        'motivo', 'ciclo_activado',
        'inicio_ciclo', v_inicio,
        'fecha_visible_hasta', v_visible,
        'fecha_corte_real', v_corte,
        'dias_visibles', 30,
        'dias_reales', 40,
        'plan_id', v_plan.id,
        'plan_nombre', v_plan.nombre
    );
end;
$fn$;

revoke all on function public.f_gadu_activar_ciclo(uuid, uuid) from public;
revoke all on function public.f_gadu_activar_ciclo(uuid, uuid) from anon;
grant execute on function public.f_gadu_activar_ciclo(uuid, uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Generar (o recuperar) el código GADU permanente del negocio.
-- ----------------------------------------------------------------------------
create or replace function public.admin_generar_codigo_gadu(
    p_negocio_id uuid,
    p_plan_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan     public.planes%rowtype;
    v_codigo   text;
    v_existente public.cupones_prepago%rowtype;
    v_id       uuid;
    v_intentos integer := 0;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;
    if not exists (select 1 from public.negocios where id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'negocio_invalido');
    end if;

    select p.* into v_plan
      from public.planes p
     where p.codigo = lower(btrim(coalesce(p_plan_codigo, '')))
       and coalesce(p.activo, true) = true;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'plan_invalido');
    end if;

    select * into v_existente
      from public.cupones_prepago
     where negocio_id = p_negocio_id
       and codigo like 'GADU-%'
     order by creado_en desc
     limit 1;

    if found then
        return jsonb_build_object(
            'ok', true,
            'codigo', v_existente.codigo,
            'reutilizado', true,
            'plan_nombre', v_plan.nombre,
            'plan_id', v_plan.id
        );
    end if;

    while v_id is null and v_intentos < 12 loop
        v_intentos := v_intentos + 1;
        v_codigo := public.generar_codigo_gadu();
        begin
            insert into public.cupones_prepago (
                codigo, dias_duracion, monto_saldo, usos_totales,
                usos_restantes, activo, plan_id, negocio_id,
                expira_en, fecha_ancla
            ) values (
                v_codigo, 30, 0, 1, 1, true, v_plan.id, p_negocio_id,
                timezone('utc'::text, now()) + interval '365 days',
                timezone('utc'::text, now())
            )
            returning id into v_id;
        exception when unique_violation then
            v_id := null;
        end;
    end loop;

    if v_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'error_generacion');
    end if;

    return jsonb_build_object(
        'ok', true,
        'codigo', v_codigo,
        'reutilizado', false,
        'plan_nombre', v_plan.nombre,
        'plan_id', v_plan.id
    );
end;
$fn$;

revoke all on function public.admin_generar_codigo_gadu(uuid, text) from public;
revoke all on function public.admin_generar_codigo_gadu(uuid, text) from anon;
grant execute on function public.admin_generar_codigo_gadu(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Rehabilitar el mismo código, un ciclo limpio.
-- ----------------------------------------------------------------------------
create or replace function public.admin_rehabilitar_gadu(
    p_negocio_id uuid,
    p_plan_codigo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_gen      jsonb;
    v_cupon    public.cupones_prepago%rowtype;
    v_plan     public.planes%rowtype;
    v_result   jsonb;
    v_codigo_plan text;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select * into v_cupon
      from public.cupones_prepago
     where negocio_id = p_negocio_id
       and codigo like 'GADU-%'
     order by creado_en desc
     limit 1;

    if not found then
        v_codigo_plan := coalesce(nullif(btrim(p_plan_codigo), ''), 'pro');
        v_gen := public.admin_generar_codigo_gadu(p_negocio_id, v_codigo_plan);
        if coalesce((v_gen->>'ok')::boolean, false) is false then
            return v_gen;
        end if;
        select * into v_cupon
          from public.cupones_prepago
         where negocio_id = p_negocio_id
           and codigo like 'GADU-%'
         order by creado_en desc
         limit 1;
    end if;

    v_codigo_plan := coalesce(
        nullif(btrim(p_plan_codigo), ''),
        (select p.codigo from public.planes p where p.id = v_cupon.plan_id),
        'pro'
    );

    select p.* into v_plan
      from public.planes p
     where p.codigo = lower(v_codigo_plan)
       and coalesce(p.activo, true) = true;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'plan_invalido');
    end if;

    update public.cupones_prepago
       set usos_restantes = 1,
           usos_totales = 1,
           activo = true,
           plan_id = v_plan.id
     where id = v_cupon.id;

    v_result := public.f_gadu_activar_ciclo(p_negocio_id, v_cupon.id);
    if coalesce((v_result->>'ok')::boolean, false) is false then
        return v_result;
    end if;

    -- La rehabilitación ya aplicó el ciclo: el código queda consumido hasta
    -- la próxima rehabilitación mensual, que reutiliza el mismo código.
    update public.cupones_prepago
       set usos_restantes = 0,
           activo = false
     where id = v_cupon.id;

    return v_result || jsonb_build_object(
        'codigo', v_cupon.codigo,
        'plan_nombre', v_plan.nombre
    );
end;
$fn$;

revoke all on function public.admin_rehabilitar_gadu(uuid, text) from public;
revoke all on function public.admin_rehabilitar_gadu(uuid, text) from anon;
grant execute on function public.admin_rehabilitar_gadu(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Canje: GADU (ciclo limpio) / PROMO (compatibilidad).
-- ----------------------------------------------------------------------------
create or replace function public.canjear_cupon_prepago(p_codigo text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_cupon     public.cupones_prepago%rowtype;
    v_susc      public.suscripciones%rowtype;
    v_result    jsonb;
    v_plan_nombre text;
    v_es_gadu   boolean;
    v_plan_id   uuid;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select * into v_cupon
      from public.cupones_prepago c
     where upper(btrim(c.codigo)) = upper(btrim(coalesce(p_codigo, '')))
       for update;

    if not found
       or not v_cupon.activo
       or v_cupon.usos_restantes <= 0
       or (v_cupon.expira_en is not null and v_cupon.expira_en <= timezone('utc'::text, now())) then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_cupon.negocio_id is not null and v_cupon.negocio_id <> v_negocio then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    v_susc := public.f4_asegurar_suscripcion(v_negocio);
    if coalesce(v_susc.es_lifetime, false) then
        return jsonb_build_object(
            'ok', true,
            'motivo', 'es_founder',
            'es_lifetime', true,
            'dias_agregados', 0
        );
    end if;

    v_es_gadu := v_cupon.negocio_id is not null
                 or upper(v_cupon.codigo) like 'GADU-%';

    if v_es_gadu then
        v_result := public.f_gadu_activar_ciclo(v_negocio, v_cupon.id);
        if coalesce((v_result->>'ok')::boolean, false) is false then
            return v_result;
        end if;

        update public.cupones_prepago
           set usos_restantes = 0,
               activo = false
         where id = v_cupon.id;

        select p.nombre into v_plan_nombre
          from public.planes p
         where p.id = v_cupon.plan_id;

        return v_result || jsonb_build_object(
            'motivo', 'canjeado',
            'dias_agregados', 30,
            'monto_agregado', 0,
            'plan_nombre', v_plan_nombre
        );
    end if;

    -- Compatibilidad con PROMO-...: conserva el comportamiento aditivo.
    update public.cupones_prepago
       set usos_restantes = usos_restantes - 1,
           activo = case when usos_restantes - 1 <= 0 then false else activo end
     where id = v_cupon.id;

    v_plan_id := coalesce(v_cupon.plan_id, v_susc.plan_id);

    update public.suscripciones
       set saldo_disponible = saldo_disponible + v_cupon.monto_saldo,
           estado = 'activo',
           plan_id = coalesce(v_plan_id, plan_id),
           fecha_inicio = coalesce(fecha_inicio, timezone('utc'::text, now())),
           fecha_visible_hasta = greatest(
               coalesce(fecha_visible_hasta, fecha_vencimiento, timezone('utc'::text, now())),
               timezone('utc'::text, now())
           ) + (v_cupon.dias_duracion || ' days')::interval,
           fecha_vencimiento = greatest(
               coalesce(fecha_vencimiento, timezone('utc'::text, now())),
               timezone('utc'::text, now())
           ) + (v_cupon.dias_duracion || ' days')::interval,
           actualizado_en = timezone('utc'::text, now())
     where negocio_id = v_negocio
     returning * into v_susc;

    select p.nombre into v_plan_nombre
      from public.planes p
     where p.id = v_susc.plan_id;

    update public.negocios n
       set plan_codigo = (select p.codigo from public.planes p where p.id = v_susc.plan_id),
           plan_pro = coalesce((select p.libera_landing from public.planes p where p.id = v_susc.plan_id), false),
           actualizado_en = timezone('utc'::text, now())
     where n.id = v_negocio;

    return jsonb_build_object(
        'ok', true,
        'motivo', 'canjeado',
        'dias_agregados', v_cupon.dias_duracion,
        'monto_agregado', v_cupon.monto_saldo,
        'saldo_disponible', v_susc.saldo_disponible,
        'fecha_vencimiento', v_susc.fecha_vencimiento,
        'fecha_visible_hasta', v_susc.fecha_visible_hasta,
        'plan_id', v_susc.plan_id,
        'plan_nombre', v_plan_nombre
    );
end;
$fn$;

revoke all on function public.canjear_cupon_prepago(text) from public;
grant execute on function public.canjear_cupon_prepago(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Exponer la fecha visible (30) sin cambiar el corte real (40).
-- ----------------------------------------------------------------------------
create or replace function public.mi_suscripcion()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid      uuid := auth.uid();
    v_negocio  uuid;
    v_nombre   text;
    v_panel    jsonb;
    v_visible  timestamptz;
    v_dias_visibles integer;
    v_en_gracia boolean;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select n.nombre_negocio into v_nombre
      from public.negocios n
     where n.id = v_negocio;

    select coalesce(s.fecha_visible_hasta, s.fecha_vencimiento)
      into v_visible
      from public.suscripciones s
     where s.negocio_id = v_negocio
     limit 1;

    v_panel := public.f4_panel_suscripcion_json(v_negocio);
    v_dias_visibles := case
        when v_visible is null then 0
        else greatest(0, (v_visible::date - current_date))
    end;
    v_en_gracia := v_visible is not null
        and v_visible < timezone('utc'::text, now())
        and coalesce((v_panel->>'vencida')::boolean, false) is false;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'nombre_negocio', v_nombre,
        'plan', v_panel->'plan',
        'suscripcion', jsonb_set(
            v_panel->'suscripcion',
            '{fecha_visible_hasta}',
            coalesce(to_jsonb(v_visible), 'null'::jsonb)
        ),
        'estado_efectivo', v_panel->'estado_efectivo',
        'dias_restantes', v_panel->'dias_restantes',
        'fecha_visible_hasta', v_visible,
        'dias_visibles_restantes', v_dias_visibles,
        'en_gracia', v_en_gracia,
        'vencida', v_panel->'vencida',
        'bloqueada', v_panel->'bloqueada',
        'motivo', v_panel->'motivo',
        'es_gratis', v_panel->'es_gratis',
        'es_lifetime', v_panel->'es_lifetime',
        'uso', v_panel->'uso',
        'limites', v_panel->'limites',
        'sin_suscripcion', v_panel->'sin_suscripcion'
    );
end;
$fn$;

commit;

notify pgrst, 'reload schema';
-- ============================================================================
-- PARTE 11 - F107: correcciones de codigos GADU
-- Origen: supabase/migrations/20270141130000_codigos_gadu_fixes.sql lineas 1-260
-- Reemplaza admin_generar_codigo_gadu / admin_rehabilitar_gadu y agrega admin_codigo_gadu.
-- ============================================================================
-- ----------------------------------------------------------------------------
-- Fase 107 · Códigos GADU: correcciones de reutilización y Founder
--
-- * Reutilizar un código sincroniza plan_id y extiende expira_en 365 días.
-- * Rehabilitar extiende expira_en y protege a Founder antes de tocar el cupón.
-- * admin_codigo_gadu() permite mostrar el código existente sin generarlo.
--
-- Idempotente y aditiva. No borra datos ni ejecuta migraciones históricas.
-- ----------------------------------------------------------------------------

create or replace function public.admin_generar_codigo_gadu(
    p_negocio_id uuid,
    p_plan_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan     public.planes%rowtype;
    v_codigo   text;
    v_existente public.cupones_prepago%rowtype;
    v_id       uuid;
    v_intentos integer := 0;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;
    if not exists (select 1 from public.negocios where id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'negocio_invalido');
    end if;

    select p.* into v_plan
      from public.planes p
     where p.codigo = lower(btrim(coalesce(p_plan_codigo, '')))
       and coalesce(p.activo, true) = true;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'plan_invalido');
    end if;

    select * into v_existente
      from public.cupones_prepago
     where negocio_id = p_negocio_id
       and codigo like 'GADU-%'
     order by creado_en desc
     limit 1;

    if found then
        -- El código es permanente por negocio, pero el plan puede cambiar:
        -- sincronizarlo y renovar su vencimiento al reutilizarlo.
        update public.cupones_prepago
           set plan_id = v_plan.id,
               expira_en = greatest(
                   coalesce(expira_en, timezone('utc'::text, now())),
                   timezone('utc'::text, now()) + interval '365 days'
               )
         where id = v_existente.id;

        return jsonb_build_object(
            'ok', true,
            'codigo', v_existente.codigo,
            'reutilizado', true,
            'plan_nombre', v_plan.nombre,
            'plan_id', v_plan.id,
            'plan_codigo', v_plan.codigo
        );
    end if;

    while v_id is null and v_intentos < 12 loop
        v_intentos := v_intentos + 1;
        v_codigo := public.generar_codigo_gadu();
        begin
            insert into public.cupones_prepago (
                codigo, dias_duracion, monto_saldo, usos_totales,
                usos_restantes, activo, plan_id, negocio_id,
                expira_en, fecha_ancla
            ) values (
                v_codigo, 30, 0, 1, 1, true, v_plan.id, p_negocio_id,
                timezone('utc'::text, now()) + interval '365 days',
                timezone('utc'::text, now())
            )
            returning id into v_id;
        exception when unique_violation then
            v_id := null;
        end;
    end loop;

    if v_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'error_generacion');
    end if;

    return jsonb_build_object(
        'ok', true,
        'codigo', v_codigo,
        'reutilizado', false,
        'plan_nombre', v_plan.nombre,
        'plan_id', v_plan.id,
        'plan_codigo', v_plan.codigo
    );
end;
$fn$;

create or replace function public.admin_rehabilitar_gadu(
    p_negocio_id uuid,
    p_plan_codigo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_gen      jsonb;
    v_cupon    public.cupones_prepago%rowtype;
    v_plan     public.planes%rowtype;
    v_result   jsonb;
    v_codigo_plan text;
    v_susc     public.suscripciones%rowtype;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if not exists (select 1 from public.negocios where id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'negocio_invalido');
    end if;

    -- Founder: no se toca el cupón ni el ciclo.
    select * into v_susc
      from public.f4_asegurar_suscripcion(p_negocio_id);
    if coalesce(v_susc.es_lifetime, false) then
        return jsonb_build_object(
            'ok', true,
            'motivo', 'es_founder',
            'es_lifetime', true
        );
    end if;

    select * into v_cupon
      from public.cupones_prepago
     where negocio_id = p_negocio_id
       and codigo like 'GADU-%'
     order by creado_en desc
     limit 1;

    if not found then
        v_codigo_plan := coalesce(nullif(btrim(p_plan_codigo), ''), 'pro');
        v_gen := public.admin_generar_codigo_gadu(p_negocio_id, v_codigo_plan);
        if coalesce((v_gen->>'ok')::boolean, false) is false then
            return v_gen;
        end if;
        select * into v_cupon
          from public.cupones_prepago
         where negocio_id = p_negocio_id
           and codigo like 'GADU-%'
         order by creado_en desc
         limit 1;
    end if;

    v_codigo_plan := coalesce(
        nullif(btrim(p_plan_codigo), ''),
        (select p.codigo from public.planes p where p.id = v_cupon.plan_id),
        'pro'
    );

    select p.* into v_plan
      from public.planes p
     where p.codigo = lower(v_codigo_plan)
       and coalesce(p.activo, true) = true;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'plan_invalido');
    end if;

    update public.cupones_prepago
       set usos_restantes = 1,
           usos_totales = 1,
           activo = true,
           plan_id = v_plan.id,
           expira_en = greatest(
               coalesce(expira_en, timezone('utc'::text, now())),
               timezone('utc'::text, now()) + interval '365 days'
           )
     where id = v_cupon.id;

    v_result := public.f_gadu_activar_ciclo(p_negocio_id, v_cupon.id);
    if coalesce((v_result->>'ok')::boolean, false) is false then
        return v_result;
    end if;

    -- La rehabilitación ya aplicó el ciclo: el código queda consumido hasta
    -- la próxima rehabilitación mensual, que reutiliza el mismo código.
    update public.cupones_prepago
       set usos_restantes = 0,
           activo = false
     where id = v_cupon.id;

    return v_result || jsonb_build_object(
        'codigo', v_cupon.codigo,
        'plan_nombre', v_plan.nombre
    );
end;
$fn$;

create or replace function public.admin_codigo_gadu(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_cupon public.cupones_prepago%rowtype;
    v_plan  public.planes%rowtype;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select * into v_cupon
      from public.cupones_prepago c
     where c.negocio_id = p_negocio_id
       and upper(c.codigo) like 'GADU-%'
     order by c.creado_en desc
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select * into v_plan
      from public.planes p
     where p.id = v_cupon.plan_id;

    return jsonb_build_object(
        'ok', true,
        'codigo', v_cupon.codigo,
        'reutilizado', true,
        'plan_id', v_cupon.plan_id,
        'plan_codigo', v_plan.codigo,
        'plan_nombre', v_plan.nombre,
        'expira_en', v_cupon.expira_en,
        'activo', v_cupon.activo,
        'usos_restantes', v_cupon.usos_restantes
    );
end;
$fn$;

revoke all on function public.admin_generar_codigo_gadu(uuid, text) from public;
revoke all on function public.admin_generar_codigo_gadu(uuid, text) from anon;
grant execute on function public.admin_generar_codigo_gadu(uuid, text) to authenticated;

revoke all on function public.admin_rehabilitar_gadu(uuid, text) from public;
revoke all on function public.admin_rehabilitar_gadu(uuid, text) from anon;
grant execute on function public.admin_rehabilitar_gadu(uuid, text) to authenticated;

revoke all on function public.admin_codigo_gadu(uuid) from public;
revoke all on function public.admin_codigo_gadu(uuid) from anon;
grant execute on function public.admin_codigo_gadu(uuid) to authenticated;

notify pgrst, 'reload schema';
-- ============================================================================
-- PARTE 12 - F108: columnas y tabla horaria para analitica
-- Origen: supabase/migrations/20270141140000_analitica_catalogo.sql lineas 19-63
-- Solo estructura necesaria para admin_trafico_negocio.
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 1. Columnas nuevas
-- ----------------------------------------------------------------------------
alter table public.catalogo_trafico_diario
    add column if not exists sesiones_tiempo integer not null default 0,
    add column if not exists segundos_total  bigint  not null default 0,
    add column if not exists guardados       integer not null default 0,
    add column if not exists compartidos     integer not null default 0;

alter table public.producto_vistas_diarias
    add column if not exists guardados      integer not null default 0,
    add column if not exists compartidos    integer not null default 0,
    add column if not exists clics_whatsapp integer not null default 0;

-- Compatibilidad: los compartires históricos ya estaban en clics_compartir.
update public.catalogo_trafico_diario
   set compartidos = clics_compartir
 where compartidos = 0
   and clics_compartir > 0;

-- ----------------------------------------------------------------------------
-- 2. Contadores por hora (una fila por negocio/hora)
-- ----------------------------------------------------------------------------
create table if not exists public.catalogo_trafico_horario (
    negocio_id     uuid not null references public.negocios(id) on delete cascade,
    hora           timestamptz not null,
    visitas        integer not null default 0,
    sesiones       integer not null default 0,
    actualizado_en timestamptz not null default now(),
    primary key (negocio_id, hora)
);

create index if not exists idx_trafico_horario_hora
    on public.catalogo_trafico_horario (hora desc);

create index if not exists idx_trafico_horario_negocio
    on public.catalogo_trafico_horario (negocio_id, hora desc);

alter table public.catalogo_trafico_horario enable row level security;

revoke all on table public.catalogo_trafico_horario from public;
revoke all on table public.catalogo_trafico_horario from anon, authenticated;

comment on table public.catalogo_trafico_horario is
    'Fase 108: visitas/sesiones por hora del catálogo, agregadas y anónimas.';
-- ============================================================================
-- PARTE 13 - F108: admin_trafico_negocio
-- Origen: supabase/migrations/20270141140000_analitica_catalogo.sql lineas 786-1049
-- Ficha de trafico por negocio para Superadmin. Solo lectura.
-- ============================================================================
-- 7. Ficha de un negocio para Superadmin
-- ----------------------------------------------------------------------------
create or replace function public.admin_trafico_negocio(
    p_negocio_id uuid,
    p_dias integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias    integer := greatest(1, least(coalesce(p_dias, 30), 365));
    v_desde   date;
    v_negocio jsonb;
    v_serie   jsonb;
    v_top     jsonb;
    v_horas   jsonb;
    v_ventas  bigint;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    v_desde := current_date - (v_dias - 1);

    with susc as (
        select distinct on (s.negocio_id)
               s.negocio_id, s.plan_id, s.estado,
               s.fecha_vencimiento, s.fecha_visible_hasta,
               coalesce(s.es_lifetime, false) as es_lifetime
          from public.suscripciones s
         where s.negocio_id = p_negocio_id
         order by s.negocio_id, s.actualizado_en desc nulls last
    ),
    prod as (
        select p.negocio_id,
               count(*)::int as cargados,
               count(*) filter (
                   where p.activo = true
                     and p.stock_actual > 0
                     and not (
                         coalesce(p.oculto, false)
                         and (p.oculto_hasta is null or p.oculto_hasta > current_date)
                     )
               )::int as publicados
          from public.productos p
         where p.negocio_id = p_negocio_id
         group by p.negocio_id
    ),
    trafico as (
        select t.negocio_id,
               sum(t.visitas)::int           as visitas,
               sum(t.vistas_producto)::int   as vistas,
               sum(t.guardados)::int         as guardados,
               sum(t.compartidos)::int       as compartidos,
               sum(t.clics_whatsapp)::int    as whatsapp,
               sum(t.segundos_total)::bigint as segundos,
               sum(t.sesiones_tiempo)::int   as sesiones_tiempo
          from public.catalogo_trafico_diario t
         where t.negocio_id = p_negocio_id
           and t.dia >= v_desde
         group by t.negocio_id
    ),
    gadu as (
        select distinct on (c.negocio_id)
               c.negocio_id, c.codigo, c.plan_id, c.expira_en, c.activo,
               c.usos_restantes, c.inicio_ciclo, c.visible_hasta, c.corte_real
          from public.cupones_prepago c
         where c.negocio_id = p_negocio_id
           and upper(c.codigo) like 'GADU-%'
         order by c.negocio_id, c.creado_en desc
    )
    select jsonb_build_object(
               'negocio_id', n.id,
               'nombre', n.nombre_negocio,
               'slug', n.slug,
               'dueno', jsonb_build_object(
                   'user_id', n.dueno_id,
                   'email', u.email,
                   'nombre', coalesce(
                       nullif(btrim(p.nombre), ''),
                       nullif(split_part(coalesce(u.email, ''), '@', 1), '')
                   ),
                   'telefono', coalesce(n.telefono, p.telefono)
               ),
               'redes', jsonb_build_object(
                   'instagram', coalesce(n.landing_instagram, n.instagram_url),
                   'facebook', n.landing_facebook,
                   'tiktok', n.landing_tiktok
               ),
               'plan', jsonb_build_object(
                   'codigo', case
                       when coalesce(s.es_lifetime, false) then 'premium'
                       else coalesce(pl.codigo, 'freemium')
                   end,
                   'nombre', case
                       when coalesce(s.es_lifetime, false) then 'Founder'
                       else coalesce(pl.nombre, 'Freemium')
                   end,
                   'es_lifetime', coalesce(s.es_lifetime, false),
                   'estado', s.estado,
                   'fecha_visible_hasta', s.fecha_visible_hasta,
                   'fecha_vencimiento', s.fecha_vencimiento
               ),
               'productos', jsonb_build_object(
                   'cargados', coalesce(pc.cargados, 0),
                   'publicados', coalesce(pc.publicados, 0)
               ),
               'metricas', jsonb_build_object(
                   'visitas', coalesce(t.visitas, 0),
                   'vistas', coalesce(t.vistas, 0),
                   'guardados', coalesce(t.guardados, 0),
                   'compartidos', coalesce(t.compartidos, 0),
                   'whatsapp', coalesce(t.whatsapp, 0),
                   'segundos', coalesce(t.segundos, 0),
                   'sesiones_tiempo', coalesce(t.sesiones_tiempo, 0),
                   'promedio_segundos', case
                       when coalesce(t.sesiones_tiempo, 0) > 0
                       then round(t.segundos::numeric / t.sesiones_tiempo)::int
                       else 0
                   end
               ),
               'gadu', case
                   when g.codigo is null then 'null'::jsonb
                   else jsonb_build_object(
                       'codigo', g.codigo,
                       'plan_codigo', gp.codigo,
                       'plan_nombre', gp.nombre,
                       'activo', g.activo,
                       'expira_en', g.expira_en,
                       'usos_restantes', g.usos_restantes,
                       'inicio_ciclo', g.inicio_ciclo,
                       'visible_hasta', g.visible_hasta,
                       'corte_real', g.corte_real
                   )
               end
           )
      into v_negocio
      from public.negocios n
      left join auth.users u on u.id = n.dueno_id
      left join public.profiles p on p.id = n.dueno_id
      left join susc s on s.negocio_id = n.id
      left join public.planes pl on pl.id = s.plan_id
      left join prod pc on pc.negocio_id = n.id
      left join trafico t on t.negocio_id = n.id
      left join gadu g on g.negocio_id = n.id
      left join public.planes gp on gp.id = g.plan_id
     where n.id = p_negocio_id;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'dia',              to_char(d.dia, 'YYYY-MM-DD'),
                       'visitas',          coalesce(t.visitas, 0),
                       'vistas_producto',  coalesce(t.vistas_producto, 0),
                       'clics_whatsapp',   coalesce(t.clics_whatsapp, 0),
                       'compartidos',      coalesce(t.compartidos, 0),
                       'guardados',        coalesce(t.guardados, 0),
                       'sesiones_tiempo',  coalesce(t.sesiones_tiempo, 0),
                       'segundos_total',   coalesce(t.segundos_total, 0),
                       'promedio_segundos', case
                           when coalesce(t.sesiones_tiempo, 0) > 0
                           then round(
                               coalesce(t.segundos_total, 0)::numeric
                               / t.sesiones_tiempo
                           )::int
                           else 0
                       end
                   )
                   order by d.dia
               ),
               '[]'::jsonb
           )
      into v_serie
      from generate_series(v_desde, current_date, interval '1 day') as d(dia)
      left join public.catalogo_trafico_diario t
        on t.negocio_id = p_negocio_id
       and t.dia = d.dia::date;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'producto_id',    v.producto_id,
                       'nombre',         p.nombre,
                       'categoria',      p.categoria,
                       'imagen_url',     p.imagen_url,
                       'precio_venta',   p.precio_venta,
                       'vistas',         v.vistas,
                       'guardados',      v.guardados,
                       'compartidos',    v.compartidos,
                       'clics_whatsapp', v.clics_whatsapp
                   )
                   order by v.vistas desc, p.nombre asc
               ),
               '[]'::jsonb
           )
      into v_top
      from (
          select pv.producto_id,
                 sum(pv.vistas)::int         as vistas,
                 sum(pv.guardados)::int      as guardados,
                 sum(pv.compartidos)::int    as compartidos,
                 sum(pv.clics_whatsapp)::int as clics_whatsapp
            from public.producto_vistas_diarias pv
           where pv.negocio_id = p_negocio_id
             and pv.dia >= v_desde
           group by pv.producto_id
           order by sum(pv.vistas) desc
           limit 5
      ) v
      left join public.productos p on p.id = v.producto_id;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'hora',     h.hora,
                       'visitas',  h.visitas,
                       'sesiones', h.sesiones
                   )
                   order by h.visitas desc, h.hora
               ),
               '[]'::jsonb
           )
      into v_horas
      from (
          select extract(hour from hora)::int as hora,
                 sum(visitas)::int            as visitas,
                 sum(sesiones)::int           as sesiones
            from public.catalogo_trafico_horario
           where negocio_id = p_negocio_id
             and hora >= v_desde::timestamptz
           group by 1
           order by sum(visitas) desc
           limit 6
      ) h;

    select count(*)
      into v_ventas
      from public.ventas v
     where v.negocio_id = p_negocio_id
       and coalesce(v.estado, 'activa') <> 'cancelada'
       and v.fecha >= v_desde;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'desde', to_char(v_desde, 'YYYY-MM-DD'),
        'negocio', v_negocio,
        'serie', v_serie,
        'top_productos', v_top,
        'top_horas', v_horas,
        'ventas', v_ventas
    );
end;
$fn$;

revoke all on function public.admin_trafico_negocio(uuid, integer) from public;
grant execute on function public.admin_trafico_negocio(uuid, integer) to authenticated;
-- ============================================================================
-- PARTE 14 - F98: admin_marcar_plan + compat admin_marcar_plan_pro
-- Origen: supabase/migrations/20270140000000_planes_freemium_pro_premium.sql lineas 540-659
-- Asigna Freemium/Pro/Premium. Inserta billetera_movimientos (NO caja).
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 9. SuperAdmin: asignar plan por código
-- ----------------------------------------------------------------------------
create or replace function public.admin_marcar_plan(
    p_negocio_id uuid,
    p_plan_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan public.planes%rowtype;
    v_susc public.suscripciones%rowtype;
    v_saldo_anterior numeric;
    v_saldo_nuevo numeric;
    v_credito numeric := 0;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id)
    then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select * into v_plan
      from public.planes p
     where p.codigo = lower(btrim(coalesce(p_plan_codigo, '')))
       and coalesce(p.activo, true) = true
     limit 1;

    if v_plan.id is null then
        return jsonb_build_object('ok', false, 'motivo', 'plan_invalido');
    end if;

    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);

    -- F1: un plan pago asignado por soporte no puede quedar bloqueado por
    -- saldo 0. Se acredita como mínimo el precio de un período, con movimiento
    -- de billetera para que el saldo y el historial sigan cuadrando.
    v_saldo_anterior := v_susc.saldo_disponible;
    v_saldo_nuevo := case
        when v_plan.codigo = 'freemium' then 0
        when v_plan.precio_usd > v_saldo_anterior then v_plan.precio_usd
        else v_saldo_anterior
    end;
    v_credito := greatest(0, v_saldo_nuevo - v_saldo_anterior);

    update public.suscripciones s
       set plan_id = v_plan.id,
           estado = 'activo',
           fecha_vencimiento = timezone('utc'::text, now())
               + case when v_plan.codigo = 'freemium'
                      then interval '100 years'
                      else interval '30 days'
                 end,
           saldo_disponible = v_saldo_nuevo,
           actualizado_en = timezone('utc'::text, now())
     where s.id = v_susc.id;

    if v_credito > 0 then
        insert into public.billetera_movimientos
            (negocio_id, monto, tipo, creado_por, notas)
        values
            (p_negocio_id, v_credito, 'recarga', auth.uid(),
             format('Activación manual del plan %s', v_plan.nombre));
    end if;

    update public.negocios n
       set plan_codigo = v_plan.codigo,
           plan_pro = (coalesce(v_susc.es_lifetime, false) or coalesce(v_plan.libera_landing, false)),
           landing_publicada = case
                                   when coalesce(v_susc.es_lifetime, false) then true
                                   when coalesce(v_plan.libera_landing, false) then n.landing_publicada
                                   else false
                               end,
           actualizado_en = timezone('utc'::text, now())
     where n.id = p_negocio_id;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', p_negocio_id,
        'plan_codigo', v_plan.codigo,
        'plan_nombre', case when coalesce(v_susc.es_lifetime, false) then 'Founder' else v_plan.nombre end,
        'libera_landing', (coalesce(v_susc.es_lifetime, false) or coalesce(v_plan.libera_landing, false)),
        'limite_productos', case when coalesce(v_susc.es_lifetime, false) then 2147483647 else v_plan.limite_productos end,
        'limite_empleados', case when coalesce(v_susc.es_lifetime, false) then 2147483647 else v_plan.limite_empleados end,
        'limite_revendedores', case when coalesce(v_susc.es_lifetime, false) then 2147483647 else v_plan.limite_revendedores end,
        'saldo_acreditado', v_credito,
        'saldo_disponible', v_saldo_nuevo
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

comment on function public.admin_marcar_plan(uuid, text) is
    'Fase 98: asigna Freemium/Pro/Premium a un negocio. Sólo superadmin.';

-- Compatibilidad con la UI anterior de dos estados.
create or replace function public.admin_marcar_plan_pro(
    p_negocio_id uuid,
    p_plan_pro boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    return public.admin_marcar_plan(
        p_negocio_id,
        case when coalesce(p_plan_pro, false) then 'pro' else 'freemium' end
    );
end;
$fn$;
-- ============================================================================
-- PARTE 15 - F89: admin_eliminar_plan
-- Origen: supabase/migrations/20270134000000_planes_plazos.sql lineas 418-458
-- Borra un plan solo si no tiene suscripciones y no es el ultimo.
-- ============================================================================
-- ----------------------------------------------------------------------------
-- 6. Eliminar un plan de verdad (bloqueado si tiene suscripciones).
-- ----------------------------------------------------------------------------
create or replace function public.admin_eliminar_plan(p_plan_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_total integer;
begin
  if not public.es_superadmin() then
    return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
  end if;

  if p_plan_id is null or not exists (
    select 1 from public.planes p where p.id = p_plan_id
  ) then
    return jsonb_build_object('ok', false, 'motivo', 'no_existe');
  end if;

  if exists (
    select 1 from public.suscripciones s where s.plan_id = p_plan_id
  ) then
    return jsonb_build_object('ok', false, 'motivo', 'con_suscripciones');
  end if;

  select count(*) into v_total from public.planes p;
  if v_total <= 1 then
    return jsonb_build_object('ok', false, 'motivo', 'ultimo');
  end if;

  delete from public.planes where id = p_plan_id;

  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.admin_eliminar_plan(uuid) from public;
grant execute on function public.admin_eliminar_plan(uuid) to authenticated;
-- ============================================================================
-- PARTE 16 - PERMISOS FINALES Y RECARGA DE ESQUEMA
-- ============================================================================
revoke all on function public.datos_cobro_plataforma() from public;
revoke all on function public.datos_cobro_plataforma() from anon;
revoke all on function public.admin_guardar_configuracion_cobro(text, text, text, text) from public;
revoke all on function public.admin_guardar_configuracion_cobro(text, text, text, text) from anon;
revoke all on function public.admin_generar_codigo_gadu(uuid, text) from public;
revoke all on function public.admin_generar_codigo_gadu(uuid, text) from anon;
revoke all on function public.admin_rehabilitar_gadu(uuid, text) from public;
revoke all on function public.admin_rehabilitar_gadu(uuid, text) from anon;
revoke all on function public.admin_codigo_gadu(uuid) from public;
revoke all on function public.admin_codigo_gadu(uuid) from anon;
revoke all on function public.admin_trafico_negocio(uuid, integer) from public;
revoke all on function public.admin_marcar_plan(uuid, text) from public;
revoke all on function public.admin_marcar_plan_pro(uuid, boolean) from public;
revoke all on function public.admin_eliminar_plan(uuid) from public;

grant execute on function public.datos_cobro_plataforma() to authenticated;
grant execute on function public.admin_guardar_configuracion_cobro(text, text, text, text) to authenticated;
grant execute on function public.admin_generar_codigo_gadu(uuid, text) to authenticated;
grant execute on function public.admin_rehabilitar_gadu(uuid, text) to authenticated;
grant execute on function public.admin_codigo_gadu(uuid) to authenticated;
grant execute on function public.admin_trafico_negocio(uuid, integer) to authenticated;
grant execute on function public.admin_marcar_plan(uuid, text) to authenticated;
grant execute on function public.admin_marcar_plan_pro(uuid, boolean) to authenticated;
grant execute on function public.admin_eliminar_plan(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ============================================================================
-- PARTE 17 - VERIFICACION UNIFICADA (SOLO LECTURA)
--
-- Criterios:
--   trigger_tope        : trg_f98 activo (1) y trg_f97 eliminado (0).
--   rpcs_presentes      : >= 15 funciones del bloque en pg_proc.
--   founder_lifetime_rpc: to_regprocedure de la firma (uuid, boolean, text)
--                         existe y NO existe la firma vieja (uuid, boolean).
--   zonas_protegidas    : PASS si NO existe public.gastos y si este bloque no
--                         dejo triggers propios en cash_closures. Los triggers
--                         preexistentes de cash_closures se informan aparte y
--                         NO hacen fallar la verificacion.
-- ============================================================================
with
trig as (
  select count(*) filter (where tgname = 'trg_f98_limite_productos') as f98,
         count(*) filter (where tgname = 'trg_f97_limite_productos') as f97
    from pg_trigger
   where tgrelid = 'public.productos'::regclass
     and not tgisinternal
),
fn as (
  select count(*) as total
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in (
       'f97_limite_productos_plan','f98_limite_productos_plan',
       'admin_marcar_lifetime','admin_actualizar_modulos','admin_generar_cupon',
       'canjear_cupon_prepago','datos_cobro_plataforma',
       'admin_guardar_configuracion_cobro','admin_generar_codigo_gadu',
       'admin_rehabilitar_gadu','admin_codigo_gadu','admin_trafico_negocio',
       'admin_marcar_plan','admin_marcar_plan_pro','admin_eliminar_plan'
     )
),
firmas as (
  select coalesce(
           string_agg(pg_get_function_identity_arguments(p.oid), ' | ' order by p.oid),
           '(ninguna)'
         ) as admin_marcar_lifetime_firmas
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname = 'admin_marcar_lifetime'
),
protegidas as (
  select
    to_regclass('public.gastos') as tabla_gastos,
    (select count(*) from pg_trigger
      where tgrelid = to_regclass('public.cash_closures')
        and not tgisinternal) as caja_triggers_total,
    (select count(*) from pg_trigger
      where tgrelid = to_regclass('public.cash_closures')
        and not tgisinternal
        and (tgname like 'trg_bloque_g_%' or tgname like 'trg_f97%' or tgname like 'trg_f98%')
    ) as caja_triggers_del_bloque,
    (select count(*) from pg_trigger
      where tgrelid = to_regclass('public.gastos')
        and not tgisinternal) as gastos_triggers,
    (select coalesce(string_agg(tgname, ', ' order by tgname), '')
       from pg_trigger
      where tgrelid = to_regclass('public.cash_closures')
        and not tgisinternal) as caja_triggers_nombres
)
select
  case when t.f98 = 1 and t.f97 = 0 then 'PASS' else 'FAIL' end as trigger_tope,
  t.f98 as trigger_f98_activos,
  t.f97 as trigger_f97_residuales,
  case when fn.total >= 15 then 'PASS' else 'FAIL' end as rpcs_presentes,
  fn.total as rpcs_encontradas,
  case
    when to_regprocedure('public.admin_marcar_lifetime(uuid, boolean, text)') is not null
     and to_regprocedure('public.admin_marcar_lifetime(uuid, boolean)') is null
    then 'PASS' else 'FAIL'
  end as founder_lifetime_rpc,
  f.admin_marcar_lifetime_firmas,
  case
    when p.tabla_gastos is null
     and p.caja_triggers_del_bloque = 0
     and p.gastos_triggers = 0
    then 'PASS' else 'FAIL'
  end as zonas_protegidas_intactas,
  p.caja_triggers_total as cash_closures_triggers_preexistentes,
  p.caja_triggers_del_bloque as cash_closures_triggers_del_bloque,
  p.caja_triggers_nombres as cash_closures_triggers_nombres,
  p.gastos_triggers as gastos_triggers,
  p.tabla_gastos as tabla_gastos
from trig t, fn, firmas f, protegidas p;