-- ============================================================================
-- 629_landing_vencida.sql — VERIFICACIÓN LOCAL P1.4
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141610000.
-- Publica una landing de un negocio Pro, la vence y luego la renueva.
-- Hace ROLLBACK al final.
-- ============================================================================

begin;

do $qa$
declare
    v_negocio uuid;
    v_slug    text;
    v_res     jsonb;
begin
    select n.id, n.slug
      into v_negocio, v_slug
      from public.negocios n
      join public.suscripciones s on s.negocio_id = n.id
      join public.planes p on p.id = s.plan_id
     where p.codigo = 'pro'
     order by n.id
     limit 1;

    if not found then
        raise exception 'No hay negocio Pro para 629';
    end if;

    update public.negocios
       set landing_publicada = true,
           plan_pro = true
     where id = v_negocio;

    update public.suscripciones
       set estado = 'activo',
           fecha_vencimiento = timezone('utc'::text, now()) - interval '1 day'
     where negocio_id = v_negocio;

    v_res := public.landing_publica(v_slug);
    if coalesce((v_res->>'ok')::boolean, false)
       or coalesce(v_res->>'motivo', '') <> 'no_publicada' then
        raise exception 'Landing vencida siguió pública: %', v_res;
    end if;

    update public.suscripciones
       set fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_negocio;

    v_res := public.landing_publica(v_slug);
    if not coalesce((v_res->>'ok')::boolean, false) then
        raise exception 'Landing vigente no volvió a servirse: %', v_res;
    end if;

    raise notice 'TODO OK — landing vencida bloqueada y vigente servida';
end;
$qa$;

rollback;
