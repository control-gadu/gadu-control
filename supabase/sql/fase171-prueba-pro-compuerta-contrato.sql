-- ============================================================================
-- GADU CONTROL — FASE 171 · REFACTOR F-05 / TRAMO 2
-- Compuerta de cupo 60 única + contrato explícito + pago real confirmado
-- ============================================================================
-- F-05 (Fase 169) dejó:
--   * la regla del umbral 60 repetida en SQL (dos conteos por llamada);
--   * `prueba_pro_global_estado()` mezclando el flag administrable con el
--     estado dinámico de la compuerta: cada consumidor componía
--     `habilitada && compuerta_abierta` por su cuenta;
--   * la compuerta evaluada antes de los motivos propios del negocio;
--   * "Pro pago activo" sin exigir un pago confirmado real y excluyendo
--     Founder por `es_lifetime` en vez del helper canónico.
--
-- Esta migración:
--   1. f4_contar_pro_pagos_activos(): exige `exists` en suscripcion_pagos
--      (tipo alta/renovacion, estado confirmado), usa f4_founder_vigente() y
--      mantiene excluidos Founder, prueba y crédito por referidos.
--   2. Crea f4_prueba_pro_compuerta() -> { cupos_pro_pagos,
--      cupos_pro_requeridos: 60, compuerta_abierta } (una sola definición del
--      umbral y un solo conteo por llamada).
--   3. prueba_pro_global_estado(): usa la compuerta, conserva todas las claves
--      previas y agrega `disponible` = habilitada && compuerta_abierta.
--   4. iniciar_prueba_pro_interno(): reordena los gates para que es_founder,
--      ya_usado y ya_tiene_plan respondan su motivo real ANTES de
--      cupo_60_pendiente; usa f4_prueba_pro_compuerta(); conserva el override
--      manual de p_origen = 'superadmin' (atraviesa flag y compuerta).
--
-- Umbral confirmado: >= 60 (con 59 bloquea; con 60 se libera; el cupo #61 ya
-- juega el tramo estándar). Pro pago activo = plan Pro + suscripcion activa
-- vigente + pago real confirmado.
--
-- Requisitos: 20270142110000_f4_limite_productos_negocio.sql aplicada.
-- Espejo: supabase/sql/fase171-prueba-pro-compuerta-contrato.sql
-- No ejecutar en remoto desde este entorno.
-- ============================================================================

begin;

do $guard$
begin
    if to_regclass('public.suscripcion_pagos') is null
       or to_regclass('public.configuracion_plataforma') is null
       or to_regprocedure('public.f4_founder_vigente(uuid)') is null
       or to_regprocedure('public.f4_credito_pro_activo(uuid)') is null
       or to_regprocedure('public.es_prueba_pro_activa(uuid)') is null
       or to_regprocedure('public.iniciar_prueba_pro_interno(uuid, text)') is null
       or to_regprocedure('public.prueba_pro_global_estado()') is null then
        raise exception
            'Faltan funciones de fases previas (115/144/147/162/169). Aplicá 20270142100000 primero.'
            using errcode = '42883';
    end if;
end;
$guard$;

-- ----------------------------------------------------------------------------
-- 1. Conteo de negocios Pro pago activos (compuerta 60, Opción A)
-- ----------------------------------------------------------------------------
-- Requisitos: plan Pro, suscripción activa y no vencida, pago real confirmado
-- en suscripcion_pagos (alta o renovación), y NO ser Founder vigente, prueba
-- Pro activa ni crédito Pro por referidos. Las activaciones manuales sin pago
-- no cuentan.
create or replace function public.f4_contar_pro_pagos_activos()
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select count(*)::integer
      from public.suscripciones s
      join public.planes p on p.id = s.plan_id
     where p.codigo = 'pro'
       and coalesce(s.estado, '') = 'activo'
       and (
           s.fecha_vencimiento is null
           or s.fecha_vencimiento >= timezone('utc'::text, now())
       )
       and not public.f4_founder_vigente(s.negocio_id)
       and not public.es_prueba_pro_activa(s.negocio_id)
       and not public.f4_credito_pro_activo(s.negocio_id)
       and exists (
           select 1
             from public.suscripcion_pagos sp
            where sp.negocio_id = s.negocio_id
              and sp.tipo in ('alta', 'renovacion')
              and sp.estado = 'confirmado'
       );
$fn$;

comment on function public.f4_contar_pro_pagos_activos() is
    'Fase 169 + 171 / F-05: negocios Pro pago activos para la compuerta de cupo 60. Exige pago real confirmado (suscripcion_pagos alta/renovacion), excluye Founder vigente, prueba y credito por referidos.';

revoke all on function public.f4_contar_pro_pagos_activos()
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. Compuerta única: umbral 60 en un solo lugar
-- ----------------------------------------------------------------------------
create or replace function public.f4_prueba_pro_compuerta()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select jsonb_build_object(
        'cupos_pro_pagos', c.cupos,
        'cupos_pro_requeridos', 60,
        'compuerta_abierta', c.cupos >= 60
    )
      from (
          select public.f4_contar_pro_pagos_activos() as cupos
      ) c;
$fn$;

comment on function public.f4_prueba_pro_compuerta() is
    'Fase 171 / F-05: estado único de la compuerta de cupo 60 de la Prueba Pro (cupos_pro_pagos, cupos_pro_requeridos, compuerta_abierta).';

revoke all on function public.f4_prueba_pro_compuerta()
    from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. Estado global de la prueba + campo derivado `disponible`
-- ----------------------------------------------------------------------------
-- Se conservan todas las claves previas (ok, habilitada, cupos_pro_pagos,
-- cupos_pro_requeridos, compuerta_abierta) y se agrega:
--   * disponible = habilitada (flag administrable) AND compuerta_abierta.
-- Un solo conteo por llamada (lo hace f4_prueba_pro_compuerta).
create or replace function public.prueba_pro_global_estado()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_habilitada boolean := false;
    v_compuerta  jsonb;
begin
    select coalesce(c.prueba_pro_habilitada, false)
      into v_habilitada
      from public.configuracion_plataforma c
     where c.id;
    v_habilitada := coalesce(v_habilitada, false);

    v_compuerta := public.f4_prueba_pro_compuerta();

    return v_compuerta || jsonb_build_object(
        'ok', true,
        'habilitada', v_habilitada,
        'disponible',
            v_habilitada
            and coalesce((v_compuerta->>'compuerta_abierta')::boolean, false)
    );
end;
$fn$;

comment on function public.prueba_pro_global_estado() is
    'Fase 162/164/169/171: estado global de la prueba Pro (habilitada = flag; cupos_pro_pagos, cupos_pro_requeridos, compuerta_abierta; disponible = habilitada && compuerta_abierta). Lectura pública (authenticated y anon), sin PII.';

revoke all on function public.prueba_pro_global_estado() from public;
grant execute on function public.prueba_pro_global_estado() to anon;
grant execute on function public.prueba_pro_global_estado() to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Iniciar prueba: motivos propios del negocio primero, compuerta al final
-- ----------------------------------------------------------------------------
-- Definición vigente: 20270142100000 (Fase 169). Cambios de la Fase 171:
--   * la compuerta de cupo 60 se evalúa DESPUÉS de es_founder / ya_usado /
--     ya_tiene_plan (esos motivos responden lo suyo aunque la compuerta esté
--     cerrada);
--   * usa f4_prueba_pro_compuerta() (un solo conteo, umbral en un solo lugar);
--   * el origen 'superadmin' sigue siendo el override manual auditado que
--     atraviesa flag y compuerta;
--   * no se toca la suscripción antes de los checks (salvo el lock/aseguro
--     de suscripción, igual que antes).
create or replace function public.iniciar_prueba_pro_interno(
    p_negocio_id uuid,
    p_origen text default 'manual'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc      public.suscripciones%rowtype;
    v_plan      text;
    v_hasta     timestamptz;
    v_habilitada boolean := false;
    v_compuerta jsonb;
begin
    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    -- Fase 162: con el flag apagado solo pasa el origen interno SuperAdmin.
    -- El chequeo va antes de tocar la suscripción: el gate no tiene efectos.
    if btrim(coalesce(p_origen, '')) <> 'superadmin' then
        select coalesce(c.prueba_pro_habilitada, false)
          into v_habilitada
          from public.configuracion_plataforma c
         where c.id;
        if coalesce(v_habilitada, false) is not true then
            return jsonb_build_object('ok', false, 'motivo', 'prueba_deshabilitada');
        end if;
    end if;

    perform public.f4_asegurar_suscripcion(p_negocio_id);

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'sin_suscripcion');
    end if;

    if coalesce(v_susc.es_lifetime, false) then
        return jsonb_build_object('ok', false, 'motivo', 'es_founder');
    end if;

    if coalesce(v_susc.pro_trial_usado, false) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_usado');
    end if;

    select coalesce(pl.codigo, 'freemium') into v_plan
      from public.planes pl
     where pl.id = v_susc.plan_id;

    if coalesce(v_plan, 'freemium') <> 'freemium' then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    if exists (select 1 from public.pro_cupos c where c.negocio_id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    if to_regclass('public.suscripcion_pagos') is not null
       and exists (
           select 1
             from public.suscripcion_pagos p
            where p.negocio_id = p_negocio_id
              and p.tipo in ('alta', 'renovacion')
       ) then
        return jsonb_build_object('ok', false, 'motivo', 'ya_tiene_plan');
    end if;

    -- Fase 169 + 171 / F-05: compuerta de cupo 60 (Opción A). Va después de
    -- los motivos propios del negocio: si ya es Founder, ya usó la prueba o
    -- ya tuvo plan/pagos, responde ese motivo aunque la compuerta esté
    -- cerrada. Con menos de 60 Pro pago activos (pago confirmado real) la
    -- prueba queda pausada. El origen 'superadmin' es el override manual
    -- auditado y la atraviesa.
    if btrim(coalesce(p_origen, '')) <> 'superadmin' then
        v_compuerta := public.f4_prueba_pro_compuerta();
        if coalesce((v_compuerta->>'compuerta_abierta')::boolean, false) is not true then
            return jsonb_build_object(
                'ok', false,
                'motivo', 'cupo_60_pendiente',
                'cupos_pro_pagos', (v_compuerta->>'cupos_pro_pagos')::integer,
                'cupos_pro_requeridos', (v_compuerta->>'cupos_pro_requeridos')::integer
            );
        end if;
    end if;

    v_hasta := timezone('utc'::text, now()) + interval '15 days';

    update public.suscripciones s
       set pro_trial_iniciado_en = timezone('utc'::text, now()),
           pro_trial_hasta = v_hasta,
           pro_trial_usado = true,
           pro_trial_origen = coalesce(nullif(btrim(coalesce(p_origen, '')), ''), 'manual'),
           pro_trial_terminado_en = null,
           pro_trial_convertido_en = null
     where s.id = v_susc.id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select email from auth.users where id = auth.uid()),
        'pro_trial_iniciado',
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'origen', coalesce(p_origen, 'manual'),
            'desde', timezone('utc'::text, now()),
            'hasta', v_hasta
        )
    );

    return jsonb_build_object(
        'ok', true,
        'pro_trial_hasta', v_hasta,
        'dias', 15
    );
end;
$fn$;

comment on function public.iniciar_prueba_pro_interno(uuid, text) is
    'Fase 115 + 162 + 169 + 171: inicia la prueba Pro de 15 días; exige flag global y compuerta de cupo 60 (60 Pro pago activos con pago confirmado); motivos del negocio (Founder/ya_usado/ya_tiene_plan) primero; origen superadmin es override manual.';

revoke all on function public.iniciar_prueba_pro_interno(uuid, text)
    from public, anon, authenticated;

notify pgrst, 'reload schema';

commit;
