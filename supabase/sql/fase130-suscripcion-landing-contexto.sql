-- ============================================================================
-- P1.11-D2 · SUSCRIPCIÓN Y LANDING CON CONTEXTO DE NEGOCIO
-- ============================================================================
-- Agrega p_negocio_id (default null) al final de las tres RPC y delega en
-- public.f4_negocio_del_usuario(p_negocio_id). Las firmas viejas se eliminan
-- para evitar sobrecargas ambiguas en PostgREST.
--
-- No toca tablas, RLS, gastos, caja, balance ni syncEngine.
-- ============================================================================

begin;

drop function if exists public.mi_suscripcion();
drop function if exists public.mi_landing_propia();
drop function if exists public.guardar_mi_landing(jsonb);
CREATE OR REPLACE FUNCTION public.mi_suscripcion(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$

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

v_negocio := public.f4_negocio_del_usuario(p_negocio_id);

if v_negocio is null then

return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');

end if;

select n.nombre_negocio into v_nombre

from public.negocios n

where n.id = v_negocio;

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

$function$;

CREATE OR REPLACE FUNCTION public.guardar_mi_landing(p_config jsonb, p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$

declare

v_uid uuid := auth.uid();

v_negocio uuid;

v_plan public.planes%rowtype;

v_plan_pro public.planes%rowtype;

v_publicar boolean;

v_tema text;

v_tema_variante integer;

v_diseno text;

v_url_turnos text;

v_destacados jsonb;

v_comentarios jsonb;

v_galeria jsonb;

v_tipos jsonb;

v_faqs jsonb;

v_publicada boolean;

v_es_lifetime boolean;

v_es_prueba boolean;

v_libera boolean;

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

if p_config is null or jsonb_typeof(p_config) <> 'object' then

return jsonb_build_object('ok', false, 'motivo', 'config_invalida');

end if;

perform public.f4_asegurar_suscripcion(v_negocio);

v_es_prueba := public.es_prueba_pro_activa(v_negocio);

select coalesce(s.es_lifetime, false)

into v_es_lifetime

from public.suscripciones s

where s.negocio_id = v_negocio

limit 1;

select p.* into v_plan

from public.suscripciones s

join public.planes p on p.id = s.plan_id

where s.negocio_id = v_negocio

limit 1;

if v_es_prueba then

select p.* into v_plan_pro

from public.planes p

where p.codigo = 'pro'

limit 1;

if v_plan_pro.id is not null then

v_plan := v_plan_pro;

end if;

end if;

v_libera := v_es_lifetime

or v_es_prueba

or coalesce(v_plan.libera_landing, false);

v_publicar := coalesce((p_config->>'publicar')::boolean, false);

if v_publicar and not v_libera then

return jsonb_build_object('ok', false, 'motivo', 'plan_requerido');

end if;

v_tema := coalesce(nullif(btrim(p_config->>'tema'), ''), 'libreta');

v_tema_variante := greatest(

0,

least(

2,

coalesce(nullif(btrim(p_config->>'tema_variante'), '')::integer, 0)

)

);

v_diseno := coalesce(nullif(btrim(p_config->>'diseno'), ''), 'clasico');

v_url_turnos := nullif(

left(btrim(coalesce(p_config->>'url_turnos', '')), 500),

''

);

if v_url_turnos is not null

and v_url_turnos !~* '^https://[^[:space:]<>"]+$' then

return jsonb_build_object('ok', false, 'motivo', 'url_invalida');

end if;

if not v_es_lifetime

and v_publicar

and jsonb_typeof(v_plan.temas_landing) = 'array'

and not (v_plan.temas_landing ? v_tema) then

return jsonb_build_object('ok', false, 'motivo', 'tema_no_permitido');

end if;

if not v_es_lifetime

and v_publicar

and jsonb_typeof(v_plan.disenos_landing) = 'array'

and not (v_plan.disenos_landing ? v_diseno) then

return jsonb_build_object('ok', false, 'motivo', 'diseno_no_permitido');

end if;

v_destacados := coalesce(p_config->'destacados', '[]'::jsonb);

if jsonb_typeof(v_destacados) <> 'array' then

v_destacados := '[]'::jsonb;

end if;

v_destacados := (

select coalesce(jsonb_agg(id), '[]'::jsonb)

from (

select distinct value #>> '{}' as id

from jsonb_array_elements(v_destacados)

where value #>> '{}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

limit 6

) seleccion

);

v_comentarios := case

when jsonb_typeof(p_config->'comentarios') = 'array' then (

select coalesce(jsonb_agg(value), '[]'::jsonb)

from (

select value

from jsonb_array_elements(p_config->'comentarios')

limit 3

) comentarios

)

else '[]'::jsonb

end;

v_galeria := case

when jsonb_typeof(p_config->'galeria') = 'array' then (

select coalesce(jsonb_agg(value), '[]'::jsonb)

from (

select value

from jsonb_array_elements(p_config->'galeria')

limit 6

) galeria

)

else '[]'::jsonb

end;

v_tipos := case

when jsonb_typeof(p_config->'tipos_consulta') = 'array' then (

select coalesce(jsonb_agg(value), '[]'::jsonb)

from (

select value

from jsonb_array_elements(p_config->'tipos_consulta')

limit 8

) tipos

)

else '[]'::jsonb

end;

v_faqs := case

when jsonb_typeof(p_config->'preguntas_frecuentes') = 'array' then (

select coalesce(

jsonb_agg(

jsonb_build_object(

'pregunta', left(btrim(coalesce(value->>'pregunta', '')), 160),

'respuesta', left(btrim(coalesce(value->>'respuesta', '')), 600)

)

),

'[]'::jsonb

)

from (

select value

from jsonb_array_elements(p_config->'preguntas_frecuentes')

where btrim(coalesce(value->>'pregunta', '')) <> ''

and btrim(coalesce(value->>'respuesta', '')) <> ''

limit 6

) preguntas

)

else '[]'::jsonb

end;

update public.negocios n

set landing_tema = v_tema,

landing_tema_variante = v_tema_variante,

landing_modo = case

when p_config->>'modo' in ('dia', 'noche') then p_config->>'modo'

else n.landing_modo

end,

landing_diseno = v_diseno,

landing_url_turnos = v_url_turnos,

landing_portada_url = nullif(left(btrim(coalesce(p_config->>'portada_url', '')), 1200000), ''),

landing_portada_movil_url = nullif(left(btrim(coalesce(p_config->>'portada_movil_url', '')), 1200000), ''),

landing_descripcion = nullif(left(btrim(coalesce(p_config->>'descripcion', '')), 600), ''),

landing_horarios = nullif(left(btrim(coalesce(p_config->>'horarios', '')), 300), ''),

landing_direccion = nullif(left(btrim(coalesce(p_config->>'direccion', '')), 300), ''),

landing_mapa_url = nullif(left(btrim(coalesce(p_config->>'mapa_url', '')), 1000), ''),

landing_formas_pago = nullif(left(btrim(coalesce(p_config->>'formas_pago', '')), 200), ''),

landing_envios = nullif(left(btrim(coalesce(p_config->>'envios', '')), 200), ''),

landing_whatsapp = nullif(left(btrim(coalesce(p_config->>'whatsapp', '')), 40), ''),

landing_instagram = nullif(left(btrim(coalesce(p_config->>'instagram', '')), 200), ''),

landing_facebook = nullif(left(btrim(coalesce(p_config->>'facebook', '')), 200), ''),

landing_tiktok = nullif(left(btrim(coalesce(p_config->>'tiktok', '')), 200), ''),

landing_video_url = nullif(left(btrim(coalesce(p_config->>'video_url', '')), 1000), ''),

landing_destacados = v_destacados,

landing_mostrar_resenas = coalesce((p_config->>'mostrar_resenas')::boolean, false),

landing_google_resenas_url = nullif(left(btrim(coalesce(p_config->>'google_resenas_url', '')), 1000), ''),

landing_comentarios = v_comentarios,

landing_mostrar_galeria = coalesce((p_config->>'mostrar_galeria')::boolean, false),

landing_galeria = v_galeria,

landing_mostrar_consulta = coalesce((p_config->>'mostrar_consulta')::boolean, false),

landing_tipos_consulta = v_tipos,

landing_preguntas_frecuentes = v_faqs,

landing_publicada_previa = case

when v_publicar and v_libera

then true

else coalesce(n.landing_publicada_previa, false)

end,

landing_publicada = case

when v_publicar and v_libera then true

when not v_libera then false

else n.landing_publicada

end,

actualizado_en = timezone('utc'::text, now())

where n.id = v_negocio

returning n.landing_publicada into v_publicada;

return jsonb_build_object(

'ok', true,

'negocio_id', v_negocio,

'plan_pro', v_libera,

'es_lifetime', v_es_lifetime,

'es_prueba_pro', v_es_prueba,

'landing_publicada', coalesce(v_publicada, false)

);

exception
    when sqlstate '42501' then
        raise;
    when others then

return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);

end;

$function$;

CREATE OR REPLACE FUNCTION public.mi_landing_propia(p_negocio_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$

declare

v_uid uuid := auth.uid();

v_negocio uuid;

v_fila public.negocios%rowtype;

v_plan public.planes%rowtype;

v_plan_pro public.planes%rowtype;

v_es_lifetime boolean;

v_es_prueba boolean;

begin

if v_uid is null then

return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');

end if;

v_negocio := public.f4_negocio_del_usuario(p_negocio_id);

if v_negocio is null then

return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');

end if;

select * into v_fila from public.negocios n where n.id = v_negocio;

if not found then

return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');

end if;

perform public.f4_asegurar_suscripcion(v_negocio);

v_es_prueba := public.es_prueba_pro_activa(v_negocio);

select coalesce(s.es_lifetime, false)

into v_es_lifetime

from public.suscripciones s

where s.negocio_id = v_negocio

limit 1;

select p.* into v_plan

from public.suscripciones s

join public.planes p on p.id = s.plan_id

where s.negocio_id = v_negocio

limit 1;

if v_es_prueba then

select p.* into v_plan_pro

from public.planes p

where p.codigo = 'pro'

limit 1;

end if;

return jsonb_build_object(

'ok', true,

'negocio_id', v_fila.id,

'nombre_negocio', v_fila.nombre_negocio,

'slug', v_fila.slug,

'telefono', v_fila.telefono,

'logo_url', v_fila.logo_url,

'plan_codigo', case

when v_es_lifetime then 'premium'

when v_es_prueba then 'pro'

else coalesce(v_plan.codigo, v_fila.plan_codigo, 'freemium')

end,

'plan_nombre', case

when v_es_lifetime then 'Founder'

when v_es_prueba then 'Pro (prueba)'

else coalesce(v_plan.nombre, 'Freemium')

end,

'plan_pro', (v_es_lifetime or v_es_prueba or coalesce(v_plan.libera_landing, false)),

'libera_landing', (v_es_lifetime or v_es_prueba or coalesce(v_plan.libera_landing, false)),

'es_prueba_pro', v_es_prueba,

'temas_landing', case

when v_es_lifetime then

'["libreta","noir","tinta","rose","bosque","pizarra","cobalto","lavanda","violeta","durazno","fucsia","turquesa"]'::jsonb

when v_es_prueba then

coalesce(v_plan_pro.temas_landing, v_plan.temas_landing, '["libreta"]'::jsonb)

else coalesce(v_plan.temas_landing, '["libreta"]'::jsonb)

end,

'disenos_landing', case

when v_es_lifetime then

'["clasico","editorial","vidriera","tienda","web","profesionales","turnos","inmobiliaria"]'::jsonb

when v_es_prueba then

coalesce(v_plan_pro.disenos_landing, v_plan.disenos_landing, '["clasico"]'::jsonb)

else coalesce(v_plan.disenos_landing, '["clasico"]'::jsonb)

end,

'es_lifetime', v_es_lifetime,

'landing_publicada', (v_es_lifetime or coalesce(v_fila.landing_publicada, false)),

'landing', jsonb_build_object(

'tema', coalesce(v_fila.landing_tema, 'libreta'),

'tema_variante', coalesce(v_fila.landing_tema_variante, 0),

'modo', coalesce(v_fila.landing_modo, v_fila.modo_catalogo, 'dia'),

'diseno', coalesce(v_fila.landing_diseno, 'clasico'),

'portada_url', v_fila.landing_portada_url,

'portada_movil_url', v_fila.landing_portada_movil_url,

'descripcion', v_fila.landing_descripcion,

'horarios', v_fila.landing_horarios,

'url_turnos', v_fila.landing_url_turnos,

'direccion', v_fila.landing_direccion,

'mapa_url', v_fila.landing_mapa_url,

'formas_pago', v_fila.landing_formas_pago,

'envios', v_fila.landing_envios,

'whatsapp', v_fila.landing_whatsapp,

'instagram', v_fila.landing_instagram,

'facebook', v_fila.landing_facebook,

'tiktok', v_fila.landing_tiktok,

'video_url', v_fila.landing_video_url,

'destacados', (

select coalesce(jsonb_agg(value), '[]'::jsonb)

from (

select value

from jsonb_array_elements(

coalesce(v_fila.landing_destacados, '[]'::jsonb)

)

limit 6

) destacados

),

'mostrar_resenas', coalesce(v_fila.landing_mostrar_resenas, false),

'google_resenas_url', v_fila.landing_google_resenas_url,

'comentarios', coalesce(v_fila.landing_comentarios, '[]'::jsonb),

'mostrar_galeria', coalesce(v_fila.landing_mostrar_galeria, false),

'galeria', coalesce(v_fila.landing_galeria, '[]'::jsonb),

'mostrar_consulta', coalesce(v_fila.landing_mostrar_consulta, false),

'tipos_consulta', coalesce(v_fila.landing_tipos_consulta, '[]'::jsonb),

'preguntas_frecuentes', coalesce(v_fila.landing_preguntas_frecuentes, '[]'::jsonb)

)

);

end;

$function$;
comment on function public.mi_suscripcion(uuid) is
    'P1.11-D2: suscripción del negocio activo o fallback histórico.';

comment on function public.mi_landing_propia(uuid) is
    'P1.11-D2: landing del negocio activo o fallback histórico.';

comment on function public.guardar_mi_landing(jsonb, uuid) is
    'P1.11-D2: guarda la landing del negocio activo, validando membresía.';

revoke all on function public.mi_suscripcion(uuid) from public, anon;
grant execute on function public.mi_suscripcion(uuid) to authenticated, service_role;

revoke all on function public.mi_landing_propia(uuid) from public, anon;
grant execute on function public.mi_landing_propia(uuid) to authenticated, service_role;

revoke all on function public.guardar_mi_landing(jsonb, uuid) from public, anon;
grant execute on function public.guardar_mi_landing(jsonb, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
