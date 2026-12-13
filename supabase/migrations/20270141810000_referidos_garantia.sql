-- ============================================================================
-- GADU Control — Fase 146 · Referidos: pago Pro, garantía y reversión
-- ============================================================================
-- Este tramo NO otorga el crédito de 3 meses.
--
--   pendiente
--     -> pro_pago          (pago Pro confirmado; arranca la garantía de 20 días)
--     -> consolidado       (pasó la garantía; queda listo para el bloque de 10)
--     -> revertido         (reembolso o reversión administrativa)
--
-- No toca pro_cupos, precio_pactado_ars, suscripcion_pagos (salvo leer/insertar
-- el pago que ya hace contratar_plan_pro) ni MRR.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Estados y columnas de seguimiento
-- ----------------------------------------------------------------------------
alter table public.negocios_referidos
    add column if not exists pago_id uuid references public.suscripcion_pagos(id) on delete set null,
    add column if not exists pro_pago_en timestamptz,
    add column if not exists garantia_hasta timestamptz,
    add column if not exists consolidado_en timestamptz,
    add column if not exists revertido_en timestamptz,
    add column if not exists beneficio_id uuid,
    add column if not exists motivo text;

do $estado_constraint$
begin
    if exists (
        select 1
          from pg_constraint c
         where c.conrelid = 'public.negocios_referidos'::regclass
           and c.conname = 'negocios_referidos_estado_check'
    ) then
        alter table public.negocios_referidos
            drop constraint negocios_referidos_estado_check;
    end if;

    alter table public.negocios_referidos
        add constraint negocios_referidos_estado_check
        check (estado in ('pendiente', 'pro_pago', 'consolidado',
                          'beneficio_otorgado', 'rechazado', 'revertido'));
end
$estado_constraint$;

comment on column public.negocios_referidos.pago_id is
    'Fase 146: pago Pro que activó la conversión del referido.';
comment on column public.negocios_referidos.consolidado_en is
    'Fase 146: momento en que pasó la garantía y quedó listo para el bloque.';
comment on column public.negocios_referidos.revertido_en is
    'Fase 146: reembolso o reversión administrativa.';

-- ----------------------------------------------------------------------------
-- 2. Pago Pro: pendiente -> pro_pago
-- ----------------------------------------------------------------------------
create or replace function public.f4_referido_pago_pro()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_ref      public.negocios_referidos%rowtype;
    v_garantia timestamptz;
begin
    if new.tipo <> 'alta' or new.estado <> 'confirmado' then
        return new;
    end if;

    select s.garantia_hasta
      into v_garantia
      from public.suscripciones s
     where s.negocio_id = new.negocio_id
     limit 1;

    select * into v_ref
      from public.negocios_referidos r
     where r.referido_negocio_id = new.negocio_id
       and r.estado = 'pendiente'
     limit 1
     for update;

    if not found then
        return new;
    end if;

    update public.negocios_referidos r
       set estado = 'pro_pago',
           pago_id = new.id,
           pro_pago_en = coalesce(new.creado_en, timezone('utc'::text, now())),
           garantia_hasta = coalesce(
               v_garantia,
               coalesce(new.creado_en, timezone('utc'::text, now())) + interval '20 days'
           ),
           actualizado_en = timezone('utc'::text, now())
     where r.id = v_ref.id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        'referido_pro_pago',
        'negocio_referido',
        v_ref.id::text,
        jsonb_build_object(
            'pago_id', new.id,
            'negocio_id', new.negocio_id,
            'garantia_hasta', coalesce(
                v_garantia,
                coalesce(new.creado_en, timezone('utc'::text, now())) + interval '20 days'
            )
        )
    );

    return new;
end;
$fn$;

drop trigger if exists trg_referido_pago_pro on public.suscripcion_pagos;
create trigger trg_referido_pago_pro
    after insert on public.suscripcion_pagos
    for each row execute function public.f4_referido_pago_pro();

comment on function public.f4_referido_pago_pro() is
    'Fase 146: convierte un referido pendiente a pro_pago con la garantía de 20 días.';

-- ----------------------------------------------------------------------------
-- 3. Reembolso: pro_pago/consolidado -> revertido
-- ----------------------------------------------------------------------------
create or replace function public.f4_referido_reembolso()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_ref public.negocios_referidos%rowtype;
begin
    if new.tipo <> 'reembolso' or new.reembolso_de is null then
        return new;
    end if;

    select * into v_ref
      from public.negocios_referidos r
     where r.pago_id = new.reembolso_de
       and r.estado in ('pro_pago', 'consolidado', 'beneficio_otorgado')
     limit 1
     for update;

    if not found then
        return new;
    end if;

    update public.negocios_referidos r
       set estado = 'revertido',
           revertido_en = timezone('utc'::text, now()),
           motivo = 'reembolso',
           actualizado_en = timezone('utc'::text, now())
     where r.id = v_ref.id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        'referido_revertido_reembolso',
        'negocio_referido',
        v_ref.id::text,
        jsonb_build_object(
            'reembolso_id', new.id,
            'pago_id', new.reembolso_de,
            'estado_anterior', v_ref.estado
        )
    );

    return new;
end;
$fn$;

drop trigger if exists trg_referido_reembolso on public.suscripcion_pagos;
create trigger trg_referido_reembolso
    after insert on public.suscripcion_pagos
    for each row execute function public.f4_referido_reembolso();

comment on function public.f4_referido_reembolso() is
    'Fase 146: revierte un referido si se reembolsa el pago Pro que lo activó.';

-- ----------------------------------------------------------------------------
-- 4. Consolidación post-garantía
-- ----------------------------------------------------------------------------
create or replace function public.consolidar_referidos(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_limit      integer := greatest(1, least(coalesce(p_limit, 100), 500));
    v_revisados  integer := 0;
    v_consolidados integer := 0;
    v_ref        record;
begin
    for v_ref in
        select r.id, r.referente_negocio_id, r.referido_negocio_id
          from public.negocios_referidos r
         where r.estado = 'pro_pago'
           and r.garantia_hasta is not null
           and r.garantia_hasta <= timezone('utc'::text, now())
         order by r.garantia_hasta, r.id
         limit v_limit
         for update skip locked
    loop
        v_revisados := v_revisados + 1;

        update public.negocios_referidos r
           set estado = 'consolidado',
               consolidado_en = timezone('utc'::text, now()),
               actualizado_en = timezone('utc'::text, now())
         where r.id = v_ref.id
           and r.estado = 'pro_pago';

        if found then
            v_consolidados := v_consolidados + 1;

            insert into public.audit_log (
                actor_user_id, actor_email, accion, entidad, entidad_id, detalle
            ) values (
                null,
                null,
                'referido_consolidado',
                'negocio_referido',
                v_ref.id::text,
                jsonb_build_object(
                    'referente_negocio_id', v_ref.referente_negocio_id,
                    'referido_negocio_id', v_ref.referido_negocio_id
                )
            );
        end if;
    end loop;

    return jsonb_build_object(
        'ok', true,
        'revisados', v_revisados,
        'consolidados', v_consolidados
    );
end;
$fn$;

comment on function public.consolidar_referidos(integer) is
    'Fase 146: consolida referidos pro_pago después de la garantía de 20 días. No otorga crédito.';

revoke all on function public.consolidar_referidos(integer)
    from public, anon, authenticated;
grant execute on function public.consolidar_referidos(integer)
    to service_role;

-- ----------------------------------------------------------------------------
-- 5. Reversión administrativa
-- ----------------------------------------------------------------------------
create or replace function public.admin_revertir_referido(
    p_id uuid,
    p_motivo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_ref public.negocios_referidos%rowtype;
begin
    if not public.es_superadmin_aal2() then
        return jsonb_build_object('ok', false, 'motivo', 'no_superadmin');
    end if;

    select * into v_ref
      from public.negocios_referidos r
     where r.id = p_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;
    if v_ref.estado not in ('pro_pago', 'consolidado', 'beneficio_otorgado') then
        return jsonb_build_object('ok', false, 'motivo', 'ya_cerrado');
    end if;

    update public.negocios_referidos r
       set estado = 'revertido',
           revertido_en = timezone('utc'::text, now()),
           motivo = coalesce(nullif(btrim(coalesce(p_motivo, '')), ''), 'reversion_manual'),
           actualizado_en = timezone('utc'::text, now())
     where r.id = p_id;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id, detalle
    ) values (
        auth.uid(),
        (select u.email from auth.users u where u.id = auth.uid()),
        'referido_revertido_manual',
        'negocio_referido',
        p_id::text,
        jsonb_build_object(
            'estado_anterior', v_ref.estado,
            'motivo', p_motivo,
            'pago_id', v_ref.pago_id
        )
    );

    return jsonb_build_object('ok', true, 'id', p_id, 'estado', 'revertido');
end;
$fn$;

comment on function public.admin_revertir_referido(uuid, text) is
    'Fase 146: revierte manualmente un referido convertido (reembolso/fraude).';

revoke all on function public.admin_revertir_referido(uuid, text)
    from public, anon;
grant execute on function public.admin_revertir_referido(uuid, text)
    to authenticated;

-- ----------------------------------------------------------------------------
-- 6. Resumen: en garantía / consolidados
-- ----------------------------------------------------------------------------
create or replace function public.mi_referido_resumen()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid        uuid := auth.uid();
    v_negocio    uuid;
    v_codigo     text;
    v_total      bigint;
    v_pendientes bigint;
    v_garantia   bigint;
    v_consolidados bigint;
    v_convertidos bigint;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select n.id, n.codigo_referido
      into v_negocio, v_codigo
      from public.negocios n
     where n.dueno_id = v_uid
     order by n.creado_en, n.id
     limit 1;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select count(*),
           count(*) filter (where r.estado = 'pendiente'),
           count(*) filter (where r.estado = 'pro_pago'),
           count(*) filter (where r.estado = 'consolidado'),
           count(*) filter (where r.estado in ('pro_pago', 'consolidado', 'beneficio_otorgado'))
      into v_total, v_pendientes, v_garantia, v_consolidados, v_convertidos
      from public.negocios_referidos r
     where r.referente_negocio_id = v_negocio;

    return jsonb_build_object(
        'ok', true,
        'negocio_id', v_negocio,
        'codigo', v_codigo,
        'link', public.f4_referido_link(v_codigo),
        'total', v_total,
        'pendientes', v_pendientes,
        'en_garantia', v_garantia,
        'consolidados', v_consolidados,
        'convertidos', v_convertidos,
        'beneficios', 0,
        'faltan_para_proximo_bloque',
        case when (v_convertidos % 10) = 0 then 10 else 10 - (v_convertidos % 10) end
    );
end;
$fn$;

comment on function public.mi_referido_resumen() is
    'Fase 145/146: código/link y progreso propio; incluye en garantía y consolidados.';

revoke all on function public.mi_referido_resumen()
    from public, anon;
grant execute on function public.mi_referido_resumen()
    to authenticated;

commit;

notify pgrst, 'reload schema';
