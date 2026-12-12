-- ============================================================================
-- P1.4 · LANDING PÚBLICA: NO SERVIR UN PLAN VENCIDO
-- ============================================================================
-- Contexto:
--   `landing_publica()` sólo miraba `plan_pro`/`landing_publicada`. Si el plan
--   Pro vencía sin cancelación/reembolso, la landing seguía online.
--
-- Solución:
--   Mismo criterio que el trigger de publicación:
--     * Founder (es_lifetime), o
--     * prueba Pro activa, o
--     * plan que libera landing y suscripción vigente.
--   Si no se cumple, devuelve 'no_publicada'.
--
-- No despublica ni modifica datos: sólo bloquea la lectura pública. La landing
-- vuelve sola cuando el plan se renueva.
--
-- No toca gastos, caja, balance, syncEngine, catálogo ni P0/P1.1–P1.3.
-- ============================================================================

begin;

create or replace function public.landing_publica(p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_fila        public.negocios%rowtype;
    v_libera      boolean;
    v_es_lifetime boolean;
    v_vigente     boolean;
    v_es_prueba   boolean;
    v_productos   jsonb;
begin
    if p_slug is null or length(btrim(p_slug)) = 0 then
        return jsonb_build_object('ok', false, 'motivo', 'slug_invalido');
    end if;

    select * into v_fila
      from public.negocios n
     where n.slug = lower(btrim(p_slug))
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select coalesce(s.es_lifetime, false),
           coalesce(p.libera_landing, false),
           (s.fecha_vencimiento is null
            or s.fecha_vencimiento >= timezone('utc'::text, now()))
      into v_es_lifetime, v_libera, v_vigente
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where s.negocio_id = v_fila.id
     limit 1;

    v_es_prueba := public.es_prueba_pro_activa(v_fila.id);

    -- P1.4: un plan vencido no sirve la landing, aunque el flag haya quedado
    -- en true. La prueba activa y Founder no dependen de la fecha.
    if not coalesce(v_fila.landing_publicada, false)
       or not (
           coalesce(v_es_lifetime, false)
           or coalesce(v_es_prueba, false)
           or (coalesce(v_libera, false) and coalesce(v_vigente, false))
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_publicada');
    end if;

    select coalesce(jsonb_agg(to_jsonb(prod) order by prod.orden), '[]'::jsonb)
      into v_productos
      from (
          select p.id,
                 p.nombre,
                 p.slug,
                 p.categoria,
                 p.descripcion,
                 p.precio_venta,
                 p.precio_oferta,
                 p.precio_cuotas,
                 p.cantidad_cuotas,
                 p.imagen_url,
                 (pos.ord) as orden
            from jsonb_array_elements_text(coalesce(v_fila.landing_destacados, '[]'::jsonb)) with ordinality as pos(id, ord)
            join public.productos p on p.id = pos.id::uuid
           where p.negocio_id = v_fila.id
             and p.stock_actual > 0
             and coalesce(p.oculto, false) = false
           order by pos.ord
           limit 6
      ) prod;

    return jsonb_build_object(
        'ok', true,
        'landing', jsonb_build_object(
            'negocio_id', v_fila.id,
            'nombre_negocio', v_fila.nombre_negocio,
            'slug', v_fila.slug,
            'telefono', v_fila.telefono,
            'logo_url', v_fila.logo_url,
            'instagram_url', v_fila.instagram_url,
            'tema', coalesce(v_fila.landing_tema, 'libreta'),
            'tema_variante', coalesce(v_fila.landing_tema_variante, 0),
            'diseno', coalesce(v_fila.landing_diseno, 'clasico'),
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
            'portada_url', v_fila.landing_portada_url,
            'portada_movil_url', v_fila.landing_portada_movil_url,
            'catalogo_url', '/catalogo/' || v_fila.slug,
            'modo', coalesce(v_fila.landing_modo, v_fila.modo_catalogo, 'dia'),
            'mostrar_resenas', coalesce(v_fila.landing_mostrar_resenas, false),
            'google_resenas_url', v_fila.landing_google_resenas_url,
            'comentarios', coalesce(v_fila.landing_comentarios, '[]'::jsonb),
            'mostrar_galeria', coalesce(v_fila.landing_mostrar_galeria, false),
            'galeria', coalesce(v_fila.landing_galeria, '[]'::jsonb),
            'mostrar_consulta', coalesce(v_fila.landing_mostrar_consulta, false),
            'tipos_consulta', coalesce(v_fila.landing_tipos_consulta, '[]'::jsonb),
            'preguntas_frecuentes', coalesce(v_fila.landing_preguntas_frecuentes, '[]'::jsonb),
            'productos', v_productos
        )
    );
end;
$fn$;

revoke all on function public.landing_publica(text) from public;
grant execute on function public.landing_publica(text) to anon, authenticated;

comment on function public.landing_publica(text) is
    'P1.4: sólo sirve la landing si Founder/prueba Pro están activos o el plan con landing está vigente.';

notify pgrst, 'reload schema';

commit;
