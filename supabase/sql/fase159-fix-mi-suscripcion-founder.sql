-- ============================================================================
-- FIX: mi_suscripcion respeta p_negocio_id y preserva es_lifetime en Founder
-- ============================================================================
-- El wrapper f4_mi_suscripcion_base_json(p_negocio_id) llamaba a la función
-- base sin parámetros (mi_suscripcion_base_json()), que usaba
-- f4_negocio_del_usuario() en lugar del p_negocio_id explícito.
-- Esto hacía que mi_suscripcion(p_negocio_id) ignorara el parámetro y
-- devolviera la suscripción del negocio "activo" de la sesión.
--
-- Este fix hace que f4_mi_suscripcion_base_json(p_negocio_id) invoque
-- la función base CON el parámetro, y que la base use ese negocio_id.
-- Además, se preserva el campo es_lifetime en el JSON de respuesta.
--
-- Espejo de: supabase/migrations/20270142000000_fix_mi_suscripcion_founder.sql
-- ============================================================================

begin;

-- 1. Renombrar la función base actual a _base_founder (una sola vez)
do $rename_base$
begin
    if to_regprocedure('public.mi_suscripcion_base_founder(uuid)') is null
       and to_regprocedure('public.mi_suscripcion(uuid)') is not null then
        alter function public.mi_suscripcion(uuid)
            rename to mi_suscripcion_base_founder;
    end if;
end
$rename_base$;

-- 2. Nueva función base que acepta p_negocio_id explícito y devuelve es_lifetime
create or replace function public.mi_suscripcion_base(p_negocio_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid      uuid := auth.uid();
    v_negocio  uuid;
    v_nombre   text;
    v_panel    jsonb;
    v_visible  timestamptz;
    v_dias_visibles integer;
    v_en_gracia boolean;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_negocio');
    end if;

    -- Verificar que el usuario tiene acceso al negocio
    select n.id, n.nombre_negocio into v_negocio, v_nombre
      from public.negocios n
      join public.miembros_negocio m on m.negocio_id = n.id
     where n.id = p_negocio_id
       and m.usuario_id = v_uid
       and m.activo
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_negocio');
    end if;

    v_panel := public.f4_panel_suscripcion_json(v_negocio);

    v_visible := coalesce(
        nullif(v_panel->'suscripcion'->>'fecha_visible_hasta', '')::timestamptz,
        nullif(v_panel->'suscripcion'->>'fecha_vencimiento', '')::timestamptz
    );
    v_dias_visibles := case
        when v_visible is null then 0
        else greatest(0, (v_visible::date - current_date))
    end;
    v_en_gracia := v_visible is not null
        and v_visible < timezone('utc'::text, now())
        and coalesce((v_panel->>'vencida')::boolean, false) is false;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'nombre_negocio', v_nombre,
        'plan', v_panel->'plan',
        'suscripcion', jsonb_set(
            v_panel->'suscripcion',
            '{fecha_visible_hasta}',
            coalesce(to_jsonb(v_visible), 'null'::jsonb)
        ),
        'estado_efectivo', v_panel->'estado_efectivo',
        'dias_restantes', v_panel->'dias_restantes',
        'fecha_visible_hasta', v_visible,
        'dias_visibles_restantes', v_dias_visibles,
        'en_gracia', v_en_gracia,
        'vencida', v_panel->'vencida',
        'bloqueada', v_panel->'bloqueada',
        'motivo', v_panel->'motivo',
        'es_gratis', v_panel->'es_gratis',
        'es_lifetime', v_panel->'es_lifetime',
        'es_prueba_pro', v_panel->'es_prueba_pro',
        'pro_trial_hasta', v_panel->'pro_trial_hasta',
        'pro_trial_usado', v_panel->'pro_trial_usado',
        'pro_trial_terminado_en', v_panel->'pro_trial_terminado_en',
        'uso', v_panel->'uso',
        'limites', v_panel->'limites',
        'sin_suscripcion', v_panel->'sin_suscripcion'
    );
end;
$fn$;

comment on function public.mi_suscripcion_base(uuid) is
    'Base de mi_suscripcion con p_negocio_id explícito (Fase 159 fix Founder).';

revoke all on function public.mi_suscripcion_base(uuid) from public, anon;
grant execute on function public.mi_suscripcion_base(uuid) to authenticated;

-- 3. Wrapper f4_mi_suscripcion_base_json que pasa p_negocio_id a la base
create or replace function public.f4_mi_suscripcion_base_json(
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
begin
    if p_negocio_id is not null then
        return public.mi_suscripcion_base(p_negocio_id);
    end if;

    -- Sin parámetro: usar el negocio del usuario autenticado
    return public.mi_suscripcion_base(public.f4_negocio_del_usuario());
end;
$fn$;

comment on function public.f4_mi_suscripcion_base_json(uuid) is
    'Wrapper que pasa p_negocio_id a mi_suscripcion_base (Fase 159 fix Founder).';

revoke all on function public.f4_mi_suscripcion_base_json(uuid) from public, anon;
grant execute on function public.f4_mi_suscripcion_base_json(uuid) to authenticated;

-- 3. Nueva mi_suscripcion que preserva el overlay de crédito y llama a la base correcta
create or replace function public.mi_suscripcion(p_negocio_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_json        jsonb;
    v_negocio     uuid;
    v_plan_codigo text;
    v_es_lifetime boolean := false;
    v_es_prueba   boolean := false;
    v_plan_pro    public.planes%rowtype;
    v_hasta       timestamptz;
begin
    v_json := public.f4_mi_suscripcion_base_json(p_negocio_id);

    v_negocio := coalesce(
        p_negocio_id,
        nullif(v_json->>'negocio_id', '')::uuid
    );
    if v_negocio is null then
        return v_json;
    end if;

    select s.pro_credito_hasta into v_hasta
      from public.suscripciones s
     where s.negocio_id = v_negocio
     limit 1;

    -- Formato JSON de F115: reutilizamos el overlay completo.
    if v_json ? 'plan' then
        return public.f4_aplicar_credito_json(v_json, v_negocio);
    end if;

    -- Formato plano de F130.
    v_json := jsonb_set(v_json, '{pro_credito_hasta}', to_jsonb(v_hasta), true);

    if not public.f4_credito_pro_activo(v_negocio) or v_hasta is null then
        return v_json;
    end if.

    v_plan_codigo := v_json->>'plan_codigo';
    v_es_lifetime := coalesce((v_json->>'es_lifetime')::boolean, false);
    v_es_prueba := coalesce((v_json->>'es_prueba_pro')::boolean, false);

    if v_es_lifetime or v_plan_codigo = 'premium' then
        return v_json;
    end if.
    if v_plan_codigo = 'pro' and not v_es_prueba then
        return v_json;
    end if.

    select * into v_plan_pro
      from public.planes p
     where p.codigo = 'pro'
     limit 1.

    v_json := jsonb_set(v_json, '{plan_codigo}', '"pro"', true);
    v_json := jsonb_set(v_json, '{plan_nombre}', '"Pro (referidos)"', true);
    v_json := jsonb_set(v_json, '{plan_pro}', 'true', true);
    v_json := jsonb_set(v_json, '{libera_landing}', 'true', true);
    v_json := jsonb_set(v_json, '{es_prueba_pro}', 'false', true);
    v_json := jsonb_set(v_json, '{es_lifetime}', 'false', true);
    v_json := jsonb_set(v_json, '{temas_landing}', to_jsonb(v_plan_pro.temas_landing), true);
    v_json := jsonb_set(v_json, '{disenos_landing}', to_jsonb(v_plan_pro.disenos_landing), true);
    v_json := jsonb_set(v_json, '{pro_credito}', 'true', true).

    return v_json;
end;
$fn$;

comment on function public.mi_suscripcion(uuid) is
    'Plan visible con overlay de crédito Pro por referidos + fix Founder p_negocio_id (Fase 159).';

revoke all on function public.mi_suscripcion(uuid) from public, anon;
grant execute on function public.mi_suscripcion(uuid) to authenticated.

notify pgrst, 'reload schema';

commit;