-- ============================================================================
-- GADU CONTROL — M-1 / M-4: comisiones netas de devolución total y
-- atribución única de la venta
-- ============================================================================
-- M-1 (interés en devolución total):
--   `calcular_rendimiento_revendedora` sumaba `greatest(0, total − devuelto_total)`
--   para toda venta con estado <> 'cancelada'. `total` incluye el interés, pero
--   `registrar_devolucion` devuelve sólo el principal (precio_unitario). Una
--   venta con interés devuelta completa dejaba como base de comisión el interés.
--   Fix: excluir también `devuelta` de la base de comisión. No se modifica
--   `registrar_devolucion`, `devuelto_total` ni históricos.
--
-- M-4 (doble atribución):
--   El filtro `creado_por = p OR origen_ref = p` hacía que una venta cargada
--   por la revendedora A con link de la revendedora B contara completa para
--   las dos. Fix: atribución única con la precedencia ya usada por la tenencia:
--   `creado_por` si es revendedora activa del negocio; si no, `origen_ref`.
--
-- Se conserva la firma (uuid, uuid default null), las claves de respuesta
-- (incluidas saldo_a_favor / ajuste_pendiente), el guard AAL2/negocio_contexto,
-- los grants y el notify a PostgREST. Idempotente: CREATE OR REPLACE.
--
-- NO toca registrar_liquidacion_revendedora, policies RLS, datos ni zonas
-- protegidas (gastos, caja, balance, syncEngine, /productos, etc.).
-- ============================================================================

begin;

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

    -- M-1: la base es el neto de devoluciones, pero una venta devuelta por
    -- completo no comisiona: `total` incluye el interés y `devuelto_total`
    -- sólo el principal, así que su residuo sería el interés ya devuelto.
    -- M-4: una venta pertenece a UNA revendedora: primero quien la cargó si
    -- es revendedora activa del negocio; si no, el link (`origen_ref`).
    select coalesce(
               sum(greatest(0, coalesce(v.total, 0) - coalesce(v.devuelto_total, 0))),
               0
           )
      into v_total
      from public.ventas v
     where v.negocio_id = v_negocio
       and (
           case
               when exists (
                   select 1
                     from public.miembros_negocio m
                    where m.negocio_id = v.negocio_id
                      and m.usuario_id = v.creado_por
                      and m.rol = 'revendedor'
                      and m.activo = true
               ) then v.creado_por
               else v.origen_ref
           end
       ) = p_revendedora_id
       and coalesce(v.estado, 'activa') not in ('cancelada', 'devuelta');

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

comment on function public.calcular_rendimiento_revendedora(uuid, uuid) is
    'M-1/M-4: comisión sobre ventas netas (excluye devueltas) y atribución única por creado_por o, si no es revendedora activa, origen_ref.';

revoke all on function public.calcular_rendimiento_revendedora(uuid, uuid) from public, anon;
grant execute on function public.calcular_rendimiento_revendedora(uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
