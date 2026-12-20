-- ============================================================================
-- GADU CONTROL — FASE A-4: Auditoría en admin_marcar_plan
-- ============================================================================
-- Agrega registro en public.audit_log cuando el superadmin cambia el plan
-- de un negocio vía RPC admin_marcar_plan().
--
-- Campos auditados:
--   - actor_user_id / actor_email: el superadmin que ejecuta el cambio
--   - plan_anterior: código del plan antes del cambio (null si no tenía)
--   - plan_nuevo: código del plan solicitado
--   - saldo_ajuste: diferencia de saldo (monto_pactado_ars) si hubo
--   - motivo: descripción del cambio
--
-- NO toca zonas protegidas: gastos, caja, balance, syncEngine, /productos,
-- NuevoProductoModal.tsx, src/app/superadmin/cuentas/page.tsx.
--
-- Requisitos: 20270142060000 (admin_marcar_plan con AAL2), 20270141870000
-- (audit_log con AAL2).
-- ============================================================================

begin;

create or replace function public.admin_marcar_plan(
    p_negocio_id uuid,
    p_plan_codigo text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_res jsonb;
    v_codigo text := lower(btrim(coalesce(p_plan_codigo, '')));
    v_landing_antes boolean := false;
    v_plan_anterior text;
    v_saldo_actual numeric;
    v_saldo_nuevo numeric;
    v_ajuste numeric;
    v_actor uuid := auth.uid();
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    -- Obtener plan anterior del negocio
    select coalesce(p.codigo, 'freemium')
      into v_plan_anterior
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = p_negocio_id
      limit 1;

    -- Obtener saldo actual del negocio
    select coalesce(s.saldo_disponible, 0)
      into v_saldo_actual
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
      limit 1;

    -- Guardar estado previo de landing
    select coalesce(n.landing_publicada, false)
      into v_landing_antes
      from public.negocios n
     where n.id = p_negocio_id;

    -- Llamar a la función base que hace el cambio real
    v_res := public.admin_marcar_plan_base(p_negocio_id, p_plan_codigo);

    if coalesce((v_res->>'ok')::boolean, false) then
        -- Actualizar prueba trial si existía
        update public.suscripciones s
           set pro_trial_hasta = null,
               pro_trial_terminado_en = coalesce(
                   s.pro_trial_terminado_en,
                   timezone('utc'::text, now())
               )
         where s.negocio_id = p_negocio_id
           and s.pro_trial_hasta is not null;

        -- Recordar landing previa para republicación futura
        if v_landing_antes then
            update public.negocios n
               set landing_publicada_previa = true
             where n.id = p_negocio_id;
        end if;

        -- Limpiar excedentes o marcar según el nuevo plan
        if v_codigo in ('pro', 'premium', 'founder') then
            perform public.limpiar_excedentes_productos(p_negocio_id);

            update public.negocios n
               set landing_publicada = true,
                   actualizado_en = timezone('utc'::text, now())
             where n.id = p_negocio_id
               and coalesce(n.landing_publicada_previa, false);
        elsif v_codigo = 'freemium' then
            perform public.marcar_excedentes_productos(p_negocio_id, 30);
        end if;

        -- Calcular saldo nuevo y ajuste
        select coalesce(s.saldo_disponible, 0)
          into v_saldo_nuevo
          from public.suscripciones s
         where s.negocio_id = p_negocio_id
          limit 1;
        v_ajuste := v_saldo_nuevo - v_saldo_actual;

        -- Insertar auditoría
        insert into public.audit_log (
            actor_user_id, actor_email, accion, entidad, entidad_id, detalle
        ) values (
            v_actor,
            (select u.email from auth.users u where u.id = v_actor),
            'plan_cambiado',
            'suscripcion',
            p_negocio_id::text,
            jsonb_build_object(
                'plan_anterior', v_plan_anterior,
                'plan_nuevo', v_codigo,
                'saldo_ajuste', v_ajuste,
                'motivo', 'Cambio manual de plan por superadmin '
                          || (select u.email from auth.users u where u.id = v_actor)
            )
        );
    end if;

    return v_res;
end;
$fn$;

comment on function public.admin_marcar_plan(uuid, text) is
    'Fase A-4: cambia plan de un negocio con auditoría en audit_log.';

revoke all on function public.admin_marcar_plan(uuid, text)
    from public, anon;
grant execute on function public.admin_marcar_plan(uuid, text)
    to authenticated;

notify pgrst, 'reload schema';

commit;