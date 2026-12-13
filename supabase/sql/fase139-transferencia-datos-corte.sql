-- ============================================================================
-- P1.11-G4 · DATOS, CONSENTIMIENTO Y CORTE CONTABLE
-- ============================================================================
-- El traspaso del mismo negocio conserva catálogo, clientes y landing. No se
-- pueden excluir sin un negocio nuevo (fuera de G4). Los clientes son PII y
-- requieren consentimiento explícito.
--
-- El corte guarda un snapshot de conteos. No escribe ni borra gastos,
-- cash_closures, balance, creado_por ni ninguna fila histórica.
-- ============================================================================

begin;

alter table public.negocio_transferencias
    add column if not exists consentimiento_clientes boolean not null default false,
    add column if not exists consentimiento_en timestamptz,
    add column if not exists corte_detalle jsonb;

comment on column public.negocio_transferencias.consentimiento_clientes is
    'G4: consentimiento explícito para transferir clientes/PII.';
comment on column public.negocio_transferencias.consentimiento_en is
    'G4: momento del consentimiento; no guarda tokens ni PIN.';
comment on column public.negocio_transferencias.corte_detalle is
    'G4: snapshot de conteos al aceptar; nunca modifica las tablas contables.';

-- ----------------------------------------------------------------------------
-- Inicio de oferta con opciones y consentimiento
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
    v_catalogo       boolean;
    v_clientes       boolean;
    v_landing        boolean;
    v_consentimiento boolean;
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
        v_catalogo := coalesce((p_opciones ->> 'catalogo')::boolean, true);
        v_clientes := coalesce((p_opciones ->> 'clientes')::boolean, true);
        v_landing := coalesce((p_opciones ->> 'landing')::boolean, true);
        v_consentimiento := coalesce(
            (p_opciones ->> 'consentimiento_clientes')::boolean, false
        );
    exception when others then
        return jsonb_build_object('ok', false, 'motivo', 'opciones_invalidas');
    end;

    -- Mismo negocio: no se puede “excluir” una parte sin un negocio nuevo.
    if not v_catalogo or not v_clientes or not v_landing then
        return jsonb_build_object('ok', false, 'motivo', 'opcion_no_disponible');
    end if;

    if not v_consentimiento then
        return jsonb_build_object('ok', false, 'motivo', 'consentimiento_requerido');
    end if;

    v_opciones := jsonb_build_object(
        'catalogo', v_catalogo,
        'clientes', v_clientes,
        'landing', v_landing,
        'consentimiento_clientes', v_consentimiento
    );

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
            consentimiento_clientes, consentimiento_en,
            corte_en, expira_en
        ) values (
            v_id, p_negocio_id, v_uid, v_email, 'pendiente',
            v_plan.codigo, v_plan.nombre, v_susc.fecha_vencimiento, v_opciones,
            true, timezone('utc'::text, now()),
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
            'consentimiento_clientes', true,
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

-- ----------------------------------------------------------------------------
-- Trigger de corte: valida opciones y crea snapshot al aceptar
-- ----------------------------------------------------------------------------
create or replace function public.g4_validar_corte_transferencia()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
    v_gastos bigint := 0;
begin
    if new.opciones is null
       or coalesce((new.opciones ->> 'catalogo')::boolean, false) is not true
       or coalesce((new.opciones ->> 'clientes')::boolean, false) is not true
       or coalesce((new.opciones ->> 'landing')::boolean, false) is not true
       or coalesce((new.opciones ->> 'consentimiento_clientes')::boolean, false) is not true
       or new.consentimiento_clientes is not true then
        raise exception 'consentimiento_u_opciones_invalidas'
            using errcode = '23514',
                  detail = 'El traspaso mismo-negocio incluye catálogo, clientes y landing con consentimiento.';
    end if;

    if tg_op = 'UPDATE'
       and old.estado = 'pendiente'
       and new.estado = 'aceptada' then
        if to_regclass('public.gastos') is not null then
            execute 'select count(*) from public.gastos g where g.negocio_id = $1'
               into v_gastos
              using new.negocio_id;
        end if;

        new.corte_en := timezone('utc'::text, now());
        new.corte_detalle := jsonb_build_object(
            'productos', (
                select count(*) from public.productos p
                 where p.negocio_id = new.negocio_id
            ),
            'clientes', (
                select count(*) from public.clientes c
                 where c.negocio_id = new.negocio_id
            ),
            'ventas', (
                select count(*) from public.ventas v
                 where v.negocio_id = new.negocio_id
            ),
            'gastos', v_gastos,
            'cash_closures', (
                select count(*) from public.cash_closures cc
                 where cc.negocio_id = new.negocio_id
            )
        );
    end if;

    return new;
end;
$fn$;

comment on function public.g4_validar_corte_transferencia() is
    'G4: exige opciones completas/consentimiento y guarda conteos de corte sin mutar históricos.';

drop trigger if exists trg_g4_validar_corte_transferencia on public.negocio_transferencias;
create trigger trg_g4_validar_corte_transferencia
before insert or update on public.negocio_transferencias
for each row execute function public.g4_validar_corte_transferencia();

notify pgrst, 'reload schema';

commit;
