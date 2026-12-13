-- ============================================================================
-- GADU Control — Fase 149 · Tickets de soporte
-- ============================================================================
-- Dos tipos de ticket:
--   * de negocio: creado por dueña/admin, ligado a negocio_id;
--   * público de catálogo: desde /inicio, sin sesión, sólo tipo
--     `carga_catalogo`, con contacto y rate limit por email/WhatsApp.
--
-- Sin acceso directo a las tablas: sólo RPCs SECURITY DEFINER.
-- No se expone teléfono/email de negocios en respuestas públicas.
-- No hay precio fijo: la cotización de catálogo es manual.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Esquema
-- ----------------------------------------------------------------------------
create table if not exists public.tickets_soporte (
    id                 uuid primary key default gen_random_uuid(),
    negocio_id         uuid references public.negocios(id) on delete cascade,
    creado_por         uuid references auth.users(id) on delete set null,
    contacto_nombre    text,
    contacto_email     text,
    contacto_whatsapp  text,
    tipo               text not null,
    asunto             text not null,
    descripcion        text not null,
    estado             text not null default 'abierto',
    metadata           jsonb not null default '{}'::jsonb,
    origen             text not null default 'app',
    creado_en          timestamptz not null default timezone('utc'::text, now()),
    actualizado_en     timestamptz not null default timezone('utc'::text, now()),
    resuelto_en        timestamptz,
    cerrado_en         timestamptz,
    constraint tickets_soporte_tipo_check
        check (tipo in ('duda', 'falla', 'plan_pago', 'carga_catalogo')),
    constraint tickets_soporte_estado_check
        check (estado in ('abierto', 'en_revision', 'esperando_negocio',
                          'resuelto', 'cerrado')),
    constraint tickets_soporte_origen_check
        check (origen in ('app', 'landing')),
    constraint tickets_soporte_asunto_check
        check (char_length(btrim(asunto)) between 3 and 120),
    constraint tickets_soporte_descripcion_check
        check (char_length(btrim(descripcion)) between 3 and 4000),
    constraint tickets_soporte_metadata_check
        check (jsonb_typeof(metadata) = 'object'),
    constraint tickets_soporte_publico_check
        check (
            negocio_id is not null
            or (
                tipo = 'carga_catalogo'
                and contacto_nombre is not null
                and (contacto_email is not null or contacto_whatsapp is not null)
            )
        )
);

create table if not exists public.ticket_mensajes (
    id          uuid primary key default gen_random_uuid(),
    ticket_id   uuid not null references public.tickets_soporte(id) on delete cascade,
    autor_id    uuid references auth.users(id) on delete set null,
    autor_tipo  text not null,
    mensaje     text not null,
    creado_en   timestamptz not null default timezone('utc'::text, now()),
    constraint ticket_mensajes_autor_check
        check (autor_tipo in ('negocio', 'superadmin', 'sistema')),
    constraint ticket_mensajes_mensaje_check
        check (char_length(btrim(mensaje)) between 1 and 4000)
);

create index if not exists idx_tickets_soporte_negocio
    on public.tickets_soporte (negocio_id, estado, creado_en desc);

create index if not exists idx_tickets_soporte_estado
    on public.tickets_soporte (estado, creado_en desc);

create index if not exists idx_tickets_soporte_publico_rate
    on public.tickets_soporte (tipo, creado_en desc)
    where negocio_id is null;

create index if not exists idx_ticket_mensajes_ticket
    on public.ticket_mensajes (ticket_id, creado_en);

comment on table public.tickets_soporte is
    'Fase 149: tickets de soporte de negocios y solicitudes públicas de carga de catálogo. Sin acceso directo.';
comment on column public.tickets_soporte.metadata is
    'Sólo datos operativos (modalidad/cantidad). No se usa para precios; la cotización es manual.';

alter table public.tickets_soporte enable row level security;
alter table public.ticket_mensajes enable row level security;

revoke all on table public.tickets_soporte from anon, authenticated;
revoke all on table public.ticket_mensajes from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Helper de negocio administrable
-- ----------------------------------------------------------------------------
create or replace function public.f4_ticket_negocio_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid;
begin
    if auth.uid() is null then
        return null;
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null or not public.es_admin_negocio(v_negocio) then
        return null;
    end if;

    return v_negocio;
end;
$fn$;

revoke all on function public.f4_ticket_negocio_admin()
    from public, anon;
grant execute on function public.f4_ticket_negocio_admin()
    to authenticated;

-- ----------------------------------------------------------------------------
-- 3. Crear ticket de negocio
-- ----------------------------------------------------------------------------
create or replace function public.crear_ticket(
    p_tipo text,
    p_asunto text,
    p_descripcion text,
    p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_tipo      text := lower(btrim(coalesce(p_tipo, '')));
    v_asunto    text := btrim(coalesce(p_asunto, ''));
    v_desc      text := btrim(coalesce(p_descripcion, ''));
    v_metadata  jsonb := '{}'::jsonb;
    v_abiertos  integer;
    v_id        uuid;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_ticket_negocio_admin();
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_tipo not in ('duda', 'falla', 'plan_pago', 'carga_catalogo') then
        return jsonb_build_object('ok', false, 'motivo', 'tipo_invalido');
    end if;
    if char_length(v_asunto) < 3 or char_length(v_asunto) > 120 then
        return jsonb_build_object('ok', false, 'motivo', 'asunto_invalido');
    end if;
    if char_length(v_desc) < 3 or char_length(v_desc) > 4000 then
        return jsonb_build_object('ok', false, 'motivo', 'descripcion_invalida');
    end if;
    if p_metadata is not null and jsonb_typeof(p_metadata) <> 'object' then
        return jsonb_build_object('ok', false, 'motivo', 'metadata_invalida');
    end if;

    select count(*) into v_abiertos
      from public.tickets_soporte t
     where t.negocio_id = v_negocio
       and t.estado in ('abierto', 'en_revision', 'esperando_negocio');

    if v_abiertos >= 5 then
        return jsonb_build_object('ok', false, 'motivo', 'limite_tickets');
    end if;

    -- Whitelist de metadata: sólo datos operativos de catálogo. Nada de precios.
    if v_tipo = 'carga_catalogo' and p_metadata is not null then
        v_metadata := jsonb_build_object(
            'modalidad', nullif(btrim(coalesce(p_metadata->>'modalidad', '')), ''),
            'cantidad_estimada', nullif(btrim(coalesce(p_metadata->>'cantidad_estimada', '')), '')
        );
    end if;

    insert into public.tickets_soporte (
        negocio_id, creado_por, tipo, asunto, descripcion,
        estado, metadata, origen
    ) values (
        v_negocio, v_uid, v_tipo, v_asunto, v_desc,
        'abierto', v_metadata, 'app'
    )
    returning id into v_id;

    insert into public.ticket_mensajes (ticket_id, autor_id, autor_tipo, mensaje)
    values (v_id, v_uid, 'negocio', v_desc);

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        v_uid,
        (select u.email from auth.users u where u.id = v_uid),
        'ticket_creado',
        'ticket_soporte',
        v_id::text,
        jsonb_build_object('tipo', v_tipo, 'negocio_id', v_negocio)
    );

    return jsonb_build_object('ok', true, 'id', v_id, 'estado', 'abierto');
end;
$fn$;

comment on function public.crear_ticket(text, text, text, jsonb) is
    'Fase 149: abre un ticket de soporte para la dueña/admin del negocio.';

revoke all on function public.crear_ticket(text, text, text, jsonb)
    from public, anon;
grant execute on function public.crear_ticket(text, text, text, jsonb)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Solicitud pública de carga de catálogo
-- ----------------------------------------------------------------------------
create or replace function public.crear_ticket_publico_catalogo(
    p_nombre text,
    p_email text,
    p_whatsapp text,
    p_modalidad text,
    p_cantidad text,
    p_comentario text,
    p_honeypot text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_nombre    text := btrim(coalesce(p_nombre, ''));
    v_email     text := lower(btrim(coalesce(p_email, '')));
    v_whatsapp  text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
    v_modalidad text := lower(btrim(coalesce(p_modalidad, '')));
    v_cantidad  text := lower(btrim(coalesce(p_cantidad, '')));
    v_comentario text := btrim(coalesce(p_comentario, ''));
    v_metadata  jsonb;
    v_id        uuid;
begin
    -- Honeypot: no revelamos el motivo real.
    if btrim(coalesce(p_honeypot, '')) <> '' then
        return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
    end if;

    if char_length(v_nombre) < 2 or char_length(v_nombre) > 80 then
        return jsonb_build_object('ok', false, 'motivo', 'nombre_invalido');
    end if;
    if v_email <> '' and (
        length(v_email) > 320
        or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'email_invalido');
    end if;
    if v_whatsapp <> '' and (length(v_whatsapp) < 8 or length(v_whatsapp) > 15) then
        return jsonb_build_object('ok', false, 'motivo', 'whatsapp_invalido');
    end if;
    if v_email = '' and v_whatsapp = '' then
        return jsonb_build_object('ok', false, 'motivo', 'contacto_requerido');
    end if;
    if v_modalidad not in ('material', 'visita') then
        return jsonb_build_object('ok', false, 'motivo', 'modalidad_invalida');
    end if;
    if v_cantidad not in ('1-50', '51-200', '201-500', '500+') then
        return jsonb_build_object('ok', false, 'motivo', 'cantidad_invalida');
    end if;
    if char_length(v_comentario) > 1000 then
        return jsonb_build_object('ok', false, 'motivo', 'comentario_largo');
    end if;

    if exists (
        select 1
          from public.tickets_soporte t
         where t.tipo = 'carga_catalogo'
           and t.negocio_id is null
           and t.creado_en > timezone('utc'::text, now()) - interval '24 hours'
           and (
               (v_email <> '' and lower(coalesce(t.contacto_email, '')) = v_email)
               or (
                   v_whatsapp <> ''
                   and regexp_replace(coalesce(t.contacto_whatsapp, ''), '[^0-9]', '', 'g') = v_whatsapp
               )
           )
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'rate_limited');
    end if;

    v_metadata := jsonb_build_object(
        'modalidad', v_modalidad,
        'cantidad_estimada', v_cantidad
    );

    insert into public.tickets_soporte (
        negocio_id, creado_por, contacto_nombre, contacto_email,
        contacto_whatsapp, tipo, asunto, descripcion, estado, metadata, origen
    ) values (
        null, auth.uid(), v_nombre, nullif(v_email, ''), nullif(v_whatsapp, ''),
        'carga_catalogo', 'Solicitud de carga de catálogo',
        coalesce(nullif(v_comentario, ''), 'Solicitud de carga de catálogo'),
        'abierto', v_metadata, 'landing'
    )
    returning id into v_id;

    insert into public.ticket_mensajes (ticket_id, autor_id, autor_tipo, mensaje)
    values (
        v_id, auth.uid(), 'negocio',
        coalesce(nullif(v_comentario, ''), 'Solicitud de carga de catálogo')
    );

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(), null, 'ticket_publico_catalogo_creado',
        'ticket_soporte', v_id::text,
        jsonb_build_object('modalidad', v_modalidad, 'cantidad', v_cantidad)
    );

    return jsonb_build_object('ok', true, 'id', v_id, 'estado', 'abierto');
end;
$fn$;

comment on function public.crear_ticket_publico_catalogo(text, text, text, text, text, text, text) is
    'Fase 149: solicitud pública de carga de catálogo, sin precio y con rate limit por contacto.';

revoke all on function public.crear_ticket_publico_catalogo(text, text, text, text, text, text, text)
    from public;
grant execute on function public.crear_ticket_publico_catalogo(text, text, text, text, text, text, text)
    to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Lectura y respuestas del negocio
-- ----------------------------------------------------------------------------
create or replace function public.mis_tickets(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin();
    v_limit   integer := greatest(1, least(coalesce(p_limit, 50), 100));
    v_lista   jsonb;
begin
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio', 'tickets', '[]'::jsonb);
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', t.id,
                       'tipo', t.tipo,
                       'asunto', t.asunto,
                       'estado', t.estado,
                       'creado_en', t.creado_en,
                       'actualizado_en', t.actualizado_en
                   )
                   order by t.actualizado_en desc
               ),
               '[]'::jsonb
           )
      into v_lista
      from (
          select *
            from public.tickets_soporte t
           where t.negocio_id = v_negocio
           order by t.actualizado_en desc
           limit v_limit
      ) t;

    return jsonb_build_object('ok', true, 'tickets', v_lista);
end;
$fn$;

revoke all on function public.mis_tickets(integer) from public, anon;
grant execute on function public.mis_tickets(integer) to authenticated;

create or replace function public.mi_ticket(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin();
    v_ticket  public.tickets_soporte%rowtype;
    v_msgs    jsonb;
begin
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select * into v_ticket
      from public.tickets_soporte t
     where t.id = p_id
       and t.negocio_id = v_negocio;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', m.id,
                       'autor_tipo', m.autor_tipo,
                       'mensaje', m.mensaje,
                       'creado_en', m.creado_en
                   )
                   order by m.creado_en
               ),
               '[]'::jsonb
           )
      into v_msgs
      from public.ticket_mensajes m
     where m.ticket_id = p_id;

    return jsonb_build_object(
        'ok', true,
        'ticket', jsonb_build_object(
            'id', v_ticket.id,
            'tipo', v_ticket.tipo,
            'asunto', v_ticket.asunto,
            'descripcion', v_ticket.descripcion,
            'estado', v_ticket.estado,
            'metadata', v_ticket.metadata,
            'creado_en', v_ticket.creado_en,
            'actualizado_en', v_ticket.actualizado_en
        ),
        'mensajes', v_msgs
    );
end;
$fn$;

revoke all on function public.mi_ticket(uuid) from public, anon;
grant execute on function public.mi_ticket(uuid) to authenticated;

create or replace function public.responder_ticket(p_id uuid, p_mensaje text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin();
    v_ticket  public.tickets_soporte%rowtype;
    v_mensaje text := btrim(coalesce(p_mensaje, ''));
begin
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;
    if char_length(v_mensaje) < 1 or char_length(v_mensaje) > 4000 then
        return jsonb_build_object('ok', false, 'motivo', 'mensaje_invalido');
    end if;

    select * into v_ticket
      from public.tickets_soporte t
     where t.id = p_id
       and t.negocio_id = v_negocio
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;
    if v_ticket.estado = 'cerrado' then
        return jsonb_build_object('ok', false, 'motivo', 'cerrado');
    end if;

    insert into public.ticket_mensajes (ticket_id, autor_id, autor_tipo, mensaje)
    values (p_id, auth.uid(), 'negocio', v_mensaje);

    update public.tickets_soporte t
       set estado = case when t.estado = 'esperando_negocio' then 'en_revision' else t.estado end,
           actualizado_en = timezone('utc'::text, now())
     where t.id = p_id;

    return jsonb_build_object('ok', true, 'id', p_id);
end;
$fn$;

revoke all on function public.responder_ticket(uuid, text) from public, anon;
grant execute on function public.responder_ticket(uuid, text) to authenticated;

create or replace function public.cerrar_ticket(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin();
begin
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    update public.tickets_soporte t
       set estado = 'cerrado',
           cerrado_en = coalesce(t.cerrado_en, timezone('utc'::text, now())),
           actualizado_en = timezone('utc'::text, now())
     where t.id = p_id
       and t.negocio_id = v_negocio;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    return jsonb_build_object('ok', true, 'id', p_id, 'estado', 'cerrado');
end;
$fn$;

revoke all on function public.cerrar_ticket(uuid) from public, anon;
grant execute on function public.cerrar_ticket(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. SuperAdmin
-- ----------------------------------------------------------------------------
create or replace function public.admin_tickets(
    p_estado text default null,
    p_limit integer default 100
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit integer := greatest(1, least(coalesce(p_limit, 100), 200));
    v_estado text := nullif(lower(btrim(coalesce(p_estado, ''))), '');
    v_lista jsonb;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin', 'tickets', '[]'::jsonb);
    end if;

    if v_estado is not null
       and v_estado not in ('abierto', 'en_revision', 'esperando_negocio', 'resuelto', 'cerrado') then
        return jsonb_build_object('ok', false, 'motivo', 'estado_invalido');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', x.id,
                       'negocio_id', x.negocio_id,
                       'negocio_nombre', x.negocio_nombre,
                       'tipo', x.tipo,
                       'asunto', x.asunto,
                       'estado', x.estado,
                       'contacto_nombre', x.contacto_nombre,
                       'contacto_email', x.contacto_email,
                       'contacto_whatsapp', x.contacto_whatsapp,
                       'telefono_negocio', x.telefono_negocio,
                       'origen', x.origen,
                       'creado_en', x.creado_en,
                       'actualizado_en', x.actualizado_en
                   )
                   order by x.actualizado_en desc
               ),
               '[]'::jsonb
           )
      into v_lista
      from (
          select t.*, n.nombre_negocio as negocio_nombre, n.telefono as telefono_negocio
            from public.tickets_soporte t
            left join public.negocios n on n.id = t.negocio_id
           where v_estado is null or t.estado = v_estado
           order by t.actualizado_en desc
           limit v_limit
      ) x;

    return jsonb_build_object('ok', true, 'tickets', v_lista);
end;
$fn$;

revoke all on function public.admin_tickets(text, integer) from public, anon;
grant execute on function public.admin_tickets(text, integer) to authenticated;

create or replace function public.admin_ticket(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_ticket public.tickets_soporte%rowtype;
    v_negocio public.negocios%rowtype;
    v_msgs jsonb;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select * into v_ticket from public.tickets_soporte t where t.id = p_id;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    if v_ticket.negocio_id is not null then
        select * into v_negocio from public.negocios n where n.id = v_ticket.negocio_id;
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', m.id,
                       'autor_tipo', m.autor_tipo,
                       'mensaje', m.mensaje,
                       'creado_en', m.creado_en
                   )
                   order by m.creado_en
               ),
               '[]'::jsonb
           )
      into v_msgs
      from public.ticket_mensajes m
     where m.ticket_id = p_id;

    return jsonb_build_object(
        'ok', true,
        'ticket', jsonb_build_object(
            'id', v_ticket.id,
            'negocio_id', v_ticket.negocio_id,
            'negocio_nombre', v_negocio.nombre_negocio,
            'tipo', v_ticket.tipo,
            'asunto', v_ticket.asunto,
            'descripcion', v_ticket.descripcion,
            'estado', v_ticket.estado,
            'contacto_nombre', v_ticket.contacto_nombre,
            'contacto_email', v_ticket.contacto_email,
            'contacto_whatsapp', v_ticket.contacto_whatsapp,
            'telefono_negocio', v_negocio.telefono,
            'metadata', v_ticket.metadata,
            'origen', v_ticket.origen,
            'creado_en', v_ticket.creado_en,
            'actualizado_en', v_ticket.actualizado_en
        ),
        'mensajes', v_msgs
    );
end;
$fn$;

revoke all on function public.admin_ticket(uuid) from public, anon;
grant execute on function public.admin_ticket(uuid) to authenticated;

create or replace function public.admin_responder_ticket(
    p_id uuid,
    p_mensaje text,
    p_estado text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_estado  text := nullif(lower(btrim(coalesce(p_estado, ''))), '');
    v_mensaje text := btrim(coalesce(p_mensaje, ''));
    v_ticket  public.tickets_soporte%rowtype;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if char_length(v_mensaje) < 1 or char_length(v_mensaje) > 4000 then
        return jsonb_build_object('ok', false, 'motivo', 'mensaje_invalido');
    end if;
    if v_estado is not null
       and v_estado not in ('abierto', 'en_revision', 'esperando_negocio', 'resuelto', 'cerrado') then
        return jsonb_build_object('ok', false, 'motivo', 'estado_invalido');
    end if;

    select * into v_ticket from public.tickets_soporte t where t.id = p_id for update;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    insert into public.ticket_mensajes (ticket_id, autor_id, autor_tipo, mensaje)
    values (p_id, auth.uid(), 'superadmin', v_mensaje);

    update public.tickets_soporte t
       set estado = coalesce(v_estado, t.estado),
           resuelto_en = case
               when coalesce(v_estado, t.estado) = 'resuelto'
               then coalesce(t.resuelto_en, timezone('utc'::text, now()))
               else t.resuelto_en
           end,
           cerrado_en = case
               when coalesce(v_estado, t.estado) = 'cerrado'
               then coalesce(t.cerrado_en, timezone('utc'::text, now()))
               else t.cerrado_en
           end,
           actualizado_en = timezone('utc'::text, now())
     where t.id = p_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        'ticket_respondido_superadmin',
        'ticket_soporte',
        p_id::text,
        jsonb_build_object('estado', coalesce(v_estado, v_ticket.estado))
    );

    return jsonb_build_object('ok', true, 'id', p_id);
end;
$fn$;

revoke all on function public.admin_responder_ticket(uuid, text, text) from public, anon;
grant execute on function public.admin_responder_ticket(uuid, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
