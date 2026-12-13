-- ============================================================================
-- P1.11-F · NEGOCIO EXPLÍCITO EN ENTITLEMENT DE TURNOS POR EMAIL
-- ============================================================================
-- _entitlement_turnos_de y entitlement_turnos_por_email aceptan un negocio
-- explícito. Con NULL conservan el fallback al más antiguo. Con un negocio
-- ajeno/inactivo lanzan 42501; nunca devuelven el entitlement de otro comercio.
--
-- No toca tablas, RLS, gastos, caja, balance ni syncEngine.
-- ============================================================================

begin;

drop function if exists public.entitlement_turnos_por_email(text);
drop function if exists public._entitlement_turnos_de(uuid);
create or replace function public._entitlement_turnos_de(p_uid uuid, p_negocio_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_negocio           uuid;
    v_ahora             timestamptz := timezone('utc'::text, now());
    v_plan_codigo       text;
    v_es_lifetime       boolean := false;
    v_pro_trial_hasta   timestamptz;
    v_pro_trial_usado   boolean := false;
    v_fecha_visible     timestamptz;
    v_fecha_vencimiento timestamptz;
    v_plan              text;
    v_pro               boolean := false;
    v_trial             boolean := false;
    v_source            text;
    v_valid_until       timestamptz;
begin
    if p_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_negocio_id is not null then
        if not exists (
            select 1 from public.negocios n
             where n.id = p_negocio_id and n.dueno_id = p_uid
        ) and not exists (
            select 1 from public.miembros_negocio m
             where m.negocio_id = p_negocio_id
               and m.usuario_id = p_uid
               and m.activo
        ) then
            raise exception 'negocio_no_autorizado'
                using errcode = '42501',
                      detail = 'El negocio no pertenece a la cuenta o la membresía está inactiva.';
        end if;
        v_negocio := p_negocio_id;
    else
        select s.id
          into v_negocio
          from (
                select n.id, n.creado_en
                  from public.negocios n
                 where n.dueno_id = p_uid
                union all
                select n.id, m.creado_en
                  from public.miembros_negocio m
                  join public.negocios n on n.id = m.negocio_id
                 where m.usuario_id = p_uid
                   and m.activo
          ) s
         order by s.creado_en, s.id
         limit 1;
    end if;

    if v_negocio is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    select p.codigo,
           coalesce(su.es_lifetime, false),
           su.pro_trial_hasta,
           coalesce(su.pro_trial_usado, false),
           su.fecha_visible_hasta,
           su.fecha_vencimiento
      into v_plan_codigo,
           v_es_lifetime,
           v_pro_trial_hasta,
           v_pro_trial_usado,
           v_fecha_visible,
           v_fecha_vencimiento
      from public.suscripciones su
      join public.planes p on p.id = su.plan_id
     where su.negocio_id = v_negocio
     limit 1;

    if not found then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'sin_negocio',
            'error', 'El negocio no tiene una suscripciÃ³n asociada.'
        );
    end if;

    if v_es_lifetime then
        v_plan := 'founder';
        v_pro := true;
        v_trial := false;
        v_source := 'founder';
        v_valid_until := null;
    elsif v_plan_codigo in ('pro', 'premium') then
        -- Un plan pago manda sobre cualquier resto de prueba.
        v_source := 'paid';
        v_valid_until := coalesce(v_fecha_visible, v_fecha_vencimiento);
        if v_valid_until is not null and v_valid_until > v_ahora then
            v_plan := v_plan_codigo;
            v_pro := true;
            v_trial := false;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    elsif v_pro_trial_hasta is not null then
        -- La prueba conserva plan_id Freemium; se reconoce por su fecha.
        v_source := 'trial';
        v_valid_until := v_pro_trial_hasta;
        if v_pro_trial_usado and v_pro_trial_hasta > v_ahora then
            v_plan := 'pro';
            v_pro := true;
            v_trial := true;
        else
            v_plan := 'freemium';
            v_pro := false;
            v_trial := false;
        end if;
    else
        v_plan := 'freemium';
        v_pro := false;
        v_trial := false;
        v_source := 'freemium';
        v_valid_until := null;
    end if;

    return jsonb_build_object(
        'ok', true,
        'version', 1,
        'subject', p_uid,
        'negocio_id', v_negocio,
        'plan', v_plan,
        'pro', v_pro,
        'trial', v_trial,
        'source', v_source,
        'valid_until', v_valid_until,
        'trial_hasta', case
            when v_source = 'trial' then v_valid_until
            else null
        end,
        'features', jsonb_build_object('turnos_pro', v_pro),
        'issued_at', v_ahora
    );
end;
$fn$;

create or replace function public.entitlement_turnos_por_email(p_email text, p_negocio_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_email text := lower(btrim(coalesce(p_email, '')));
    v_uid   uuid;
begin
    if v_email = ''
       or length(v_email) > 320
       or position('@' in v_email) = 0
       or position(' ' in v_email) > 0 then
        return jsonb_build_object(
            'ok', false,
            'motivo', 'contrato_invalido',
            'error', 'email invÃ¡lido'
        );
    end if;

    select u.id
      into v_uid
      from auth.users u
     where lower(u.email) = v_email
       and u.email_confirmed_at is not null
       and u.deleted_at is null
     order by u.created_at asc
     limit 1;

    if v_uid is null then
        -- No hay cuenta verificada en Control con ese email: sin vÃ­nculo.
        return jsonb_build_object(
            'ok', false,
            'motivo', 'error',
            'error', 'sin_vinculacion'
        );
    end if;

    return public._entitlement_turnos_de(v_uid, p_negocio_id);
end;
$fn$;
comment on function public._entitlement_turnos_de(uuid, uuid) is
    'P1.11-F: entitlement por uid y negocio explícito; NULL conserva el fallback.';

comment on function public.entitlement_turnos_por_email(text, uuid) is
    'P1.11-F: entitlement por email verificado y negocio explícito. Solo service_role.';

revoke all on function public._entitlement_turnos_de(uuid, uuid)
    from public, anon, authenticated;
revoke all on function public.entitlement_turnos_por_email(text, uuid)
    from public, anon, authenticated;
grant execute on function public.entitlement_turnos_por_email(text, uuid)
    to service_role;

notify pgrst, 'reload schema';

commit;
