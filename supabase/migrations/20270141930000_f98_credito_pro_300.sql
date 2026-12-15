-- ============================================================================
-- GADU Control — Fase 148 / Tramo 3A
-- f98_limite_productos_plan(): el crédito Pro usa el límite real de Pro (300)
-- ============================================================================
-- La Fase 147 dejó f98 con un hardcode `when v_credito then 100`. La Fase 148
-- (20270141920000) subió Pro a 300 y actualizó el overlay de crédito, pero no
-- el trigger. Resultado: el panel mostraba 300 y el trigger bloqueaba en 100.
--
-- Esta migración:
--   * mantiene Freemium 30, prueba Pro 50 y Premium 1.000;
--   * mantiene Founder sin tope;
--   * para crédito Pro toma el límite vigente de public.planes (pro), con
--     fallback 300 si no hubiera fila;
--   * no toca tablas, datos, RLS ni otras funciones.
--
-- Requisito: 20270141920000_plan_pro_300_productos.sql aplicada.
-- No ejecutar en remoto desde este entorno.
-- ============================================================================

begin;

do $guard$
begin
    if to_regclass('public.planes') is null then
        raise exception
            'Falta public.planes. Aplicá primero 20270141920000_plan_pro_300_productos.sql.';
    end if;

    if to_regprocedure('public.f98_limite_productos_plan()') is null then
        raise exception
            'Falta public.f98_limite_productos_plan(). Aplicá primero 20270141920000_plan_pro_300_productos.sql.';
    end if;

    if not exists (
        select 1
          from public.planes
         where codigo = 'pro'
           and limite_productos = 300
    ) then
        raise exception
            'public.planes.pro no tiene limite_productos = 300. Aplicá primero 20270141920000_plan_pro_300_productos.sql.';
    end if;
end;
$guard$;

create or replace function public.f98_limite_productos_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite integer;
    v_limite_pro integer;
    v_total  integer;
    v_es_lifetime boolean;
    v_es_prueba boolean;
    v_credito boolean;
begin
    if new.negocio_id is null then
        return new;
    end if;

    -- Sólo se valida un alta o una reactivación. Pausar/dar de baja no
    -- consume lugar; un UPDATE que no toca activo tampoco.
    if tg_op = 'UPDATE' then
        if not coalesce(new.activo, true) then
            return new;
        end if;
        if coalesce(old.activo, true) then
            return new;
        end if;
    end if;

    if not coalesce(new.activo, true) then
        return new;
    end if;

    v_es_prueba := public.es_prueba_pro_activa(new.negocio_id);
    v_credito := public.f4_credito_pro_activo(new.negocio_id);

    select coalesce(s.es_lifetime, false), p.limite_productos
      into v_es_lifetime, v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = new.negocio_id
     limit 1;

    if coalesce(v_es_lifetime, false) then
        return new;
    end if;

    if v_credito then
        select p.limite_productos
          into v_limite_pro
          from public.planes p
         where p.codigo = 'pro'
         limit 1;
    end if;

    v_limite := case
        when v_credito then coalesce(v_limite_pro, 300)
        when v_es_prueba then 50
        else coalesce(v_limite, 30)
    end;

    select count(*) into v_total
      from public.productos pr
     where pr.negocio_id = new.negocio_id
       and coalesce(pr.activo, true)
       and not coalesce(pr.pausado_por_plan, false);

    if v_total >= v_limite then
        raise exception 'plan_limite_productos'
            using errcode = 'P0001',
                  detail = format('El plan permite %s productos activos.', v_limite),
                  hint = 'Pasá a Pro o Premium para cargar más productos.';
    end if;

    return new;
end;
$fn$;

comment on function public.f98_limite_productos_plan() is
    'Fase 148: Freemium 30, prueba Pro 50; crédito Pro usa el límite vigente de planes.pro (300); Premium y Founder conservan su regla.';

notify pgrst, 'reload schema';

commit;
