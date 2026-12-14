-- ============================================================================
-- F-01 · BÓVEDA Y PIN POR NEGOCIO
-- ============================================================================
-- Antes las RPC de PIN resolvían el "primer negocio admin" del usuario. Eso
-- permitía que un dueño con dos negocios desbloqueara B con el PIN de A.
--
-- Ahora:
--   * p_negocio_id identifica el negocio exacto;
--   * si viene, auth.uid() debe ser admin activo de ESE negocio;
--   * si viene null, sólo se resuelve cuando el usuario tiene exactamente un
--     negocio admin activo; con cero o varios se rechaza (no se adivina).
--
-- No toca tablas de datos, caja, productos, gastos ni balance. Sólo redefine
-- las RPC de seguridad del PIN para que el frontend pase el negocio activo.
-- ============================================================================

begin;

create or replace function public.resolver_negocio_pin(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_id      uuid;
    v_cuantos integer;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is not null then
        select n.id
          into v_id
          from public.negocios n
          join public.miembros_negocio m
            on m.negocio_id = n.id
           and m.usuario_id = v_self
           and m.rol = 'admin'
           and m.activo
         where n.id = p_negocio_id
         limit 1;

        if v_id is null then
            return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
        end if;

        return jsonb_build_object('ok', true, 'negocio_id', v_id);
    end if;

    select count(*)
      into v_cuantos
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo;

    if v_cuantos = 0 then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;
    if v_cuantos > 1 then
        return jsonb_build_object('ok', false, 'motivo', 'negocio_requerido');
    end if;

    select n.id
      into v_id
      from public.negocios n
      join public.miembros_negocio m
        on m.negocio_id = n.id
       and m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo
     limit 1;

    return jsonb_build_object('ok', true, 'negocio_id', v_id);
end;
$fn$;

revoke all on function public.resolver_negocio_pin(uuid) from public;
revoke all on function public.resolver_negocio_pin(uuid) from anon, authenticated;

-- Se eliminan las firmas viejas: si se mantuvieran, llamar sin negocio
-- seguiría resolviendo el primer negocio admin por la sobrecarga anterior.
drop function if exists public.estado_pin_seguridad();
drop function if exists public.verificar_pin_seguridad(text);
drop function if exists public.actualizar_pin_seguridad(text);

create or replace function public.estado_pin_seguridad(
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_res     jsonb;
    v_negocio uuid;
    v_pin     text;
begin
    v_res := public.resolver_negocio_pin(p_negocio_id);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true then
        return v_res;
    end if;
    v_negocio := (v_res ->> 'negocio_id')::uuid;

    select n.pin_seguridad
      into v_pin
      from public.negocios n
     where n.id = v_negocio;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'has_pin', v_pin is not null
    );
end;
$fn$;

create or replace function public.verificar_pin_seguridad(
    p_pin text,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self            uuid := auth.uid();
    v_res             jsonb;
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

    v_res := public.resolver_negocio_pin(p_negocio_id);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true then
        return v_res;
    end if;
    v_negocio := (v_res ->> 'negocio_id')::uuid;

    select n.pin_seguridad
      into v_hash
      from public.negocios n
     where n.id = v_negocio;

    if v_hash is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_pin');
    end if;

    if v_pin !~ '^[0-9]{4,6}$' then
        return jsonb_build_object('ok', false, 'motivo', 'pin_invalido');
    end if;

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

create or replace function public.actualizar_pin_seguridad(
    p_nuevo_pin text,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_res     jsonb;
    v_negocio uuid;
    v_pin     text := btrim(coalesce(p_nuevo_pin, ''));
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if v_pin !~ '^[0-9]{4,6}$' then
        return jsonb_build_object('ok', false, 'motivo', 'pin_invalido');
    end if;

    v_res := public.resolver_negocio_pin(p_negocio_id);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true then
        return v_res;
    end if;
    v_negocio := (v_res ->> 'negocio_id')::uuid;

    update public.negocios
       set pin_seguridad = crypt(v_pin, gen_salt('bf')),
           actualizado_en = timezone('utc'::text, now())
     where id = v_negocio;

    delete from public.pin_intentos
     where negocio_id = v_negocio
       and usuario_id = v_self;

    return jsonb_build_object('ok', true, 'negocio_id', v_negocio);
end;
$fn$;

revoke all on function public.estado_pin_seguridad(uuid) from public;
revoke all on function public.verificar_pin_seguridad(text, uuid) from public;
revoke all on function public.actualizar_pin_seguridad(text, uuid) from public;

revoke execute on function public.estado_pin_seguridad(uuid) from anon, authenticated;
revoke execute on function public.verificar_pin_seguridad(text, uuid) from anon, authenticated;
revoke execute on function public.actualizar_pin_seguridad(text, uuid) from anon, authenticated;

grant execute on function public.estado_pin_seguridad(uuid) to authenticated;
grant execute on function public.verificar_pin_seguridad(text, uuid) to authenticated;
grant execute on function public.actualizar_pin_seguridad(text, uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
