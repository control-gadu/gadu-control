-- ============================================================================
-- P1.11-G2 · OFERTA DE TRANSFERENCIA (SIN CAMBIAR DUENO_ID)
-- ============================================================================
-- Solo oferta/cancelación. No cambia dueno_id, membresías, caja ni datos
-- contables. La aceptación definitiva queda para G3.
-- ============================================================================

begin;

create table if not exists public.negocio_transferencias (
    id                  uuid primary key default gen_random_uuid(),
    negocio_id          uuid not null references public.negocios(id) on delete restrict,
    vendedor_id         uuid not null references auth.users(id) on delete restrict,
    comprador_id        uuid references auth.users(id) on delete restrict,
    comprador_email     text not null,
    estado              text not null default 'pendiente'
                        check (estado in ('pendiente', 'aceptada', 'cancelada', 'expirada')),
    plan_codigo         text not null,
    plan_nombre         text,
    plan_vence_en       timestamptz,
    opciones            jsonb not null default '{}'::jsonb,
    corte_en            timestamptz not null default timezone('utc'::text, now()),
    creado_en           timestamptz not null default timezone('utc'::text, now()),
    actualizado_en      timestamptz not null default timezone('utc'::text, now()),
    expira_en           timestamptz not null,
    aceptado_en         timestamptz,
    cancelado_en        timestamptz,
    motivo_cancelacion  text
);

comment on table public.negocio_transferencias is
    'G2: ofertas de transferencia de titularidad; no cambia dueno_id por sí sola.';
comment on column public.negocio_transferencias.opciones is
    'Opciones saneadas (catalogo/clientes/landing); nunca PIN, token ni secretos.';
comment on column public.negocio_transferencias.corte_en is
    'Snapshot del momento de la oferta; la aceptación y el corte definitivo son G3.';

create unique index if not exists negocio_transferencia_pendiente_uidx
    on public.negocio_transferencias(negocio_id)
    where estado = 'pendiente';

alter table public.negocio_transferencias enable row level security;

revoke all on public.negocio_transferencias from public, anon, authenticated;
grant select on public.negocio_transferencias to authenticated;

drop policy if exists negocio_transferencias_select_partes on public.negocio_transferencias;
create policy negocio_transferencias_select_partes
    on public.negocio_transferencias
    for select
    using (
        vendedor_id = auth.uid()
        or comprador_id = auth.uid()
        or lower(btrim(coalesce(auth.jwt() ->> 'email', ''))) = comprador_email
        or public.es_superadmin_aal2()
    );

-- ----------------------------------------------------------------------------
-- Iniciar oferta
-- ----------------------------------------------------------------------------
create or replace function public.iniciar_transferencia_negocio(
    p_negocio_id uuid,
    p_email_comprador text,
    p_opciones jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid            uuid := auth.uid();
    v_dueno          uuid;
    v_email          text;
    v_email_vendedor text;
    v_plan           public.planes%rowtype;
    v_susc           public.suscripciones%rowtype;
    v_opciones       jsonb;
    v_id             uuid;
    v_expira         timestamptz;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select n.dueno_id into v_dueno
      from public.negocios n
     where n.id = p_negocio_id
     for update;

    if v_dueno is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_dueno is distinct from v_uid then
        return jsonb_build_object('ok', false, 'motivo', 'no_dueno');
    end if;

    if not public.negocio_plan_pago_activo(p_negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'plan_no_elegible');
    end if;

    v_email := lower(btrim(coalesce(p_email_comprador, '')));
    if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then
        return jsonb_build_object('ok', false, 'motivo', 'email_invalido');
    end if;

    select nullif(lower(btrim(u.email)), '') into v_email_vendedor
      from auth.users u
     where u.id = v_uid
     limit 1;

    if v_email_vendedor is not null and v_email = v_email_vendedor then
        return jsonb_build_object('ok', false, 'motivo', 'email_propio');
    end if;

    if exists (
        select 1
          from public.negocio_transferencias t
         where t.negocio_id = p_negocio_id
           and t.estado = 'pendiente'
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'pendiente');
    end if;

    if exists (
        select 1
          from public.cash_closures c
         where c.negocio_id = p_negocio_id
           and coalesce(c.estado, 'cerrado') <> 'cerrado'
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'caja_abierta');
    end if;

    if p_opciones is not null and jsonb_typeof(p_opciones) <> 'object' then
        return jsonb_build_object('ok', false, 'motivo', 'opciones_invalidas');
    end if;

    begin
        v_opciones := jsonb_build_object(
            'catalogo', coalesce((p_opciones ->> 'catalogo')::boolean, true),
            'clientes', coalesce((p_opciones ->> 'clientes')::boolean, false),
            'landing', coalesce((p_opciones ->> 'landing')::boolean, true)
        );
    exception when others then
        return jsonb_build_object('ok', false, 'motivo', 'opciones_invalidas');
    end;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'plan_no_elegible');
    end if;

    select * into v_plan
      from public.planes p
     where p.id = v_susc.plan_id
     limit 1;

    if v_plan.codigo is null then
        return jsonb_build_object('ok', false, 'motivo', 'plan_no_elegible');
    end if;

    v_id := gen_random_uuid();
    v_expira := timezone('utc'::text, now()) + interval '7 days';

    begin
        insert into public.negocio_transferencias (
            id, negocio_id, vendedor_id, comprador_email, estado,
            plan_codigo, plan_nombre, plan_vence_en, opciones,
            corte_en, expira_en
        ) values (
            v_id, p_negocio_id, v_uid, v_email, 'pendiente',
            v_plan.codigo, v_plan.nombre, v_susc.fecha_vencimiento, v_opciones,
            timezone('utc'::text, now()), v_expira
        );
    exception when unique_violation then
        return jsonb_build_object('ok', false, 'motivo', 'pendiente');
    end;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id,
        entidad_email, detalle
    ) values (
        v_uid,
        v_email_vendedor,
        'negocio_transferencia_ofertada',
        'negocio_transferencias',
        v_id::text,
        v_email,
        jsonb_build_object(
            'negocio_id', p_negocio_id,
            'plan_codigo', v_plan.codigo,
            'plan_vence_en', v_susc.fecha_vencimiento,
            'opciones', v_opciones,
            'expira_en', v_expira
        )
    );

    return jsonb_build_object(
        'ok', true,
        'transferencia_id', v_id,
        'estado', 'pendiente',
        'expira_en', v_expira
    );
end;
$fn$;

comment on function public.iniciar_transferencia_negocio(uuid, text, jsonb) is
    'G2: crea una oferta pendiente; no cambia dueno_id.';

-- ----------------------------------------------------------------------------
-- Cancelar oferta
-- ----------------------------------------------------------------------------
create or replace function public.cancelar_transferencia_negocio(
    p_transferencia_id uuid,
    p_motivo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid    uuid := auth.uid();
    v_oferta public.negocio_transferencias%rowtype;
    v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
    v_email  text;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    select * into v_oferta
      from public.negocio_transferencias t
     where t.id = p_transferencia_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    if v_oferta.vendedor_id is distinct from v_uid then
        return jsonb_build_object('ok', false, 'motivo', 'no_autorizado');
    end if;

    if v_oferta.estado <> 'pendiente' then
        return jsonb_build_object('ok', false, 'motivo', 'no_pendiente');
    end if;

    update public.negocio_transferencias
       set estado = 'cancelada',
           cancelado_en = timezone('utc'::text, now()),
           actualizado_en = timezone('utc'::text, now()),
           motivo_cancelacion = v_motivo
     where id = v_oferta.id;

    select nullif(lower(btrim(u.email)), '') into v_email
      from auth.users u where u.id = v_uid limit 1;

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id,
        entidad_email, detalle
    ) values (
        v_uid,
        v_email,
        'negocio_transferencia_cancelada',
        'negocio_transferencias',
        v_oferta.id::text,
        v_oferta.comprador_email,
        jsonb_build_object(
            'negocio_id', v_oferta.negocio_id,
            'motivo', v_motivo
        )
    );

    return jsonb_build_object('ok', true, 'estado', 'cancelada');
end;
$fn$;

comment on function public.cancelar_transferencia_negocio(uuid, text) is
    'G2: cancela una oferta pendiente; no cambia dueno_id.';

-- ----------------------------------------------------------------------------
-- Consultar oferta pendiente
-- ----------------------------------------------------------------------------
create or replace function public.transferencia_negocio_actual(p_negocio_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid    uuid := auth.uid();
    v_dueno  uuid;
    v_oferta public.negocio_transferencias%rowtype;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select n.dueno_id into v_dueno
      from public.negocios n where n.id = p_negocio_id;

    if v_dueno is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_dueno is distinct from v_uid then
        return jsonb_build_object('ok', false, 'motivo', 'no_dueno');
    end if;

    select * into v_oferta
      from public.negocio_transferencias t
     where t.negocio_id = p_negocio_id
       and t.estado = 'pendiente'
     order by t.creado_en desc
     limit 1;

    if not found then
        return jsonb_build_object('ok', true, 'transferencia', null);
    end if;

    return jsonb_build_object(
        'ok', true,
        'transferencia', jsonb_build_object(
            'id', v_oferta.id,
            'negocio_id', v_oferta.negocio_id,
            'comprador_email', v_oferta.comprador_email,
            'estado', v_oferta.estado,
            'plan_codigo', v_oferta.plan_codigo,
            'plan_nombre', v_oferta.plan_nombre,
            'plan_vence_en', v_oferta.plan_vence_en,
            'opciones', v_oferta.opciones,
            'corte_en', v_oferta.corte_en,
            'expira_en', v_oferta.expira_en
        )
    );
end;
$fn$;

comment on function public.transferencia_negocio_actual(uuid) is
    'G2: devuelve la oferta pendiente del dueño; solo lectura.';

revoke all on function public.iniciar_transferencia_negocio(uuid, text, jsonb)
    from public, anon;
grant execute on function public.iniciar_transferencia_negocio(uuid, text, jsonb)
    to authenticated;

revoke all on function public.cancelar_transferencia_negocio(uuid, text)
    from public, anon;
grant execute on function public.cancelar_transferencia_negocio(uuid, text)
    to authenticated;

revoke all on function public.transferencia_negocio_actual(uuid)
    from public, anon;
grant execute on function public.transferencia_negocio_actual(uuid)
    to authenticated;

notify pgrst, 'reload schema';

commit;
