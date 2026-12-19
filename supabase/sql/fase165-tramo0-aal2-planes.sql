-- ============================================================================
-- GADU CONTROL — FASE 165 · TRAMO 0: restaurar AAL2 en planes/cobros
-- ============================================================================
-- Las redefiniciones de la Fase 142 (20270141770000) habían pisado el guard
-- `es_superadmin_aal2()` de contratar_plan_pro y admin_marcar_plan. Esta
-- migración vuelve a ponerlo al inicio de las tres RPC (antes de cualquier
-- lectura o escritura) y restituye el guard directo de admin_marcar_plan_pro.
--
-- `_base` sólo valida rol (es_superadmin), por lo que sin este guard una sesión
-- de superadmin en aal1 podía cambiar planes, saldo, pagos y cupos.
--
-- Requisitos: 20270141510000, 20270141530000, 20270141770000.
-- ============================================================================

begin;

create or replace function public.contratar_plan_pro(
    p_negocio_id uuid,
    p_dias integer default 30,
    p_monto numeric default null,
    p_alias text default null,
    p_comprobante_url text default null,
    p_referencia text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan_actual text;
    v_res         jsonb;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    -- Un pago Pro no puede degradar un Premium vigente. La UI ya lo impide;
    -- esta guarda protege llamadas directas desde SQL/API.
    select coalesce(p.codigo, 'freemium')
      into v_plan_actual
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = p_negocio_id
     limit 1;

    if coalesce(v_plan_actual, 'freemium') = 'premium' then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'no_downgrade',
            'detalle', 'Un negocio Premium no se convierte a Pro desde este cobro.'
        );
    end if;

    v_res := public.contratar_plan_pro_base(
        p_negocio_id, p_dias, p_monto, p_alias, p_comprobante_url, p_referencia
    );

    if coalesce((v_res->>'ok')::boolean, false) then
        update public.suscripciones s
           set pro_trial_hasta = null,
               pro_trial_terminado_en = coalesce(
                   s.pro_trial_terminado_en,
                   timezone('utc'::text, now())
               ),
               pro_trial_convertido_en = coalesce(
                   s.pro_trial_convertido_en,
                   timezone('utc'::text, now())
               )
         where s.negocio_id = p_negocio_id
           and (s.pro_trial_hasta is not null or s.pro_trial_usado);

        perform public.limpiar_excedentes_productos(p_negocio_id);

        -- Republicación automática: si la landing estuvo publicada alguna vez,
        -- vuelve a estar online al confirmarse el pago Pro.
        update public.negocios n
           set landing_publicada = true,
               actualizado_en = timezone('utc'::text, now())
         where n.id = p_negocio_id
           and coalesce(n.landing_publicada_previa, false);
    end if;

    return v_res;
end;
$fn$;

comment on function public.contratar_plan_pro(uuid, integer, numeric, text, text, text) is
    'Fase 142 + 165: contratar/renovar Pro; exige SuperAdmin AAL2 al inicio.';

revoke all on function public.contratar_plan_pro(uuid, integer, numeric, text, text, text)
    from public, anon;
grant execute on function public.contratar_plan_pro(uuid, integer, numeric, text, text, text)
    to authenticated;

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
    v_res            jsonb;
    v_codigo         text := lower(btrim(coalesce(p_plan_codigo, '')));
    v_landing_antes  boolean := false;
    v_limite_destino integer;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select coalesce(n.landing_publicada, false)
      into v_landing_antes
      from public.negocios n
     where n.id = p_negocio_id;

    v_res := public.admin_marcar_plan_base(p_negocio_id, p_plan_codigo);

    if coalesce((v_res->>'ok')::boolean, false) then
        update public.suscripciones s
           set pro_trial_hasta = null,
               pro_trial_terminado_en = coalesce(
                   s.pro_trial_terminado_en,
                   timezone('utc'::text, now())
               )
         where s.negocio_id = p_negocio_id
           and s.pro_trial_hasta is not null;

        -- Si la landing estaba online antes del cambio, queda recordada para
        -- poder republicarla automáticamente cuando vuelva a un plan pago.
        if v_landing_antes then
            update public.negocios n
               set landing_publicada_previa = true
             where n.id = p_negocio_id;
        end if;

        if v_codigo in ('pro', 'premium', 'founder') then
            -- Reactiva hasta el tope nuevo. Para Premium→Pro esto no alcanza:
            -- puede haber más de 100 activos; después se pausan los excedentes.
            perform public.limpiar_excedentes_productos(p_negocio_id);

            if v_codigo <> 'founder' then
                select greatest(0, coalesce(p.limite_productos, 30))
                  into v_limite_destino
                  from public.planes p
                 where p.codigo = v_codigo
                 limit 1;

                if v_limite_destino is not null then
                    perform public.marcar_excedentes_productos(
                        p_negocio_id, v_limite_destino
                    );
                end if;
            end if;

            update public.negocios n
               set landing_publicada = true,
                   actualizado_en = timezone('utc'::text, now())
             where n.id = p_negocio_id
               and coalesce(n.landing_publicada_previa, false);
        elsif v_codigo = 'freemium' then
            perform public.marcar_excedentes_productos(p_negocio_id, 30);
        end if;
    end if;

    return v_res;
end;
$fn$;

comment on function public.admin_marcar_plan(uuid, text) is
    'Fase 142 + 165: cambio manual de plan; exige SuperAdmin AAL2 al inicio.';

revoke all on function public.admin_marcar_plan_base(uuid, text)
    from public, anon, authenticated;
revoke all on function public.admin_marcar_plan(uuid, text)
    from public, anon;
grant execute on function public.admin_marcar_plan(uuid, text)
    to authenticated;

create or replace function public.admin_marcar_plan_pro(
    p_negocio_id uuid,
    p_plan_pro boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    return public.admin_marcar_plan(
        p_negocio_id,
        case when coalesce(p_plan_pro, false) then 'pro' else 'freemium' end
    );
end;
$fn$;

comment on function public.admin_marcar_plan_pro(uuid, boolean) is
    'Fase 118B + 165: atajo Pro/Freemium; exige SuperAdmin AAL2 directo.';

revoke all on function public.admin_marcar_plan_pro(uuid, boolean)
    from public, anon;
grant execute on function public.admin_marcar_plan_pro(uuid, boolean)
    to authenticated;

notify pgrst, 'reload schema';

commit;
