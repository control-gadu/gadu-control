-- ============================================================================
-- GADU Control — Tramo 3B · Tickets con negocio activo explícito
-- ============================================================================
-- Las RPC de tickets del negocio reciben p_negocio_id. El helper valida que
-- el solicitante sea admin de ESE negocio; con p_negocio_id NULL conserva el
-- fallback histórico solo para compatibilidad. No toca superadmin ni el
-- formulario público de carga de catálogo.
-- ============================================================================

begin;

-- 1. Retirar firmas viejas antes de crear las nuevas (evita overloading PostgREST)
drop function if exists public.crear_ticket(text, text, text, jsonb);
drop function if exists public.mis_tickets(integer);
drop function if exists public.mi_ticket(uuid);
drop function if exists public.responder_ticket(uuid, text);
drop function if exists public.cerrar_ticket(uuid);
drop function if exists public.f4_ticket_negocio_admin();

-- 2. Helper de negocio administrable para tickets
create or replace function public.f4_ticket_negocio_admin(
    p_negocio_id uuid default null
)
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

    if p_negocio_id is not null then
        if not public.es_admin_negocio(p_negocio_id) then
            return null;
        end if;
        return p_negocio_id;
    end if;

    v_negocio := public.f4_negocio_del_usuario();
    if v_negocio is null or not public.es_admin_negocio(v_negocio) then
        return null;
    end if;

    return v_negocio;
end;
$fn$;

comment on function public.f4_ticket_negocio_admin(uuid) is
    'Tramo 3B: negocio administrable para tickets; valida p_negocio_id explícito y no cae al más antiguo si se informa.';

-- 3. Crear ticket
create or replace function public.crear_ticket(
    p_tipo text,
    p_asunto text,
    p_descripcion text,
    p_metadata jsonb default '{}'::jsonb,
    p_negocio_id uuid default null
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

    v_negocio := public.f4_ticket_negocio_admin(p_negocio_id);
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

-- 4. Listar tickets del negocio
create or replace function public.mis_tickets(
    p_limit integer default 50,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin(p_negocio_id);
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

create or replace function public.mi_ticket(
    p_id uuid,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin(p_negocio_id);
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

create or replace function public.responder_ticket(
    p_id uuid,
    p_mensaje text,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin(p_negocio_id);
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

create or replace function public.cerrar_ticket(
    p_id uuid,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid := public.f4_ticket_negocio_admin(p_negocio_id);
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

comment on function public.crear_ticket(text, text, text, jsonb, uuid) is
    'Tramo 3B: crea ticket para el negocio activo explícito.';
comment on function public.mis_tickets(integer, uuid) is
    'Tramo 3B: lista tickets del negocio activo explícito.';
comment on function public.mi_ticket(uuid, uuid) is
    'Tramo 3B: detalle de ticket del negocio activo explícito.';
comment on function public.responder_ticket(uuid, text, uuid) is
    'Tramo 3B: responde ticket del negocio activo explícito.';
comment on function public.cerrar_ticket(uuid, uuid) is
    'Tramo 3B: cierra ticket del negocio activo explícito.';

-- 6. Permisos
revoke all on function public.f4_ticket_negocio_admin(uuid) from public, anon;
revoke all on function public.crear_ticket(text, text, text, jsonb, uuid) from public, anon;
revoke all on function public.mis_tickets(integer, uuid) from public, anon;
revoke all on function public.mi_ticket(uuid, uuid) from public, anon;
revoke all on function public.responder_ticket(uuid, text, uuid) from public, anon;
revoke all on function public.cerrar_ticket(uuid, uuid) from public, anon;

grant execute on function public.f4_ticket_negocio_admin(uuid) to authenticated;
grant execute on function public.crear_ticket(text, text, text, jsonb, uuid) to authenticated;
grant execute on function public.mis_tickets(integer, uuid) to authenticated;
grant execute on function public.mi_ticket(uuid, uuid) to authenticated;
grant execute on function public.responder_ticket(uuid, text, uuid) to authenticated;
grant execute on function public.cerrar_ticket(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;