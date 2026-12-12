-- ============================================================================
-- 628_reembolso_unico.sql — VERIFICACIÓN LOCAL P1.3
-- ============================================================================
-- SOLO `.pgtest`. Requiere la migración 20270141600000.
-- Simula: reembolso aprobado -> recontratación Pro -> segundo intento.
-- Hace ROLLBACK al final.
-- ============================================================================

begin;

set local request.jwt.claims =
    '{"sub":"44444444-4444-4444-4444-444444444444","aal":"aal2"}';

do $qa$
declare
    v_negocio uuid;
    v_pago    uuid;
    v_pro     uuid;
    v_r1      jsonb;
    v_r2      jsonb;
    v_count   integer;
begin
    select s.negocio_id
      into v_negocio
      from public.suscripciones s
     where s.garantia_hasta > timezone('utc'::text, now())
       and s.garantia_estado = 'vigente'
       and exists (
           select 1
             from public.suscripcion_pagos p
            where p.negocio_id = s.negocio_id
              and p.tipo = 'alta'
              and p.estado = 'confirmado'
       )
     order by s.negocio_id
     limit 1;

    if not found then
        raise exception 'No hay negocio con garantía para 628';
    end if;

    select p.id
      into v_pago
      from public.suscripcion_pagos p
     where p.negocio_id = v_negocio
       and p.tipo = 'alta'
       and p.estado = 'confirmado'
     order by p.creado_en
     limit 1;

    select id into v_pro from public.planes where codigo = 'pro' limit 1;

    v_r1 := public.admin_reembolsar_primer_mes(v_negocio, 'test P1.3');
    if coalesce((v_r1->>'ok')::boolean, false) is not true then
        raise exception 'Primer reembolso falló: %', v_r1;
    end if;

    -- Simula una recontratación: el plan vuelve a Pro y la garantía se resetea.
    update public.suscripciones
       set plan_id = v_pro,
           estado = 'activo',
           garantia_estado = 'vigente',
           garantia_hasta = timezone('utc'::text, now()) + interval '20 days',
           fecha_vencimiento = timezone('utc'::text, now()) + interval '30 days'
     where negocio_id = v_negocio;

    v_r2 := public.admin_reembolsar_primer_mes(v_negocio, 'test P1.3 segundo');
    if coalesce(v_r2->>'motivo', '') <> 'ya_reembolsado' then
        raise exception 'Segundo intento no fue bloqueado: %', v_r2;
    end if;

    select count(*) into v_count
      from public.suscripcion_pagos
     where tipo = 'reembolso'
       and reembolso_de = v_pago;

    if v_count <> 1 then
        raise exception 'El pago % tiene % reembolsos', v_pago, v_count;
    end if;

    raise notice 'TODO OK — un pago de alta no se reembolsó dos veces';
end;
$qa$;

rollback;
