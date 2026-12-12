-- ============================================================================
-- 627_pro_pago_sin_saldo.sql — VERIFICACIÓN LOCAL P1.2
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141590000.
-- Verifica que un Pro activo con saldo 0 no quede bloqueado, pero un plan
-- prepago/legacy con saldo 0 sí. Hace ROLLBACK al final.
-- ============================================================================

begin;

do $qa$
declare
    v_negocio_pro    uuid;
    v_negocio_legacy uuid;
    v_plan_legacy    uuid;
    v_panel          jsonb;
begin
    select s.negocio_id
      into v_negocio_pro
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where p.codigo = 'pro'
       and s.estado = 'activo'
       and s.saldo_disponible <= 0
       and s.fecha_vencimiento > timezone('utc'::text, now())
     limit 1;

    if not found then
        raise exception 'No hay suscripción Pro activa con saldo 0 para 627';
    end if;

    v_panel := public.f4_panel_suscripcion_json(v_negocio_pro);
    if coalesce((v_panel->>'bloqueada')::boolean, true)
       or coalesce(v_panel->>'motivo', '') <> 'ok' then
        raise exception 'Pro pago quedó bloqueado: % / %',
            v_panel->>'bloqueada', v_panel->>'motivo';
    end if;

    select p.id
      into v_plan_legacy
      from public.planes p
     where coalesce(p.codigo, '') = ''
       and p.precio_usd > 0
     limit 1;

    if not found then
        raise exception 'No hay plan legacy/prepago para 627';
    end if;

    select s.negocio_id
      into v_negocio_legacy
      from public.suscripciones s
     where s.negocio_id <> v_negocio_pro
     limit 1;

    update public.suscripciones
       set plan_id = v_plan_legacy,
           estado = 'activo',
           saldo_disponible = 0,
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_negocio_legacy;

    v_panel := public.f4_panel_suscripcion_json(v_negocio_legacy);
    if not coalesce((v_panel->>'bloqueada')::boolean, false)
       or coalesce(v_panel->>'motivo', '') <> 'sin_saldo' then
        raise exception 'Legacy sin saldo no quedó bloqueado: % / %',
            v_panel->>'bloqueada', v_panel->>'motivo';
    end if;

    raise notice 'TODO OK — Pro pago sin saldo opera; legacy sin saldo se bloquea';
end;
$qa$;

rollback;
