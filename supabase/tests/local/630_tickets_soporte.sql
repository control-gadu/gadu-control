-- ============================================================================
-- 630_tickets_soporte.sql — FASE 149
-- ============================================================================
-- SOLO `.pgtest`. Verifica:
--   * ticket de negocio, mensajes, respuesta y cierre;
--   * sólo dueña/admin;
--   * ticket público de catálogo con rate limit y honeypot;
--   * SuperAdmin AAL2 ve y responde;
--   * tablas sin acceso directo;
--   * sin precios en metadata.
--
-- Requiere 110–149. Corre en transacción y hace ROLLBACK.
-- ============================================================================

begin;
set client_min_messages = notice;

create table if not exists pg_temp.f149_checks (
    orden serial primary key,
    mensaje text not null
);

create or replace function pg_temp.f149_ok(p_ok boolean, p_mensaje text)
returns void
language plpgsql
as $fn$
begin
    if p_ok is not true then
        raise exception 'FALLÓ la verificación: %', p_mensaje;
    end if;
    insert into pg_temp.f149_checks (mensaje) values (p_mensaje);
    raise notice 'OK: %', p_mensaje;
end;
$fn$;

do $fixture$
declare
    v_owner  uuid := gen_random_uuid();
    v_staff  uuid := gen_random_uuid();
    v_negocio uuid;
    v_res    jsonb;
    v_ticket uuid;
    v_data   jsonb;
    v_texto  text;
    i        integer;
begin
    insert into auth.users (id, email)
    values
        (v_owner, 'tickets-owner-149@test.local'),
        (v_staff, 'tickets-staff-149@test.local')
    on conflict (id) do nothing;

    insert into public.negocios (nombre_negocio, dueno_id, slug)
    values ('QA TICKETS 149', v_owner, 'qa-tickets-149')
    returning id into v_negocio;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_negocio, v_staff, 'empleado', true)
    on conflict (negocio_id, usuario_id) do nothing;

    perform pg_temp.f149_ok(
        not has_table_privilege('authenticated', 'public.tickets_soporte', 'SELECT'),
        'sin SELECT directo a tickets'
    );
    perform pg_temp.f149_ok(
        not has_table_privilege('authenticated', 'public.ticket_mensajes', 'SELECT'),
        'sin SELECT directo a mensajes'
    );

    -- Staff no puede abrir tickets de negocio.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_staff::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.crear_ticket('duda', 'Consulta de staff', 'No debería poder abrir');
    perform pg_temp.f149_ok(
        v_res->>'motivo' = 'sin_negocio',
        'staff no abre tickets'
    );

    -- Dueña sí.
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );

    v_res := public.crear_ticket(
        'carga_catalogo',
        'Carga de catálogo',
        'Tengo fotos y una planilla para cargar.',
        '{"modalidad":"material","cantidad_estimada":"1-50","precio":999}'::jsonb
    );
    perform pg_temp.f149_ok(coalesce((v_res->>'ok')::boolean, false), 'abre ticket');
    v_ticket := (v_res->>'id')::uuid;

    v_data := public.mi_ticket(v_ticket);
    perform pg_temp.f149_ok(v_data->'ticket'->>'tipo' = 'carga_catalogo', 'tipo correcto');
    perform pg_temp.f149_ok(
        v_data->'ticket'->'metadata'->>'modalidad' = 'material',
        'metadata operativa'
    );
    perform pg_temp.f149_ok(
        not (v_data->'ticket'->'metadata' ? 'precio'),
        'no guarda precio en metadata'
    );
    perform pg_temp.f149_ok(
        jsonb_array_length(v_data->'mensajes') = 1,
        'crea mensaje inicial'
    );

    v_res := public.responder_ticket(v_ticket, 'Adjunto el material en el próximo mensaje.');
    perform pg_temp.f149_ok(coalesce((v_res->>'ok')::boolean, false), 'responde el negocio');

    v_res := public.cerrar_ticket(v_ticket);
    perform pg_temp.f149_ok(v_res->>'estado' = 'cerrado', 'cierra el ticket');

    v_data := public.mis_tickets(10);
    perform pg_temp.f149_ok(
        (v_data->'tickets'->0->>'estado') = 'cerrado',
        'lista tickets del negocio'
    );

    -- Límite de 5 abiertos: abre 5 más y la sexta falla.
    for i in 1..5 loop
        perform public.crear_ticket(
            'duda', 'Ticket ' || i, 'Mensaje de prueba número ' || i
        );
    end loop;

    v_res := public.crear_ticket('duda', 'Ticket 6', 'Mensaje de prueba número 6');
    perform pg_temp.f149_ok(
        v_res->>'motivo' = 'limite_tickets',
        'limita tickets abiertos'
    );

    v_res := public.crear_ticket('otro', 'Inválido', 'Mensaje de prueba');
    perform pg_temp.f149_ok(
        v_res->>'motivo' = 'tipo_invalido',
        'valida tipo'
    );

    -- Solicitud pública de catálogo.
    perform set_config(
        'request.jwt.claims',
        '{"role":"anon"}',
        true
    );

    v_res := public.crear_ticket_publico_catalogo(
        'Clienta Pública', 'publica-149@test.local', '11 9999 8888',
        'visita', '51-200', 'Quiero que visiten el local.'
    );
    perform pg_temp.f149_ok(coalesce((v_res->>'ok')::boolean, false), 'crea ticket público');
    perform pg_temp.f149_ok(
        not (v_res::text like '%publica-149@test.local%'),
        'no devuelve email público'
    );
    perform pg_temp.f149_ok(
        not (v_res::text like '%99998888%'),
        'no devuelve WhatsApp público'
    );

    v_res := public.crear_ticket_publico_catalogo(
        'Otra', 'publica-149@test.local', '11 9999 8888',
        'visita', '51-200', 'Duplicado.'
    );
    perform pg_temp.f149_ok(
        v_res->>'motivo' = 'rate_limited',
        'rate limit por email/WhatsApp'
    );

    v_res := public.crear_ticket_publico_catalogo(
        'Bot', '', '', 'material', '1-50', '', ' http://spam '
    );
    perform pg_temp.f149_ok(
        v_res->>'motivo' = 'no_disponible',
        'honeypot no disponible'
    );

    v_res := public.crear_ticket_publico_catalogo(
        'Sin Contacto', '', '', 'material', '1-50', ''
    );
    perform pg_temp.f149_ok(
        v_res->>'motivo' = 'contacto_requerido',
        'exige contacto'
    );

    -- SuperAdmin AAL2 ve el ticket público y el del negocio.
    perform set_config(
        'request.jwt.claims',
        '{"sub":"44444444-4444-4444-4444-444444444444","role":"authenticated","aal":"aal2"}',
        true
    );

    v_data := public.admin_tickets(null, 100);
    perform pg_temp.f149_ok(coalesce((v_data->>'ok')::boolean, false), 'admin lista tickets');
    v_texto := v_data::text;
    perform pg_temp.f149_ok(position('publica-149@test.local' in v_texto) > 0, 'admin ve contacto');
    perform pg_temp.f149_ok(position('QA TICKETS 149' in v_texto) > 0, 'admin ve negocio');

    v_data := public.admin_ticket(v_ticket);
    perform pg_temp.f149_ok(coalesce((v_data->>'ok')::boolean, false), 'admin ve detalle');
    perform pg_temp.f149_ok(
        jsonb_array_length(v_data->'mensajes') >= 2,
        'admin ve hilo'
    );

    v_res := public.admin_responder_ticket(
        v_ticket, 'Estamos revisando el material.', 'en_revision'
    );
    perform pg_temp.f149_ok(coalesce((v_res->>'ok')::boolean, false), 'admin responde');
end
$fixture$;

do $cierre$
declare
    v_total integer;
begin
    select count(*) into v_total from pg_temp.f149_checks;
    raise notice 'TODO OK — Fase 149 verificada (% aserciones).', v_total;
end
$cierre$;

rollback;
