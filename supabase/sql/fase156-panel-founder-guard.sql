-- ============================================================================
-- Fase 156 · Guard de panel de suscripción y admin_negocios
-- ============================================================================
-- La definición vigente de f4_panel_suscripcion_json puede devolver NULL si
-- falla la implementación con overlay de crédito. admin_negocios usa ese JSON
-- con un cross join lateral y, al concatenar una suscripción nula, puede perder
-- el estado Founder. Esta migración:
--   * conserva la implementación con overlay como función privada;
--   * agrega un guard que nunca devuelve NULL para un negocio con suscripción;
--   * reconstruye un panel mínimo si la implementación previa falla;
--   * garantiza el contrato Founder completo (es_lifetime, activo, no bloqueada,
--     motivo ok y plan Founder);
--   * hace que admin_negocios tolere paneles nulos y negocios sin auth.users.
--
-- No toca gastos, caja, balance, syncEngine ni datos de negocio/suscripción.
-- Es idempotente: renombra la implementación vigente una sola vez y recrea el
-- guard con create or replace.
-- Espejo: supabase/sql/fase156-panel-founder-guard.sql
-- ============================================================================

begin;

do $rename_panel$
begin
    if to_regprocedure('public.f4_panel_suscripcion_json_credito(uuid)') is null
       and to_regprocedure('public.f4_panel_suscripcion_json(uuid)') is not null then
        alter function public.f4_panel_suscripcion_json(uuid)
            rename to f4_panel_suscripcion_json_credito;
    end if;
end
$rename_panel$;

create or replace function public.f4_panel_suscripcion_json(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_panel        jsonb;
    v_susc         public.suscripciones%rowtype;
    v_plan         public.planes%rowtype;
    v_es_lifetime  boolean := false;
    v_es_prueba    boolean := false;
    v_es_gratis    boolean := false;
    v_plan_codigo  text := 'freemium';
    v_plan_nombre  text := 'Freemium';
    v_estado       text := 'activo';
    v_dias         integer := 0;
    v_vencida      boolean := false;
    v_bloqueada    boolean := false;
    v_motivo       text := 'ok';
    v_lim_prod     integer := 30;
    v_lim_emp      integer := 1;
    v_lim_rev      integer := 1;
    v_admin        bigint := 0;
    v_emp          bigint := 0;
    v_rev          bigint := 0;
begin
    if p_negocio_id is null then
        return null;
    end if;

    -- 1. Implementación vigente (con overlay de crédito). Si falla, caemos a
    --    base + overlay y finalmente a un panel mínimo.
    begin
        if to_regprocedure('public.f4_panel_suscripcion_json_credito(uuid)') is not null then
            v_panel := public.f4_panel_suscripcion_json_credito(p_negocio_id);
        end if;
    exception when others then
        v_panel := null;
    end;

    if v_panel is null
       and to_regprocedure('public.f4_panel_suscripcion_json_base(uuid)') is not null then
        begin
            if to_regprocedure('public.f4_aplicar_credito_json(jsonb,uuid)') is not null then
                v_panel := public.f4_aplicar_credito_json(
                    public.f4_panel_suscripcion_json_base(p_negocio_id),
                    p_negocio_id
                );
            else
                v_panel := public.f4_panel_suscripcion_json_base(p_negocio_id);
            end if;
        exception when others then
            v_panel := null;
        end;
    end if;

    -- 2. La suscripción manda para el contrato Founder. Sólo leemos; si el
    --    negocio existe pero aún no tiene fila, se asegura como hace el panel
    --    histórico.
    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if v_susc.id is null
       and exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        begin
            v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
        exception when others then
            v_susc := null;
        end;
    end if;

    if v_susc.id is null then
        -- No hay suscripción: no inventamos plan ni estado.
        return v_panel;
    end if;

    select * into v_plan
      from public.planes p
     where p.id = v_susc.plan_id
     limit 1;

    v_es_lifetime := coalesce(v_susc.es_lifetime, false);
    v_es_prueba := case
        when v_es_lifetime then false
        else public.es_prueba_pro_activa(p_negocio_id)
    end;
    v_es_gratis := (not v_es_lifetime)
                   and (not v_es_prueba)
                   and (coalesce(v_plan.codigo = 'freemium', false)
                        or coalesce(v_plan.precio_usd <= 0, false));

    v_plan_codigo := case
        when v_es_lifetime then 'premium'
        when v_es_prueba then 'pro'
        else coalesce(v_plan.codigo, 'freemium')
    end;
    v_plan_nombre := case
        when v_es_lifetime then 'Founder'
        when v_es_prueba then 'Pro (prueba)'
        else coalesce(v_plan.nombre, 'Freemium')
    end;

    v_estado := case
        when v_es_lifetime then 'activo'
        when v_es_prueba then 'trial'
        when v_es_gratis then 'activo'
        when v_susc.fecha_vencimiento is not null
             and v_susc.fecha_vencimiento < timezone('utc'::text, now()) then 'vencido'
        else coalesce(v_susc.estado, 'activo')
    end;
    v_vencida := (v_estado = 'vencido');

    v_dias := case
        when v_es_lifetime or v_es_gratis then 0
        when v_es_prueba then greatest(0, (v_susc.pro_trial_hasta::date - current_date))
        when v_susc.fecha_vencimiento is null then 0
        else greatest(0, (v_susc.fecha_vencimiento::date - current_date))
    end;

    if v_es_lifetime or v_es_prueba or v_es_gratis then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_vencida then
        v_bloqueada := true;
        v_motivo := 'vencida';
    elsif v_estado = 'activo'
          and coalesce(v_susc.saldo_disponible, 0) <= 0
          and v_plan_codigo not in ('pro', 'premium') then
        v_bloqueada := true;
        v_motivo := 'sin_saldo';
    else
        v_bloqueada := false;
        v_motivo := 'ok';
    end if;

    v_lim_prod := case
        when v_es_lifetime then 1000
        when v_es_prueba then 50
        else coalesce(v_plan.limite_productos, 30)
    end;
    v_lim_emp := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_empleados, 0)
    end;
    v_lim_rev := case
        when v_es_lifetime then 2147483647
        else coalesce(v_plan.limite_revendedores, 0)
    end;

    select count(*) filter (where m.rol = 'admin'),
           count(*) filter (where m.rol = 'empleado'),
           count(*) filter (where m.rol = 'revendedor')
      into v_admin, v_emp, v_rev
      from public.miembros_negocio m
     where m.negocio_id = p_negocio_id
       and m.activo;

    -- 3. Si el overlay/base devolvió NULL, armamos un panel estructuralmente
    --    completo y no nulo con los datos reales de la suscripción.
    if v_panel is null or jsonb_typeof(v_panel) <> 'object' then
        v_panel := jsonb_build_object(
            'plan', jsonb_build_object(
                'id', v_plan.id,
                'codigo', v_plan_codigo,
                'nombre', v_plan_nombre,
                'precio_usd', coalesce(v_plan.precio_usd, 0),
                'limite_empleados', v_lim_emp,
                'limite_revendedores', v_lim_rev,
                'limite_productos', v_lim_prod,
                'libera_landing', (
                    v_es_lifetime
                    or v_es_prueba
                    or coalesce(v_plan.libera_landing, false)
                ),
                'temas_landing', case
                    when v_es_lifetime then
                        '["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb
                    when v_es_prueba then
                        coalesce(v_plan.temas_landing, '["libreta"]'::jsonb)
                    else coalesce(v_plan.temas_landing, '[]'::jsonb)
                end,
                'disenos_landing', case
                    when v_es_lifetime then
                        '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb
                    when v_es_prueba then
                        coalesce(v_plan.disenos_landing, '["clasico"]'::jsonb)
                    else coalesce(v_plan.disenos_landing, '[]'::jsonb)
                end,
                'dias_duracion', coalesce(v_plan.dias_duracion, 0),
                'es_gratis', v_es_gratis,
                'es_lifetime', v_es_lifetime,
                'es_prueba_pro', v_es_prueba
            ),
            'suscripcion', jsonb_build_object(
                'estado', coalesce(v_susc.estado, v_estado),
                'fecha_inicio', v_susc.fecha_inicio,
                'fecha_vencimiento', case
                    when v_es_prueba then v_susc.pro_trial_hasta
                    else v_susc.fecha_vencimiento
                end,
                'fecha_visible_hasta', case
                    when v_es_prueba then v_susc.pro_trial_hasta
                    else v_susc.fecha_visible_hasta
                end,
                'saldo_disponible', coalesce(v_susc.saldo_disponible, 0),
                'es_lifetime', v_es_lifetime,
                'es_prueba_pro', v_es_prueba,
                'pro_trial_hasta', v_susc.pro_trial_hasta,
                'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false)
            ),
            'estado_efectivo', v_estado,
            'dias_restantes', coalesce(v_dias, 0),
            'vencida', v_vencida,
            'bloqueada', v_bloqueada,
            'motivo', v_motivo,
            'es_gratis', v_es_gratis,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba,
            'pro_trial_hasta', v_susc.pro_trial_hasta,
            'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false),
            'pro_trial_terminado_en', v_susc.pro_trial_terminado_en,
            'uso', jsonb_build_object(
                'administradores', v_admin,
                'empleados', v_emp,
                'revendedores', v_rev
            ),
            'limites', jsonb_build_object(
                'empleados', v_lim_emp,
                'revendedores', v_lim_rev,
                'productos', v_lim_prod
            ),
            'sin_suscripcion', false
        );
    end if;

    -- 4. Invariante Founder: aunque otro overlay haya pisado el plan, el
    --    estado visible y el plan Founder se restauran por completo.
    if v_es_lifetime then
        v_panel := jsonb_set(
            v_panel,
            '{plan}',
            coalesce(nullif(v_panel->'plan', 'null'::jsonb), '{}'::jsonb),
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{suscripcion}',
            coalesce(nullif(v_panel->'suscripcion', 'null'::jsonb), '{}'::jsonb),
            true
        );

        v_panel := jsonb_set(v_panel, '{plan,id}', to_jsonb(v_plan.id), true);
        v_panel := jsonb_set(v_panel, '{plan,codigo}', '"premium"', true);
        v_panel := jsonb_set(v_panel, '{plan,nombre}', '"Founder"', true);
        v_panel := jsonb_set(
            v_panel,
            '{plan,precio_usd}',
            to_jsonb(coalesce(v_plan.precio_usd, 0)),
            true
        );
        v_panel := jsonb_set(v_panel, '{plan,limite_empleados}', '2147483647', true);
        v_panel := jsonb_set(v_panel, '{plan,limite_revendedores}', '2147483647', true);
        v_panel := jsonb_set(v_panel, '{plan,limite_productos}', '1000', true);
        v_panel := jsonb_set(v_panel, '{plan,libera_landing}', 'true', true);
        v_panel := jsonb_set(
            v_panel,
            '{plan,temas_landing}',
            '["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb,
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{plan,disenos_landing}',
            '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb,
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{plan,dias_duracion}',
            to_jsonb(coalesce(v_plan.dias_duracion, 0)),
            true
        );
        v_panel := jsonb_set(v_panel, '{plan,es_gratis}', 'false', true);
        v_panel := jsonb_set(v_panel, '{plan,es_lifetime}', 'true', true);
        v_panel := jsonb_set(v_panel, '{plan,es_prueba_pro}', 'false', true);

        v_panel := jsonb_set(v_panel, '{suscripcion,estado}', '"activo"', true);
        v_panel := jsonb_set(v_panel, '{suscripcion,es_lifetime}', 'true', true);
        v_panel := jsonb_set(v_panel, '{suscripcion,es_prueba_pro}', 'false', true);

        v_panel := jsonb_set(v_panel, '{estado_efectivo}', '"activo"', true);
        v_panel := jsonb_set(v_panel, '{dias_restantes}', '0', true);
        v_panel := jsonb_set(v_panel, '{vencida}', 'false', true);
        v_panel := jsonb_set(v_panel, '{bloqueada}', 'false', true);
        v_panel := jsonb_set(v_panel, '{motivo}', '"ok"', true);
        v_panel := jsonb_set(v_panel, '{es_gratis}', 'false', true);
        v_panel := jsonb_set(v_panel, '{es_lifetime}', 'true', true);
        v_panel := jsonb_set(v_panel, '{es_prueba_pro}', 'false', true);

        v_panel := jsonb_set(
            v_panel,
            '{uso}',
            jsonb_build_object(
                'administradores', v_admin,
                'empleados', v_emp,
                'revendedores', v_rev
            ),
            true
        );
        v_panel := jsonb_set(
            v_panel,
            '{limites}',
            jsonb_build_object(
                'empleados', 2147483647,
                'revendedores', 2147483647,
                'productos', 1000
            ),
            true
        );
    end if;

    return v_panel;
end;
$fn$;

comment on function public.f4_panel_suscripcion_json(uuid) is
    'Fase 156: panel no nulo para negocios con suscripción; preserva el contrato Founder.';

revoke all on function public.f4_panel_suscripcion_json(uuid)
    from public, anon, authenticated;
grant execute on function public.f4_panel_suscripcion_json(uuid)
    to service_role;

-- La implementación con overlay queda privada; sólo la usa el guard.
do $revoke_panel_credito$
begin
    if to_regprocedure('public.f4_panel_suscripcion_json_credito(uuid)') is not null then
        execute 'revoke all on function public.f4_panel_suscripcion_json_credito(uuid) from public, anon, authenticated';
    end if;
end
$revoke_panel_credito$;

-- ----------------------------------------------------------------------------
-- admin_negocios: no pierde negocios sin auth.users ni campos por panel NULL.
-- Conserva la puerta AAL2 vigente y el contrato de la RPC.
-- ----------------------------------------------------------------------------
create or replace function public.admin_negocios()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocios jsonb;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select coalesce(
        jsonb_agg(
            jsonb_build_object(
                'id', n.id,
                'nombre_negocio', n.nombre_negocio,
                'slug', n.slug,
                'creado_en', n.creado_en,
                'modulos', n.modulos,
                'plan_codigo', coalesce(n.plan_codigo, 'freemium'),
                'plan_pro', coalesce(n.plan_pro, false),
                'landing_publicada', coalesce(n.landing_publicada, false),
                'dueno', jsonb_build_object(
                    'user_id', n.dueno_id,
                    'email', u.email,
                    'nombre', coalesce(
                        nullif(btrim(p.nombre), ''),
                        nullif(split_part(coalesce(u.email, ''), '@', 1), '')
                    ),
                    'telefono', coalesce(n.telefono, p.telefono)
                ),
                'plan', coalesce(pan.panel->'plan', '{}'::jsonb),
                'suscripcion', coalesce(pan.panel->'suscripcion', '{}'::jsonb)
                    || jsonb_build_object(
                        'estado_efectivo', coalesce(pan.panel->'estado_efectivo', '"activo"'::jsonb),
                        'dias_restantes', coalesce(pan.panel->'dias_restantes', '0'::jsonb),
                        'bloqueada', coalesce(pan.panel->'bloqueada', 'false'::jsonb),
                        'motivo', coalesce(pan.panel->'motivo', '"ok"'::jsonb),
                        'es_gratis', coalesce(pan.panel->'es_gratis', 'false'::jsonb),
                        'es_lifetime', coalesce(pan.panel->'es_lifetime', 'false'::jsonb)
                    ),
                'uso', coalesce(pan.panel->'uso', '{}'::jsonb)
            )
            order by n.creado_en, n.id
        ),
        '[]'::jsonb
    )
      into v_negocios
      from public.negocios n
      left join auth.users u on u.id = n.dueno_id
      left join public.profiles p on p.id = n.dueno_id
      left join lateral (
          select public.f4_panel_suscripcion_json(n.id) as panel
      ) pan on true;

    return jsonb_build_object('ok', true, 'negocios', v_negocios);
end;
$fn$;

comment on function public.admin_negocios() is
    'Fase 156: lista de negocios tolerante a panel null; conserva Founder y AAL2.';

revoke all on function public.admin_negocios() from public, anon;
grant execute on function public.admin_negocios() to authenticated;

notify pgrst, 'reload schema';

commit;
