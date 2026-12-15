-- ============================================================================
-- PLAN PRO: 300 PRODUCTOS ACTIVOS
-- ============================================================================
-- Actualiza el tope del Plan Pro de 100 a 300 productos.
--
-- - Freemium sigue en 30 (no se toca).
-- - Premium sigue en 1.000 (no se toca).
-- - La prueba Pro sigue en 50 (no se toca).
-- - El trigger f98_limite_productos_plan ya lee planes.limite_productos.
-- - El overlay de crédito por referidos deja de hardcodear 100 y usa el
--   límite real del plan Pro.
--
-- No ejecutar en remoto desde este entorno.
-- ============================================================================

begin;

update public.planes
   set limite_productos = 300,
       actualizado_en = timezone('utc'::text, now())
 where codigo = 'pro'
    or lower(btrim(nombre)) = 'pro';

create or replace function public.f4_aplicar_credito_json(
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
    v_susc          public.suscripciones%rowtype;
    v_plan_pro      public.planes%rowtype;
    v_plan_codigo   text;
    v_estado        text;
    v_hasta         timestamptz;
    v_dias          integer;
    v_es_lifetime   boolean := false;
begin
    if p_json is null then
        return p_json;
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if v_susc.id is null then
        return p_json;
    end if;

    -- Los campos de crédito se informan siempre; el overlay sólo cambia el
    -- plan cuando el crédito está vigente.
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito_desde}', to_jsonb(v_susc.pro_credito_desde), true);
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito_hasta}', to_jsonb(v_susc.pro_credito_hasta), true);
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito_beneficio_id}', to_jsonb(v_susc.pro_credito_beneficio_id), true);
    p_json := jsonb_set(p_json, '{pro_credito_hasta}', to_jsonb(v_susc.pro_credito_hasta), true);

    if not public.f4_credito_pro_activo(p_negocio_id) then
        return p_json;
    end if;

    v_hasta := v_susc.pro_credito_hasta;
    v_dias := greatest(0, (v_hasta::date - current_date));
    v_plan_codigo := p_json->'plan'->>'codigo';
    v_estado := p_json->>'estado_efectivo';
    v_es_lifetime := coalesce((p_json->'plan'->>'es_lifetime')::boolean, false);

    -- No pisar Founder, Premium ni un Pro pago que ya está activo.
    if v_es_lifetime or v_plan_codigo = 'premium' then
        return p_json;
    end if;
    if v_plan_codigo = 'pro' and v_estado = 'activo' then
        return p_json;
    end if;

    select * into v_plan_pro
      from public.planes p
     where p.codigo = 'pro'
     limit 1;

    p_json := jsonb_set(p_json, '{plan,id}', to_jsonb(v_plan_pro.id), true);
    p_json := jsonb_set(p_json, '{plan,codigo}', '"pro"', true);
    p_json := jsonb_set(p_json, '{plan,nombre}', '"Pro (referidos)"', true);
    p_json := jsonb_set(p_json, '{plan,precio_usd}', '0', true);
    p_json := jsonb_set(p_json, '{plan,limite_empleados}', '2', true);
    p_json := jsonb_set(p_json, '{plan,limite_revendedores}', '2', true);
    p_json := jsonb_set(
        p_json,
        '{plan,limite_productos}',
        to_jsonb(greatest(0, coalesce(v_plan_pro.limite_productos, 300))),
        true
    );
    p_json := jsonb_set(p_json, '{plan,libera_landing}', 'true', true);
    p_json := jsonb_set(p_json, '{plan,temas_landing}', to_jsonb(v_plan_pro.temas_landing), true);
    p_json := jsonb_set(p_json, '{plan,disenos_landing}', to_jsonb(v_plan_pro.disenos_landing), true);
    p_json := jsonb_set(p_json, '{plan,es_gratis}', 'false', true);
    p_json := jsonb_set(p_json, '{plan,es_lifetime}', 'false', true);
    p_json := jsonb_set(p_json, '{plan,es_prueba_pro}', 'false', true);

    p_json := jsonb_set(p_json, '{suscripcion,estado}', '"activo"', true);
    p_json := jsonb_set(p_json, '{suscripcion,fecha_vencimiento}', to_jsonb(v_hasta), true);
    p_json := jsonb_set(p_json, '{suscripcion,fecha_visible_hasta}', to_jsonb(v_hasta), true);
    p_json := jsonb_set(p_json, '{suscripcion,pro_credito}', 'true', true);

    p_json := jsonb_set(p_json, '{estado_efectivo}', '"activo"', true);
    p_json := jsonb_set(p_json, '{dias_restantes}', to_jsonb(v_dias), true);
    p_json := jsonb_set(p_json, '{vencida}', 'false', true);
    p_json := jsonb_set(p_json, '{bloqueada}', 'false', true);
    p_json := jsonb_set(p_json, '{motivo}', '"ok"', true);
    p_json := jsonb_set(p_json, '{es_gratis}', 'false', true);
    p_json := jsonb_set(p_json, '{es_lifetime}', 'false', true);
    p_json := jsonb_set(p_json, '{es_prueba_pro}', 'false', true);
    p_json := jsonb_set(p_json, '{pro_credito}', 'true', true);
    p_json := jsonb_set(p_json, '{limites,empleados}', '2', true);
    p_json := jsonb_set(p_json, '{limites,revendedores}', '2', true);
    p_json := jsonb_set(
        p_json,
        '{limites,productos}',
        to_jsonb(greatest(0, coalesce(v_plan_pro.limite_productos, 300))),
        true
    );

    return p_json;
end;
$fn$;

comment on function public.f4_aplicar_credito_json(jsonb, uuid) is
    'Overlay Pro para mi_suscripcion y f4_panel; usa el límite vigente de planes.';

revoke all on function public.f4_aplicar_credito_json(jsonb, uuid)
    from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
