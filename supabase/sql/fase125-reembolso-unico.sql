-- ============================================================================
-- P1.3 · GARANTÍA: UN PAGO DE ALTA NO SE REEMBOLSA DOS VECES
-- ============================================================================
-- Contexto:
--   `admin_reembolsar_primer_mes` reembolsa el primer pago de alta. Al volver
--   a contratar Pro, `contratar_plan_pro` resetea `garantia_estado='vigente'`
--   y la función volvía a elegir el MISMO pago de alta, insertando otro
--   reembolso con el mismo `reembolso_de`.
--
-- Solución:
--   1. Índice único parcial: un pago original sólo puede tener un reembolso.
--   2. La función vigente busca el primer alta que todavía no fue reembolsada.
--      Si ya no quedan altas sin reembolsar, devuelve 'ya_reembolsado'.
--
-- La migración falla con un mensaje claro si ya existen duplicados históricos;
-- no borra ni modifica pagos. Esos duplicados se reconcilian aparte.
--
-- No toca gastos, caja, balance, syncEngine, catálogo ni P0/P1.1/P1.2.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1 · Preflight: no crear el índice si ya hay reembolsos duplicados
-- ----------------------------------------------------------------------------
do $preflight$
begin
    if exists (
        select 1
          from public.suscripcion_pagos
         where tipo = 'reembolso'
           and reembolso_de is not null
         group by reembolso_de
        having count(*) > 1
    ) then
        raise exception 'reembolsos_duplicados: hay pagos con más de un reembolso; reconciliar antes de aplicar P1.3'
            using errcode = '23505';
    end if;
end
$preflight$;

create unique index if not exists uq_suscripcion_pagos_reembolso_unico
    on public.suscripcion_pagos (reembolso_de)
    where tipo = 'reembolso'
      and reembolso_de is not null;

comment on index public.uq_suscripcion_pagos_reembolso_unico is
    'P1.3: cada pago de suscripción puede reembolsarse una sola vez.';

-- ----------------------------------------------------------------------------
-- 2 · Función vigente (AAL2) con control de pago ya reembolsado
-- ----------------------------------------------------------------------------
create or replace function public.admin_reembolsar_primer_mes(
    p_negocio_id uuid,
    p_motivo text default null,
    p_comprobante_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_susc       public.suscripciones%rowtype;
    v_pago       public.suscripcion_pagos%rowtype;
    v_free       public.planes%rowtype;
    v_monto      numeric;
    v_reembolso  uuid;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    if p_negocio_id is null
       or not exists (select 1 from public.negocios n where n.id = p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    perform 1 from public.negocios n where n.id = p_negocio_id for update;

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

    if coalesce(v_susc.garantia_estado, '') = 'aprobada' then
        return jsonb_build_object('ok', false, 'motivo', 'ya_reembolsado');
    end if;

    if v_susc.garantia_hasta is null
       or v_susc.garantia_hasta < timezone('utc'::text, now()) then
        return jsonb_build_object('ok', false, 'motivo', 'fuera_de_garantia');
    end if;

    -- P1.3: elegir el primer alta que todavía NO tenga un reembolso. Si una
    -- recontratación generó un alta nueva, esa sí puede reembolsarse; la vieja
    -- queda excluida por el NOT EXISTS.
    select * into v_pago
      from public.suscripcion_pagos p
     where p.negocio_id = p_negocio_id
       and p.tipo = 'alta'
       and p.estado = 'confirmado'
       and not exists (
           select 1
             from public.suscripcion_pagos r
            where r.tipo = 'reembolso'
              and r.reembolso_de = p.id
       )
     order by p.creado_en asc
     limit 1;

    if not found then
        if exists (
            select 1
              from public.suscripcion_pagos p
             where p.negocio_id = p_negocio_id
               and p.tipo = 'alta'
               and p.estado = 'confirmado'
        ) then
            return jsonb_build_object('ok', false, 'motivo', 'ya_reembolsado');
        end if;
        return jsonb_build_object('ok', false, 'motivo', 'sin_pago');
    end if;

    -- Un mes prorrateado del primer pago.
    v_monto := round(v_pago.monto_ars * 30.0 / greatest(v_pago.periodo_dias, 1), 2);
    if v_monto <= 0 then
        v_monto := v_pago.monto_ars;
    end if;

    insert into public.suscripcion_pagos (
        negocio_id, cupo_numero, tipo, monto_ars, periodo_dias, metodo,
        alias_usado, comprobante_url, referencia, desde, hasta, estado,
        reembolso_de, registrado_por
    ) values (
        p_negocio_id, v_pago.cupo_numero, 'reembolso', -v_monto, 30, v_pago.metodo,
        v_pago.alias_usado,
        nullif(btrim(coalesce(p_comprobante_url, '')), ''),
        'garantia_primer_mes',
        timezone('utc'::text, now()), timezone('utc'::text, now()),
        'confirmado', v_pago.id, auth.uid()
    )
    returning id into v_reembolso;

    select * into v_free from public.planes p where p.codigo = 'freemium' limit 1;

    update public.suscripciones s
       set plan_id = coalesce(v_free.id, plan_id),
           estado = 'cancelado',
           cupo_numero = null,
           tramo = null,
           precio_pactado_ars = null,
           precio_pactado_hasta = null,
           precio_origen = null,
           fecha_visible_hasta = timezone('utc'::text, now()),
           fecha_vencimiento = timezone('utc'::text, now()),
           garantia_estado = 'aprobada',
           garantia_motivo = p_motivo,
           garantia_resuelta_en = timezone('utc'::text, now()),
           cancelado_en = timezone('utc'::text, now()),
           actualizado_en = timezone('utc'::text, now())
     where s.negocio_id = p_negocio_id;

    update public.negocios n
       set plan_codigo = 'freemium',
           plan_pro = false,
           landing_publicada = false,
           actualizado_en = timezone('utc'::text, now())
     where n.id = p_negocio_id;

    update public.pro_cupos c
       set estado = 'baja'
     where c.negocio_id = p_negocio_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select email from auth.users where id = auth.uid()),
        'suscripcion_reembolsada',
        'suscripcion',
        p_negocio_id::text,
        jsonb_build_object(
            'motivo', p_motivo,
            'monto_reembolsado', v_monto,
            'pago_original', v_pago.id,
            'cupo', v_pago.cupo_numero
        )
    );

    return jsonb_build_object(
        'ok', true,
        'negocio_id', p_negocio_id,
        'monto_reembolsado', v_monto,
        'pago_original', v_pago.id,
        'reembolso_id', v_reembolso,
        'estado', 'cancelado',
        'garantia_estado', 'aprobada'
    );
end;
$fn$;

comment on function public.admin_reembolsar_primer_mes(uuid, text, text) is
    'P1.3: garantía de primer mes, una sola vez por pago de alta; AAL2.';

notify pgrst, 'reload schema';

commit;
