-- ============================================================================
-- P1.11-D4 Â· COMISIONES Y LIQUIDACIONES CON CONTEXTO
-- ============================================================================
-- Agrega p_negocio_id (default null) al final de las seis RPC de comisiones,
-- valida el negocio explÃ­cito con negocio_contexto y conserva el fallback
-- histÃ³rico cuando el parÃ¡metro es NULL. Elimina las firmas viejas.
--
-- No toca tablas, RLS, gastos, caja, balance ni syncEngine.
-- ============================================================================

begin;

drop function if exists public.calcular_rendimiento_revendedora(uuid);
drop function if exists public.rendimiento_revendedoras();
drop function if exists public.registrar_liquidacion_revendedora(uuid, numeric, text);
drop function if exists public.mis_liquidaciones_revendedora();
drop function if exists public.actualizar_comision_revendedora(uuid, numeric);
drop function if exists public.comisiones_equipo();
CREATE OR REPLACE FUNCTION public.calcular_rendimiento_revendedora(p_revendedora_id uuid, p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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

    if p_negocio_id is not null then
        if not public.es_superadmin_aal2() then
            perform public.negocio_contexto(p_negocio_id);
        end if;

        select m.porcentaje_comision
          into v_pct
          from public.miembros_negocio m
         where m.negocio_id = p_negocio_id
           and m.usuario_id = p_revendedora_id
           and m.rol = 'revendedor'
           and m.activo = true;

        if found then
            v_negocio := p_negocio_id;
        end if;
    else
        select m.negocio_id, m.porcentaje_comision
          into v_negocio, v_pct
          from public.miembros_negocio m
         where m.usuario_id = p_revendedora_id
           and m.rol = 'revendedor'
           and m.activo = true
         order by m.creado_en
         limit 1;
    end if;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_revendedora');
    end if;

    if v_self <> p_revendedora_id
       and not public.es_admin_negocio(v_negocio)
       and not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    -- Fase 59 / A4: cuenta si la cargÃ³ ella o si la venta llegÃ³ por su link.
    -- P1.5: la base es el neto de devoluciones, no el total bruto.
    select coalesce(
               sum(greatest(0, coalesce(v.total, 0) - coalesce(v.devuelto_total, 0))),
               0
           )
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
$function$;

CREATE OR REPLACE FUNCTION public.rendimiento_revendedoras(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_items jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion', 'revendedoras', '[]'::jsonb);
    end if;

    if p_negocio_id is not null then
        perform public.negocio_contexto(p_negocio_id);
        if not public.es_admin_negocio(p_negocio_id) then
            return jsonb_build_object('ok', false, 'motivo', 'no_autorizado', 'revendedoras', '[]'::jsonb);
        end if;
        v_negocio := p_negocio_id;
    else
        select m.negocio_id into v_negocio
          from public.miembros_negocio m
         where m.usuario_id = v_self
           and m.rol = 'admin'
           and m.activo = true
         order by m.creado_en
         limit 1;
    end if;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado', 'revendedoras', '[]'::jsonb);
    end if;

    select coalesce(jsonb_agg(
               public.calcular_rendimiento_revendedora(m.usuario_id, v_negocio)
               order by m.creado_en
           ), '[]'::jsonb)
      into v_items
      from public.miembros_negocio m
     where m.negocio_id = v_negocio
       and m.rol = 'revendedor'
       and m.activo = true;

    return jsonb_build_object('ok', true, 'revendedoras', v_items);
end;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_liquidacion_revendedora(p_revendedora_id uuid, p_monto numeric, p_notas text default null, p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_id uuid;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is not null then
        perform public.negocio_contexto(p_negocio_id);
        if not public.es_admin_negocio(p_negocio_id) then
            return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
        end if;
        v_negocio := p_negocio_id;
    else
        select m.negocio_id into v_negocio
          from public.miembros_negocio m
         where m.usuario_id = v_self
           and m.rol = 'admin'
           and m.activo = true
         order by m.creado_en
         limit 1;
    end if;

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
$function$;

CREATE OR REPLACE FUNCTION public.mis_liquidaciones_revendedora(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_items jsonb;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'liquidaciones', '[]'::jsonb);
    end if;

    if p_negocio_id is not null then
        perform public.negocio_contexto(p_negocio_id);
        v_negocio := p_negocio_id;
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
     where l.revendedora_id = v_self
       and (v_negocio is null or l.negocio_id = v_negocio);

    return jsonb_build_object('ok', true, 'liquidaciones', v_items);
end;
$function$;

CREATE OR REPLACE FUNCTION public.actualizar_comision_revendedora(p_usuario_id uuid, p_porcentaje numeric, p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
begin
    if p_porcentaje is null or p_porcentaje < 0 or p_porcentaje > 100 then
        return jsonb_build_object('ok', false, 'motivo', 'porcentaje_invalido');
    end if;

    if p_negocio_id is not null then
        perform public.negocio_contexto(p_negocio_id);
        if not public.es_admin_negocio(p_negocio_id) then
            return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
        end if;
        v_negocio := p_negocio_id;
    else
        select m.negocio_id into v_negocio
          from public.miembros_negocio m
         where m.usuario_id = v_self
           and m.rol = 'admin'
           and m.activo = true
         order by m.creado_en
         limit 1;
    end if;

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
$function$;

CREATE OR REPLACE FUNCTION public.comisiones_equipo(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_items jsonb;
begin
    if p_negocio_id is not null then
        perform public.negocio_contexto(p_negocio_id);
        if not public.es_admin_negocio(p_negocio_id) then
            return jsonb_build_object('ok', false, 'motivo', 'no_autorizado', 'comisiones', '[]'::jsonb);
        end if;
        v_negocio := p_negocio_id;
    else
        select m.negocio_id into v_negocio
          from public.miembros_negocio m
         where m.usuario_id = v_self
           and m.rol = 'admin'
           and m.activo = true
         order by m.creado_en
         limit 1;
    end if;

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
$function$;
comment on function public.calcular_rendimiento_revendedora(uuid, uuid) is
    'P1.11-D4: rendimiento de la revendedora en el negocio activo o fallback.';

comment on function public.rendimiento_revendedoras(uuid) is
    'P1.11-D4: rendimiento del equipo en el negocio activo o fallback.';

comment on function public.registrar_liquidacion_revendedora(uuid, numeric, text, uuid) is
    'P1.11-D4: liquidaciÃ³n en el negocio activo o fallback.';

comment on function public.mis_liquidaciones_revendedora(uuid) is
    'P1.11-D4: liquidaciones propias, filtradas por negocio activo si se informa.';

comment on function public.actualizar_comision_revendedora(uuid, numeric, uuid) is
    'P1.11-D4: comisiÃ³n de la revendedora en el negocio activo o fallback.';

comment on function public.comisiones_equipo(uuid) is
    'P1.11-D4: comisiones del equipo en el negocio activo o fallback.';

revoke all on function public.calcular_rendimiento_revendedora(uuid, uuid) from public, anon;
grant execute on function public.calcular_rendimiento_revendedora(uuid, uuid) to authenticated, service_role;

revoke all on function public.rendimiento_revendedoras(uuid) from public, anon;
grant execute on function public.rendimiento_revendedoras(uuid) to authenticated, service_role;

revoke all on function public.registrar_liquidacion_revendedora(uuid, numeric, text, uuid) from public, anon;
grant execute on function public.registrar_liquidacion_revendedora(uuid, numeric, text, uuid) to authenticated, service_role;

revoke all on function public.mis_liquidaciones_revendedora(uuid) from public, anon;
grant execute on function public.mis_liquidaciones_revendedora(uuid) to authenticated, service_role;

revoke all on function public.actualizar_comision_revendedora(uuid, numeric, uuid) from public, anon;
grant execute on function public.actualizar_comision_revendedora(uuid, numeric, uuid) to authenticated, service_role;

revoke all on function public.comisiones_equipo(uuid) from public, anon;
grant execute on function public.comisiones_equipo(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;

