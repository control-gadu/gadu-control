-- ============================================================================
-- P1.5 · COMISIONES NETAS DE DEVOLUCIONES
-- ============================================================================
-- Contexto:
--   `calcular_rendimiento_revendedora` sumaba `ventas.total` de las ventas
--   atribuidas y sólo excluía `estado='cancelada'`. Una devolución parcial
--   seguía comisionando por el total original; una devolución total tampoco
--   se descontaba.
--
-- Solución:
--   La base de comisión es el neto:
--     greatest(0, ventas.total - coalesce(ventas.devuelto_total, 0))
--
--   Se conserva la atribución `creado_por OR origen_ref`, el porcentaje de la
--   revendedora, la liquidación existente y el gate AAL2.
--
-- No toca gastos, caja, balance, syncEngine, catálogo ni P0/P1.1–P1.4.
-- ============================================================================

begin;

create or replace function public.calcular_rendimiento_revendedora(
    p_revendedora_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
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

    select m.negocio_id, m.porcentaje_comision
      into v_negocio, v_pct
      from public.miembros_negocio m
     where m.usuario_id = p_revendedora_id
       and m.rol = 'revendedor'
       and m.activo = true
     order by m.creado_en
     limit 1;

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
$fn$;

comment on function public.calcular_rendimiento_revendedora(uuid) is
    'P1.5: comisión sobre ventas netas de devoluciones; AAL2.';

notify pgrst, 'reload schema';

commit;
