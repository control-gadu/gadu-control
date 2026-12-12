-- ============================================================================
-- P1.2 · PRO PAGO SIN SALDO: NO BLOQUEAR POR SALDO PREPAGO
-- ============================================================================
-- Contexto:
--   `contratar_plan_pro` activa el plan Pro y registra el pago, pero no carga
--   `saldo_disponible` (ese saldo es del modelo prepago). El panel evaluaba
--   `saldo_disponible <= 0` para cualquier plan activo y dejaba al Pro pago
--   como `bloqueada:true, motivo:'sin_saldo'`.
--
-- Solución:
--   El chequeo de saldo se mantiene para planes prepagos/legacy, pero se
--   exceptúa a `pro` y `premium`, que se pagan por período y no por saldo.
--
-- No toca gastos, caja, balance, syncEngine, catálogo ni P0/P1.1.
-- ============================================================================

begin;

create or replace function public.f4_panel_suscripcion_json(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc      public.suscripciones%rowtype;
    v_plan      public.planes%rowtype;
    v_plan_pro  public.planes%rowtype;
    v_es_prueba boolean;
    v_efectivo  text;
    v_dias      integer;
    v_vencida   boolean;
    v_bloqueada boolean;
    v_motivo    text;
    v_es_gratis boolean;
    v_es_lifetime boolean;
    v_lim_prod  integer;
    v_lim_emp   integer;
    v_lim_rev   integer;
    v_admin     bigint;
    v_emp       bigint;
    v_rev       bigint;
begin
    v_susc := public.f4_asegurar_suscripcion(p_negocio_id);

    -- Si la prueba venció, se cierra acá (idempotente) y se relee.
    if v_susc.pro_trial_hasta is not null
       and v_susc.pro_trial_hasta <= timezone('utc'::text, now())
       and v_susc.pro_trial_terminado_en is null then
        perform public.pro_cerrar_prueba_pro(p_negocio_id);
        v_susc := public.f4_asegurar_suscripcion(p_negocio_id);
    end if;

    v_es_prueba := public.es_prueba_pro_activa(p_negocio_id);

    select * into v_plan from public.planes p where p.id = v_susc.plan_id;

    -- La prueba usa los temas/diseños de Pro, pero conserva el plan Freemium:
    -- el equipo sigue en 1/1 y el catálogo sube solo a 50.
    if v_es_prueba then
        select * into v_plan_pro
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    end if;

    v_es_lifetime := coalesce(v_susc.es_lifetime, false);
    v_es_gratis := (not v_es_lifetime)
                   and (not v_es_prueba)
                   and (coalesce(v_plan.codigo = 'freemium', false)
                        or coalesce(v_plan.precio_usd <= 0, false));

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

    v_efectivo := case
        when v_es_lifetime then 'activo'
        when v_es_prueba then 'trial'
        when v_es_gratis then 'activo'
        when v_susc.fecha_vencimiento < timezone('utc'::text, now()) then 'vencido'
        else v_susc.estado
    end;

    v_dias := case
        when v_es_lifetime or v_es_gratis then 0
        when v_es_prueba then greatest(
            0,
            (v_susc.pro_trial_hasta::date - current_date)
        )
        else greatest(0, (v_susc.fecha_vencimiento::date - current_date))
    end;
    v_vencida := (v_efectivo = 'vencido');

    if v_es_lifetime then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_es_gratis or v_es_prueba then
        v_bloqueada := false;
        v_motivo := 'ok';
    elsif v_vencida then
        v_bloqueada := true;
        v_motivo := 'vencida';
    -- P1.2: Pro/Premium se pagan por período, no con saldo prepago.
    elsif v_efectivo = 'activo'
          and v_susc.saldo_disponible <= 0
          and coalesce(v_plan.codigo, '') not in ('pro', 'premium') then
        v_bloqueada := true;
        v_motivo := 'sin_saldo';
    else
        v_bloqueada := false;
        v_motivo := 'ok';
    end if;

    select count(*) filter (where m.rol = 'admin'),
           count(*) filter (where m.rol = 'empleado'),
           count(*) filter (where m.rol = 'revendedor')
      into v_admin, v_emp, v_rev
      from public.miembros_negocio m
     where m.negocio_id = p_negocio_id
       and m.activo;

    return jsonb_build_object(
        'plan', jsonb_build_object(
            'id', v_plan.id,
            'codigo', case
                          when v_es_lifetime then 'premium'
                          when v_es_prueba then 'pro'
                          else v_plan.codigo
                      end,
            'nombre', case
                          when v_es_lifetime then 'Founder'
                          when v_es_prueba then 'Pro (prueba)'
                          else v_plan.nombre
                      end,
            'precio_usd', case when v_es_prueba then 0 else v_plan.precio_usd end,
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
                                     coalesce(v_plan_pro.temas_landing, v_plan.temas_landing, '["libreta"]'::jsonb)
                                 else coalesce(v_plan.temas_landing, '[]'::jsonb)
                             end,
            'disenos_landing', case
                                   when v_es_lifetime then
                                       '["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb
                                   when v_es_prueba then
                                       coalesce(v_plan_pro.disenos_landing, v_plan.disenos_landing, '["clasico"]'::jsonb)
                                   else coalesce(v_plan.disenos_landing, '[]'::jsonb)
                               end,
            'dias_duracion', v_plan.dias_duracion,
            'es_gratis', v_es_gratis,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba
        ),
        'suscripcion', jsonb_build_object(
            'estado', v_susc.estado,
            'fecha_inicio', v_susc.fecha_inicio,
            'fecha_vencimiento', case
                when v_es_prueba then v_susc.pro_trial_hasta
                else v_susc.fecha_vencimiento
            end,
            'fecha_visible_hasta', case
                when v_es_prueba then v_susc.pro_trial_hasta
                else v_susc.fecha_visible_hasta
            end,
            'saldo_disponible', v_susc.saldo_disponible,
            'es_lifetime', v_es_lifetime,
            'es_prueba_pro', v_es_prueba,
            'pro_trial_hasta', v_susc.pro_trial_hasta,
            'pro_trial_usado', coalesce(v_susc.pro_trial_usado, false)
        ),
        'estado_efectivo', v_efectivo,
        'dias_restantes', v_dias,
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
end;
$fn$;

comment on function public.f4_panel_suscripcion_json(uuid) is
    'P1.2: un plan Pro/Premium activo no se bloquea por saldo prepago 0.';

notify pgrst, 'reload schema';

commit;
