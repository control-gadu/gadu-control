-- ============================================================================
-- GADU Control — Fase 144 · Invitaciones Founder y defensa temporal
-- ============================================================================
-- Invitaciones por email con niveles:
--   * 6m     -> Founder temporal por 6 meses
--   * 1y     -> Founder temporal por 1 año
--   * lifetime -> Founder vitalicio
--
-- El token se guarda hasheado; el link se devuelve una sola vez al crear o
-- reenviar. La invitación vence a los 14 días, pero la duración Founder empieza
-- al aceptar.
--
-- Si la persona todavía no creó negocio, la invitación queda
-- `pendiente_negocio` y se aplica después del onboarding.
--
-- Incluye lectura defensiva para Founder temporal vencido en entitlement y
-- landing pública. No modifica pro_cupos, pagos ni precio_pactado_ars durante
-- la vigencia.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Tabla de invitaciones
-- ----------------------------------------------------------------------------
create table if not exists public.founder_invitaciones (
    id                uuid primary key default gen_random_uuid(),
    email             text not null,
    email_normalizado text not null,
    nivel             text not null,
    token_hash        text not null unique,
    estado            text not null default 'pendiente',
    negocio_id        uuid references public.negocios(id) on delete set null,
    creada_por        uuid references auth.users(id) on delete set null,
    creada_en         timestamptz not null default timezone('utc'::text, now()),
    expira_en         timestamptz not null,
    aceptada_por      uuid references auth.users(id) on delete set null,
    aceptada_en       timestamptz,
    revocada_por      uuid references auth.users(id) on delete set null,
    revocada_en       timestamptz,
    motivo            text,
    constraint founder_invitaciones_nivel_check
        check (nivel in ('6m', '1y', 'lifetime')),
    constraint founder_invitaciones_estado_check
        check (estado in ('pendiente', 'pendiente_negocio',
                          'aceptada', 'revocada', 'vencida')),
    constraint founder_invitaciones_email_norm_check
        check (email_normalizado = lower(btrim(email_normalizado)))
);

create unique index if not exists idx_founder_inv_activa_email
    on public.founder_invitaciones (email_normalizado)
    where estado in ('pendiente', 'pendiente_negocio');

create index if not exists idx_founder_inv_estado_expira
    on public.founder_invitaciones (estado, expira_en);

comment on table public.founder_invitaciones is
    'Fase 144: invitaciones Founder por email. Token hasheado; link raw solo al crear/reenviar.';
comment on column public.founder_invitaciones.nivel is
    '6m | 1y | lifetime. La duración empieza al aceptar, no al enviar.';
comment on column public.founder_invitaciones.token_hash is
    'SHA-256 del token. El token original no se guarda en la base.';

alter table public.founder_invitaciones enable row level security;
revoke all on table public.founder_invitaciones from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Helpers
-- ----------------------------------------------------------------------------
create or replace function public.f4_founder_token_hash(p_token text)
returns text
language sql
immutable
security definer
set search_path = public, extensions, pg_temp
as $fn$
    select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
$fn$;

comment on function public.f4_founder_token_hash(text) is
    'Fase 144: hash SHA-256 del token Founder. No guardar el token original.';

revoke all on function public.f4_founder_token_hash(text)
    from public, anon, authenticated;

create or replace function public.f4_founder_link(p_token text)
returns text
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $fn$
    select coalesce(
               nullif(btrim(current_setting('app.public_url', true)), ''),
               'https://gaducontrol.vercel.app'
           ) || '/founder/' || coalesce(p_token, '')
$fn$;

comment on function public.f4_founder_link(text) is
    'Fase 144: link público /founder/<token>. Base configurable con app.public_url.';

revoke all on function public.f4_founder_link(text)
    from public, anon, authenticated;

create or replace function public.f4_founder_vigente(p_negocio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select coalesce((
        select coalesce(s.es_lifetime, false)
               and (
                   s.founder_tipo is null
                   or s.founder_tipo = 'lifetime'
                   or (
                       s.founder_tipo = 'temporal'
                       and s.founder_hasta is not null
                       and s.founder_hasta > timezone('utc'::text, now())
                   )
               )
          from public.suscripciones s
         where s.negocio_id = p_negocio_id
         limit 1
    ), false)
$fn$;

comment on function public.f4_founder_vigente(uuid) is
    'Fase 144: true si el negocio tiene Founder vitalicio o temporal vigente.';

revoke all on function public.f4_founder_vigente(uuid)
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Crear / listar / revocar / reenviar
-- ----------------------------------------------------------------------------
create or replace function public.admin_crear_invitacion_founder(
    p_email text,
    p_nivel text,
    p_negocio_id uuid default null,
    p_motivo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $fn$
declare
    v_email      text := lower(btrim(coalesce(p_email, '')));
    v_nivel      text := lower(btrim(coalesce(p_nivel, '')));
    v_negocio    uuid := p_negocio_id;
    v_owner_mail text;
    v_token      text := gen_random_uuid()::text;
    v_hash       text;
    v_id         uuid;
    v_expira     timestamptz := timezone('utc'::text, now()) + interval '14 days';
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if v_email = ''
       or length(v_email) > 320
       or position('@' in v_email) = 0
       or position(' ' in v_email) > 0 then
        return jsonb_build_object('ok', false, 'motivo', 'email_invalido');
    end if;

    if v_nivel not in ('6m', '1y', 'lifetime') then
        return jsonb_build_object('ok', false, 'motivo', 'nivel_invalido');
    end if;

    if v_negocio is not null then
        select lower(u.email)
          into v_owner_mail
          from public.negocios n
          join auth.users u on u.id = n.dueno_id
         where n.id = v_negocio;

        if v_owner_mail is null then
            return jsonb_build_object('ok', false, 'motivo', 'negocio_no_existe');
        end if;
        if v_owner_mail <> v_email then
            return jsonb_build_object('ok', false, 'motivo', 'email_no_coincide_negocio');
        end if;
    end if;

    if exists (
        select 1
          from public.founder_invitaciones i
         where i.email_normalizado = v_email
           and i.estado in ('pendiente', 'pendiente_negocio')
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_invitada');
    end if;

    if exists (
        select 1
          from public.suscripciones s
          join public.negocios n on n.id = s.negocio_id
          join auth.users u on u.id = n.dueno_id
         where lower(u.email) = v_email
           and public.f4_founder_vigente(s.negocio_id)
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_founder');
    end if;

    v_hash := public.f4_founder_token_hash(v_token);

    insert into public.founder_invitaciones (
        email, email_normalizado, nivel, token_hash, estado,
        negocio_id, creada_por, expira_en, motivo
    ) values (
        btrim(p_email), v_email, v_nivel, v_hash, 'pendiente',
        v_negocio, auth.uid(), v_expira,
        nullif(btrim(coalesce(p_motivo, '')), '')
    )
    returning id into v_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        'founder_invitacion_creada',
        'founder_invitacion',
        v_id::text,
        jsonb_build_object(
            'email', v_email,
            'nivel', v_nivel,
            'negocio_id', v_negocio,
            'expira_en', v_expira
        )
    );

    return jsonb_build_object(
        'ok', true,
        'id', v_id,
        'email', v_email,
        'nivel', v_nivel,
        'expira_en', v_expira,
        'token', v_token,
        'link', public.f4_founder_link(v_token)
    );
exception
    when unique_violation then
        return jsonb_build_object('ok', false, 'motivo', 'ya_invitada');
    when others then
        return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

comment on function public.admin_crear_invitacion_founder(text, text, uuid, text) is
    'Fase 144: crea invitación Founder. Devuelve el token/link una sola vez.';

revoke all on function public.admin_crear_invitacion_founder(text, text, uuid, text)
    from public, anon;
grant execute on function public.admin_crear_invitacion_founder(text, text, uuid, text)
    to authenticated;

create or replace function public.admin_founder_invitaciones(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit integer := greatest(1, least(coalesce(p_limit, 100), 500));
    v_lista jsonb;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', x.id,
                       'email', x.email,
                       'nivel', x.nivel,
                       'estado', x.estado_visible,
                       'negocio_id', x.negocio_id,
                       'negocio_nombre', x.negocio_nombre,
                       'creada_en', x.creada_en,
                       'expira_en', x.expira_en,
                       'aceptada_en', x.aceptada_en,
                       'revocada_en', x.revocada_en,
                       'motivo', x.motivo
                   )
                   order by x.creada_en desc
               ),
               '[]'::jsonb
           )
      into v_lista
      from (
          select i.id,
                 i.email,
                 i.nivel,
                 case
                     when i.estado in ('pendiente', 'pendiente_negocio')
                      and i.expira_en < timezone('utc'::text, now())
                     then 'vencida'
                     else i.estado
                 end as estado_visible,
                 i.negocio_id,
                 n.nombre_negocio as negocio_nombre,
                 i.creada_en,
                 i.expira_en,
                 i.aceptada_en,
                 i.revocada_en,
                 i.motivo
            from public.founder_invitaciones i
            left join public.negocios n on n.id = i.negocio_id
           order by i.creada_en desc
           limit v_limit
      ) x;

    return jsonb_build_object('ok', true, 'invitaciones', v_lista);
end;
$fn$;

comment on function public.admin_founder_invitaciones(integer) is
    'Fase 144: lista invitaciones Founder sin devolver tokens.';

revoke all on function public.admin_founder_invitaciones(integer)
    from public, anon;
grant execute on function public.admin_founder_invitaciones(integer)
    to authenticated;

create or replace function public.admin_revocar_invitacion_founder(
    p_id uuid,
    p_motivo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_inv public.founder_invitaciones%rowtype;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select * into v_inv
      from public.founder_invitaciones i
     where i.id = p_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;
    if v_inv.estado not in ('pendiente', 'pendiente_negocio') then
        return jsonb_build_object('ok', false, 'motivo', 'ya_cerrada');
    end if;

    update public.founder_invitaciones i
       set estado = 'revocada',
           revocada_por = auth.uid(),
           revocada_en = timezone('utc'::text, now()),
           motivo = coalesce(nullif(btrim(coalesce(p_motivo, '')), ''), i.motivo)
     where i.id = p_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        'founder_invitacion_revocada',
        'founder_invitacion',
        p_id::text,
        jsonb_build_object('email', v_inv.email, 'nivel', v_inv.nivel)
    );

    return jsonb_build_object('ok', true, 'id', p_id, 'estado', 'revocada');
end;
$fn$;

revoke all on function public.admin_revocar_invitacion_founder(uuid, text)
    from public, anon;
grant execute on function public.admin_revocar_invitacion_founder(uuid, text)
    to authenticated;

create or replace function public.admin_reenviar_invitacion_founder(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $fn$
declare
    v_inv    public.founder_invitaciones%rowtype;
    v_token  text := gen_random_uuid()::text;
    v_hash   text;
    v_expira timestamptz := timezone('utc'::text, now()) + interval '14 days';
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select * into v_inv
      from public.founder_invitaciones i
     where i.id = p_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;
    if v_inv.estado not in ('pendiente', 'pendiente_negocio', 'vencida') then
        return jsonb_build_object('ok', false, 'motivo', 'ya_cerrada');
    end if;

    v_hash := public.f4_founder_token_hash(v_token);

    update public.founder_invitaciones i
       set token_hash = v_hash,
           estado = 'pendiente',
           expira_en = v_expira,
           aceptada_por = null,
           aceptada_en = null,
           revocada_por = null,
           revocada_en = null
     where i.id = p_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        'founder_invitacion_reenviada',
        'founder_invitacion',
        p_id::text,
        jsonb_build_object('email', v_inv.email, 'nivel', v_inv.nivel, 'expira_en', v_expira)
    );

    return jsonb_build_object(
        'ok', true,
        'id', p_id,
        'email', v_inv.email,
        'nivel', v_inv.nivel,
        'token', v_token,
        'link', public.f4_founder_link(v_token),
        'expira_en', v_expira
    );
end;
$fn$;

revoke all on function public.admin_reenviar_invitacion_founder(uuid)
    from public, anon;
grant execute on function public.admin_reenviar_invitacion_founder(uuid)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Aceptar / aplicar
-- ----------------------------------------------------------------------------
create or replace function public.f4_aplicar_founder_invitacion(
    p_invitacion_id uuid,
    p_negocio_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_inv     public.founder_invitaciones%rowtype;
    v_susc    public.suscripciones%rowtype;
    v_hasta   timestamptz;
    v_tipo    text;
begin
    if p_invitacion_id is null or p_negocio_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
    end if;

    select * into v_inv
      from public.founder_invitaciones i
     where i.id = p_invitacion_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;
    if v_inv.estado not in ('pendiente', 'pendiente_negocio') then
        return jsonb_build_object('ok', false, 'motivo', 'ya_usada');
    end if;

    -- Solo la dueña puede recibir el Founder; no un miembro del equipo.
    if not exists (
        select 1
          from public.negocios n
         where n.id = p_negocio_id
           and n.dueno_id = auth.uid()
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'negocio_no_autorizado');
    end if;

    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
    if v_susc.id is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_suscripcion');
    end if;
    if public.f4_founder_vigente(p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_founder');
    end if;

    if v_inv.nivel = 'lifetime' then
        v_tipo := 'lifetime';
        v_hasta := null;
    else
        v_tipo := 'temporal';
        v_hasta := timezone('utc'::text, now())
                   + case v_inv.nivel
                         when '6m' then interval '6 months'
                         when '1y' then interval '1 year'
                         else interval '6 months'
                     end;
    end if;

    update public.suscripciones s
       set es_lifetime = true,
           founder_tipo = v_tipo,
           founder_hasta = v_hasta,
           founder_invitacion_id = p_invitacion_id,
           lifetime_otorgado_en = timezone('utc'::text, now()),
           lifetime_otorgado_por = auth.uid(),
           lifetime_motivo = 'founder_invitacion',
           actualizado_en = timezone('utc'::text, now())
     where s.negocio_id = p_negocio_id;

    update public.founder_invitaciones i
       set estado = 'aceptada',
           negocio_id = p_negocio_id,
           aceptada_por = coalesce(i.aceptada_por, auth.uid()),
           aceptada_en = coalesce(i.aceptada_en, timezone('utc'::text, now()))
     where i.id = p_invitacion_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        case when v_tipo = 'lifetime'
             then 'founder_lifetime_otorgado'
             else 'founder_temporal_otorgado'
        end,
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'invitacion_id', p_invitacion_id,
            'nivel', v_inv.nivel,
            'founder_tipo', v_tipo,
            'founder_hasta', v_hasta
        )
    );

    return jsonb_build_object(
        'ok', true,
        'negocio_id', p_negocio_id,
        'nivel', v_inv.nivel,
        'founder_tipo', v_tipo,
        'founder_hasta', v_hasta
    );
end;
$fn$;

revoke all on function public.f4_aplicar_founder_invitacion(uuid, uuid)
    from public, anon, authenticated;

create or replace function public.aceptar_invitacion_founder(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $fn$
declare
    v_uid    uuid := auth.uid();
    v_email  text;
    v_hash   text;
    v_inv    public.founder_invitaciones%rowtype;
    v_negocio uuid;
    v_res    jsonb;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;
    if p_token is null or length(btrim(p_token)) < 16 then
        return jsonb_build_object('ok', false, 'motivo', 'token_invalido');
    end if;

    select lower(u.email) into v_email
      from auth.users u
     where u.id = v_uid;

    if v_email is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_email');
    end if;

    v_hash := public.f4_founder_token_hash(btrim(p_token));

    select * into v_inv
      from public.founder_invitaciones i
     where i.token_hash = v_hash
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'token_invalido');
    end if;
    if v_inv.estado = 'revocada' then
        return jsonb_build_object('ok', false, 'motivo', 'revocada');
    end if;
    if v_inv.estado = 'aceptada' then
        return jsonb_build_object('ok', false, 'motivo', 'ya_usada');
    end if;
    if v_inv.estado = 'vencida' or v_inv.expira_en <= timezone('utc'::text, now()) then
        update public.founder_invitaciones i
           set estado = 'vencida'
         where i.id = v_inv.id
           and i.estado in ('pendiente', 'pendiente_negocio');
        return jsonb_build_object('ok', false, 'motivo', 'invitacion_vencida');
    end if;
    if v_inv.email_normalizado <> v_email then
        return jsonb_build_object('ok', false, 'motivo', 'email_no_coincide');
    end if;

    if v_inv.negocio_id is not null then
        select n.id into v_negocio
          from public.negocios n
         where n.id = v_inv.negocio_id
           and n.dueno_id = v_uid
         limit 1;
        if v_negocio is null then
            return jsonb_build_object('ok', false, 'motivo', 'negocio_no_autorizado');
        end if;
    else
        select n.id into v_negocio
          from public.negocios n
         where n.dueno_id = v_uid
         order by n.creado_en, n.id
         limit 1;
    end if;

    if v_negocio is null then
        update public.founder_invitaciones i
           set estado = 'pendiente_negocio',
               aceptada_por = v_uid,
               aceptada_en = timezone('utc'::text, now())
         where i.id = v_inv.id;

        return jsonb_build_object(
            'ok', true,
            'pendiente_negocio', true,
            'email', v_email,
            'nivel', v_inv.nivel,
            'motivo', 'pendiente_negocio'
        );
    end if;

    v_res := public.f4_aplicar_founder_invitacion(v_inv.id, v_negocio);
    return v_res;
end;
$fn$;

comment on function public.aceptar_invitacion_founder(text) is
    'Fase 144: acepta una invitación Founder por email; si no hay negocio queda pendiente_negocio.';

revoke all on function public.aceptar_invitacion_founder(text)
    from public, anon;
grant execute on function public.aceptar_invitacion_founder(text)
    to authenticated;

create or replace function public.aplicar_founder_pendiente()
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $fn$
declare
    v_uid     uuid := auth.uid();
    v_email   text;
    v_inv     public.founder_invitaciones%rowtype;
    v_negocio uuid;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select lower(u.email) into v_email
      from auth.users u
     where u.id = v_uid;

    select * into v_inv
      from public.founder_invitaciones i
     where i.estado = 'pendiente_negocio'
       and i.aceptada_por = v_uid
       and i.email_normalizado = v_email
       and i.expira_en > timezone('utc'::text, now())
     order by i.aceptada_en
     limit 1
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'sin_pendiente');
    end if;

    v_negocio := null;
    select n.id into v_negocio
      from public.negocios n
     where n.dueno_id = v_uid
     order by n.creado_en, n.id
     limit 1;
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    return public.f4_aplicar_founder_invitacion(v_inv.id, v_negocio);
end;
$fn$;

revoke all on function public.aplicar_founder_pendiente()
    from public, anon;
grant execute on function public.aplicar_founder_pendiente()
    to authenticated;


-- ----------------------------------------------------------------------------
-- 5. Defensa de lectura: Founder temporal vencido
-- ----------------------------------------------------------------------------

create or replace function public.landing_publica(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_fila        public.negocios%rowtype;
    v_libera      boolean;
    v_es_lifetime boolean;
    v_founder_vigente boolean;
    v_vigente     boolean;
    v_es_prueba   boolean;
    v_productos   jsonb;
begin
    if p_slug is null or length(btrim(p_slug)) = 0 then
        return jsonb_build_object('ok', false, 'motivo', 'slug_invalido');
    end if;

    select * into v_fila
      from public.negocios n
     where n.slug = lower(btrim(p_slug))
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select coalesce(s.es_lifetime, false),
           coalesce(p.libera_landing, false),
           (s.fecha_vencimiento is null
            or s.fecha_vencimiento >= timezone('utc'::text, now()))
      into v_es_lifetime, v_libera, v_vigente
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_fila.id
     limit 1;

    v_es_prueba := public.es_prueba_pro_activa(v_fila.id);
    v_founder_vigente := public.f4_founder_vigente(v_fila.id);

    -- P1.4: un plan vencido no sirve la landing, aunque el flag haya quedado
    -- en true. La prueba activa y Founder no dependen de la fecha.
    if not coalesce(v_fila.landing_publicada, false)
       or not (
           v_founder_vigente
           or coalesce(v_es_prueba, false)
           or (coalesce(v_libera, false) and coalesce(v_vigente, false))
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_publicada');
    end if;

    select coalesce(jsonb_agg(to_jsonb(prod) order by prod.orden), '[]'::jsonb)
      into v_productos
      from (
          select p.id,
                 p.nombre,
                 p.slug,
                 p.categoria,
                 p.descripcion,
                 p.precio_venta,
                 p.precio_oferta,
                 p.precio_cuotas,
                 p.cantidad_cuotas,
                 p.imagen_url,
                 (pos.ord) as orden
            from jsonb_array_elements_text(coalesce(v_fila.landing_destacados, '[]'::jsonb)) with ordinality as pos(id, ord)
            join public.productos p on p.id = pos.id::uuid
           where p.negocio_id = v_fila.id
             and p.stock_actual > 0
             and coalesce(p.oculto, false) = false
           order by pos.ord
           limit 6
      ) prod;

    return jsonb_build_object(
        'ok', true,
        'landing', jsonb_build_object(
            'negocio_id', v_fila.id,
            'nombre_negocio', v_fila.nombre_negocio,
            'slug', v_fila.slug,
            'telefono', v_fila.telefono,
            'logo_url', v_fila.logo_url,
            'instagram_url', v_fila.instagram_url,
            'tema', coalesce(v_fila.landing_tema, 'libreta'),
            'tema_variante', coalesce(v_fila.landing_tema_variante, 0),
            'diseno', coalesce(v_fila.landing_diseno, 'clasico'),
            'descripcion', v_fila.landing_descripcion,
            'horarios', v_fila.landing_horarios,
            'url_turnos', v_fila.landing_url_turnos,
            'direccion', v_fila.landing_direccion,
            'mapa_url', v_fila.landing_mapa_url,
            'formas_pago', v_fila.landing_formas_pago,
            'envios', v_fila.landing_envios,
            'whatsapp', v_fila.landing_whatsapp,
            'instagram', v_fila.landing_instagram,
            'facebook', v_fila.landing_facebook,
            'tiktok', v_fila.landing_tiktok,
            'video_url', v_fila.landing_video_url,
            'portada_url', v_fila.landing_portada_url,
            'portada_movil_url', v_fila.landing_portada_movil_url,
            'catalogo_url', '/catalogo/' || v_fila.slug,
            'modo', coalesce(v_fila.landing_modo, v_fila.modo_catalogo, 'dia'),
            'mostrar_resenas', coalesce(v_fila.landing_mostrar_resenas, false),
            'google_resenas_url', v_fila.landing_google_resenas_url,
            'comentarios', coalesce(v_fila.landing_comentarios, '[]'::jsonb),
            'mostrar_galeria', coalesce(v_fila.landing_mostrar_galeria, false),
            'galeria', coalesce(v_fila.landing_galeria, '[]'::jsonb),
            'mostrar_consulta', coalesce(v_fila.landing_mostrar_consulta, false),
            'tipos_consulta', coalesce(v_fila.landing_tipos_consulta, '[]'::jsonb),
            'preguntas_frecuentes', coalesce(v_fila.landing_preguntas_frecuentes, '[]'::jsonb),
            'productos', v_productos
        )
    );
end;
$fn$;


revoke all on function public.landing_publica(text) from public;
grant execute on function public.landing_publica(text) to anon, authenticated;

comment on function public.landing_publica(text) is
    'Fase 126 + 144: no sirve landing si el Founder temporal venció.';

CREATE OR REPLACE FUNCTION public.mi_entitlement_turnos(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid              uuid := auth.uid();
    v_negocio          uuid;
    v_ahora            timestamptz := timezone('utc'::text, now());
    v_plan_codigo      text;
    v_es_lifetime      boolean := false;
    v_pro_trial_hasta  timestamptz;
    v_pro_trial_usado  boolean := false;
    v_fecha_visible    timestamptz;
    v_fecha_vencimiento timestamptz;
    v_founder_tipo      text;
    v_founder_hasta     timestamptz;
    v_plan             text;
    v_pro              boolean := false;
    v_trial            boolean := false;
    v_source           text;
    v_valid_until      timestamptz;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select p.codigo,
           coalesce(s.es_lifetime, false),
           s.pro_trial_hasta,
           coalesce(s.pro_trial_usado, false),
           s.fecha_visible_hasta,
           s.fecha_vencimiento,
           s.founder_tipo,
           s.founder_hasta
      into v_plan_codigo,
           v_es_lifetime,
           v_pro_trial_hasta,
           v_pro_trial_usado,
           v_fecha_visible,
           v_fecha_vencimiento,
           v_founder_tipo,
           v_founder_hasta
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    if not found then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'sin_negocio',
            'error', 'El negocio no tiene una suscripción asociada.'
        );
    end if;

    if v_es_lifetime and public.f4_founder_vigente(v_negocio) then
        v_plan := 'founder';
        v_pro := true;
        v_trial := false;
        v_source := 'founder';
        v_valid_until := case
            when v_founder_tipo = 'temporal' then v_founder_hasta
            else null
        end;
    elsif v_es_lifetime then
        -- Defensivo: temporal vencido, aunque el cierre perezoso todavía no corrió.
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    elsif v_plan_codigo in ('pro', 'premium') then
        -- Un plan pago manda sobre cualquier resto de prueba.
        v_source := 'paid';
        -- Fase 142: el beneficio dura hasta el corte real de 40 días,
        -- no hasta el fin visible de 30. Control sigue activo en la gracia.
        v_valid_until := coalesce(v_fecha_vencimiento, v_fecha_visible);
        if v_valid_until is not null and v_valid_until > v_ahora then
            v_plan := v_plan_codigo;
            v_pro := true;
            v_trial := false;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    elsif v_pro_trial_hasta is not null then
        -- La prueba conserva plan_id Freemium; se reconoce por su fecha.
        v_source := 'trial';
        v_valid_until := v_pro_trial_hasta;
        if v_pro_trial_usado and v_pro_trial_hasta > v_ahora then
            v_plan := 'pro';
            v_pro := true;
            v_trial := true;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    else
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    end if;

    return jsonb_build_object(
        'ok', true,
        'version', 1,
        'subject', v_uid,
        'negocio_id', v_negocio,
        'plan', v_plan,
        'pro', v_pro,
        'trial', v_trial,
        'source', v_source,
        'valid_until', v_valid_until,
        'trial_hasta', case
            when v_source = 'trial' then v_valid_until
            else null
        end,
        'features', jsonb_build_object('turnos_pro', v_pro),
        'issued_at', v_ahora
    );
end;
$function$;


-- Contrato por uid y negocio explícito (F134).
create or replace function public._entitlement_turnos_de(p_uid uuid, p_negocio_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio           uuid;
    v_ahora             timestamptz := timezone('utc'::text, now());
    v_plan_codigo       text;
    v_es_lifetime       boolean := false;
    v_pro_trial_hasta   timestamptz;
    v_pro_trial_usado   boolean := false;
    v_fecha_visible     timestamptz;
    v_fecha_vencimiento timestamptz;
    v_founder_tipo      text;
    v_founder_hasta     timestamptz;
    v_plan              text;
    v_pro               boolean := false;
    v_trial             boolean := false;
    v_source            text;
    v_valid_until       timestamptz;
begin
    if p_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is not null then
        if not exists (
            select 1 from public.negocios n
             where n.id = p_negocio_id and n.dueno_id = p_uid
        ) and not exists (
            select 1 from public.miembros_negocio m
             where m.negocio_id = p_negocio_id
               and m.usuario_id = p_uid
               and m.activo
        ) then
            raise exception 'negocio_no_autorizado'
                using errcode = '42501',
                      detail = 'El negocio no pertenece a la cuenta o la membresía está inactiva.';
        end if;
        v_negocio := p_negocio_id;
    else
        select s.id
          into v_negocio
          from (
                select n.id, n.creado_en
                  from public.negocios n
                 where n.dueno_id = p_uid
                union all
                select n.id, m.creado_en
                  from public.miembros_negocio m
                  join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = p_uid
                   and m.activo
          ) s
         order by s.creado_en, s.id
         limit 1;
    end if;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select p.codigo,
           coalesce(su.es_lifetime, false),
           su.pro_trial_hasta,
           coalesce(su.pro_trial_usado, false),
           su.fecha_visible_hasta,
           su.fecha_vencimiento,
           su.founder_tipo,
           su.founder_hasta
      into v_plan_codigo,
           v_es_lifetime,
           v_pro_trial_hasta,
           v_pro_trial_usado,
           v_fecha_visible,
           v_fecha_vencimiento,
           v_founder_tipo,
           v_founder_hasta
      from public.suscripciones su
      join public.planes p on p.id = su.plan_id
     where su.negocio_id = v_negocio
     limit 1;

    if not found then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'sin_negocio',
            'error', 'El negocio no tiene una suscripciÃ³n asociada.'
        );
    end if;

    if v_es_lifetime and public.f4_founder_vigente(v_negocio) then
        v_plan := 'founder';
        v_pro := true;
        v_trial := false;
        v_source := 'founder';
        v_valid_until := case
            when v_founder_tipo = 'temporal' then v_founder_hasta
            else null
        end;
    elsif v_es_lifetime then
        -- Defensivo: temporal vencido, aunque el cierre perezoso todavía no corrió.
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    elsif v_plan_codigo in ('pro', 'premium') then
        -- Un plan pago manda sobre cualquier resto de prueba.
        v_source := 'paid';
        -- Fase 142: el beneficio dura hasta el corte real de 40 días,
        -- no hasta el fin visible de 30. Control sigue activo en la gracia.
        v_valid_until := coalesce(v_fecha_vencimiento, v_fecha_visible);
        if v_valid_until is not null and v_valid_until > v_ahora then
            v_plan := v_plan_codigo;
            v_pro := true;
            v_trial := false;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    elsif v_pro_trial_hasta is not null then
        -- La prueba conserva plan_id Freemium; se reconoce por su fecha.
        v_source := 'trial';
        v_valid_until := v_pro_trial_hasta;
        if v_pro_trial_usado and v_pro_trial_hasta > v_ahora then
            v_plan := 'pro';
            v_pro := true;
            v_trial := true;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    else
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    end if;

    return jsonb_build_object(
        'ok', true,
        'version', 1,
        'subject', p_uid,
        'negocio_id', v_negocio,
        'plan', v_plan,
        'pro', v_pro,
        'trial', v_trial,
        'source', v_source,
        'valid_until', v_valid_until,
        'trial_hasta', case
            when v_source = 'trial' then v_valid_until
            else null
        end,
        'features', jsonb_build_object('turnos_pro', v_pro),
        'issued_at', v_ahora
    );
end;
$fn$;


comment on function public.mi_entitlement_turnos(uuid) is
    'Fase 142 + 144: entitlement por negocio; Founder temporal vencido devuelve Freemium.';

revoke all on function public.mi_entitlement_turnos(uuid) from public, anon;
grant execute on function public.mi_entitlement_turnos(uuid) to authenticated, service_role;

comment on function public._entitlement_turnos_de(uuid, uuid) is
    'Fase 142 + 144: entitlement por uid; Founder temporal vencido devuelve Freemium.';

revoke all on function public._entitlement_turnos_de(uuid, uuid)
    from public, anon, authenticated;

commit;

notify pgrst, 'reload schema';