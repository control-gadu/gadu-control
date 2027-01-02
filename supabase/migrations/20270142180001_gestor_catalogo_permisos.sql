-- ============================================================================
-- Fase 175 · Rol gestor_catalogo (parte 2: permisos, RLS y cupo)
-- ============================================================================
-- Se aplica DESPUÉS de 20270142180000_gestor_catalogo_enum.sql (en otra
-- transacción: el valor nuevo del enum ya está confirmado).
--
-- Reglas:
--   * gestor_catalogo puede leer/crear/editar productos (sin DELETE).
--   * NO puede escribir precio_costo: F19 sigue intacto.
--   * NO puede cambiar activo / pausado_por_plan: F166 sigue intacto.
--   * precio_costo se lee por productos_equipo sólo si la dueña habilitó
--     ver_precio_costo (o si es admin, como antes).
--   * gastos, caja (cash_closures), balance, Bóveda y equipo siguen siendo de
--     la dueña: es_admin_negocio NO se amplía y no hay políticas nuevas para
--     ese rol en esas áreas.
--   * El toggle ver_precio_costo sólo lo puede otorgar el dueño del negocio.
--
-- Idempotente y aditivo. No modifica datos previos.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Permiso de lectura de costo en la membresía
-- ----------------------------------------------------------------------------
alter table public.miembros_negocio
    add column if not exists ver_precio_costo boolean not null default false;

-- La tabla de invitaciones nació con un CHECK limitado a empleado/revendedor.
-- Sin ampliarlo, invitar_miembro no podría guardar una invitación por link
-- para un gestor_catalogo aunque la RPC ya acepte el rol.
alter table public.invitaciones_pendientes
    drop constraint if exists invitaciones_pendientes_rol_check;
alter table public.invitaciones_pendientes
    add constraint invitaciones_pendientes_rol_check
    check (
        rol in (
            'empleado'::public.rol_negocio,
            'revendedor'::public.rol_negocio,
            'gestor_catalogo'::public.rol_negocio
        )
    );

comment on column public.miembros_negocio.ver_precio_costo is
    'Fase 175: permite que un gestor_catalogo lea precio_costo por productos_equipo. Sólo el dueño puede otorgarlo (RPC otorgar_precio_costo_gestor). No habilita escritura del costo.';

-- Guarda: sólo el dueño puede pasar ver_precio_costo a true. Un admin puede
-- revocarlo o modificar otros campos, pero no auto-habilitarse el costo.
create or replace function public.f175_proteger_precio_costo_solo_dueno()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    -- Si el rol deja de ser gestor_catalogo, el permiso se limpia solo.
    if new.rol <> 'gestor_catalogo'::public.rol_negocio then
        new.ver_precio_costo := false;
    end if;

    -- service_role / SQL Editor / migraciones no tienen sesión de usuario.
    if auth.uid() is null then
        return new;
    end if;

    if tg_op = 'INSERT' then
        if new.ver_precio_costo is true
           and not public.es_dueno_negocio(new.negocio_id)
        then
            raise exception 'solo_dueno_puede_otorgar_precio_costo'
                using errcode = '42501';
        end if;
    elsif new.ver_precio_costo is true
          and coalesce(old.ver_precio_costo, false) is false
          and not public.es_dueno_negocio(new.negocio_id)
    then
        raise exception 'solo_dueno_puede_otorgar_precio_costo'
            using errcode = '42501';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_f175_precio_costo_solo_dueno on public.miembros_negocio;
create trigger trg_f175_precio_costo_solo_dueno
    before insert or update of ver_precio_costo, rol on public.miembros_negocio
    for each row execute function public.f175_proteger_precio_costo_solo_dueno();

-- ----------------------------------------------------------------------------
-- 2. Helper único para decidir si el usuario puede leer el costo
--    (se usa en productos_equipo; no amplía es_admin_negocio).
-- ----------------------------------------------------------------------------
create or replace function public.puede_ver_precio_costo_negocio(p_negocio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select public.es_admin_negocio(p_negocio_id)
        or exists (
            select 1
              from public.miembros_negocio m
             where m.negocio_id = p_negocio_id
               and m.usuario_id = auth.uid()
               and m.activo
               and m.rol = 'gestor_catalogo'::public.rol_negocio
               and m.ver_precio_costo
        );
$fn$;

comment on function public.puede_ver_precio_costo_negocio(uuid) is
    'Fase 175: admin/dueño siempre; gestor_catalogo sólo si el dueño activó ver_precio_costo. La escritura de precio_costo no se amplía.';

revoke all on function public.puede_ver_precio_costo_negocio(uuid) from public, anon;
grant execute on function public.puede_ver_precio_costo_negocio(uuid) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3. Vista productos_equipo: mismo contrato, máscara con el nuevo permiso
-- ----------------------------------------------------------------------------
create or replace view public.productos_equipo as
select (
    jsonb_populate_record(
        null::public.productos,
        to_jsonb(p) || jsonb_build_object(
            'precio_costo',
            case
                when public.puede_ver_precio_costo_negocio(p.negocio_id)
                then p.precio_costo
                else null
            end
        )
    )
).*
from public.productos p
where public.es_miembro_negocio(p.negocio_id);

revoke all on public.productos_equipo from public, anon;
grant select on public.productos_equipo to authenticated;

-- Mantener Fase 150: `authenticated` no lee precio_costo directo de la tabla.
-- Se repite el grant explícito por columna porque acaba de agregarse una
-- columna al schema (miembros_negocio, no productos); no se otorga la sensible.
revoke select on public.productos from authenticated;

do $cols$
declare
    v_columnas text;
begin
    select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position)
      into v_columnas
      from information_schema.columns c
     where c.table_schema = 'public'
       and c.table_name = 'productos'
       and c.column_name <> 'precio_costo';

    if v_columnas is null then
        raise exception 'No se pudieron leer las columnas de productos';
    end if;

    execute format(
        'grant select (%s) on public.productos to authenticated',
        v_columnas
    );
end
$cols$;

-- ----------------------------------------------------------------------------
-- 4. RLS de productos para gestor_catalogo (SELECT / INSERT / UPDATE, sin DELETE)
--    No se modifican las políticas existentes de admin/empleado/revendedor.
-- ----------------------------------------------------------------------------
drop policy if exists mt_productos_select_gestor_catalogo on public.productos;
create policy mt_productos_select_gestor_catalogo on public.productos
    for select using (public.rol_en_negocio(negocio_id) = 'gestor_catalogo');

drop policy if exists mt_productos_insert_gestor_catalogo on public.productos;
create policy mt_productos_insert_gestor_catalogo on public.productos
    for insert with check (public.rol_en_negocio(negocio_id) = 'gestor_catalogo');

drop policy if exists mt_productos_update_gestor_catalogo on public.productos;
create policy mt_productos_update_gestor_catalogo on public.productos
    for update
    using (public.rol_en_negocio(negocio_id) = 'gestor_catalogo')
    with check (public.rol_en_negocio(negocio_id) = 'gestor_catalogo');

-- Sin política de DELETE para gestor_catalogo (a propósito).

-- ----------------------------------------------------------------------------
-- 5. Fotos de producto: mismo permiso de escritura que admin/empleado
-- ----------------------------------------------------------------------------
create or replace function public.f10_puede_escribir_foto(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio_id uuid;
begin
    v_negocio_id := public.f10_negocio_id_desde_path(p_name);

    if v_negocio_id is null then
        return false;
    end if;

    return public.es_admin_negocio(v_negocio_id)
        or public.rol_en_negocio(v_negocio_id) in (
            'empleado'::public.rol_negocio,
            'gestor_catalogo'::public.rol_negocio
        );
end;
$fn$;

revoke all on function public.f10_puede_escribir_foto(text) from public;
grant execute on function public.f10_puede_escribir_foto(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. RPC del toggle: sólo el dueño (dueno_id) puede habilitar el costo
-- ----------------------------------------------------------------------------
create or replace function public.otorgar_precio_costo_gestor(
    p_usuario_id uuid,
    p_habilitar boolean,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid     uuid := auth.uid();
    v_negocio uuid;
    v_rol     public.rol_negocio;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_usuario_id is null or p_habilitar is null then
        return jsonb_build_object('ok', false, 'motivo', 'parametro_invalido');
    end if;

    if p_negocio_id is null then
        select n.id into v_negocio
          from public.negocios n
         where n.dueno_id = v_uid
         order by n.creado_en, n.id
         limit 1;
    else
        select n.id into v_negocio
          from public.negocios n
         where n.id = p_negocio_id
           and n.dueno_id = v_uid
         limit 1;
    end if;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_dueno');
    end if;

    select m.rol into v_rol
      from public.miembros_negocio m
     where m.negocio_id = v_negocio
       and m.usuario_id = p_usuario_id
     limit 1;

    if v_rol is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_miembro');
    end if;

    if v_rol <> 'gestor_catalogo'::public.rol_negocio then
        return jsonb_build_object('ok', false, 'motivo', 'rol_invalido');
    end if;

    update public.miembros_negocio
       set ver_precio_costo = p_habilitar,
           actualizado_en = timezone('utc'::text, now())
     where negocio_id = v_negocio
       and usuario_id = p_usuario_id;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'usuario_id', p_usuario_id,
        'ver_precio_costo', p_habilitar
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

comment on function public.otorgar_precio_costo_gestor(uuid, boolean, uuid) is
    'Fase 175: sólo el dueño del negocio habilita/revoca ver_precio_costo para un gestor_catalogo de su negocio.';

revoke all on function public.otorgar_precio_costo_gestor(uuid, boolean, uuid)
    from public, anon;
grant execute on function public.otorgar_precio_costo_gestor(uuid, boolean, uuid)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Cupo del plan: gestor_catalogo comparte el cupo de empleados
-- ----------------------------------------------------------------------------
create or replace function public.f6_cupo(
    p_negocio_id uuid,
    p_rol text,
    p_excluir_usuario uuid default null,
    p_excluir_email text default null,
    p_contar_pendientes boolean default false
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc   public.suscripciones%rowtype;
    v_limite integer;
    v_credito boolean;
    v_usados integer;
    v_pend   integer := 0;
    v_es_staff boolean := false;
begin
    -- gestor_catalogo comparte el cupo de empleados del plan.
    v_es_staff := p_rol in ('empleado', 'gestor_catalogo');
    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);

    -- Founder/Lifetime: sin tope de equipo. La prueba Pro NO amplía el equipo:
    -- mantiene los límites Freemium (1 empleada / 1 revendedora).
    if coalesce(v_susc.es_lifetime, false) then
        return 2147483647;
    end if;

    if public.f4_credito_pro_activo(p_negocio_id) then
        select case when v_es_staff
                    then coalesce(p.limite_empleados, 0)
                    else coalesce(p.limite_revendedores, 0)
               end
          into v_limite
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    else
        select case when v_es_staff
                    then coalesce(p.limite_empleados, 0)
                    else coalesce(p.limite_revendedores, 0)
               end
          into v_limite
          from public.planes p
         where p.id = v_susc.plan_id;
    end if;

    select count(*)
      into v_usados
      from public.miembros_negocio m
     where m.negocio_id = p_negocio_id
       and m.activo
       and (
           (v_es_staff and m.rol in ('empleado'::public.rol_negocio, 'gestor_catalogo'::public.rol_negocio))
           or (not v_es_staff and m.rol = p_rol::public.rol_negocio)
       )
       and (p_excluir_usuario is null or m.usuario_id <> p_excluir_usuario);

    if p_contar_pendientes then
        select count(*)
          into v_pend
          from public.invitaciones_pendientes i
         where i.negocio_id = p_negocio_id
           and not i.usado
           and (
               (v_es_staff and i.rol in ('empleado'::public.rol_negocio, 'gestor_catalogo'::public.rol_negocio))
               or (not v_es_staff and i.rol = p_rol::public.rol_negocio)
           )
           and (p_excluir_email is null
                or lower(i.email) <> lower(p_excluir_email));
    end if;

    return v_limite - v_usados - v_pend;
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 8. invitar_miembro acepta gestor_catalogo y lo cuenta en el cupo de empleados
-- ----------------------------------------------------------------------------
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
    v_es_staff       boolean := false;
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
    if v_rol not in ('empleado', 'revendedor', 'gestor_catalogo') then
        return jsonb_build_object('ok', false, 'motivo', 'rol_invalido');
    end if;
    -- gestor_catalogo comparte el cupo de empleados del plan.
    v_es_staff := v_rol in ('empleado', 'gestor_catalogo');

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
            if v_es_staff then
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

            if v_es_staff then
                v_limite := coalesce(v_limite_emp, 0);
            else
                v_limite := coalesce(v_limite_rev, 0);
            end if;

            select count(*)
              into v_usados
              from public.miembros_negocio m
             where m.negocio_id = v_negocio_id
               and m.activo
               and (
                   (v_es_staff and m.rol in ('empleado'::public.rol_negocio, 'gestor_catalogo'::public.rol_negocio))
                   or (not v_es_staff and m.rol = v_rol::public.rol_negocio)
               )
               and m.usuario_id <> v_target_id;

            if v_usados >= v_limite then
                if v_es_staff then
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


-- ----------------------------------------------------------------------------
-- 9. equipo_negocio devuelve ver_precio_costo para el toggle de la dueña
-- ----------------------------------------------------------------------------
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
                       'ver_precio_costo', m.ver_precio_costo,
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


-- ----------------------------------------------------------------------------
-- 10. El uso de empleados del plan incluye a gestor_catalogo
-- ----------------------------------------------------------------------------
create or replace function public.f4_panel_suscripcion_json_base(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc      public.suscripciones%rowtype;
    v_plan      public.planes%rowtype;
    v_plan_pro  public.planes%rowtype;
    v_es_prueba boolean;
    v_efectivo  text;
    v_dias      integer;
    v_vencida   boolean;
    v_bloqueada boolean;
    v_motivo    text;
    v_es_gratis boolean;
    v_es_lifetime boolean;
    v_lim_prod  integer;
    v_lim_emp   integer;
    v_lim_rev   integer;
    v_admin     bigint;
    v_emp       bigint;
    v_rev       bigint;
begin
    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);

    -- Si la prueba venció, se cierra acá (idempotente) y se relee.
    if v_susc.pro_trial_hasta is not null
       and v_susc.pro_trial_hasta <= timezone('utc'::text, now())
       and v_susc.pro_trial_terminado_en is null then
        perform public.pro_cerrar_prueba_pro(p_negocio_id);
        v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
    end if;

    v_es_prueba := public.es_prueba_pro_activa(p_negocio_id);

    select * into v_plan from public.planes p where p.id = v_susc.plan_id;

    -- La prueba usa los temas/diseños de Pro, pero conserva el plan Freemium:
    -- el equipo sigue en 1/1 y el catálogo sube solo a 100.
    if v_es_prueba then
        select * into v_plan_pro
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    end if;

    v_es_lifetime := coalesce(v_susc.es_lifetime, false);
    v_es_gratis := (not v_es_lifetime)
                   and (not v_es_prueba)
                   and (coalesce(v_plan.codigo = 'freemium', false)
                        or coalesce(v_plan.precio_usd <= 0, false));

    -- Fase 170 / F-05 refactor: el tope de prueba/plan lo resuelve el helper.
    -- Premium conserva su tope de plan aunque tenga crédito Pro vigente
    -- (comportamiento previo del panel; el overlay de crédito no pisa Premium).
    v_lim_prod := case
        when v_es_lifetime then 1000
        when coalesce(v_plan.codigo, '') = 'premium'
            then coalesce(v_plan.limite_productos, 30)
        else public.f4_limite_productos_negocio(p_negocio_id)
    end;
    v_lim_emp := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_empleados, 0)
    end;
    v_lim_rev := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_revendedores, 0)
    end;

    v_efectivo := case
        when v_es_lifetime then 'activo'
        when v_es_prueba then 'trial'
        when v_es_gratis then 'activo'
        when v_susc.fecha_vencimiento < timezone('utc'::text, now()) then 'vencido'
        else v_susc.estado
    end;

    v_dias := case
        when v_es_lifetime or v_es_gratis then 0
        when v_es_prueba then greatest(
            0,
            (v_susc.pro_trial_hasta::date - current_date)
        )
        else greatest(0, (v_susc.fecha_vencimiento::date - current_date))
    end;
    v_vencida := (v_efectivo = 'vencido');

    if v_es_lifetime then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_es_gratis or v_es_prueba then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_vencida then
        v_bloqueada := true;
        v_motivo := 'vencida';
    -- P1.2: Pro/Premium se pagan por período, no con saldo prepago.
    elsif v_efectivo = 'activo'
          and v_susc.saldo_disponible <= 0
          and coalesce(v_plan.codigo, '') not in ('pro', 'premium') then
        v_bloqueada := true;
        v_motivo := 'sin_saldo';
    else
        v_bloqueada := false;
        v_motivo := 'ok';
    end if;

    select count(*) filter (where m.rol = 'admin'),
           count(*) filter (where m.rol in ('empleado', 'gestor_catalogo')),
           count(*) filter (where m.rol = 'revendedor')
      into v_admin, v_emp, v_rev
      from public.miembros_negocio m
     where m.negocio_id = p_negocio_id
       and m.activo;

    return jsonb_build_object(
        'plan', jsonb_build_object(
            'id', v_plan.id,
            'codigo', case
                          when v_es_lifetime then 'premium'
                          when v_es_prueba then 'pro'
                          else v_plan.codigo
                      end,
            'nombre', case
                          when v_es_lifetime then 'Founder'
                          when v_es_prueba then 'Pro (prueba)'
                          else v_plan.nombre
                      end,
            'precio_usd', case when v_es_prueba then 0 else v_plan.precio_usd end,
            'limite_empleados', v_lim_emp,
            'limite_revendedores', v_lim_rev,
            'limite_productos', v_lim_prod,
            'libera_landing', (
                v_es_lifetime
                or v_es_prueba
                or coalesce(v_plan.libera_landing, false)
            ),
            'temas_landing', case
                                 when v_es_lifetime then
                                     '["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb
                                 when v_es_prueba then
                                     coalesce(v_plan_pro.temas_landing, v_plan.temas_landing, '["libreta"]'::jsonb)
                                 else coalesce(v_plan.temas_landing, '[]'::jsonb)
                             end,
            'disenos_landing', case
                                   when v_es_lifetime then
                                       '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb
                                   when v_es_prueba then
                                       coalesce(v_plan_pro.disenos_landing, v_plan.disenos_landing, '["clasico"]'::jsonb)
                                   else coalesce(v_plan.disenos_landing, '[]'::jsonb)
                               end,
            'dias_duracion', v_plan.dias_duracion,
            'es_gratis', v_es_gratis,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba
        ),
        'suscripcion', jsonb_build_object(
            'estado', v_susc.estado,
            'fecha_inicio', v_susc.fecha_inicio,
            'fecha_vencimiento', case
                when v_es_prueba then v_susc.pro_trial_hasta
                else v_susc.fecha_vencimiento
            end,
            'fecha_visible_hasta', case
                when v_es_prueba then v_susc.pro_trial_hasta
                else v_susc.fecha_visible_hasta
            end,
            'saldo_disponible', v_susc.saldo_disponible,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba,
            'pro_trial_hasta', v_susc.pro_trial_hasta,
            'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false)
        ),
        'estado_efectivo', v_efectivo,
        'dias_restantes', v_dias,
        'vencida', v_vencida,
        'bloqueada', v_bloqueada,
        'motivo', v_motivo,
        'es_gratis', v_es_gratis,
        'es_lifetime', v_es_lifetime,
        'es_prueba_pro', v_es_prueba,
        'pro_trial_hasta', v_susc.pro_trial_hasta,
        'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false),
        'pro_trial_terminado_en', v_susc.pro_trial_terminado_en,
        'uso', jsonb_build_object(
            'administradores', v_admin,
            'empleados', v_emp,
            'revendedores', v_rev
        ),
        'limites', jsonb_build_object(
            'empleados', v_lim_emp,
            'revendedores', v_lim_rev,
            'productos', v_lim_prod
        ),
        'sin_suscripcion', false
    );
end;
$fn$;

notify pgrst, 'reload schema';

commit;
