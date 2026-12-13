-- ============================================================================
-- P1.11-D3 · PRUEBA PRO, CUPONES Y PRODUCTOS PAUSADOS CON CONTEXTO
-- ============================================================================
-- Agrega p_negocio_id (default null) a las RPC indicadas, delega en
-- f4_negocio_del_usuario(p_negocio_id) y elimina las firmas viejas.
--
-- reactivar_producto_pausado conserva p_pausar y agrega p_negocio_id al final.
--
-- No toca tablas, RLS, gastos, caja, balance ni syncEngine.
-- ============================================================================

begin;

drop function if exists public.canjear_cupon_prepago(text);
drop function if exists public.iniciar_prueba_pro();
drop function if exists public.terminar_prueba_pro();
drop function if exists public.mis_productos_pausados();
drop function if exists public.reactivar_producto_pausado(uuid, uuid);
CREATE OR REPLACE FUNCTION public.canjear_cupon_prepago(p_codigo text, p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_uid       uuid := auth.uid();
    v_negocio   uuid;
    v_cupon     public.cupones_prepago%rowtype;
    v_susc      public.suscripciones%rowtype;
    v_result    jsonb;
    v_plan_nombre text;
    v_es_gadu   boolean;
    v_plan_id   uuid;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select * into v_cupon
      from public.cupones_prepago c
     where upper(btrim(c.codigo)) = upper(btrim(coalesce(p_codigo, '')))
       for update;

    if not found
       or not v_cupon.activo
       or v_cupon.usos_restantes <= 0
       or (v_cupon.expira_en is not null and v_cupon.expira_en <= timezone('utc'::text, now())) then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    v_negocio := public.f4_negocio_del_usuario(p_negocio_id);
    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_cupon.negocio_id is not null and v_cupon.negocio_id <> v_negocio then
        return jsonb_build_object('ok', false, 'motivo', 'codigo_invalido');
    end if;

    v_susc := public.f4_asegurar_suscripcion(v_negocio);
    if coalesce(v_susc.es_lifetime, false) then
        return jsonb_build_object(
            'ok', true,
            'motivo', 'es_founder',
            'es_lifetime', true,
            'dias_agregados', 0
        );
    end if;

    v_es_gadu := v_cupon.negocio_id is not null
                 or upper(v_cupon.codigo) like 'GADU-%';

    if v_es_gadu then
        v_result := public.f_gadu_activar_ciclo(v_negocio, v_cupon.id);
        if coalesce((v_result->>'ok')::boolean, false) is false then
            return v_result;
        end if;

        update public.cupones_prepago
           set usos_restantes = 0,
               activo = false
         where id = v_cupon.id;

        select p.nombre into v_plan_nombre
          from public.planes p
         where p.id = v_cupon.plan_id;

        return v_result || jsonb_build_object(
            'motivo', 'canjeado',
            'dias_agregados', 30,
            'monto_agregado', 0,
            'plan_nombre', v_plan_nombre
        );
    end if;

    -- Compatibilidad con PROMO-...: conserva el comportamiento aditivo.
    update public.cupones_prepago
       set usos_restantes = usos_restantes - 1,
           activo = case when usos_restantes - 1 <= 0 then false else activo end
     where id = v_cupon.id;

    v_plan_id := coalesce(v_cupon.plan_id, v_susc.plan_id);

    update public.suscripciones
       set saldo_disponible = saldo_disponible + v_cupon.monto_saldo,
           estado = 'activo',
           plan_id = coalesce(v_plan_id, plan_id),
           fecha_inicio = coalesce(fecha_inicio, timezone('utc'::text, now())),
           fecha_visible_hasta = greatest(
               coalesce(fecha_visible_hasta, fecha_vencimiento, timezone('utc'::text, now())),
               timezone('utc'::text, now())
           ) + (v_cupon.dias_duracion || ' days')::interval,
           fecha_vencimiento = greatest(
               coalesce(fecha_vencimiento, timezone('utc'::text, now())),
               timezone('utc'::text, now())
           ) + (v_cupon.dias_duracion || ' days')::interval,
           actualizado_en = timezone('utc'::text, now())
     where negocio_id = v_negocio
     returning * into v_susc;

    select p.nombre into v_plan_nombre
      from public.planes p
     where p.id = v_susc.plan_id;

    update public.negocios n
       set plan_codigo = (select p.codigo from public.planes p where p.id = v_susc.plan_id),
           plan_pro = coalesce((select p.libera_landing from public.planes p where p.id = v_susc.plan_id), false),
           actualizado_en = timezone('utc'::text, now())
     where n.id = v_negocio;

    return jsonb_build_object(
        'ok', true,
        'motivo', 'canjeado',
        'dias_agregados', v_cupon.dias_duracion,
        'monto_agregado', v_cupon.monto_saldo,
        'saldo_disponible', v_susc.saldo_disponible,
        'fecha_vencimiento', v_susc.fecha_vencimiento,
        'fecha_visible_hasta', v_susc.fecha_visible_hasta,
        'plan_id', v_susc.plan_id,
        'plan_nombre', v_plan_nombre
    );
end;
$function$;

CREATE OR REPLACE FUNCTION public.iniciar_prueba_pro(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$

declare

v_uid uuid := auth.uid();

v_negocio uuid;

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

return public.iniciar_prueba_pro_interno(v_negocio, 'manual');

end;

$function$;

CREATE OR REPLACE FUNCTION public.terminar_prueba_pro(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$

declare

v_uid uuid := auth.uid();

v_negocio uuid;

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

if not public.es_prueba_pro_activa(v_negocio) then

return jsonb_build_object('ok', false, 'motivo', 'sin_prueba');

end if;

update public.suscripciones s

set pro_trial_hasta = timezone('utc'::text, now())

where s.negocio_id = v_negocio

and s.pro_trial_hasta > timezone('utc'::text, now());

perform public.pro_cerrar_prueba_pro(v_negocio);

insert into public.audit_log (

actor_user_id, actor_email, accion, entidad, entidad_id, detalle

) values (

v_uid,

(select email from auth.users where id = v_uid),

'pro_trial_terminado',

'suscripcion',

v_negocio::text,

jsonb_build_object('origen', 'manual')

);

return jsonb_build_object(

'ok', true,

'pro_trial_hasta', timezone('utc'::text, now())

);

end;

$function$;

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
comment on function public.canjear_cupon_prepago(text, uuid) is
    'P1.11-D3: canje del cupón en el negocio activo o fallback histórico.';

comment on function public.iniciar_prueba_pro(uuid) is
    'P1.11-D3: inicio de prueba Pro en el negocio activo o fallback histórico.';

comment on function public.terminar_prueba_pro(uuid) is
    'P1.11-D3: fin de prueba Pro en el negocio activo o fallback histórico.';

comment on function public.mis_productos_pausados(uuid) is
    'P1.11-D3: productos pausados del negocio activo o fallback histórico.';

comment on function public.reactivar_producto_pausado(uuid, uuid, uuid) is
    'P1.11-D3: reactivación en el negocio activo; conserva p_pausar.';

revoke all on function public.canjear_cupon_prepago(text, uuid) from public, anon;
grant execute on function public.canjear_cupon_prepago(text, uuid) to authenticated, service_role;

revoke all on function public.iniciar_prueba_pro(uuid) from public, anon;
grant execute on function public.iniciar_prueba_pro(uuid) to authenticated, service_role;

revoke all on function public.terminar_prueba_pro(uuid) from public, anon;
grant execute on function public.terminar_prueba_pro(uuid) to authenticated, service_role;

revoke all on function public.mis_productos_pausados(uuid) from public, anon;
grant execute on function public.mis_productos_pausados(uuid) to authenticated, service_role;

revoke all on function public.reactivar_producto_pausado(uuid, uuid, uuid) from public, anon;
grant execute on function public.reactivar_producto_pausado(uuid, uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
