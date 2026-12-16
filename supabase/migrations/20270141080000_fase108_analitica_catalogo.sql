-- ============================================================================
-- Fase 108 · Analítica anónima del catálogo (tiempo, guardados, compartidos)
--
-- Extiende Fase 83 / Fase 60 sin editar sus migraciones históricas:
--   * catalogo_trafico_diario: tiempo, guardados y compartidos.
--   * producto_vistas_diarias: guardados, compartidos y WhatsApp por producto.
--   * catalogo_trafico_horario: visitas/sesiones por hora.
--   * registrar_evento_catalogo(..., p_segundos): evento 'tiempo' 1..1800.
--   * registrar_favorito_publico: suma guardados diarios cuando corresponde.
--   * lecturas de la dueña, global set-based y ficha por negocio.
--   * retención 400 días (diario/producto) y 180 días (horario).
--
-- Privacidad: sin IP, cookies, user-agent, user id ni fingerprint. La hora la
-- pone el servidor. Idempotente y aditiva.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Columnas nuevas
-- ----------------------------------------------------------------------------
alter table public.catalogo_trafico_diario
    add column if not exists sesiones_tiempo integer not null default 0,
    add column if not exists segundos_total  bigint  not null default 0,
    add column if not exists guardados       integer not null default 0,
    add column if not exists compartidos     integer not null default 0;

alter table public.producto_vistas_diarias
    add column if not exists guardados      integer not null default 0,
    add column if not exists compartidos    integer not null default 0,
    add column if not exists clics_whatsapp integer not null default 0;

-- Compatibilidad: los compartires históricos ya estaban en clics_compartir.
update public.catalogo_trafico_diario
   set compartidos = clics_compartir
 where compartidos = 0
   and clics_compartir > 0;

-- ----------------------------------------------------------------------------
-- 2. Contadores por hora (una fila por negocio/hora)
-- ----------------------------------------------------------------------------
create table if not exists public.catalogo_trafico_horario (
    negocio_id     uuid not null references public.negocios(id) on delete cascade,
    hora           timestamptz not null,
    visitas        integer not null default 0,
    sesiones       integer not null default 0,
    actualizado_en timestamptz not null default now(),
    primary key (negocio_id, hora)
);

create index if not exists idx_trafico_horario_hora
    on public.catalogo_trafico_horario (hora desc);

create index if not exists idx_trafico_horario_negocio
    on public.catalogo_trafico_horario (negocio_id, hora desc);

alter table public.catalogo_trafico_horario enable row level security;

revoke all on table public.catalogo_trafico_horario from public;
revoke all on table public.catalogo_trafico_horario from anon, authenticated;

comment on table public.catalogo_trafico_horario is
    'Fase 108: visitas/sesiones por hora del catálogo, agregadas y anónimas.';

-- ----------------------------------------------------------------------------
-- 3. Registro público con tiempo
--    Se mantiene la versión de 3 argumentos de Fase 83 para clientes viejos;
--    el cliente nuevo usa la versión de 4 argumentos.
-- ----------------------------------------------------------------------------
create or replace function public.registrar_evento_catalogo(
    p_slug        text,
    p_evento      text,
    p_producto_id uuid default null,
    p_segundos    integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio  uuid;
    v_evento   text := lower(btrim(coalesce(p_evento, '')));
    v_producto uuid;
    v_segundos integer := coalesce(p_segundos, 0);
    v_visita   integer;
    v_vista    integer;
    v_whats    integer;
    v_comp     integer;
    v_guardado integer;
begin
    if v_evento not in (
        'visita', 'vista', 'click_whatsapp', 'click_compartir', 'tiempo'
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'evento_invalido');
    end if;

    select n.id
      into v_negocio
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    -- Tiempo: una escritura por sesión, entre 1 segundo y 30 minutos.
    if v_evento = 'tiempo' then
        if v_segundos < 1 or v_segundos > 1800 then
            return jsonb_build_object('ok', false, 'motivo', 'segundos_invalidos');
        end if;

        insert into public.catalogo_trafico_diario
            (negocio_id, dia, sesiones_tiempo, segundos_total, actualizado_en)
        values
            (v_negocio, current_date, 1, v_segundos, now())
        on conflict (negocio_id, dia) do update
            set sesiones_tiempo = least(
                    public.catalogo_trafico_diario.sesiones_tiempo + 1,
                    1000000
                ),
                segundos_total = least(
                    public.catalogo_trafico_diario.segundos_total + v_segundos,
                    1000000000
                ),
                actualizado_en = now();

        return jsonb_build_object('ok', true);
    end if;

    -- Producto: sólo si pertenece al negocio y está publicado.
    if p_producto_id is not null then
        if not exists (
            select 1
              from public.productos p
             where p.id = p_producto_id
               and p.negocio_id = v_negocio
               and p.activo = true
               and p.stock_actual > 0
               and not (
                   coalesce(p.oculto, false)
                   and (p.oculto_hasta is null or p.oculto_hasta > current_date)
               )
        ) then
            return jsonb_build_object('ok', false, 'motivo', 'no_publico');
        end if;
        v_producto := p_producto_id;
    end if;

    if v_evento = 'vista' and v_producto is null then
        return jsonb_build_object('ok', false, 'motivo', 'producto_requerido');
    end if;

    v_visita   := (v_evento = 'visita')::int;
    v_vista    := (v_evento = 'vista')::int;
    v_whats    := (v_evento = 'click_whatsapp')::int;
    v_comp     := (v_evento = 'click_compartir')::int;
    v_guardado := 0;

    -- Atribución por producto para vistas, WhatsApp y compartir.
    if v_producto is not null then
        insert into public.producto_vistas_diarias
            (producto_id, negocio_id, dia, vistas, guardados, compartidos,
             clics_whatsapp, ultima_vez)
        values
            (v_producto, v_negocio, current_date, v_vista, v_guardado, v_comp,
             v_whats, now())
        on conflict (producto_id, dia) do update
            set vistas         = least(
                    public.producto_vistas_diarias.vistas + v_vista,
                    1000000
                ),
                compartidos    = least(
                    public.producto_vistas_diarias.compartidos + v_comp,
                    1000000
                ),
                clics_whatsapp = least(
                    public.producto_vistas_diarias.clics_whatsapp + v_whats,
                    1000000
                ),
                ultima_vez     = now();
    end if;

    insert into public.catalogo_trafico_diario
        (negocio_id, dia, visitas, vistas_producto, clics_whatsapp,
         clics_compartir, compartidos, actualizado_en)
    values
        (v_negocio, current_date, v_visita, v_vista, v_whats, v_comp, v_comp,
         now())
    on conflict (negocio_id, dia) do update
        set visitas         = least(
                public.catalogo_trafico_diario.visitas + v_visita,
                1000000
            ),
            vistas_producto = least(
                public.catalogo_trafico_diario.vistas_producto + v_vista,
                1000000
            ),
            clics_whatsapp  = least(
                public.catalogo_trafico_diario.clics_whatsapp + v_whats,
                1000000
            ),
            clics_compartir = least(
                public.catalogo_trafico_diario.clics_compartir + v_comp,
                1000000
            ),
            compartidos     = least(
                public.catalogo_trafico_diario.compartidos + v_comp,
                1000000
            ),
            actualizado_en  = now();

    -- Distribución horaria: sólo la visita (deduplicada por sesión).
    if v_evento = 'visita' then
        insert into public.catalogo_trafico_horario
            (negocio_id, hora, visitas, sesiones, actualizado_en)
        values
            (v_negocio, date_trunc('hour', now()), 1, 1, now())
        on conflict (negocio_id, hora) do update
            set visitas        = least(
                    public.catalogo_trafico_horario.visitas + 1,
                    1000000
                ),
                sesiones       = least(
                    public.catalogo_trafico_horario.sesiones + 1,
                    1000000
                ),
                actualizado_en = now();
    end if;

    return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.registrar_evento_catalogo(text, text, uuid, integer) from public;
grant execute on function public.registrar_evento_catalogo(text, text, uuid, integer) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4. Favoritos: sumar guardados diarios sólo cuando el incremento se acepta
-- ----------------------------------------------------------------------------
create or replace function public.registrar_favorito_publico(
    p_slug        text,
    p_producto_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio   uuid;
    v_total     integer;
    v_incremento integer;
begin
    select n.id
      into v_negocio
      from public.negocios n
     where n.slug is not null
       and lower(btrim(n.slug)) = lower(btrim(coalesce(p_slug, '')))
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if not exists (
        select 1
          from public.productos p
         where p.id = p_producto_id
           and p.negocio_id = v_negocio
           and p.activo = true
           and p.stock_actual > 0
           and not (
               coalesce(p.oculto, false)
               and (p.oculto_hasta is null or p.oculto_hasta > current_date)
           )
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'no_publico');
    end if;

    -- El INSERT/UPDATE con RETURNING devuelve 0 filas si el freno de 3 s
    -- rechaza el incremento. Así el guardado diario no se infla.
    with intento as (
        insert into public.favoritos_producto
            (producto_id, negocio_id, total, actualizado_en, ultimo_incremento)
        values
            (p_producto_id, v_negocio, 1, now(), now())
        on conflict (producto_id) do update
            set total             = public.favoritos_producto.total + 1,
                actualizado_en    = now(),
                ultimo_incremento = now()
            where public.favoritos_producto.ultimo_incremento is null
               or public.favoritos_producto.ultimo_incremento < now() - interval '3 seconds'
        returning 1
    )
    select count(*)::int into v_incremento from intento;

    if v_incremento > 0 then
        insert into public.producto_vistas_diarias
            (producto_id, negocio_id, dia, guardados, ultima_vez)
        values
            (p_producto_id, v_negocio, current_date, 1, now())
        on conflict (producto_id, dia) do update
            set guardados = least(
                    public.producto_vistas_diarias.guardados + 1,
                    1000000
                ),
                ultima_vez = now();

        insert into public.catalogo_trafico_diario
            (negocio_id, dia, guardados, actualizado_en)
        values
            (v_negocio, current_date, 1, now())
        on conflict (negocio_id, dia) do update
            set guardados = least(
                    public.catalogo_trafico_diario.guardados + 1,
                    1000000
                ),
                actualizado_en = now();
    end if;

    select f.total
      into v_total
      from public.favoritos_producto f
     where f.producto_id = p_producto_id;

    return jsonb_build_object(
        'ok', true,
        'total', coalesce(v_total, 0),
        'contado', v_incremento
    );
end;
$fn$;

revoke all on function public.registrar_favorito_publico(text, uuid) from public;
grant execute on function public.registrar_favorito_publico(text, uuid) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Lectura de la dueña
-- ----------------------------------------------------------------------------
create or replace function public.trafico_catalogo_admin(
    p_dias integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_self    uuid := auth.uid();
    v_negocio uuid;
    v_dias    integer := greatest(1, least(coalesce(p_dias, 30), 365));
    v_desde   date;
    v_totales jsonb;
    v_serie   jsonb;
    v_top     jsonb;
    v_horas   jsonb;
    v_ventas  bigint;
begin
    if v_self is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select m.negocio_id
      into v_negocio
      from public.miembros_negocio m
     where m.usuario_id = v_self
       and m.rol = 'admin'
       and m.activo = true
     order by m.creado_en
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    v_desde := current_date - (v_dias - 1);

    select jsonb_build_object(
               'visitas',          coalesce(sum(t.visitas), 0),
               'vistas_producto',  coalesce(sum(t.vistas_producto), 0),
               'clics_whatsapp',   coalesce(sum(t.clics_whatsapp), 0),
               'clics_compartir',  coalesce(sum(t.clics_compartir), 0),
               'compartidos',      coalesce(sum(t.compartidos), 0),
               'guardados',        coalesce(sum(t.guardados), 0),
               'sesiones_tiempo',  coalesce(sum(t.sesiones_tiempo), 0),
               'segundos_total',   coalesce(sum(t.segundos_total), 0),
               'promedio_segundos', case
                   when coalesce(sum(t.sesiones_tiempo), 0) > 0
                   then round(
                       coalesce(sum(t.segundos_total), 0)::numeric
                       / sum(t.sesiones_tiempo)
                   )::int
                   else 0
               end
           )
      into v_totales
      from public.catalogo_trafico_diario t
     where t.negocio_id = v_negocio
       and t.dia >= v_desde;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'dia',              to_char(d.dia, 'YYYY-MM-DD'),
                       'visitas',          coalesce(t.visitas, 0),
                       'vistas_producto',  coalesce(t.vistas_producto, 0),
                       'clics_whatsapp',   coalesce(t.clics_whatsapp, 0),
                       'clics_compartir',  coalesce(t.clics_compartir, 0),
                       'compartidos',      coalesce(t.compartidos, 0),
                       'guardados',        coalesce(t.guardados, 0),
                       'sesiones_tiempo',  coalesce(t.sesiones_tiempo, 0),
                       'segundos_total',   coalesce(t.segundos_total, 0),
                       'promedio_segundos', case
                           when coalesce(t.sesiones_tiempo, 0) > 0
                           then round(
                               coalesce(t.segundos_total, 0)::numeric
                               / t.sesiones_tiempo
                           )::int
                           else 0
                       end
                   )
                   order by d.dia
               ),
               '[]'::jsonb
           )
      into v_serie
      from generate_series(v_desde, current_date, interval '1 day') as d(dia)
      left join public.catalogo_trafico_diario t
        on t.negocio_id = v_negocio
       and t.dia = d.dia::date;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'producto_id',    v.producto_id,
                       'nombre',         p.nombre,
                       'categoria',      p.categoria,
                       'imagen_url',     p.imagen_url,
                       'precio_venta',   p.precio_venta,
                       'vistas',         v.vistas,
                       'guardados',      v.guardados,
                       'compartidos',    v.compartidos,
                       'clics_whatsapp', v.clics_whatsapp
                   )
                   order by v.vistas desc, p.nombre asc
               ),
               '[]'::jsonb
           )
      into v_top
      from (
          select pv.producto_id,
                 sum(pv.vistas)::int         as vistas,
                 sum(pv.guardados)::int      as guardados,
                 sum(pv.compartidos)::int    as compartidos,
                 sum(pv.clics_whatsapp)::int as clics_whatsapp
            from public.producto_vistas_diarias pv
           where pv.negocio_id = v_negocio
             and pv.dia >= v_desde
           group by pv.producto_id
           order by sum(pv.vistas) desc
           limit 5
       ) v
       left join public.productos p on p.id = v.producto_id;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'hora',     h.hora,
                       'visitas',  h.visitas,
                       'sesiones', h.sesiones
                   )
                   order by h.visitas desc, h.hora
               ),
               '[]'::jsonb
           )
      into v_horas
      from (
          select extract(hour from hora)::int as hora,
                 sum(visitas)::int            as visitas,
                 sum(sesiones)::int           as sesiones
            from public.catalogo_trafico_horario
           where negocio_id = v_negocio
             and hora >= v_desde::timestamptz
           group by 1
           order by sum(visitas) desc
           limit 6
       ) h;

    select count(*)
      into v_ventas
      from public.ventas v
     where v.negocio_id = v_negocio
       and coalesce(v.estado, 'activa') <> 'cancelada'
       and v.fecha >= v_desde;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'desde', to_char(v_desde, 'YYYY-MM-DD'),
        'totales', v_totales,
        'serie', v_serie,
        'top_productos', v_top,
        'top_horas', v_horas,
        'ventas', v_ventas
    );
end;
$fn$;

revoke all on function public.trafico_catalogo_admin(integer) from public;
grant execute on function public.trafico_catalogo_admin(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Global del Superadmin: cuenta + catálogo + plan + Founder + GADU + métricas
-- ----------------------------------------------------------------------------
create or replace function public.admin_trafico_catalogo_global(
    p_dias integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias    integer := greatest(1, least(coalesce(p_dias, 30), 365));
    v_desde   date;
    v_totales jsonb;
    v_serie   jsonb;
    v_horas   jsonb;
    v_negocios jsonb;
    v_total_negocios bigint;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    v_desde := current_date - (v_dias - 1);

    select jsonb_build_object(
               'visitas',          coalesce(sum(t.visitas), 0),
               'vistas_producto',  coalesce(sum(t.vistas_producto), 0),
               'clics_whatsapp',   coalesce(sum(t.clics_whatsapp), 0),
               'clics_compartir',  coalesce(sum(t.clics_compartir), 0),
               'compartidos',      coalesce(sum(t.compartidos), 0),
               'guardados',        coalesce(sum(t.guardados), 0),
               'sesiones_tiempo',  coalesce(sum(t.sesiones_tiempo), 0),
               'segundos_total',   coalesce(sum(t.segundos_total), 0),
               'promedio_segundos', case
                   when coalesce(sum(t.sesiones_tiempo), 0) > 0
                   then round(
                       coalesce(sum(t.segundos_total), 0)::numeric
                       / sum(t.sesiones_tiempo)
                   )::int
                   else 0
               end
           )
      into v_totales
      from public.catalogo_trafico_diario t
     where t.dia >= v_desde;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'dia',              to_char(d.dia, 'YYYY-MM-DD'),
                       'visitas',          coalesce(t.visitas, 0),
                       'vistas_producto',  coalesce(t.vistas_producto, 0),
                       'clics_whatsapp',   coalesce(t.clics_whatsapp, 0),
                       'clics_compartir',  coalesce(t.clics_compartir, 0),
                       'compartidos',      coalesce(t.compartidos, 0),
                       'guardados',        coalesce(t.guardados, 0),
                       'sesiones_tiempo',  coalesce(t.sesiones_tiempo, 0),
                       'segundos_total',   coalesce(t.segundos_total, 0),
                       'promedio_segundos', case
                           when coalesce(t.sesiones_tiempo, 0) > 0
                           then round(
                               coalesce(t.segundos_total, 0)::numeric
                               / t.sesiones_tiempo
                           )::int
                           else 0
                       end
                   )
                   order by d.dia
               ),
               '[]'::jsonb
           )
      into v_serie
      from generate_series(v_desde, current_date, interval '1 day') as d(dia)
      left join (
          select dia,
                 sum(visitas)::int          as visitas,
                 sum(vistas_producto)::int  as vistas_producto,
                 sum(clics_whatsapp)::int   as clics_whatsapp,
                 sum(clics_compartir)::int  as clics_compartir,
                 sum(compartidos)::int      as compartidos,
                 sum(guardados)::int        as guardados,
                 sum(sesiones_tiempo)::int  as sesiones_tiempo,
                 sum(segundos_total)::bigint as segundos_total
            from public.catalogo_trafico_diario
           where dia >= v_desde
           group by dia
       ) t on t.dia = d.dia::date;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'hora',     h.hora,
                       'visitas',  h.visitas,
                       'sesiones', h.sesiones
                   )
                   order by h.visitas desc, h.hora
               ),
               '[]'::jsonb
           )
      into v_horas
      from (
          select extract(hour from hora)::int as hora,
                 sum(visitas)::int            as visitas,
                 sum(sesiones)::int           as sesiones
            from public.catalogo_trafico_horario
           where hora >= v_desde::timestamptz
           group by 1
           order by sum(visitas) desc
           limit 6
       ) h;

    with susc as (
        select distinct on (s.negocio_id)
               s.negocio_id, s.plan_id, s.estado,
               s.fecha_vencimiento, s.fecha_visible_hasta,
               coalesce(s.es_lifetime, false) as es_lifetime
           from public.suscripciones s
          order by s.negocio_id, s.actualizado_en desc nulls last
    ),
    prod as (
        select p.negocio_id,
               count(*)::int as cargados,
               count(*) filter (
                   where p.activo = true
                     and p.stock_actual > 0
                     and not (
                         coalesce(p.oculto, false)
                         and (p.oculto_hasta is null or p.oculto_hasta > current_date)
                     )
               )::int as publicados
           from public.productos p
          group by p.negocio_id
    ),
    trafico as (
        select t.negocio_id,
               sum(t.visitas)::int           as visitas,
               sum(t.vistas_producto)::int   as vistas,
               sum(t.guardados)::int         as guardados,
               sum(t.compartidos)::int       as compartidos,
               sum(t.clics_whatsapp)::int    as whatsapp,
               sum(t.segundos_total)::bigint as segundos,
               sum(t.sesiones_tiempo)::int   as sesiones_tiempo
           from public.catalogo_trafico_diario t
          where t.dia >= v_desde
          group by t.negocio_id
    ),
    gadu as (
        select distinct on (c.negocio_id)
               c.negocio_id, c.codigo, c.plan_id, c.expira_en, c.activo,
               c.usos_restantes, c.inicio_ciclo, c.visible_hasta, c.corte_real
           from public.cupones_prepago c
          where c.negocio_id is not null
            and upper(c.codigo) like 'GADU-%'
          order by c.negocio_id, c.creado_en desc
    )
    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'negocio_id', n.id,
                       'nombre', n.nombre_negocio,
                       'slug', n.slug,
                       'dueno', jsonb_build_object(
                           'user_id', n.dueno_id,
                           'email', u.email,
                           'nombre', coalesce(
                               nullif(btrim(p.nombre), ''),
                               nullif(split_part(coalesce(u.email, ''), '@', 1), '')
                           ),
                           'telefono', coalesce(n.telefono, p.telefono)
                       ),
                       'redes', jsonb_build_object(
                           'instagram', coalesce(n.landing_instagram, n.instagram_url),
                           'facebook', n.landing_facebook,
                           'tiktok', n.landing_tiktok
                       ),
                       'plan', jsonb_build_object(
                           'codigo', case
                               when coalesce(s.es_lifetime, false) then 'premium'
                               else coalesce(pl.codigo, 'freemium')
                           end,
                           'nombre', case
                               when coalesce(s.es_lifetime, false) then 'Founder'
                               else coalesce(pl.nombre, 'Freemium')
                           end,
                           'es_lifetime', coalesce(s.es_lifetime, false),
                           'estado', s.estado,
                           'fecha_visible_hasta', s.fecha_visible_hasta,
                           'fecha_vencimiento', s.fecha_vencimiento
                       ),
                       'productos', jsonb_build_object(
                           'cargados', coalesce(pc.cargados, 0),
                           'publicados', coalesce(pc.publicados, 0)
                       ),
                       'metricas', jsonb_build_object(
                           'visitas', coalesce(t.visitas, 0),
                           'vistas', coalesce(t.vistas, 0),
                           'guardados', coalesce(t.guardados, 0),
                           'compartidos', coalesce(t.compartidos, 0),
                           'whatsapp', coalesce(t.whatsapp, 0),
                           'segundos', coalesce(t.segundos, 0),
                           'sesiones_tiempo', coalesce(t.sesiones_tiempo, 0),
                           'promedio_segundos', case
                               when coalesce(t.sesiones_tiempo, 0) > 0
                               then round(
                                   t.segundos::numeric / t.sesiones_tiempo
                               )::int
                               else 0
                           end
                       ),
                       'gadu', case
                           when g.codigo is null then 'null'::jsonb
                           else jsonb_build_object(
                               'codigo', g.codigo,
                               'plan_codigo', gp.codigo,
                               'plan_nombre', gp.nombre,
                               'activo', g.activo,
                               'expira_en', g.expira_en,
                               'usos_restantes', g.usos_restantes,
                               'inicio_ciclo', g.inicio_ciclo,
                               'visible_hasta', g.visible_hasta,
                               'corte_real', g.corte_real
                           )
                       end
                   ) as fila,
                   coalesce(t.visitas, 0) as visitas,
                   n.nombre_negocio as nombre
           from public.negocios n
           left join auth.users u on u.id = n.dueno_id
           left join public.profiles p on p.id = n.dueno_id
           left join susc s on s.negocio_id = n.id
           left join public.planes pl on pl.id = s.plan_id
           left join prod pc on pc.negocio_id = n.id
           left join trafico t on t.negocio_id = n.id
           left join gadu g on g.negocio_id = n.id
           left join public.planes gp on gp.id = g.plan_id
          order by coalesce(t.visitas, 0) desc, n.nombre_negocio asc
          limit 200
       ) x;

    select count(*) into v_total_negocios from public.negocios;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'desde', to_char(v_desde, 'YYYY-MM-DD'),
        'total_negocios', v_total_negocios,
        'totales', v_totales,
        'serie', v_serie,
        'top_horas', v_horas,
        'negocios', v_negocios
    );
end;
$fn$;

revoke all on function public.admin_trafico_catalogo_global(integer) from public;
grant execute on function public.admin_trafico_catalogo_global(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. Ficha de un negocio para Superadmin
-- ----------------------------------------------------------------------------
create or replace function public.admin_trafico_negocio(
    p_negocio_id uuid,
    p_dias integer default 30
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias    integer := greatest(1, least(coalesce(p_dias, 30), 365));
    v_desde   date;
    v_negocio jsonb;
    v_serie   jsonb;
    v_top     jsonb;
    v_horas   jsonb;
    v_ventas  bigint;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    v_desde := current_date - (v_dias - 1);

    with susc as (
        select distinct on (s.negocio_id)
               s.negocio_id, s.plan_id, s.estado,
               s.fecha_vencimiento, s.fecha_visible_hasta,
               coalesce(s.es_lifetime, false) as es_lifetime
           from public.suscripciones s
          where s.negocio_id = p_negocio_id
          order by s.negocio_id, s.actualizado_en desc nulls last
    ),
    prod as (
        select p.negocio_id,
               count(*)::int as cargados,
               count(*) filter (
                   where p.activo = true
                     and p.stock_actual > 0
                     and not (
                         coalesce(p.oculto, false)
                         and (p.oculto_hasta is null or p.oculto_hasta > current_date)
                     )
               )::int as publicados
           from public.productos p
          where p.negocio_id = p_negocio_id
          group by p.negocio_id
    ),
    trafico as (
        select t.negocio_id,
               sum(t.visitas)::int           as visitas,
               sum(t.vistas_producto)::int   as vistas,
               sum(t.guardados)::int         as guardados,
               sum(t.compartidos)::int       as compartidos,
               sum(t.clics_whatsapp)::int    as whatsapp,
               sum(t.segundos_total)::bigint as segundos,
               sum(t.sesiones_tiempo)::int   as sesiones_tiempo
           from public.catalogo_trafico_diario t
          where t.negocio_id = p_negocio_id
            and t.dia >= v_desde
          group by t.negocio_id
    ),
    gadu as (
        select distinct on (c.negocio_id)
               c.negocio_id, c.codigo, c.plan_id, c.expira_en, c.activo,
               c.usos_restantes, c.inicio_ciclo, c.visible_hasta, c.corte_real
           from public.cupones_prepago c
          where c.negocio_id = p_negocio_id
            and upper(c.codigo) like 'GADU-%'
          order by c.negocio_id, c.creado_en desc
    )
    select jsonb_build_object(
               'negocio_id', n.id,
               'nombre', n.nombre_negocio,
               'slug', n.slug,
               'dueno', jsonb_build_object(
                   'user_id', n.dueno_id,
                   'email', u.email,
                   'nombre', coalesce(
                       nullif(btrim(p.nombre), ''),
                       nullif(split_part(coalesce(u.email, ''), '@', 1), '')
                   ),
                   'telefono', coalesce(n.telefono, p.telefono)
               ),
               'redes', jsonb_build_object(
                   'instagram', coalesce(n.landing_instagram, n.instagram_url),
                   'facebook', n.landing_facebook,
                   'tiktok', n.landing_tiktok
               ),
               'plan', jsonb_build_object(
                   'codigo', case
                       when coalesce(s.es_lifetime, false) then 'premium'
                       else coalesce(pl.codigo, 'freemium')
                   end,
                   'nombre', case
                       when coalesce(s.es_lifetime, false) then 'Founder'
                       else coalesce(pl.nombre, 'Freemium')
                   end,
                   'es_lifetime', coalesce(s.es_lifetime, false),
                   'estado', s.estado,
                   'fecha_visible_hasta', s.fecha_visible_hasta,
                   'fecha_vencimiento', s.fecha_vencimiento
               ),
               'productos', jsonb_build_object(
                   'cargados', coalesce(pc.cargados, 0),
                   'publicados', coalesce(pc.publicados, 0)
               ),
               'metricas', jsonb_build_object(
                   'visitas', coalesce(t.visitas, 0),
                   'vistas', coalesce(t.vistas, 0),
                   'guardados', coalesce(t.guardados, 0),
                   'compartidos', coalesce(t.compartidos, 0),
                   'whatsapp', coalesce(t.whatsapp, 0),
                   'segundos', coalesce(t.segundos, 0),
                   'sesiones_tiempo', coalesce(t.sesiones_tiempo, 0),
                   'promedio_segundos', case
                       when coalesce(t.sesiones_tiempo, 0) > 0
                       then round(
                           t.segundos::numeric / t.sesiones_tiempo
                       )::int
                       else 0
                   end
               ),
               'gadu', case
                   when g.codigo is null then 'null'::jsonb
                   else jsonb_build_object(
                       'codigo', g.codigo,
                       'plan_codigo', gp.codigo,
                       'plan_nombre', gp.nombre,
                       'activo', g.activo,
                       'expira_en', g.expira_en,
                       'usos_restantes', g.usos_restantes,
                       'inicio_ciclo', g.inicio_ciclo,
                       'visible_hasta', g.visible_hasta,
                       'corte_real', g.corte_real
                   )
               end
           )
      into v_negocio
      from public.negocios n
      left join auth.users u on u.id = n.dueno_id
      left join public.profiles p on p.id = n.dueno_id
      left join susc s on s.negocio_id = n.id
      left join public.planes pl on pl.id = s.plan_id
      left join prod pc on pc.negocio_id = n.id
      left join trafico t on t.negocio_id = n.id
      left join gadu g on g.negocio_id = n.id
      left join public.planes gp on gp.id = g.plan_id
     where n.id = p_negocio_id;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'dia',              to_char(d.dia, 'YYYY-MM-DD'),
                       'visitas',          coalesce(t.visitas, 0),
                       'vistas_producto',  coalesce(t.vistas_producto, 0),
                       'clics_whatsapp',   coalesce(t.clics_whatsapp, 0),
                       'compartidos',      coalesce(t.compartidos, 0),
                       'guardados',        coalesce(t.guardados, 0),
                       'sesiones_tiempo',  coalesce(t.sesiones_tiempo, 0),
                       'segundos_total',   coalesce(t.segundos_total, 0),
                       'promedio_segundos', case
                           when coalesce(t.sesiones_tiempo, 0) > 0
                           then round(
                               coalesce(t.segundos_total, 0)::numeric
                               / t.sesiones_tiempo
                           )::int
                           else 0
                       end
                   )
                   order by d.dia
               ),
               '[]'::jsonb
           )
      into v_serie
      from generate_series(v_desde, current_date, interval '1 day') as d(dia)
      left join public.catalogo_trafico_diario t
        on t.negocio_id = p_negocio_id
       and t.dia = d.dia::date;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'producto_id',    v.producto_id,
                       'nombre',         p.nombre,
                       'categoria',      p.categoria,
                       'imagen_url',     p.imagen_url,
                       'precio_venta',   p.precio_venta,
                       'vistas',         v.vistas,
                       'guardados',      v.guardados,
                       'compartidos',    v.compartidos,
                       'clics_whatsapp', v.clics_whatsapp
                   )
                   order by v.vistas desc, p.nombre asc
               ),
               '[]'::jsonb
           )
      into v_top
      from (
          select pv.producto_id,
                 sum(pv.vistas)::int         as vistas,
                 sum(pv.guardados)::int      as guardados,
                 sum(pv.compartidos)::int    as compartidos,
                 sum(pv.clics_whatsapp)::int as clics_whatsapp
            from public.producto_vistas_diarias pv
           where pv.negocio_id = p_negocio_id
             and pv.dia >= v_desde
           group by pv.producto_id
           order by sum(pv.vistas) desc
           limit 5
       ) v
       left join public.productos p on p.id = v.producto_id;

    select coalesce(
               jsonb_agg(
                   jsonb_build_object(
                       'hora',     h.hora,
                       'visitas',  h.visitas,
                       'sesiones', h.sesiones
                   )
                   order by h.visitas desc, h.hora
               ),
               '[]'::jsonb
           )
      into v_horas
      from (
          select extract(hour from hora)::int as hora,
                 sum(visitas)::int            as visitas,
                 sum(sesiones)::int           as sesiones
            from public.catalogo_trafico_horario
           where negocio_id = p_negocio_id
             and hora >= v_desde::timestamptz
           group by 1
           order by sum(visitas) desc
           limit 6
       ) h;

    select count(*)
      into v_ventas
      from public.ventas v
     where v.negocio_id = p_negocio_id
       and coalesce(v.estado, 'activa') <> 'cancelada'
       and v.fecha >= v_desde;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'desde', to_char(v_desde, 'YYYY-MM-DD'),
        'negocio', v_negocio,
        'serie', v_serie,
        'top_productos', v_top,
        'top_horas', v_horas,
        'ventas', v_ventas
    );
end;
$fn$;

revoke all on function public.admin_trafico_negocio(uuid, integer) from public;
grant execute on function public.admin_trafico_negocio(uuid, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. Retención: 400 días diario/producto, 180 días horario
-- ----------------------------------------------------------------------------
create or replace function public.limpiar_analitica_catalogo(
    p_dias integer default 400,
    p_dias_horario integer default 180
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_dias     integer := greatest(30, least(coalesce(p_dias, 400), 3650));
    v_dias_h   integer := greatest(30, least(coalesce(p_dias_horario, 180), 3650));
    v_diario   integer;
    v_producto integer;
    v_horario  integer;
begin
    if not public.es_superadmin() then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    delete from public.catalogo_trafico_diario
     where dia < current_date - v_dias;
    get diagnostics v_diario = row_count;

    delete from public.producto_vistas_diarias
     where dia < current_date - v_dias;
    get diagnostics v_producto = row_count;

    delete from public.catalogo_trafico_horario
     where hora < now() - (v_dias_h || ' days')::interval;
    get diagnostics v_horario = row_count;

    return jsonb_build_object(
        'ok', true,
        'dias', v_dias,
        'dias_horario', v_dias_h,
        'diario', v_diario,
        'producto', v_producto,
        'horario', v_horario
    );
end;
$fn$;

revoke all on function public.limpiar_analitica_catalogo(integer, integer) from public;
grant execute on function public.limpiar_analitica_catalogo(integer, integer) to authenticated;

commit;

notify pgrst, 'reload schema';