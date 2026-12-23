-- ============================================================================
-- Fase 157 · Aviso editable de catálogo público
-- ============================================================================
-- Agrega dos columnas a public.negocios para que la dueña pueda publicar un
-- aviso breve y de alto contraste arriba del catálogo público
-- (/catalogo/[slug]):
--   * landing_aviso_catalogo: texto plano, tope 300 caracteres, sin HTML.
--   * landing_aviso_catalogo_activo: booleano, desactivado por defecto.
--
-- Se expone al público a través de public.catalogo_negocio_json y se guarda
-- con public.guardar_mi_landing. No toca gastos, caja, balance, syncEngine ni
-- ninguna otra tabla. Idempotente.
--
-- ============================================================================

begin;

alter table public.negocios
  add column if not exists landing_aviso_catalogo text;

alter table public.negocios
  add column if not exists landing_aviso_catalogo_activo boolean not null default false;

comment on column public.negocios.landing_aviso_catalogo is
    'Fase 157: aviso breve y de alto contraste del catálogo público (solo texto plano, max 300).';

comment on column public.negocios.landing_aviso_catalogo_activo is
    'Fase 157: true para mostrar el aviso de catalogo_publico; false por defecto.';

-- El JSON público del negocio gana los campos de aviso.
create or replace function public.catalogo_negocio_json(p_negocio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio      public.negocios%rowtype;
    v_tel_perfil   text;
    v_logo_url     text;
    v_tel_usuarios text;
begin
    select * into v_negocio
      from public.negocios n
     where n.id = p_negocio_id;

    if not found then
        return null;
    end if;

    select p.telefono, p.foto_url
      into v_tel_perfil, v_logo_url
      from public.profiles p
     where p.id = v_negocio.dueno_id;

    select u.telefono
      into v_tel_usuarios
      from public.usuarios u
     where u.user_id = v_negocio.dueno_id
     order by u.creado_en, u.id
     limit 1;

    return jsonb_build_object(
        'id',             v_negocio.id,
        'nombre_negocio', v_negocio.nombre_negocio,
        'slug',           v_negocio.slug,
        'telefono',       coalesce(v_negocio.telefono, v_tel_perfil, v_tel_usuarios),
        'logo_url',       coalesce(v_negocio.logo_url, v_logo_url),
        'tema_catalogo',  coalesce(v_negocio.tema_catalogo, 'libreta'),
        'modo_catalogo',  coalesce(v_negocio.modo_catalogo, 'dia'),
        'instagram_url',  v_negocio.instagram_url,
        'moneda',         coalesce(v_negocio.moneda, 'ARS'),
        'envios_texto',   coalesce(
            nullif(btrim(v_negocio.envios_texto), ''),
            'Envíos a domicilio en zona de Alta Gracia'
        ),
        'aviso_catalogo',           coalesce(nullif(btrim(v_negocio.landing_aviso_catalogo), ''), null),
        'aviso_catalogo_activo',    coalesce(v_negocio.landing_aviso_catalogo_activo, false)
    );
end;
$fn$;

revoke all on function public.catalogo_negocio_json(uuid) from public;
grant execute on function public.catalogo_negocio_json(uuid) to anon, authenticated;

-- guardar_mi_landing acepta y persiste los nuevos campos de aviso.
create or replace function public.guardar_mi_landing(
    p_config jsonb,
    p_negocio_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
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
    v_aviso_catalogo text;
    v_aviso_catalogo_activo boolean;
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

    v_comentarios := coalesce(p_config->'comentarios', '[]'::jsonb);

    if jsonb_typeof(v_comentarios) <> 'array' then
        v_comentarios := '[]'::jsonb;
    end if;

    v_galeria := coalesce(p_config->'galeria', '[]'::jsonb);

    if jsonb_typeof(v_galeria) <> 'array' then
        v_galeria := '[]'::jsonb;
    end if;

    v_tipos := coalesce(p_config->'tipos_consulta', '[]'::jsonb);

    if jsonb_typeof(v_tipos) <> 'array' then
        v_tipos := '[]'::jsonb;
    end if;

    v_faqs := coalesce(p_config->'preguntas_frecuentes', '[]'::jsonb);

    if jsonb_typeof(v_faqs) <> 'array' then
        v_faqs := '[]'::jsonb;
    end if;

    -- Nuevos campos de aviso de catálogo: texto plano con tope 300.
    v_aviso_catalogo := nullif(
        left(btrim(coalesce(p_config->>'aviso_catalogo', '')), 300),
        ''
    );

    v_aviso_catalogo_activo := coalesce(
        (p_config->>'aviso_catalogo_activo')::boolean,
        false
    );

    -- Si el texto queda vacío tras trim, el aviso no se considera activo.
    if v_aviso_catalogo is null or v_aviso_catalogo = '' then
        v_aviso_catalogo_activo := false;
    end if;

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
           landing_aviso_catalogo = v_aviso_catalogo,
           landing_aviso_catalogo_activo = v_aviso_catalogo_activo,
           actualizado_en = timezone('utc'::text, now())
     where n.id = v_negocio
     returning n.landing_publicada into v_publicada;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'plan_pro', v_libera,
        'es_lifetime', v_es_lifetime,
        'es_prueba_pro', v_es_prueba,
        'landing_publicada', v_publicada,
        'aviso_catalogo', v_aviso_catalogo,
        'aviso_catalogo_activo', v_aviso_catalogo_activo
    );

exception when others then
    return jsonb_build_object('ok', false, 'motivo', 'error', 'detalle', sqlerrm);
end;
$function$;

revoke all on function public.guardar_mi_landing(jsonb, uuid) from public, anon;
grant execute on function public.guardar_mi_landing(jsonb, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
