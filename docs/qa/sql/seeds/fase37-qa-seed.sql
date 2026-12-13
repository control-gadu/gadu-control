-- ============================================================================
-- FASE 37 — SEED AISLADO DE QA E2E
-- ============================================================================
-- Crea el tenant "Boutique QA Test" y carga productos, clientes, ventas,
-- cuotas, pagos y un cierre de caja con diferencia.
--
-- NO usar en producción sin cambiar los 4 emails de abajo por cuentas QA.
-- Esas cuentas deben existir en Supabase Auth (creadas desde el dashboard).
--
-- El script borra y recrea SOLO el tenant QA con el UUID fijo de abajo.
-- No toca datos de otros negocios.
-- ============================================================================

begin;

do $qa$
declare
    v_owner_email    text := 'paula@test.local';
    v_empleada_email text := 'empleada@test.local';
    v_rev1_email     text := 'revendedora@test.local';
    v_rev2_email     text := 'otra@test.local';
    v_owner          uuid;
    v_empleada       uuid;
    v_rev1           uuid;
    v_rev2           uuid;
    v_negocio        uuid := 'b0000000-0000-4000-8000-0000000000b1';
    v_producto       uuid;
    v_cliente        uuid;
    v_venta          uuid;
    v_cuota          uuid;
    v_total          numeric(12,2);
    v_pago           numeric(12,2);
    v_seller         uuid;
    v_client_owner   uuid;
    v_tipo           text;
    v_metodo         text;
    v_items          integer;
    v_ventas         integer;
    v_pagos          integer;
    v_pagado_total   numeric(12,2);
begin
    select id into v_owner from auth.users where lower(email) = lower(v_owner_email) limit 1;
    select id into v_empleada from auth.users where lower(email) = lower(v_empleada_email) limit 1;
    select id into v_rev1 from auth.users where lower(email) = lower(v_rev1_email) limit 1;
    select id into v_rev2 from auth.users where lower(email) = lower(v_rev2_email) limit 1;

    if v_owner is null or v_empleada is null or v_rev1 is null or v_rev2 is null then
        raise exception 'Faltan cuentas QA. Creá en Auth: %, %, %, %',
            v_owner_email, v_empleada_email, v_rev1_email, v_rev2_email;
    end if;

    -- Limpieza idempotente del tenant QA (solo este UUID).
    delete from public.negocios where id = v_negocio;

    insert into public.negocios
        (id, nombre_negocio, dueno_id, slug, telefono, tema_catalogo, instagram_url)
    values
        (v_negocio, 'Boutique QA Test', v_owner, 'boutique-qa-test',
         '+54 11 5555-0000', 'libreta', 'https://www.instagram.com/boutiqueqatest')
    on conflict (id) do update
       set nombre_negocio = excluded.nombre_negocio,
           dueno_id = excluded.dueno_id,
           slug = excluded.slug,
           telefono = excluded.telefono,
           tema_catalogo = excluded.tema_catalogo,
           instagram_url = excluded.instagram_url;

    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo, porcentaje_comision)
    values
        (v_negocio, v_owner, 'admin', true, 0),
        (v_negocio, v_empleada, 'empleado', true, 0),
        (v_negocio, v_rev1, 'revendedor', true, 15),
        (v_negocio, v_rev2, 'revendedor', true, 10)
    on conflict (negocio_id, usuario_id) do update
       set rol = excluded.rol, activo = true, porcentaje_comision = excluded.porcentaje_comision;

    -- 10 productos con categorías, etiquetas, ofertas y stock variado.
    insert into public.productos
        (id, user_id, negocio_id, nombre, categoria, codigo, descripcion,
         precio_costo, precio_venta, precio_oferta, stock_actual, imagen_url,
         activo, etiquetas, guia_talles)
    values
        (gen_random_uuid(), v_owner, v_negocio, 'Vestido Lino QA', 'Vestidos', 'QA-VES-01', 'Vestido de lino para QA', 18000, 42000, 36900, 12, null, true, '["nuevo","oferta"]', 'S: 80cm, M: 85cm, L: 90cm'),
        (gen_random_uuid(), v_owner, v_negocio, 'Cartera Cuero QA', 'Carteras', 'QA-CAR-01', 'Cartera de cuero', 24000, 58000, null, 8, null, true, '["mas_vendido"]', null),
        (gen_random_uuid(), v_owner, v_negocio, 'Blusa Seda QA', 'Blusas', 'QA-BLU-01', 'Blusa de seda', 12000, 31000, 27900, 15, null, true, '["temporada","oferta"]', 'S: 82cm, M: 87cm'),
        (gen_random_uuid(), v_owner, v_negocio, 'Pantalón Wide QA', 'Pantalones', 'QA-PAN-01', 'Pantalón wide leg', 16000, 39000, null, 10, null, true, '["nuevo"]', 'S: 90cm, M: 95cm'),
        (gen_random_uuid(), v_owner, v_negocio, 'Perfume QA', 'Perfumes', 'QA-PER-01', 'Perfume floral', 9000, 22000, 19800, 20, null, true, '["oferta","mas_vendido"]', null),
        (gen_random_uuid(), v_owner, v_negocio, 'Aros Dorados QA', 'Accesorios', 'QA-ARO-01', 'Aros bañados en oro', 4000, 12000, null, 30, null, true, '["nuevo","mas_vendido"]', null),
        (gen_random_uuid(), v_owner, v_negocio, 'Falda Plisada QA', 'Faldas', 'QA-FAL-01', 'Falda plisada', 14000, 34000, null, 6, null, true, '["temporada"]', 'S: 70cm, M: 75cm'),
        (gen_random_uuid(), v_owner, v_negocio, 'Sweater Tejido QA', 'Sweaters', 'QA-SWE-01', 'Sweater de lana', 15000, 36000, 32900, 9, null, true, '["oferta"]', null),
        (gen_random_uuid(), v_owner, v_negocio, 'Cinto Cuero QA', 'Accesorios', 'QA-CIN-01', 'Cinto de cuero', 5000, 14000, null, 18, null, true, '[]', null),
        (gen_random_uuid(), v_owner, v_negocio, 'Conjunto Deportivo QA', 'Deportivo', 'QA-DEP-01', 'Conjunto deportivo', 20000, 49000, null, 0, null, true, '["temporada","mas_vendido"]', 'S: 85cm, M: 90cm');

    -- 10 clientes repartidos entre admin, empleada y revendedoras.
    insert into public.clientes
        (id, user_id, negocio_id, creado_por, nombre, telefono, direccion, notas, activo)
    values
        (gen_random_uuid(), v_owner, v_negocio, v_owner, 'Cliente QA Admin 1', '1140000001', 'Av. QA 1', null, true),
        (gen_random_uuid(), v_owner, v_negocio, v_owner, 'Cliente QA Admin 2', '1140000002', 'Av. QA 2', null, true),
        (gen_random_uuid(), v_empleada, v_negocio, v_empleada, 'Cliente QA Empleada 1', '1140000003', 'Av. QA 3', null, true),
        (gen_random_uuid(), v_empleada, v_negocio, v_empleada, 'Cliente QA Empleada 2', '1140000004', 'Av. QA 4', null, true),
        (gen_random_uuid(), v_rev1, v_negocio, v_rev1, 'Cliente QA Rev1 A', '1140000005', 'Av. QA 5', null, true),
        (gen_random_uuid(), v_rev1, v_negocio, v_rev1, 'Cliente QA Rev1 B', '1140000006', 'Av. QA 6', null, true),
        (gen_random_uuid(), v_rev1, v_negocio, v_rev1, 'Cliente QA Rev1 C', '1140000007', 'Av. QA 7', null, true),
        (gen_random_uuid(), v_rev2, v_negocio, v_rev2, 'Cliente QA Rev2 A', '1140000008', 'Av. QA 8', null, true),
        (gen_random_uuid(), v_rev2, v_negocio, v_rev2, 'Cliente QA Rev2 B', '1140000009', 'Av. QA 9', null, true),
        (gen_random_uuid(), v_rev2, v_negocio, v_rev2, 'Cliente QA Rev2 C', '1140000010', 'Av. QA 10', null, true);

    -- 10 ventas: 5 contado y 5 crédito, con vendedores distintos.
    for v_items in 1..10 loop
        v_seller := case
            when v_items in (1,2) then v_owner
            when v_items in (3,4) then v_empleada
            when v_items in (5,6,7) then v_rev1
            else v_rev2
        end;

        select id into v_cliente
          from public.clientes
         where negocio_id = v_negocio
           and creado_por = v_seller
         order by nombre
         limit 1;

        select id into v_producto
          from public.productos
         where negocio_id = v_negocio
         order by nombre
         limit 1 offset ((v_items - 1) % 10);

        v_tipo := case when v_items <= 5 then 'contado' else 'credito' end;
        v_total := 10000 + (v_items * 5000);

        insert into public.ventas
            (id, user_id, negocio_id, creado_por, cliente_id, fecha, total,
             tipo_pago, frecuencia_cuotas, cantidad_cuotas, estado, notas, created_at)
        values
            (gen_random_uuid(), v_seller, v_negocio, v_seller, v_cliente,
             timezone('utc', now()) - (v_items || ' days')::interval,
             0, v_tipo, 'semanal', case when v_tipo = 'contado' then 1 else 3 end,
             case when v_tipo = 'contado' then 'completada' else 'activa' end,
             'QA venta ' || v_items, timezone('utc', now()))
        returning id into v_venta;

        insert into public.venta_items
            (id, user_id, negocio_id, venta_id, producto_id, nombre_producto,
             cantidad, precio_unitario, subtotal)
        values
            (gen_random_uuid(), v_seller, v_negocio, v_venta, v_producto,
             'Producto QA ' || v_items, 1, v_total, v_total);

        select total into v_total from public.ventas where id = v_venta;

        if v_tipo = 'contado' then
            insert into public.cuotas
                (id, user_id, negocio_id, venta_id, numero_cuota, monto,
                 monto_pagado, fecha_vencimiento, estado, fecha_pago)
            values
                (gen_random_uuid(), v_seller, v_negocio, v_venta, 1, v_total,
                 0, current_date, 'pendiente', null)
            returning id into v_cuota;

            insert into public.pagos
                (id, user_id, negocio_id, cuota_id, venta_id, monto, fecha_pago, metodo_pago)
            values
                (gen_random_uuid(), v_seller, v_negocio, v_cuota, v_venta,
                 v_total, timezone('utc', now()), 'efectivo');
        else
            insert into public.cuotas
                (id, user_id, negocio_id, venta_id, numero_cuota, monto,
                 monto_pagado, fecha_vencimiento, estado, fecha_pago)
            values
                (gen_random_uuid(), v_seller, v_negocio, v_venta, 1,
                 round(v_total / 3, 2), 0, current_date, 'pendiente', null),
                (gen_random_uuid(), v_seller, v_negocio, v_venta, 2,
                 round(v_total / 3, 2), 0, current_date + 7, 'pendiente', null),
                (gen_random_uuid(), v_seller, v_negocio, v_venta, 3,
                 v_total - round(v_total / 3, 2) * 2, 0, current_date + 14, 'pendiente', null);

            select id into v_cuota
              from public.cuotas
             where venta_id = v_venta and numero_cuota = 1;

            v_pago := round(v_total / 6, 2);

            insert into public.pagos
                (id, user_id, negocio_id, cuota_id, venta_id, monto, fecha_pago, metodo_pago)
            values
                (gen_random_uuid(), v_seller, v_negocio, v_cuota, v_venta,
                 v_pago, timezone('utc', now()), case when v_items % 2 = 0 then 'transferencia' else 'efectivo' end);
        end if;
    end loop;

    select count(*), coalesce(sum(monto), 0)
      into v_pagos, v_pagado_total
      from public.pagos
     where negocio_id = v_negocio;

    insert into public.cash_closures
        (id, user_id, negocio_id, fecha, total_cobrado, efectivo_sistema,
         transferencia_sistema, efectivo_real, diferencia, estado, notas,
         creado_por, creado_en, cerrado_en)
    values
        (gen_random_uuid(), v_owner, v_negocio, current_date, v_pagado_total,
         v_pagado_total, 0, greatest(0, v_pagado_total - 500),
         -500, 'cerrado',
         'QA: efectivo real menor al sistema en $500', v_owner,
         timezone('utc', now()), timezone('utc', now()));

    raise notice 'QA listo: negocio=%, productos=10, clientes=10, ventas=10, pagos=%',
        v_negocio, v_pagos;
end;
$qa$;

commit;
