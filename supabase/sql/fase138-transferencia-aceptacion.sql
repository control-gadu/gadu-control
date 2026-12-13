-- ============================================================================
-- P1.11-G3 · ACEPTACIÓN ATÓMICA DE TRANSFERENCIA
-- ============================================================================
-- El comprador autenticado con el email de la oferta acepta una oferta
-- pendiente. Todo ocurre en una transacción:
--   * locks de oferta y negocio;
--   * revalidación de plan/vigencia/comprador;
--   * cambio de dueno_id con marca específica;
--   * membresías, invitaciones, PIN, corte y auditoría.
--
-- No toca caja, gastos, balance ni syncEngine.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Guard G0: permitir solo la aceptación RPC validada
-- ----------------------------------------------------------------------------
create or replace function public.mt_proteger_dueno_negocio()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_aceptacion text := current_setting('gadu.transferencia_aceptacion', true);
begin
    if new.dueno_id is not distinct from old.dueno_id then
        return new;
    end if;

    if new.dueno_id is null then
        raise exception 'dueno_id no puede quedar vacío'
            using errcode = '42501',
                  detail = 'La titularidad debe transferirse a una cuenta válida.';
    end if;

    -- Aceptación por comprador: la marca contiene el ID de la oferta y el
    -- trigger revalida la oferta real, no solo una bandera.
    if coalesce(v_aceptacion, '') <> '' then
        if not exists (
            select 1
              from public.negocio_transferencias t
             where t.id::text = v_aceptacion
               and t.negocio_id = old.id
               and t.estado = 'pendiente'
               and t.vendedor_id = old.dueno_id
               and t.comprador_email = lower(btrim(coalesce(auth.jwt() ->> 'email', '')))
               and t.expira_en > timezone('utc'::text, now())
               and new.dueno_id = auth.uid()
        ) then
            raise exception 'aceptacion_no_autorizada'
                using errcode = '42501',
                      detail = 'La oferta no está pendiente, expiró o no corresponde al comprador.';
        end if;

        return new;
    end if;

    if auth.role() = 'service_role' then
        return new;
    end if;

    if coalesce(current_setting('gadu.transferencia_titularidad', true), '')
       is distinct from '1' then
        raise exception 'titularidad_protegida'
            using errcode = '42501',
                  detail = 'El cambio de dueño requiere la RPC de transferencia.';
    end if;

    if old.dueno_id is distinct from auth.uid()
       and not public.es_superadmin_aal2() then
        raise exception 'solo_dueno_puede_transferir'
            using errcode = '42501',
                  detail = 'Solo el dueño actual o un superadmin AAL2 puede transferir.';
    end if;

    return new;
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 2. Aceptar oferta
-- ----------------------------------------------------------------------------
create or replace function public.aceptar_transferencia_negocio(
    p_transferencia_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_uid       uuid := auth.uid();
    v_email     text := lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
    v_oferta    public.negocio_transferencias%rowtype;
    v_dueno     uuid;
    v_susc      public.suscripciones%rowtype;
    v_plan      public.planes%rowtype;
begin
    if v_uid is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_sesion');
    end if;

    if p_transferencia_id is null then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    select * into v_oferta
      from public.negocio_transferencias t
     where t.id = p_transferencia_id
     for update;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'no_existe');
    end if;

    if v_oferta.estado <> 'pendiente' then
        return jsonb_build_object('ok', false, 'motivo', 'no_pendiente');
    end if;

    if v_oferta.expira_en <= timezone('utc'::text, now()) then
        update public.negocio_transferencias
           set estado = 'expirada',
               actualizado_en = timezone('utc'::text, now())
         where id = v_oferta.id;
        return jsonb_build_object('ok', false, 'motivo', 'expirada');
    end if;

    if v_email = '' or v_email <> v_oferta.comprador_email then
        return jsonb_build_object('ok', false, 'motivo', 'no_comprador');
    end if;

    select n.dueno_id into v_dueno
      from public.negocios n
     where n.id = v_oferta.negocio_id
     for update;

    if v_dueno is null then
        return jsonb_build_object('ok', false, 'motivo', 'sin_negocio');
    end if;

    if v_dueno is distinct from v_oferta.vendedor_id then
        return jsonb_build_object('ok', false, 'motivo', 'no_vigente');
    end if;

    if not public.negocio_plan_pago_activo(v_oferta.negocio_id) then
        return jsonb_build_object('ok', false, 'motivo', 'plan_no_elegible');
    end if;

    select * into v_susc
      from public.suscripciones s
     where s.negocio_id = v_oferta.negocio_id
     limit 1;

    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'plan_no_elegible');
    end if;

    select * into v_plan
      from public.planes p
     where p.id = v_susc.plan_id
     limit 1;

    perform set_config('gadu.transferencia_titularidad', '1', true);
    perform set_config('gadu.transferencia_aceptacion', v_oferta.id::text, true);

    update public.negocios
       set dueno_id = v_uid,
           pin_contabilidad = null,
           actualizado_en = timezone('utc'::text, now())
     where id = v_oferta.negocio_id;

    -- El trigger mt_alta_dueno ya inserta/actualiza al comprador como admin.
    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values (v_oferta.negocio_id, v_uid, 'admin', true)
    on conflict (negocio_id, usuario_id) do update
        set rol = 'admin',
            activo = true,
            actualizado_en = timezone('utc'::text, now());

    update public.miembros_negocio
       set activo = false,
           actualizado_en = timezone('utc'::text, now())
     where negocio_id = v_oferta.negocio_id
       and usuario_id = v_oferta.vendedor_id
       and usuario_id <> v_uid;

    update public.invitaciones_pendientes
       set usado = true,
           usado_en = timezone('utc'::text, now()),
           usado_por = null
     where negocio_id = v_oferta.negocio_id
       and not usado;

    update public.negocio_transferencias
       set estado = 'aceptada',
           comprador_id = v_uid,
           aceptado_en = timezone('utc'::text, now()),
           corte_en = timezone('utc'::text, now()),
           actualizado_en = timezone('utc'::text, now())
     where id = v_oferta.id;

    perform set_config('gadu.transferencia_aceptacion', '', true);
    perform set_config('gadu.transferencia_titularidad', '', true);

    insert into public.audit_log (
        actor_user_id, actor_email, accion, entidad, entidad_id,
        entidad_email, detalle
    ) values (
        v_uid,
        nullif(v_email, ''),
        'negocio_transferencia_aceptada',
        'negocio_transferencias',
        v_oferta.id::text,
        v_email,
        jsonb_build_object(
            'negocio_id', v_oferta.negocio_id,
            'vendedor_id', v_oferta.vendedor_id,
            'comprador_id', v_uid,
            'plan_codigo', v_plan.codigo,
            'plan_vence_en', v_susc.fecha_vencimiento
        )
    );

    return jsonb_build_object(
        'ok', true,
        'estado', 'aceptada',
        'negocio_id', v_oferta.negocio_id,
        'transferencia_id', v_oferta.id
    );
end;
$fn$;

comment on function public.aceptar_transferencia_negocio(uuid) is
    'G3: acepta una oferta pendiente y transfiere la titularidad en una transacción.';

revoke all on function public.aceptar_transferencia_negocio(uuid)
    from public, anon;
grant execute on function public.aceptar_transferencia_negocio(uuid)
    to authenticated;

notify pgrst, 'reload schema';

commit;
