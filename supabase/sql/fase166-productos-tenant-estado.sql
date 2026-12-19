-- ============================================================================
-- GADU CONTROL — FASE 166 · TRAMO 1: tenant en triggers de productos y
-- protección de activo/pausado para no-admin
-- ============================================================================
-- F-02: un INSERT puede omitir negocio_id. El trigger mt_completar_negocio_id
-- lo completa DESPUÉS de los triggers de tope/costo, por lo que f98 y F19
-- veían NULL y salían sin validar. Ahora ambos resuelven el tenant efectivo
-- (mismo helper que mt_completar_negocio_id) antes de validar y lo dejan en
-- new.negocio_id.
--
-- F-03: la RLS de UPDATE de empleadas permite escribir cualquier columna.
-- Este trigger impide que un no-admin (empleada/revendedora) cambie activo o
-- pausado_por_plan, incluso por PostgREST; dueña/admin y SuperAdmin siguen
-- pudiendo hacerlo. No modifica permisos de otros campos.
--
-- No toca gastos, caja, balance, syncEngine ni UI.
-- ============================================================================

begin;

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
    -- Fase 166: resolver el negocio efectivo antes de validar. Un INSERT de
    -- la app/API puede venir sin negocio_id; mt_completar_negocio_id corre
    -- después por orden alfabético de triggers.
    if new.negocio_id is null then
        new.negocio_id := public.negocio_actual();
    end if;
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
    'Fase 148 + 166: Freemium 30, prueba Pro 50; crédito Pro 300; resuelve el negocio efectivo antes de validar.';

create or replace function public.f19_proteger_costo_producto()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $f19$
begin
    -- Fase 166: resolver el tenant efectivo antes de decidir si el actor es
    -- admin. Sin esto un INSERT de empleada sin negocio_id salía por el
    -- early-return de NULL y conservaba el costo que había mandado.
    if new.negocio_id is null then
        new.negocio_id := public.negocio_actual();
    end if;

    -- Sin usuario autenticado (SQL Editor, service_role, migraciones) se permite.
    if auth.uid() is null or new.negocio_id is null then
        return new;
    end if;

    -- Sólo el admin del negocio puede fijar/cambiar el costo.
    if public.es_admin_negocio(new.negocio_id) then
        return new;
    end if;

    if tg_op = 'UPDATE' then
        -- Preserva el costo previo aunque el payload del cliente lo cambie.
        new.precio_costo := old.precio_costo;
    elsif tg_op = 'INSERT' then
        -- Un no-admin no puede introducir un costo nuevo.
        new.precio_costo := 0;
    end if;

    return new;
end;
$f19$;

comment on function public.f19_proteger_costo_producto() is
    'Fase 19 + 166: protege productos.precio_costo de escrituras no-admin resolviendo el tenant efectivo.';

create or replace function public.f166_proteger_estado_producto()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio uuid;
begin
    -- service_role / SQL editor / migraciones no tienen sesión de usuario.
    if auth.uid() is null then
        return new;
    end if;

    v_negocio := coalesce(new.negocio_id, public.negocio_actual());
    if v_negocio is null then
        return new;
    end if;

    -- La dueña/admin del negocio y SuperAdmin pueden gestionar el estado.
    if public.es_admin_negocio(v_negocio) or public.es_superadmin() then
        return new;
    end if;

    if tg_op = 'INSERT' then
        if coalesce(new.activo, true) is not true
           or coalesce(new.pausado_por_plan, false) is true then
            raise exception 'solo_admin_puede_cambiar_estado_producto'
                using errcode = '42501';
        end if;
    elsif new.activo is distinct from old.activo
       or new.pausado_por_plan is distinct from old.pausado_por_plan then
        -- Empleada/revendedora no puede dar de baja, reactivar ni pausar un
        -- producto aunque llame directo a PostgREST saltándose la UI.
        raise exception 'solo_admin_puede_cambiar_estado_producto'
            using errcode = '42501';
    end if;

    return new;
end;
$fn$;

drop trigger if exists trg_f166_proteger_estado_producto on public.productos;
create trigger trg_f166_proteger_estado_producto
    before insert or update of activo, pausado_por_plan on public.productos
    for each row execute function public.f166_proteger_estado_producto();

notify pgrst, 'reload schema';

commit;
