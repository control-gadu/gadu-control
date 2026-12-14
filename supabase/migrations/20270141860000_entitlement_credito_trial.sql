-- ============================================================================
-- GADU Control — Fase 151 · Crédito Pro vs trial en entitlement
-- ============================================================================
-- F147 aplica el crédito Pro sobre el entitlement, pero si el negocio está en
-- prueba activa el overlay convertía `trial=true` en `trial=false` y pisaba
-- `source=trial` y `trial_hasta`.
--
-- Regla: un trial activo conserva su contrato (plan pro, trial true,
-- source trial y fecha de trial). El crédito se aplica recién cuando el trial
-- terminó o no existe.
--
-- No toca pagos, cupos, precios, caja, gastos ni balance.
-- ============================================================================

begin;

create or replace function public.f4_aplicar_credito_entitlement(
    p_json jsonb,
    p_negocio_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_plan   text;
    v_trial  boolean;
    v_hasta  timestamptz;
begin
    if p_json is null or p_json->>'ok' is distinct from 'true' then
        return p_json;
    end if;
    if p_negocio_id is null or not public.f4_credito_pro_activo(p_negocio_id) then
        return p_json;
    end if;

    v_plan := p_json->>'plan';
    v_trial := coalesce((p_json->>'trial')::boolean, false);

    if v_plan in ('founder', 'premium') then
        return p_json;
    end if;
    if v_plan = 'pro' and not v_trial then
        return p_json;
    end if;
    -- El trial tiene prioridad sobre el crédito: no pisamos source/trial_hasta.
    if v_trial then
        return p_json;
    end if;

    select s.pro_credito_hasta into v_hasta
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if v_hasta is null then
        return p_json;
    end if;

    p_json := jsonb_set(p_json, '{plan}', '"pro"', true);
    p_json := jsonb_set(p_json, '{pro}', 'true', true);
    p_json := jsonb_set(p_json, '{trial}', 'false', true);
    p_json := jsonb_set(p_json, '{source}', '"paid"', true);
    p_json := jsonb_set(p_json, '{valid_until}', to_jsonb(v_hasta), true);
    p_json := jsonb_set(p_json, '{trial_hasta}', 'null', true);
    p_json := jsonb_set(p_json, '{features,turnos_pro}', 'true', true);
    p_json := jsonb_set(p_json, '{credito}', 'true', true);

    return p_json;
end;
$fn$;

comment on function public.f4_aplicar_credito_entitlement(jsonb, uuid) is
    'Fase 147/151: crédito Pro sin pisar Founder/Premium/pago ni trial activo.';

notify pgrst, 'reload schema';

commit;
