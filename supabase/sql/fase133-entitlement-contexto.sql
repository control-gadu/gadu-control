-- ============================================================================
-- P1.11-D5 · ENTITLEMENT DE TURNOS CON CONTEXTO DE NEGOCIO
-- ============================================================================
-- Agrega p_negocio_id (default null), delega en
-- f4_negocio_del_usuario(p_negocio_id) y elimina la firma vieja.
--
-- No toca tablas, RLS, gastos, caja, balance ni syncEngine.
-- ============================================================================

begin;

drop function if exists public.mi_entitlement_turnos();
CREATE OR REPLACE FUNCTION public.mi_entitlement_turnos(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid              uuid := auth.uid();
    v_negocio          uuid;
    v_ahora            timestamptz := timezone('utc'::text, now());
    v_plan_codigo      text;
    v_es_lifetime      boolean := false;
    v_pro_trial_hasta  timestamptz;
    v_pro_trial_usado  boolean := false;
    v_fecha_visible    timestamptz;
    v_fecha_vencimiento timestamptz;
    v_plan             text;
    v_pro              boolean := false;
    v_trial            boolean := false;
    v_source           text;
    v_valid_until      timestamptz;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select p.codigo,
           coalesce(s.es_lifetime, false),
           s.pro_trial_hasta,
           coalesce(s.pro_trial_usado, false),
           s.fecha_visible_hasta,
           s.fecha_vencimiento
      into v_plan_codigo,
           v_es_lifetime,
           v_pro_trial_hasta,
           v_pro_trial_usado,
           v_fecha_visible,
           v_fecha_vencimiento
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    if not found then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'sin_negocio',
            'error', 'El negocio no tiene una suscripción asociada.'
        );
    end if;

    if v_es_lifetime then
        v_plan := 'founder';
        v_pro := true;
        v_trial := false;
        v_source := 'founder';
        v_valid_until := null;
    elsif v_plan_codigo in ('pro', 'premium') then
        -- Un plan pago manda sobre cualquier resto de prueba.
        v_source := 'paid';
        v_valid_until := coalesce(v_fecha_visible, v_fecha_vencimiento);
        if v_valid_until is not null and v_valid_until > v_ahora then
            v_plan := v_plan_codigo;
            v_pro := true;
            v_trial := false;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    elsif v_pro_trial_hasta is not null then
        -- La prueba conserva plan_id Freemium; se reconoce por su fecha.
        v_source := 'trial';
        v_valid_until := v_pro_trial_hasta;
        if v_pro_trial_usado and v_pro_trial_hasta > v_ahora then
            v_plan := 'pro';
            v_pro := true;
            v_trial := true;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    else
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    end if;

    return jsonb_build_object(
        'ok', true,
        'version', 1,
        'subject', v_uid,
        'negocio_id', v_negocio,
        'plan', v_plan,
        'pro', v_pro,
        'trial', v_trial,
        'source', v_source,
        'valid_until', v_valid_until,
        'trial_hasta', case
            when v_source = 'trial' then v_valid_until
            else null
        end,
        'features', jsonb_build_object('turnos_pro', v_pro),
        'issued_at', v_ahora
    );
end;
$function$;

comment on function public.mi_entitlement_turnos(uuid) is
    'P1.11-D5: entitlement de Turnos del negocio activo o fallback histórico.';

revoke all on function public.mi_entitlement_turnos(uuid) from public, anon;
grant execute on function public.mi_entitlement_turnos(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
