-- ============================================================================
-- 642_plan_pro_300_productos.sql · VERIFICACIÓN LOCAL
-- ============================================================================
-- Requiere 20270141920000_plan_pro_300_productos.sql.
-- SOLO .pgtest. BEGIN/ROLLBACK.
--
-- Verifica:
--   * planes.limite_productos de Pro = 300;
--   * Freemium y Premium no se movieron;
--   * el overlay de crédito por referidos ya no hardcodea 100;
--   * Fase 169: la prueba Pro quedó en 100 (no en 50).
-- ============================================================================

begin;

do $qa$
declare
    v_lim_pro       integer;
    v_lim_free      integer;
    v_lim_premium   integer;
    v_def           text;
    v_def_f98       text;
begin
    select limite_productos into v_lim_free
      from public.planes where codigo = 'freemium' limit 1;
    select limite_productos into v_lim_pro
      from public.planes where codigo = 'pro' limit 1;
    select limite_productos into v_lim_premium
      from public.planes where codigo = 'premium' limit 1;

    if v_lim_pro is distinct from 300 then
        raise exception 'Plan Pro debería permitir 300 productos; vino %', v_lim_pro;
    end if;
    if v_lim_free is distinct from 30 then
        raise exception 'Freemium cambió de 30: %', v_lim_free;
    end if;
    if v_lim_premium is distinct from 1000 then
        raise exception 'Premium cambió de 1000: %', v_lim_premium;
    end if;

    select pg_get_functiondef(
        'public.f98_limite_productos_plan()'::regprocedure
    ) into v_def_f98;
    if position('when v_es_prueba then 100' in v_def_f98) = 0 then
        raise exception 'f98 debería usar 100 productos para la prueba Pro';
    end if;
    if position('when v_es_prueba then 50' in v_def_f98) > 0 then
        raise exception 'f98 sigue con la prueba Pro en 50';
    end if;

    select pg_get_functiondef(
        'public.f4_aplicar_credito_json(jsonb,uuid)'::regprocedure
    ) into v_def;

    if position('limite_productos' in v_def) = 0 then
        raise exception 'El overlay de crédito no lee limite_productos';
    end if;
    if position('100' in v_def) > 0 then
        raise exception 'El overlay de crédito sigue hardcodeando 100';
    end if;

    raise notice 'TODO OK — Plan Pro 300 y overlay de crédito verificado';
end;
$qa$;

rollback;
