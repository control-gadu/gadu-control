-- ============================================================================
-- GADU CONTROL · D7 · COMISIONES Y LIQUIDACIONES ANTE DEVOLUCIONES
-- ============================================================================
-- Contexto:
--   La comisión y el neto ya se calculan sobre ventas netas de devoluciones
--   (total − devuelto_total). Pero si la revendedora YA había transferido el
--   neto y luego hay una devolución, `saldo_pendiente` se clampa a 0 con
--   greatest(...) y el exceso desaparece de la vista. Además
--   `registrar_liquidacion_revendedora` aceptaba cualquier monto > 0, incluso
--   por encima de lo pendiente.
--
-- Esta migración:
--   1. Amplía `calcular_rendimiento_revendedora` (misma firma) con
--      `saldo_a_favor` (monto ya transferido de más tras una devolución) y
--      `ajuste_pendiente` (alias explícito de ese saldo). Conserva
--      `saldo_pendiente = greatest(0, ...)` para no romper cálculos previos.
--   2. Agrega a `registrar_liquidacion_revendedora` el parámetro
--      `p_permitir_exceso boolean default false`. Si el monto supera el saldo
--      pendiente y no hay confirmación explícita, devuelve
--      `ok=false, motivo='excede_pendiente'` con el detalle del saldo.
--      `p_permitir_exceso=true` es el control explícito para registrar de más.
--   3. Mantiene los grants y avisa a PostgREST.
--
-- No toca tablas, RLS, gastos, caja, balance, syncEngine ni catálogo.
-- Idempotente: se puede volver a ejecutar.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Rendimiento: exponer saldo a favor / ajuste pendiente
-- ----------------------------------------------------------------------------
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
    v_saldo_a_favor numeric(12,2) := 0;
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

    -- Fase 59 / A4: cuenta si la cargó ella o si la venta llegó por su link.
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

    -- D7: el pendiente sigue clampeado a 0 (contratos previos), pero el
    -- exceso ya transferido se expone aparte como saldo a favor / ajuste.
    v_pendiente := round(greatest(0, v_neto - v_pagado), 2);
    v_saldo_a_favor := round(greatest(0, v_pagado - v_neto), 2);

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
        'saldo_pendiente', v_pendiente,
        'saldo_a_favor', v_saldo_a_favor,
        'ajuste_pendiente', v_saldo_a_favor
    );
end;
$function$;

-- ----------------------------------------------------------------------------
-- 2. Registrar liquidación: bloquear el exceso sin confirmación explícita
-- ----------------------------------------------------------------------------
drop function if exists public.registrar_liquidacion_revendedora(uuid, numeric, text);
drop function if exists public.registrar_liquidacion_revendedora(uuid, numeric, text, uuid);

CREATE OR REPLACE FUNCTION public.registrar_liquidacion_revendedora(
    p_revendedora_id uuid,
    p_monto numeric,
    p_notas text default null,
    p_negocio_id uuid default null,
    p_permitir_exceso boolean default false
)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_self uuid := auth.uid();
    v_negocio uuid;
    v_id uuid;
    v_rendimiento jsonb;
    v_pendiente numeric(12,2) := 0;
    v_a_favor numeric(12,2) := 0;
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

    -- D7: saldo pendiente y saldo a favor con el mismo criterio del
    -- rendimiento (ventas netas de devoluciones). Si la revendedora ya
    -- transfirió de más, cualquier monto nuevo excede el pendiente.
    v_rendimiento := public.calcular_rendimiento_revendedora(p_revendedora_id, v_negocio);
    if coalesce((v_rendimiento ->> 'ok')::boolean, false) is not true then
        return jsonb_build_object(
            'ok', false,
            'motivo', coalesce(v_rendimiento ->> 'motivo', 'error')
        );
    end if;

    v_pendiente := round(coalesce((v_rendimiento ->> 'saldo_pendiente')::numeric, 0), 2);
    v_a_favor := round(coalesce((v_rendimiento ->> 'saldo_a_favor')::numeric, 0), 2);

    if p_monto > v_pendiente + 0.01
       and coalesce(p_permitir_exceso, false) is not true then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'excede_pendiente',
            'saldo_pendiente', v_pendiente,
            'saldo_a_favor', v_a_favor,
            'monto_solicitado', round(p_monto, 2),
            'exceso', round(greatest(0, p_monto - v_pendiente), 2)
        );
    end if;

    insert into public.liquidaciones_revendedoras
        (negocio_id, revendedora_id, monto_pagado_a_duena, notas, creado_por)
    values
        (v_negocio, p_revendedora_id, round(p_monto, 2), nullif(btrim(p_notas), ''), v_self)
    returning id into v_id;

    return jsonb_build_object('ok', true, 'id', v_id);
end;
$function$;

-- ----------------------------------------------------------------------------
-- 3. Comentarios, permisos y recarga de esquema
-- ----------------------------------------------------------------------------
comment on function public.calcular_rendimiento_revendedora(uuid, uuid) is
    'Rendimiento de la revendedora: ventas netas de devoluciones, comisión, neto, pendiente y saldo a favor (D7).';

comment on function public.registrar_liquidacion_revendedora(uuid, numeric, text, uuid, boolean) is
    'Registra una transferencia de la revendedora. D7: rechaza exceder el saldo pendiente salvo p_permitir_exceso=true.';

revoke all on function public.calcular_rendimiento_revendedora(uuid, uuid) from public, anon;
grant execute on function public.calcular_rendimiento_revendedora(uuid, uuid) to authenticated, service_role;

revoke all on function public.registrar_liquidacion_revendedora(uuid, numeric, text, uuid, boolean) from public, anon;
grant execute on function public.registrar_liquidacion_revendedora(uuid, numeric, text, uuid, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
