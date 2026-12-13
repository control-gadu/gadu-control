-- ============================================================================
-- P1.11-G1 · ELEGIBILIDAD PRO / PREMIUM PARA TRASPASO
-- ============================================================================
-- Solo lectura. No cambia dueno_id ni ejecuta transferencias.
--
-- Regla:
--   * plan pago activo = suscripciones + planes (pro|premium), estado activo,
--     no vencido, sin es_lifetime y sin Prueba Pro activa.
--   * No depende de negocios.plan_pro, negocios.plan_codigo ni del entitlement
--     de Turnos.
-- ============================================================================

begin;

create or replace function public.negocio_plan_pago_activo(p_negocio_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $fn$
    select exists (
        select 1
          from public.suscripciones s
          join public.planes p on p.id = s.plan_id
         where s.negocio_id = p_negocio_id
           and p.codigo in ('pro', 'premium')
           and coalesce(s.estado, '') = 'activo'
           and (s.fecha_vencimiento is null
                or s.fecha_vencimiento >= timezone('utc'::text, now()))
           and not coalesce(s.es_lifetime, false)
           and not public.es_prueba_pro_activa(p_negocio_id)
    );
$fn$;

comment on function public.negocio_plan_pago_activo(uuid) is
    'G1: plan Pro/Premium pago y vigente; excluye Freemium, Prueba Pro y Founder.';

create or replace function public.puede_transferir_negocio(p_negocio_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid          uuid := auth.uid();
    v_dueno        uuid;
    v_susc         public.suscripciones%rowtype;
    v_plan         public.planes%rowtype;
    v_es_prueba    boolean := false;
    v_puede        boolean := false;
    v_motivo       text := 'ok';
begin
    if v_uid is null then
        return jsonb_build_object(
            'ok', false,
            'puede_transferir', false,
            'motivo', 'sin_sesion'
        );
    end if;

    if p_negocio_id is null then
        return jsonb_build_object(
            'ok', false,
            'puede_transferir', false,
            'motivo', 'sin_negocio'
        );
    end if;

    select n.dueno_id into v_dueno
      from public.negocios n
     where n.id = p_negocio_id;

    if v_dueno is null then
        return jsonb_build_object(
            'ok', false,
            'puede_transferir', false,
            'motivo', 'sin_negocio'
        );
    end if;

    if v_dueno is distinct from v_uid then
        return jsonb_build_object(
            'ok', false,
            'puede_transferir', false,
            'motivo', 'no_dueno',
            'negocio_id', p_negocio_id
        );
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = p_negocio_id
     limit 1;

    if not found then
        return jsonb_build_object(
            'ok', true,
            'puede_transferir', false,
            'motivo', 'sin_suscripcion',
            'negocio_id', p_negocio_id
        );
    end if;

    select * into v_plan
      from public.planes p
     where p.id = v_susc.plan_id
     limit 1;

    v_es_prueba := public.es_prueba_pro_activa(p_negocio_id);

    if coalesce(v_susc.es_lifetime, false) then
        v_motivo := 'founder';
    elsif v_es_prueba then
        v_motivo := 'prueba_pro';
    elsif v_plan.codigo is null
          or v_plan.codigo not in ('pro', 'premium') then
        v_motivo := 'plan_no_elegible';
    elsif coalesce(v_susc.estado, '') <> 'activo'
          or (v_susc.fecha_vencimiento is not null
              and v_susc.fecha_vencimiento < timezone('utc'::text, now())) then
        v_motivo := 'plan_vencido';
    else
        v_puede := true;
        v_motivo := 'ok';
    end if;

    return jsonb_build_object(
        'ok', true,
        'puede_transferir', v_puede,
        'motivo', v_motivo,
        'negocio_id', p_negocio_id,
        'plan_codigo', coalesce(v_plan.codigo, 'freemium'),
        'plan_nombre', coalesce(v_plan.nombre, 'Freemium'),
        'vence_en', v_susc.fecha_vencimiento,
        'es_lifetime', coalesce(v_susc.es_lifetime, false),
        'es_prueba_pro', v_es_prueba
    );
end;
$fn$;

comment on function public.puede_transferir_negocio(uuid) is
    'G1: estado de elegibilidad de traspaso para el dueño; solo lectura, sin fallback.';

revoke all on function public.negocio_plan_pago_activo(uuid)
    from public, anon, authenticated;
revoke all on function public.puede_transferir_negocio(uuid)
    from public, anon;
grant execute on function public.puede_transferir_negocio(uuid)
    to authenticated;

notify pgrst, 'reload schema';

commit;
