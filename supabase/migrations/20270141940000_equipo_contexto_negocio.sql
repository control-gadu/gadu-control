-- ============================================================================
-- GADU Control — Tramo 3B · Equipo con negocio activo explícito
-- ============================================================================
-- Corrige que las RPC de equipo resolvieran siempre el negocio más antiguo.
-- El cliente pasa el negocio activo como p_negocio_id; el servidor lo valida.
--   * p_negocio_id NULL → fallback histórico (compatibilidad).
--   * p_negocio_id informado → solo si es dueño o admin activo de ESE negocio;
--     nunca cae en silencio al más antiguo.
-- No modifica RLS, datos, gastos, caja, balance, /productos ni syncEngine.
-- ============================================================================

begin;

-- 1. Retirar firmas viejas antes de crear las nuevas (evita overloading PostgREST)
drop function if exists public.invitar_miembro(text, text);
drop function if exists public.equipo_negocio();
drop function if exists public.invitaciones_negocio();
drop function if exists public.cambiar_estado_miembro(uuid, boolean);
drop function if exists public.f3_negocio_gestionable();

-- 2. Helper de negocio gestionable con contexto explícito
create or replace function public.f3_negocio_gestionable(
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid        uuid := auth.uid();
    v_negocio_id uuid;
    v_dueno_id   uuid;
    v_nombre     text;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    -- Contexto explícito: se valida ESE negocio y no se cae al más antiguo.
    if p_negocio_id is not null then
        if not public.es_miembro_negocio(p_negocio_id) then
            return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
        end if;
        if not public.es_admin_negocio(p_negocio_id) then
            return jsonb_build_object('ok', false, 'motivo', 'no_admin');
        end if;

        select n.id, n.dueno_id, n.nombre_negocio
          into v_negocio_id, v_dueno_id, v_nombre
          from public.negocios n
         where n.id = p_negocio_id;

        if v_negocio_id is null then
            return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
        end if;

        return jsonb_build_object(
            'ok', true,
            'negocio_id', v_negocio_id,
            'dueno_id', v_dueno_id,
            'nombre_negocio', v_nombre
        );
    end if;

    -- Fallback histórico solo para clientes viejos (sin p_negocio_id).
    select n.id, n.dueno_id, n.nombre_negocio
      into v_negocio_id, v_dueno_id, v_nombre
      from public.negocios n
     where n.dueno_id = v_uid
     order by n.creado_en, n.id
     limit 1;

    if v_negocio_id is not null then
        return jsonb_build_object(
            'ok', true,
            'negocio_id', v_negocio_id,
            'dueno_id', v_dueno_id,
            'nombre_negocio', v_nombre
        );
    end if;

    select n.id, n.dueno_id, n.nombre_negocio
      into v_negocio_id, v_dueno_id, v_nombre
      from public.miembros_negocio m
      join public.negocios n on n.id = m.negocio_id
     where m.usuario_id = v_uid
       and m.activo
       and m.rol = 'admin'
     order by m.creado_en, n.id
     limit 1;

    if v_negocio_id is not null then
        return jsonb_build_object(
            'ok', true,
            'negocio_id', v_negocio_id,
            'dueno_id', v_dueno_id,
            'nombre_negocio', v_nombre
        );
    end if;

    if exists (
        select 1
          from public.miembros_negocio m
         where m.usuario_id = v_uid
           and m.activo
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
end;
$fn$;

comment on function public.f3_negocio_gestionable(uuid) is
    'Tramo 3B: negocio gestionable explícito validado (dueño/admin activo) o fallback histórico cuando p_negocio_id es NULL.';

-- 3. Invitar miembro (última versión Fase 143/144, con contexto)
create or replace function public.invitar_miembro(
    p_email text,
    p_rol text default 'empleado',
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid            uuid := auth.uid();
    v_email          text;
    v_rol            text;
    v_gestion        jsonb;
    v_negocio_id     uuid;
    v_dueno_id       uuid;
    v_negocio_nombre text;
    v_target_id      uuid;
    v_target_email   text;
    v_rol_actual     public.rol_negocio;
    v_activo_actual  boolean;
    v_susc           public.suscripciones%rowtype;
    v_limite_emp     integer;
    v_limite_rev     integer;
    v_limite         integer;
    v_usados         bigint;
    v_cupo           integer;
    v_pend_id        uuid;
    v_token          uuid;
    v_link           text;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_email := lower(btrim(coalesce(p_email, '')));
    if v_email = ''
       or position('@' in v_email) = 0
       or position('.' in substring(v_email from position('@' in v_email) + 1)) = 0
    then
        return jsonb_build_object('ok', false, 'motivo', 'email_invalido');
    end if;

    v_rol := lower(btrim(coalesce(p_rol, 'empleado')));
    if v_rol not in ('empleado', 'revendedor') then
        return jsonb_build_object('ok', false, 'motivo', 'rol_invalido');
    end if;

    v_gestion := public.f3_negocio_gestionable(p_negocio_id);
    if (v_gestion->>'ok')::boolean is not true then
        return v_gestion;
    end if;
    v_negocio_id := (v_gestion->>'negocio_id')::uuid;
    v_dueno_id   := (v_gestion->>'dueno_id')::uuid;

    select nb.nombre_negocio
      into v_negocio_nombre
      from public.negocios nb
     where nb.id = v_negocio_id;

    select u.id, u.email
      into v_target_id, v_target_email
      from auth.users u
     where lower(btrim(u.email)) = v_email
     order by u.created_at, u.id
     limit 1;

    -- ------------------------------------------------------------------
    -- 5.1 Correo SIN cuenta: invitación por link
    -- ------------------------------------------------------------------
    if v_target_id is null then
        v_cupo := public.f6_cupo(
            v_negocio_id, v_rol, null, v_email, true
        );

        if v_cupo <= 0 then
            if v_rol = 'empleado' then
                return jsonb_build_object(
                    'ok', false,
                    'motivo', 'limite_empleados',
                    'detalle', 'El plan no tiene más lugares para empleadas (contando invitaciones pendientes).'
                );
            end if;
            return jsonb_build_object(
                'ok', false,
                'motivo', 'limite_revendedores',
                'detalle', 'El plan no tiene más lugares para revendedoras (contando invitaciones pendientes).'
            );
        end if;

        select i.id
          into v_pend_id
          from public.invitaciones_pendientes i
         where i.negocio_id = v_negocio_id
           and lower(i.email) = v_email
           and not i.usado
         order by i.creado_en desc, i.id
         limit 1
         for update;

        if v_pend_id is not null then
            update public.invitaciones_pendientes i
               set rol = v_rol::public.rol_negocio,
                   token = gen_random_uuid(),
                   creado_por = v_uid,
                   creado_en = timezone('utc'::text, now()),
                   usado = false,
                   usado_en = null,
                   usado_por = null
             where i.id = v_pend_id
             returning i.token into v_token;
        else
            insert into public.invitaciones_pendientes
                (negocio_id, email, rol, creado_por)
            values
                (v_negocio_id, v_email, v_rol::public.rol_negocio, v_uid)
            returning token into v_token;
        end if;

        v_link := public.f6_link_invitacion(v_token);

        return jsonb_build_object(
            'ok', true,
            'pendiente', true,
            'motivo', 'invitacion_pendiente',
            'negocio_id', v_negocio_id,
            'nombre_negocio', v_negocio_nombre,
            'email', v_email,
            'rol', v_rol,
            'token', v_token,
            'link_invitacion', v_link
        );
    end if;

    -- ------------------------------------------------------------------
    -- 5.2 Correo CON cuenta: comportamiento de siempre
    -- ------------------------------------------------------------------
    if v_target_id = v_dueno_id then
        return jsonb_build_object('ok', false, 'motivo', 'es_dueno');
    end if;

    select m.rol, m.activo
      into v_rol_actual, v_activo_actual
      from public.miembros_negocio m
     where m.negocio_id = v_negocio_id
       and m.usuario_id = v_target_id;

    if v_rol_actual = 'admin' then
        return jsonb_build_object('ok', false, 'motivo', 'es_admin');
    end if;

    if not (v_rol_actual is not null
            and coalesce(v_activo_actual, false)
            and v_rol_actual::text = v_rol)
    then
        v_susc := public.f4_asegurar_suscripcion(v_negocio_id);

        -- FOUNDER/LIFETIME: sin tope de equipo (se saltea el límite del plan).
        if not coalesce(v_susc.es_lifetime, false) then
            select p.limite_empleados, p.limite_revendedores
              into v_limite_emp, v_limite_rev
              from public.planes p
             where p.id = v_susc.plan_id;

            if v_rol = 'empleado' then
                v_limite := coalesce(v_limite_emp, 0);
            else
                v_limite := coalesce(v_limite_rev, 0);
            end if;

            select count(*)
              into v_usados
              from public.miembros_negocio m
             where m.negocio_id = v_negocio_id
               and m.activo
               and m.rol = v_rol::public.rol_negocio
               and m.usuario_id <> v_target_id;

            if v_usados >= v_limite then
                if v_rol = 'empleado' then
                    return jsonb_build_object(
                        'ok', false,
                        'motivo', 'limite_empleados',
                        'detalle', format('El plan permite %s empleado(s) activo(s) (ya tenés %s).',
                                          v_limite, v_usados)
                    );
                end if;
                return jsonb_build_object(
                    'ok', false,
                    'motivo', 'limite_revendedores',
                    'detalle', format('El plan permite %s revendedor(es) activo(s) (ya tenés %s).',
                                      v_limite, v_usados)
                );
            end if;
        end if;
    end if;

    if v_rol_actual is not null then
        update public.miembros_negocio m
           set rol = v_rol::public.rol_negocio,
               activo = true,
               actualizado_en = timezone('utc'::text, now())
         where m.negocio_id = v_negocio_id
           and m.usuario_id = v_target_id;

        -- Si había un link pendiente para este correo, queda obsoleto.
        update public.invitaciones_pendientes i
           set usado = true,
               usado_en = timezone('utc'::text, now()),
               usado_por = v_target_id
         where i.negocio_id = v_negocio_id
           and lower(i.email) = v_email
           and not i.usado;

        return jsonb_build_object(
            'ok', true,
            'motivo', 'actualizado',
            'negocio_id', v_negocio_id,
            'usuario_id', v_target_id,
            'email', v_target_email,
            'rol', v_rol
        );
    end if;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_negocio_id, v_target_id, v_rol::public.rol_negocio, true);

    update public.invitaciones_pendientes i
       set usado = true,
           usado_en = timezone('utc'::text, now()),
           usado_por = v_target_id
     where i.negocio_id = v_negocio_id
       and lower(i.email) = v_email
       and not i.usado;

    return jsonb_build_object(
        'ok', true,
        'motivo', 'invitado',
        'negocio_id', v_negocio_id,
        'usuario_id', v_target_id,
        'email', v_target_email,
        'rol', v_rol
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

-- 4. Listar equipo (última versión Fase 57, con contexto)
create or replace function public.equipo_negocio(
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_gestion    jsonb;
    v_negocio_id uuid;
    v_dueno_id   uuid;
    v_nombre     text;
    v_miembros   jsonb;
begin
    if auth.uid() is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_gestion := public.f3_negocio_gestionable(p_negocio_id);
    if (v_gestion->>'ok')::boolean is not true then
        return v_gestion;
    end if;

    v_negocio_id := (v_gestion->>'negocio_id')::uuid;
    v_dueno_id   := (v_gestion->>'dueno_id')::uuid;
    v_nombre     := v_gestion->>'nombre_negocio';

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'usuario_id', m.usuario_id,
                       'email',      u.email,
                       'nombre',     coalesce(
                                         nullif(btrim(p.nombre), ''),
                                         nullif(split_part(coalesce(u.email, ''), '@', 1), '')
                                     ),
                       'telefono',   coalesce(
                                         nullif(btrim(p.telefono_personal), ''),
                                         nullif(btrim(p.telefono), '')
                                     ),
                       'perfil_completo', public.perfil_completo(
                                         coalesce(
                                             nullif(btrim(p.nombre), ''),
                                             nullif(split_part(coalesce(u.email, ''), '@', 1), '')
                                         ),
                                         coalesce(p.telefono_personal, p.telefono)
                                     ),
                       'rol',        m.rol,
                       'activo',     m.activo,
                       'creado_en',  m.creado_en,
                       'es_dueno',   (m.usuario_id = v_dueno_id)
                   )
                   order by (m.usuario_id = v_dueno_id) desc, m.creado_en, m.usuario_id
               ),
               '[]'::jsonb
           )
      into v_miembros
      from public.miembros_negocio m
      join auth.users u on u.id = m.usuario_id
      left join public.profiles p on p.id = m.usuario_id
     where m.negocio_id = v_negocio_id;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio_id,
        'nombre_negocio', v_nombre,
        'dueno_id', v_dueno_id,
        'miembros', v_miembros
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

-- 5. Listar invitaciones por link (con contexto)
create or replace function public.invitaciones_negocio(
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_gestion jsonb;
    v_lista   jsonb;
begin
    if auth.uid() is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_gestion := public.f3_negocio_gestionable(p_negocio_id);
    if (v_gestion->>'ok')::boolean is not true then
        return jsonb_build_object(
            'ok', false,
            'motivo', coalesce(v_gestion->>'motivo', 'no_admin')
        );
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'id', i.id,
                       'email', i.email,
                       'rol', i.rol,
                       'token', i.token,
                       'link_invitacion', public.f6_link_invitacion(i.token),
                       'creado_en', i.creado_en
                   )
                   order by i.creado_en desc, i.id
               ),
               '[]'::jsonb
           )
      into v_lista
      from public.invitaciones_pendientes i
     where i.negocio_id = (v_gestion->>'negocio_id')::uuid
       and not i.usado;

    return jsonb_build_object('ok', true, 'invitaciones', v_lista);
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

-- 6. Activar/desactivar miembro (con contexto)
create or replace function public.cambiar_estado_miembro(
    p_usuario_id uuid,
    p_activo boolean,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid        uuid := auth.uid();
    v_gestion    jsonb;
    v_negocio_id uuid;
    v_dueno_id   uuid;
    v_rol_actual public.rol_negocio;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_activo is null then
        return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', 'p_activo es obligatorio');
    end if;

    v_gestion := public.f3_negocio_gestionable(p_negocio_id);
    if (v_gestion->>'ok')::boolean is not true then
        return v_gestion;
    end if;

    v_negocio_id := (v_gestion->>'negocio_id')::uuid;
    v_dueno_id   := (v_gestion->>'dueno_id')::uuid;

    -- 4.1 El dueño no se puede desactivar (sí se puede "re-activar" por si acaso).
    if p_usuario_id = v_dueno_id and p_activo = false then
        return jsonb_build_object('ok', false, 'motivo', 'es_dueno');
    end if;

    -- 4.2 Nadie se desactiva a sí mismo.
    if p_usuario_id = v_uid and p_activo = false then
        return jsonb_build_object('ok', false, 'motivo', 'es_yo');
    end if;

    -- 4.3 El target tiene que ser miembro (activo o inactivo) del negocio.
    select m.rol
      into v_rol_actual
      from public.miembros_negocio m
     where m.negocio_id = v_negocio_id
       and m.usuario_id = p_usuario_id;

    if v_rol_actual is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_miembro');
    end if;

    update public.miembros_negocio m
       set activo = p_activo,
           actualizado_en = timezone('utc'::text, now())
     where m.negocio_id = v_negocio_id
       and m.usuario_id = p_usuario_id;

    return jsonb_build_object(
        'ok', true,
        'motivo', 'actualizado',
        'negocio_id', v_negocio_id,
        'usuario_id', p_usuario_id,
        'activo', p_activo
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

comment on function public.invitar_miembro(text, text, uuid) is
    'Tramo 3B: invitar/actualizar miembro del negocio activo explícito, con fallback solo si p_negocio_id es NULL.';
comment on function public.equipo_negocio(uuid) is
    'Tramo 3B: equipo del negocio activo explícito, con fallback solo si p_negocio_id es NULL.';
comment on function public.invitaciones_negocio(uuid) is
    'Tramo 3B: links de invitación sin usar del negocio activo explícito.';
comment on function public.cambiar_estado_miembro(uuid, boolean, uuid) is
    'Tramo 3B: activa/desactiva un miembro del negocio activo explícito.';

-- 7. Permisos
revoke all on function public.f3_negocio_gestionable(uuid) from public, anon, authenticated;
revoke all on function public.invitar_miembro(text, text, uuid) from public, anon;
revoke all on function public.equipo_negocio(uuid) from public, anon;
revoke all on function public.invitaciones_negocio(uuid) from public, anon;
revoke all on function public.cambiar_estado_miembro(uuid, boolean, uuid) from public, anon;

grant execute on function public.invitar_miembro(text, text, uuid) to authenticated;
grant execute on function public.equipo_negocio(uuid) to authenticated;
grant execute on function public.invitaciones_negocio(uuid) to authenticated;
grant execute on function public.cambiar_estado_miembro(uuid, boolean, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
