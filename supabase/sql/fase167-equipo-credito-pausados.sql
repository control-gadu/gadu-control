-- ============================================================================
-- GADU CONTROL — FASE 167 · TRAMO 1: cupo al reactivar miembro y crédito Pro
-- en la gestión de productos pausados
-- ============================================================================
-- F-11: `cambiar_estado_miembro` no validaba cupo al reactivar. El camino de
-- invitar sí lo hace; ahora también este. El target queda excluido del conteo.
--
-- F-13: `mis_productos_pausados`, `reactivar_producto_pausado` y
-- `limpiar_excedentes_productos` ignoraban el crédito Pro (300). Se agrega la
-- misma rama que ya usa f98_limite_productos_plan.
--
-- No toca gastos, caja, balance, syncEngine ni UI.
-- ============================================================================

begin;

create or replace function public.cambiar_estado_miembro(
    p_usuario_id uuid,
    p_activo boolean,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid        uuid := auth.uid();
    v_gestion    jsonb;
    v_negocio_id uuid;
    v_dueno_id   uuid;
    v_rol_actual public.rol_negocio;
    v_susc       public.suscripciones%rowtype;
    v_limite_emp integer;
    v_limite_rev integer;
    v_limite     integer;
    v_usados     integer;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_activo is null then
        return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', 'p_activo es obligatorio');
    end if;

    v_gestion := public.f3_negocio_gestionable(p_negocio_id);
    if (v_gestion->>'ok')::boolean is not true then
        return v_gestion;
    end if;

    v_negocio_id := (v_gestion->>'negocio_id')::uuid;
    v_dueno_id   := (v_gestion->>'dueno_id')::uuid;

    -- 4.1 El dueño no se puede desactivar (sí se puede "re-activar" por si acaso).
    if p_usuario_id = v_dueno_id and p_activo = false then
        return jsonb_build_object('ok', false, 'motivo', 'es_dueno');
    end if;

    -- 4.2 Nadie se desactiva a sí mismo.
    if p_usuario_id = v_uid and p_activo = false then
        return jsonb_build_object('ok', false, 'motivo', 'es_yo');
    end if;

    -- 4.3 El target tiene que ser miembro (activo o inactivo) del negocio.
    select m.rol
      into v_rol_actual
      from public.miembros_negocio m
     where m.negocio_id = v_negocio_id
       and m.usuario_id = p_usuario_id;

    if v_rol_actual is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_miembro');
    end if;

    -- Fase 167: reactivar también consume cupo. Sólo empleadas y revendedoras
    -- tienen límite por plan; el dueño/co-admin no. Founder/lifetime no tope.
    if p_activo and v_rol_actual in ('empleado', 'revendedor') then
        v_susc := public.f4_asegurar_suscripcion(v_negocio_id);
        if not coalesce(v_susc.es_lifetime, false) then
            select p.limite_empleados, p.limite_revendedores
              into v_limite_emp, v_limite_rev
              from public.planes p
             where p.id = v_susc.plan_id;

            if v_rol_actual = 'empleado' then
                v_limite := coalesce(v_limite_emp, 0);
            else
                v_limite := coalesce(v_limite_rev, 0);
            end if;

            select count(*)
              into v_usados
              from public.miembros_negocio m
             where m.negocio_id = v_negocio_id
               and m.activo
               and m.rol = v_rol_actual
               and m.usuario_id <> p_usuario_id;

            if v_usados >= v_limite then
                if v_rol_actual = 'empleado' then
                    return jsonb_build_object(
                        'ok', false,
                        'motivo', 'limite_empleados',
                        'detalle', format('El plan permite %s empleado(s) activo(s) (ya tenés %s).',
                                          v_limite, v_usados)
                    );
                end if;
                return jsonb_build_object(
                    'ok', false,
                    'motivo', 'limite_revendedores',
                    'detalle', format('El plan permite %s revendedor(es) activo(s) (ya tenés %s).',
                                      v_limite, v_usados)
                );
            end if;
        end if;
    end if;

    update public.miembros_negocio m
       set activo = p_activo,
           actualizado_en = timezone('utc'::text, now())
     where m.negocio_id = v_negocio_id
       and m.usuario_id = p_usuario_id;

    return jsonb_build_object(
        'ok', true,
        'motivo', 'actualizado',
        'negocio_id', v_negocio_id,
        'usuario_id', p_usuario_id,
        'activo', p_activo
    );
exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$fn$;

comment on function public.cambiar_estado_miembro(uuid, boolean, uuid) is
    'Tramo 3B + 167: activa/desactiva un miembro; reactivar valida el cupo del plan.';

revoke all on function public.cambiar_estado_miembro(uuid, boolean, uuid) from public, anon;
grant execute on function public.cambiar_estado_miembro(uuid, boolean, uuid) to authenticated;

create or replace function public.limpiar_excedentes_productos(p_negocio_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limite  integer := 30;
    v_activos integer := 0;
    v_cupo    integer := 0;
begin
    if p_negocio_id is null then
        return;
    end if;

    select case
               when coalesce(s.es_lifetime, false) then 2147483647
               when public.f4_credito_pro_activo(p_negocio_id) then 300
               when public.es_prueba_pro_activa(p_negocio_id) then 50
               else coalesce(p.limite_productos, 30)
           end
      into v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = p_negocio_id
     limit 1;

    v_limite := coalesce(v_limite, 30);

    select count(*) into v_activos
      from public.productos pr
     where pr.negocio_id = p_negocio_id
       and coalesce(pr.activo, true)
       and not coalesce(pr.pausado_por_plan, false);

    v_cupo := greatest(0, v_limite - v_activos);

    with ordenados as (
        select pr.id,
               row_number() over (
                   order by coalesce(pr.categoria, ''), pr.nombre, pr.id
               ) as rn
          from public.productos pr
         where pr.negocio_id = p_negocio_id
           and pr.pausado_por_plan
    )
    update public.productos pr
       set activo = true,
           pausado_por_plan = false,
           updated_at = timezone('utc'::text, now())
      from ordenados o
     where pr.id = o.id
       and o.rn <= v_cupo;
end;
$fn$;

comment on function public.limpiar_excedentes_productos(uuid) is
    'Fase 115 + 167: reactiva pausados hasta el tope; incluye crédito Pro 300.';

CREATE OR REPLACE FUNCTION public.mis_productos_pausados(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_limite    integer := 30;
    v_activos   integer := 0;
    v_pausados  integer := 0;
    v_lista     jsonb := '[]'::jsonb;
    v_activa    jsonb := '[]'::jsonb;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    select case
               when coalesce(s.es_lifetime, false) then 2147483647
               when public.f4_credito_pro_activo(v_negocio) then 300
               when public.es_prueba_pro_activa(v_negocio) then 50
               else coalesce(p.limite_productos, 30)
           end
      into v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    select count(*) filter (
               where coalesce(pr.activo, true)
               and not coalesce(pr.pausado_por_plan, false)
           ),
           count(*) filter (where pr.pausado_por_plan)
      into v_activos, v_pausados
      from public.productos pr
     where pr.negocio_id = v_negocio;

    select coalesce(jsonb_agg(to_jsonb(pr) order by pr.created_at, pr.id), '[]'::jsonb)
      into v_lista
      from (
          select p.id,
                 p.nombre,
                 p.categoria,
                 p.precio_venta,
                 p.stock_actual,
                 p.imagen_url,
                 p.created_at
            from public.productos p
           where p.negocio_id = v_negocio
             and p.pausado_por_plan
           order by p.created_at, p.id
      ) pr;

    select coalesce(jsonb_agg(to_jsonb(pr) order by pr.nombre, pr.id), '[]'::jsonb)
      into v_activa
      from (
          select p.id,
                 p.nombre,
                 p.categoria
            from public.productos p
           where p.negocio_id = v_negocio
             and coalesce(p.activo, true)
             and not coalesce(p.pausado_por_plan, false)
           order by p.nombre, p.id
      ) pr;

    return jsonb_build_object(
        'ok', true,
        'limite', coalesce(v_limite, 30),
        'total_activos', v_activos,
        'total_pausados', v_pausados,
        'pausados', v_lista,
        'activos', v_activa
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.reactivar_producto_pausado(p_producto_id uuid, p_pausar uuid default null, p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_limite    integer := 30;
    v_activos   integer := 0;
    v_pausados  integer := 0;
    v_objetivo  public.productos%rowtype;
    v_sustituto public.productos%rowtype;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not public.es_admin_negocio(v_negocio) then
        return jsonb_build_object('ok', false, 'motivo', 'no_admin');
    end if;

    select * into v_objetivo
      from public.productos p
     where p.id = p_producto_id
       and p.negocio_id = v_negocio
     for update;

    if not found or not coalesce(v_objetivo.pausado_por_plan, false) then
        return jsonb_build_object('ok', false, 'motivo', 'no_pausado');
    end if;

    select case
               when coalesce(s.es_lifetime, false) then 2147483647
               when public.f4_credito_pro_activo(v_negocio) then 300
               when public.es_prueba_pro_activa(v_negocio) then 50
               else coalesce(p.limite_productos, 30)
           end
      into v_limite
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_negocio
     limit 1;

    select count(*) into v_activos
      from public.productos p
     where p.negocio_id = v_negocio
       and coalesce(p.activo, true)
       and not coalesce(p.pausado_por_plan, false);

    if v_activos >= coalesce(v_limite, 30) then
        if p_pausar is null then
            return jsonb_build_object(
                'ok', false,
                'motivo', 'limite_alcanzado',
                'limite', coalesce(v_limite, 30),
                'activos', v_activos
            );
        end if;

        select * into v_sustituto
          from public.productos p
         where p.id = p_pausar
           and p.negocio_id = v_negocio
           and p.id <> p_producto_id
         for update;

        if not found
           or not coalesce(v_sustituto.activo, true)
           or coalesce(v_sustituto.pausado_por_plan, false) then
            return jsonb_build_object('ok', false, 'motivo', 'sustituto_invalido');
        end if;

        update public.productos
           set activo = false,
               pausado_por_plan = true,
               updated_at = timezone('utc'::text, now())
         where id = v_sustituto.id;
    end if;

    update public.productos
       set activo = true,
           pausado_por_plan = false,
           updated_at = timezone('utc'::text, now())
     where id = v_objetivo.id;

    select count(*) filter (
               where coalesce(p.activo, true)
               and not coalesce(p.pausado_por_plan, false)
           ),
           count(*) filter (where p.pausado_por_plan)
      into v_activos, v_pausados
      from public.productos p
     where p.negocio_id = v_negocio;

    return jsonb_build_object(
        'ok', true,
        'limite', coalesce(v_limite, 30),
        'total_activos', v_activos,
        'total_pausados', v_pausados
    );
end;
$function$;

comment on function public.mis_productos_pausados(uuid) is
    'P1.11-D3 + 167: productos pausados; límite incluye crédito Pro 300.';

comment on function public.reactivar_producto_pausado(uuid, uuid, uuid) is
    'P1.11-D3 + 167: reactivación; límite incluye crédito Pro 300.';

notify pgrst, 'reload schema';

commit;
