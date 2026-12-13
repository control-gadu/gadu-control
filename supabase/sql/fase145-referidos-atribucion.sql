-- ============================================================================
-- GADU Control — Fase 145 · Atribución de referidos de negocios
-- ============================================================================
-- Sólo atribución:
--   * código G-XXXX para cada negocio;
--   * registro del referido al crear el negocio;
--   * anti-auto-referido y anti-duplicado;
--   * resumen para /cuenta.
--
-- NO toca pro_cupos, precio_pactado_ars, suscripcion_pagos ni MRR.
-- La conversión a Pro y el crédito de 3 meses se implementan en fases
-- posteriores.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Código de referido del negocio
-- ----------------------------------------------------------------------------
alter table public.negocios
    add column if not exists codigo_referido text;

create or replace function public.f4_generar_codigo_referido()
returns text
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_codigo text;
    i        integer;
begin
    for i in 1..50 loop
        v_codigo := 'G-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));

        if not exists (
            select 1 from public.negocios n where n.codigo_referido = v_codigo
        ) then
            return v_codigo;
        end if;
    end loop;

    raise exception 'No pudimos generar un código de referido único';
end;
$fn$;

comment on function public.f4_generar_codigo_referido() is
    'Fase 145: genera un código G-XXXXXXXX único para un negocio.';

revoke all on function public.f4_generar_codigo_referido()
    from public, anon, authenticated;

-- Backfill de negocios existentes.
do $backfill$
declare
    v_negocio record;
begin
    for v_negocio in
        select n.id
          from public.negocios n
         where n.codigo_referido is null
            or btrim(n.codigo_referido) = ''
    loop
        update public.negocios n
           set codigo_referido = public.f4_generar_codigo_referido()
         where n.id = v_negocio.id;
    end loop;
end
$backfill$;

alter table public.negocios
    alter column codigo_referido set not null;

do $codigo_constraint$
begin
    if not exists (
        select 1
          from pg_constraint c
         where c.conrelid = 'public.negocios'::regclass
           and c.conname = 'negocios_codigo_referido_check'
    ) then
        alter table public.negocios
            add constraint negocios_codigo_referido_check
            check (codigo_referido ~ '^G-[A-Z0-9]{6,8}$');
    end if;

    if not exists (
        select 1
          from pg_constraint c
         where c.conrelid = 'public.negocios'::regclass
           and c.conname = 'negocios_codigo_referido_key'
    ) then
        alter table public.negocios
            add constraint negocios_codigo_referido_key
            unique (codigo_referido);
    end if;
end
$codigo_constraint$;

create or replace function public.f4_negocio_codigo_referido()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    if new.codigo_referido is null or btrim(new.codigo_referido) = '' then
        new.codigo_referido := public.f4_generar_codigo_referido();
    else
        new.codigo_referido := upper(btrim(new.codigo_referido));
    end if;
    return new;
end;
$fn$;

drop trigger if exists trg_negocio_codigo_referido on public.negocios;
create trigger trg_negocio_codigo_referido
    before insert on public.negocios
    for each row execute function public.f4_negocio_codigo_referido();

comment on column public.negocios.codigo_referido is
    'Fase 145: código público G-XXXXXXXX para invitar negocios. No es el ?ref= UUID de vendedoras.';

-- ----------------------------------------------------------------------------
-- 2. Atribución
-- ----------------------------------------------------------------------------
create table if not exists public.negocios_referidos (
    id                    uuid primary key default gen_random_uuid(),
    referente_negocio_id  uuid not null references public.negocios(id) on delete cascade,
    referido_negocio_id   uuid not null unique references public.negocios(id) on delete cascade,
    codigo_usado          text not null,
    estado                text not null default 'pendiente',
    creado_por            uuid references auth.users(id) on delete set null,
    creado_en             timestamptz not null default timezone('utc'::text, now()),
    actualizado_en        timestamptz not null default timezone('utc'::text, now()),
    constraint negocios_referidos_estado_check
        check (estado in ('pendiente', 'pro_pago', 'beneficio_otorgado',
                          'rechazado', 'revertido')),
    constraint negocios_referidos_no_self_check
        check (referente_negocio_id <> referido_negocio_id)
);

create index if not exists idx_negocios_referidos_referente
    on public.negocios_referidos (referente_negocio_id, estado, creado_en desc);

create index if not exists idx_negocios_referidos_referido
    on public.negocios_referidos (referido_negocio_id);

comment on table public.negocios_referidos is
    'Fase 145: atribución de un negocio referido. La conversión a Pro y el premio se agregan en fases posteriores.';

alter table public.negocios_referidos enable row level security;
revoke all on table public.negocios_referidos from anon, authenticated;

create or replace function public.f4_referido_link(p_codigo text)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce(
               nullif(btrim(current_setting('app.public_url', true)), ''),
               'https://gaducontrol.vercel.app'
           ) || '/registro?ref=' || upper(btrim(coalesce(p_codigo, '')))
$fn$;

revoke all on function public.f4_referido_link(text)
    from public, anon, authenticated;

create or replace function public.registrar_referido_negocio(
    p_negocio_id uuid,
    p_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid              uuid := auth.uid();
    v_codigo           text := upper(btrim(coalesce(p_codigo, '')));
    v_referente_id     uuid;
    v_referente_dueno  uuid;
    v_referente_email  text;
    v_referente_tel    text;
    v_referido_dueno   uuid;
    v_referido_email   text;
    v_referido_tel     text;
    v_id               uuid;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is null
       or not exists (
           select 1
             from public.negocios n
            where n.id = p_negocio_id
              and n.dueno_id = v_uid
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if v_codigo !~ '^G-[A-Z0-9]{6,8}$' then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    select n.id, n.dueno_id, lower(u.email),
           regexp_replace(coalesce(n.telefono, ''), '[^0-9]', '', 'g')
      into v_referente_id, v_referente_dueno, v_referente_email, v_referente_tel
      from public.negocios n
      left join auth.users u on u.id = n.dueno_id
     where n.codigo_referido = v_codigo
     limit 1;

    if v_referente_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    select n.dueno_id, lower(u.email),
           regexp_replace(coalesce(n.telefono, ''), '[^0-9]', '', 'g')
      into v_referido_dueno, v_referido_email, v_referido_tel
      from public.negocios n
      left join auth.users u on u.id = n.dueno_id
     where n.id = p_negocio_id;

    if v_referente_id = p_negocio_id
       or v_referente_dueno = v_referido_dueno
       or (v_referente_email is not null and v_referente_email = v_referido_email)
       or (
           length(v_referente_tel) >= 6
           and v_referente_tel = v_referido_tel
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'auto_referido');
    end if;

    if exists (
        select 1
          from public.negocios_referidos r
         where r.referido_negocio_id = p_negocio_id
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_referido');
    end if;

    insert into public.negocios_referidos (
        referente_negocio_id, referido_negocio_id, codigo_usado,
        estado, creado_por
    ) values (
        v_referente_id, p_negocio_id, v_codigo, 'pendiente', v_uid
    )
    returning id into v_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        v_uid,
        (select u.email from auth.users u where u.id = v_uid),
        'referido_negocio_registrado',
        'negocio_referido',
        v_id::text,
        jsonb_build_object(
            'referente_negocio_id', v_referente_id,
            'referido_negocio_id', p_negocio_id,
            'codigo_usado', v_codigo
        )
    );

    return jsonb_build_object(
        'ok', true,
        'id', v_id,
        'estado', 'pendiente',
        'referente_negocio_id', v_referente_id
    );
exception
    when unique_violation then
        return jsonb_build_object('ok', false, 'motivo', 'ya_referido');
    when others then
        return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

comment on function public.registrar_referido_negocio(uuid, text) is
    'Fase 145: registra la atribución de un negocio referido. No cuenta como Pro ni otorga premios.';

revoke all on function public.registrar_referido_negocio(uuid, text)
    from public, anon;
grant execute on function public.registrar_referido_negocio(uuid, text)
    to authenticated;

create or replace function public.mi_referido_resumen()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_codigo    text;
    v_total     bigint;
    v_pendientes bigint;
    v_convertidos bigint;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select n.id, n.codigo_referido
      into v_negocio, v_codigo
      from public.negocios n
     where n.dueno_id = v_uid
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select count(*),
           count(*) filter (where r.estado = 'pendiente'),
           count(*) filter (where r.estado in ('pro_pago', 'beneficio_otorgado'))
      into v_total, v_pendientes, v_convertidos
      from public.negocios_referidos r
     where r.referente_negocio_id = v_negocio;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'codigo', v_codigo,
        'link', public.f4_referido_link(v_codigo),
        'total', v_total,
        'pendientes', v_pendientes,
        'convertidos', v_convertidos,
        'beneficios', 0,
        'faltan_para_proximo_bloque',
        case when (v_convertidos % 10) = 0 then 10 else 10 - (v_convertidos % 10) end
    );
end;
$fn$;

comment on function public.mi_referido_resumen() is
    'Fase 145: código/link y progreso propio de referidos. No expone datos de terceros.';

revoke all on function public.mi_referido_resumen()
    from public, anon;
grant execute on function public.mi_referido_resumen()
    to authenticated;

commit;

notify pgrst, 'reload schema';
