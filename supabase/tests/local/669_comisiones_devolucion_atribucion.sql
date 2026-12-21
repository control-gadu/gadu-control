-- ============================================================================
-- 669_comisiones_devolucion_atribucion.sql — M-1 / M-4 (sólo .pgtest)
-- ============================================================================
-- Requiere 20270142160000_comisiones_devolucion_interes_atribucion.sql.
-- Corre en BEGIN/ROLLBACK. NO ejecutar contra Supabase.
--
-- Verifica:
--   M-1: venta con interés devuelta completa → no comisiona (0).
--        (escenario legacy: total con interés construido con replica; f15
--         reemplaza ventas.total por la suma de subtotales en ventas nuevas).
--   M-4: creado_por = A + origen_ref = B → sólo A (no doble).
--        creado_por = dueña/empleada → cae a origen_ref (B).
--        creado_por = A + origen_ref = A → una sola vez.
--        A inactiva → la venta cae a origen_ref (B).
--   rendimiento_revendedoras no duplica.
--   registrar_liquidacion_revendedora usa el saldo pendiente corregido.
-- ============================================================================

begin;
set client_min_messages = notice;

do $qa$
declare
    v_owner uuid := gen_random_uuid();
    v_emp   uuid := gen_random_uuid();
    v_rev_a uuid := gen_random_uuid();
    v_rev_b uuid := gen_random_uuid();
    v_neg   uuid;
    v_cli   uuid;
    v_s1    uuid;
    v_s2    uuid;
    v_s3    uuid;
    v_s4    uuid;
    v_s5    uuid;
    v_s6    uuid;
    v_item_s4 uuid;
    v_res   jsonb;
    v_fila  jsonb;
begin
    -- ------------------------------------------------------------------
    -- 0. Fixtures (como postgres: auth.uid() aún es NULL)
    -- ------------------------------------------------------------------
    insert into auth.users (id, email)
    values
        (v_owner, 'f173-owner@test.local'),
        (v_emp,   'f173-empleada@test.local'),
        (v_rev_a, 'f173-rev-a@test.local'),
        (v_rev_b, 'f173-rev-b@test.local');

    insert into public.negocios (dueno_id, nombre_negocio, slug)
    values (v_owner, 'QA M-1/M-4 comisiones', 'f173-comisiones')
    returning id into v_neg;

    insert into public.miembros_negocio
        (negocio_id, usuario_id, rol, activo, porcentaje_comision)
    values
        (v_neg, v_emp,   'empleado',   true, 0),
        (v_neg, v_rev_a, 'revendedor', true, 10),
        (v_neg, v_rev_b, 'revendedor', true, 20);

    insert into public.clientes (user_id, negocio_id, nombre, creado_por)
    values (v_rev_a, v_neg, 'Cliente M comisiones', v_rev_a)
    returning id into v_cli;

    -- Ventas: creado_por/origen_ref explícitos.
    -- S1: revendedora A carga una venta que llegó por el link de B (M-4 doble).
    insert into public.ventas
        (user_id, negocio_id, cliente_id, total, creado_por, origen_ref)
    values (v_rev_a, v_neg, v_cli, 1000, v_rev_a, v_rev_b)
    returning id into v_s1;

    -- El total real lo calcula f15_venta_items_after desde los subtotales.
    insert into public.venta_items
        (user_id, venta_id, negocio_id, nombre_producto, cantidad,
         precio_unitario, subtotal)
    values (v_rev_a, v_s1, v_neg, 'Ítem S1', 1, 1000, 1000);

    -- S2: la carga la dueña (no revendedora) → cae a origen_ref B.
    insert into public.ventas
        (user_id, negocio_id, cliente_id, total, creado_por, origen_ref)
    values (v_owner, v_neg, v_cli, 500, v_owner, v_rev_b)
    returning id into v_s2;

    insert into public.venta_items
        (user_id, venta_id, negocio_id, nombre_producto, cantidad,
         precio_unitario, subtotal)
    values (v_owner, v_s2, v_neg, 'Ítem S2', 1, 500, 500);

    -- S3: creado_por = origen_ref = A → una sola vez.
    insert into public.ventas
        (user_id, negocio_id, cliente_id, total, creado_por, origen_ref)
    values (v_rev_a, v_neg, v_cli, 300, v_rev_a, v_rev_a)
    returning id into v_s3;

    insert into public.venta_items
        (user_id, venta_id, negocio_id, nombre_producto, cantidad,
         precio_unitario, subtotal)
    values (v_rev_a, v_s3, v_neg, 'Ítem S3', 1, 300, 300);

    -- S4 (M-1, escenario legacy): base 1000 con 30% de interés → total 1300;
    -- se devuelve completa. OJO: los triggers f15 vigentes fuerzan en toda
    -- venta nueva `ventas.total = sum(venta_items.subtotal)` (sin interés);
    -- para reproducir el caso legacy con el interés dentro de `ventas.total`
    -- insertamos con session_replication_role=replica (sin triggers f15) y
    -- volvemos a 'origin' al terminar.
    perform set_config('session_replication_role', 'replica', true);
    insert into public.ventas
        (user_id, negocio_id, cliente_id, total, creado_por, origen_ref)
    values (v_rev_a, v_neg, v_cli, 1300, v_rev_a, null)
    returning id into v_s4;

    -- Ítem con subtotal base 1000: es lo que registrar_devolucion suma a
    -- devuelto_total.
    insert into public.venta_items
        (user_id, venta_id, negocio_id, nombre_producto, cantidad,
         precio_unitario, subtotal)
    values (v_rev_a, v_s4, v_neg, 'Producto con interés', 1, 1000, 1000)
    returning id into v_item_s4;
    perform set_config('session_replication_role', 'origin', true);

    -- S5: la carga una empleada (no revendedora) → cae a origen_ref B.
    insert into public.ventas
        (user_id, negocio_id, cliente_id, total, creado_por, origen_ref)
    values (v_emp, v_neg, v_cli, 400, v_emp, v_rev_b)
    returning id into v_s5;

    insert into public.venta_items
        (user_id, venta_id, negocio_id, nombre_producto, cantidad,
         precio_unitario, subtotal)
    values (v_emp, v_s5, v_neg, 'Ítem S5', 1, 400, 400);

    -- S6: la carga la dueña → cae a origen_ref A.
    insert into public.ventas
        (user_id, negocio_id, cliente_id, total, creado_por, origen_ref)
    values (v_owner, v_neg, v_cli, 700, v_owner, v_rev_a)
    returning id into v_s6;

    insert into public.venta_items
        (user_id, venta_id, negocio_id, nombre_producto, cantidad,
         precio_unitario, subtotal)
    values (v_owner, v_s6, v_neg, 'Ítem S6', 1, 700, 700);

    -- ------------------------------------------------------------------
    -- 1. Antes de devolver: A = 1000+300+1300+700 = 3300; B = 500+400 = 900
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_rev_a::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev_a::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.calcular_rendimiento_revendedora(v_rev_a, v_neg);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true
       or (v_res ->> 'ventas_totales')::numeric is distinct from 3300
       or (v_res ->> 'comision')::numeric is distinct from 330
       or (v_res ->> 'monto_a_transferir')::numeric is distinct from 2970 then
        raise exception 'M-1/M-4 FALLÓ: antes de devolver A=%', v_res;
    end if;

    perform set_config('request.jwt.claim.sub', v_rev_b::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev_b::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.calcular_rendimiento_revendedora(v_rev_b, v_neg);
    -- Si el OR duplicara, B incluiría S1 (1000) y daría 1900; debe dar 900.
    if coalesce((v_res ->> 'ok')::boolean, false) is not true
       or (v_res ->> 'ventas_totales')::numeric is distinct from 900
       or (v_res ->> 'comision')::numeric is distinct from 180
       or (v_res ->> 'monto_a_transferir')::numeric is distinct from 720 then
        raise exception 'M-4 FALLÓ: B duplica la venta de A (esperado 900): %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 2. M-1: devolución TOTAL de la venta con interés (S4) como dueña
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    -- La devolución del escenario legacy también va sin triggers f15: con
    -- ellos, el UPDATE de ventas recalcularía total = sum(subtotal) = 1000.
    perform set_config('session_replication_role', 'replica', true);
    v_res := public.registrar_devolucion(
        v_s4,
        jsonb_build_array(
            jsonb_build_object('venta_item_id', v_item_s4, 'cantidad', 1)
        ),
        'Devolución completa M-1',
        'm1-clave'
    );
    perform set_config('session_replication_role', 'origin', true);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true
       or v_res ->> 'estado' is distinct from 'devuelta'
       or (v_res ->> 'devuelto_total')::numeric is distinct from 1000 then
        raise exception 'M-1 FALLÓ: la devolución total no dejó el estado esperado: %', v_res;
    end if;

    -- S4: total 1300, devuelto_total 1000 (sin interés), estado devuelta.
    if not exists (
        select 1 from public.ventas
         where id = v_s4 and total = 1300 and devuelto_total = 1000
           and estado = 'devuelta'
    ) then
        raise exception 'M-1 FALLÓ: fixture de venta devuelta inesperado';
    end if;

    -- Tras la devolución total: A = 3300 - 1300 = 2000 (sin el interés).
    perform set_config('request.jwt.claim.sub', v_rev_a::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev_a::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.calcular_rendimiento_revendedora(v_rev_a, v_neg);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true
       or (v_res ->> 'ventas_totales')::numeric is distinct from 2000
       or (v_res ->> 'comision')::numeric is distinct from 200
       or (v_res ->> 'monto_a_transferir')::numeric is distinct from 1800 then
        raise exception 'M-1 FALLÓ: la venta devuelta con interés sigue comisionando: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 3. rendimiento_revendedoras refleja lo mismo
    -- ------------------------------------------------------------------
    perform set_config('request.jwt.claim.sub', v_owner::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_owner::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.rendimiento_revendedoras(v_neg);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true then
        raise exception 'M-1/M-4 FALLÓ: rendimiento_revendedoras=%', v_res;
    end if;

    select x into v_fila
      from jsonb_array_elements(v_res -> 'revendedoras') x
     where x ->> 'revendedora_id' = v_rev_a::text;
    if v_fila is null or (v_fila ->> 'ventas_totales')::numeric is distinct from 2000 then
        raise exception 'M-1/M-4 FALLÓ: rendimiento_revendedoras A=%', v_fila;
    end if;

    select x into v_fila
      from jsonb_array_elements(v_res -> 'revendedoras') x
     where x ->> 'revendedora_id' = v_rev_b::text;
    if v_fila is null or (v_fila ->> 'ventas_totales')::numeric is distinct from 900 then
        raise exception 'M-1/M-4 FALLÓ: rendimiento_revendedoras B=%', v_fila;
    end if;

    -- ------------------------------------------------------------------
    -- 4. Liquidación: A puede retirar 1800; B no puede pasar su pendiente
    -- ------------------------------------------------------------------
    v_res := public.registrar_liquidacion_revendedora(v_rev_a, 1800, 'M-1/M-4', v_neg);
    if coalesce((v_res ->> 'ok')::boolean, false) is not true then
        raise exception 'M-1/M-4 FALLÓ: liquidación válida de A rechazada: %', v_res;
    end if;

    v_res := public.registrar_liquidacion_revendedora(v_rev_b, 721, 'M-1/M-4 exceso', v_neg);
    if (v_res ->> 'motivo') is distinct from 'excede_pendiente' then
        raise exception 'M-1/M-4 FALLÓ: B pudo liquidar más que su pendiente: %', v_res;
    end if;

    -- ------------------------------------------------------------------
    -- 5. A inactiva: la venta de A con link de B cae a B (precedencia)
    -- ------------------------------------------------------------------
    update public.miembros_negocio
       set activo = false
     where negocio_id = v_neg and usuario_id = v_rev_a;

    perform set_config('request.jwt.claim.sub', v_rev_b::text, true);
    perform set_config(
        'request.jwt.claims',
        jsonb_build_object('sub', v_rev_b::text, 'role', 'authenticated', 'aal', 'aal1')::text,
        true
    );
    v_res := public.calcular_rendimiento_revendedora(v_rev_b, v_neg);
    -- B = 900 + S1 1000 = 1900 (A inactiva ya no es revendedora atribuida).
    if coalesce((v_res ->> 'ok')::boolean, false) is not true
       or (v_res ->> 'ventas_totales')::numeric is distinct from 1900 then
        raise exception 'M-4 FALLÓ: con A inactiva la venta no cae a B: %', v_res;
    end if;

    raise notice 'TODO OK — M-1/M-4: devolución con interés no comisiona y la atribución es única (A → B solo si A no es revendedora activa)';
end
$qa$;

rollback;
