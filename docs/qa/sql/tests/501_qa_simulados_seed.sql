-- ============================================================================
-- GADU CONTROL - QA SIMULADOS - SEED (idempotente, reversible con 500_...)
-- ============================================================================
-- Crea/actualiza los datos de prueba con prefijo qa- para los 6 perfiles.
-- NO inserta en auth.users: resuelve los user_id por email y falla con un
-- mensaje claro si falta alguna cuenta.
--
-- PASOS EXACTOS
--   1) Supabase Dashboard -> Authentication -> Users -> "Add user" y crear:
--        qa-c1@qa.local   (Comercio Freemium)
--        qa-c2@qa.local   (Comercio Pro)
--        qa-r1@qa.local   (Revendedora de C2)
--        qa-e1@qa.local   (Empleada de C2)
--        qa-b1@qa.local   (Borde / Offline)
--        qa-s1@qa.local   (SuperAdmin)
--      Marcar "Auto Confirm User" y usar la misma contrasena de prueba.
--   2) Ejecutar ESTE archivo completo en el SQL Editor del proyecto staging.
--   3) Correr la consulta de verificacion final (al pie del archivo).
--   4) Al terminar las pruebas, ejecutar 500_qa_simulados_cleanup.sql.
--
-- QUE CREA
--   * C1  qa-c1-freemium : Plan Freemium, 29 productos qa- (tope 30).
--   * B1  qa-b1-borde    : Plan Freemium, 29 productos qa- (caso offline #31).
--   * C2  qa-c2-pro      : Plan Pro, landing publicada, 8 productos qa-,
--                          R1 (revendedor) y E1 (empleado) como miembros.
--   * S1                 : usuarios.rol = 'superadmin', sin negocio propio.
--   * 1 lead en solicitudes_acceso con origen = 'qa-simulados'.
--
-- ZONAS PROTEGIDAS
--   * No escribe en public.gastos, public.cash_closures ni balance.
--   * No toca /productos, NuevoProductoModal.tsx ni src/db/syncEngine.ts.
--   * No modifica archivos QA/WIP existentes.
-- ============================================================================

do $qa_seed$
declare
    -- Cuentas Auth
    v_uid_c1 uuid;
    v_uid_c2 uuid;
    v_uid_r1 uuid;
    v_uid_e1 uuid;
    v_uid_b1 uuid;
    v_uid_s1 uuid;
    v_faltan text[] := array[]::text[];

    -- Negocios
    v_neg_c1 uuid;
    v_neg_b1 uuid;
    v_neg_c2 uuid;

    -- Planes
    v_plan_free uuid;
    v_plan_pro  uuid;

    v_total integer;
begin
    -- ------------------------------------------------------------------
    -- 1. Resolver cuentas por email (auth.users)
    -- ------------------------------------------------------------------
    select id into v_uid_c1 from auth.users where lower(email) = 'qa-c1@qa.local' order by created_at limit 1;
    if v_uid_c1 is null then v_faltan := array_append(v_faltan, 'qa-c1@qa.local'); end if;

    select id into v_uid_c2 from auth.users where lower(email) = 'qa-c2@qa.local' order by created_at limit 1;
    if v_uid_c2 is null then v_faltan := array_append(v_faltan, 'qa-c2@qa.local'); end if;

    select id into v_uid_r1 from auth.users where lower(email) = 'qa-r1@qa.local' order by created_at limit 1;
    if v_uid_r1 is null then v_faltan := array_append(v_faltan, 'qa-r1@qa.local'); end if;

    select id into v_uid_e1 from auth.users where lower(email) = 'qa-e1@qa.local' order by created_at limit 1;
    if v_uid_e1 is null then v_faltan := array_append(v_faltan, 'qa-e1@qa.local'); end if;

    select id into v_uid_b1 from auth.users where lower(email) = 'qa-b1@qa.local' order by created_at limit 1;
    if v_uid_b1 is null then v_faltan := array_append(v_faltan, 'qa-b1@qa.local'); end if;

    select id into v_uid_s1 from auth.users where lower(email) = 'qa-s1@qa.local' order by created_at limit 1;
    if v_uid_s1 is null then v_faltan := array_append(v_faltan, 'qa-s1@qa.local'); end if;

    if coalesce(array_length(v_faltan, 1), 0) > 0 then
        raise exception
            'Faltan cuentas en Supabase Auth: %. Crearlas en Authentication > Users (Add user, Auto Confirm) y volver a correr el seed.',
            array_to_string(v_faltan, ', ');
    end if;

    -- ------------------------------------------------------------------
    -- 2. Asegurar public.usuarios y public.profiles
    -- ------------------------------------------------------------------
    insert into public.usuarios (user_id, email, nombre, rol)
    values
        (v_uid_c1, 'qa-c1@qa.local', 'QA C1', 'user'),
        (v_uid_c2, 'qa-c2@qa.local', 'QA C2', 'user'),
        (v_uid_r1, 'qa-r1@qa.local', 'QA R1', 'user'),
        (v_uid_e1, 'qa-e1@qa.local', 'QA E1', 'user'),
        (v_uid_b1, 'qa-b1@qa.local', 'QA B1', 'user'),
        (v_uid_s1, 'qa-s1@qa.local', 'QA S1', 'superadmin')
    on conflict (user_id) do update
        set email = excluded.email,
            nombre = excluded.nombre,
            rol = excluded.rol,
            actualizado_en = timezone('utc'::text, now());

    insert into public.profiles (id, email, nombre)
    values
        (v_uid_c1, 'qa-c1@qa.local', 'QA C1'),
        (v_uid_c2, 'qa-c2@qa.local', 'QA C2'),
        (v_uid_r1, 'qa-r1@qa.local', 'QA R1'),
        (v_uid_e1, 'qa-e1@qa.local', 'QA E1'),
        (v_uid_b1, 'qa-b1@qa.local', 'QA B1'),
        (v_uid_s1, 'qa-s1@qa.local', 'QA S1')
    on conflict (id) do nothing;

    -- ------------------------------------------------------------------
    -- 3. Resolver planes (Freemium / Pro)
    -- ------------------------------------------------------------------
    select id into v_plan_free
      from public.planes
     where lower(coalesce(codigo, '')) = 'freemium'
       and coalesce(activo, true) = true
     order by precio_usd asc
     limit 1;

    select id into v_plan_pro
      from public.planes
     where lower(coalesce(codigo, '')) = 'pro'
       and coalesce(activo, true) = true
     order by precio_usd asc
     limit 1;

    if v_plan_free is null or v_plan_pro is null then
        raise exception 'Faltan los planes freemium/pro en public.planes. Aplicar el Bloque A antes del seed.';
    end if;

    -- ------------------------------------------------------------------
    -- 4. Negocios (insert si no existe + update de estado de prueba)
    -- ------------------------------------------------------------------
    insert into public.negocios (
        nombre_negocio, dueno_id, slug, telefono, plan_pro, plan_codigo,
        landing_publicada, moneda, moneda_confirmada_en, tema_catalogo, modo_catalogo
    )
    select 'qa-c1-freemium', v_uid_c1, 'qa-c1-freemium', '1100000001',
           false, 'freemium', false, 'ARS', timezone('utc'::text, now()), 'libreta', 'dia'
    where not exists (select 1 from public.negocios where slug = 'qa-c1-freemium');

    update public.negocios
       set nombre_negocio = 'qa-c1-freemium',
           dueno_id = v_uid_c1,
           plan_pro = false,
           plan_codigo = 'freemium',
           landing_publicada = false,
           moneda = 'ARS',
           moneda_confirmada_en = timezone('utc'::text, now()),
           tema_catalogo = 'libreta',
           modo_catalogo = 'dia',
           actualizado_en = timezone('utc'::text, now())
     where slug = 'qa-c1-freemium';

    select id into v_neg_c1 from public.negocios where slug = 'qa-c1-freemium';

    insert into public.negocios (
        nombre_negocio, dueno_id, slug, telefono, plan_pro, plan_codigo,
        landing_publicada, moneda, moneda_confirmada_en, tema_catalogo, modo_catalogo
    )
    select 'qa-b1-borde', v_uid_b1, 'qa-b1-borde', '1100000005',
           false, 'freemium', false, 'ARS', timezone('utc'::text, now()), 'libreta', 'dia'
    where not exists (select 1 from public.negocios where slug = 'qa-b1-borde');

    update public.negocios
       set nombre_negocio = 'qa-b1-borde',
           dueno_id = v_uid_b1,
           plan_pro = false,
           plan_codigo = 'freemium',
           landing_publicada = false,
           moneda = 'ARS',
           moneda_confirmada_en = timezone('utc'::text, now()),
           tema_catalogo = 'libreta',
           modo_catalogo = 'dia',
           actualizado_en = timezone('utc'::text, now())
     where slug = 'qa-b1-borde';

    select id into v_neg_b1 from public.negocios where slug = 'qa-b1-borde';

    insert into public.negocios (
        nombre_negocio, dueno_id, slug, telefono, plan_pro, plan_codigo,
        landing_publicada, landing_tema, landing_diseno, landing_tema_variante,
        landing_descripcion, landing_whatsapp, instagram_url,
        moneda, moneda_confirmada_en, tema_catalogo, modo_catalogo
    )
    select 'qa-c2-pro', v_uid_c2, 'qa-c2-pro', '1100000002',
           true, 'pro', true, 'libreta', 'clasico', 0,
           'Comercio de prueba qa- para validar landing publicada.',
           '1100000002', 'https://instagram.com/qa-c2',
           'ARS', timezone('utc'::text, now()), 'libreta', 'dia'
    where not exists (select 1 from public.negocios where slug = 'qa-c2-pro');

    update public.negocios
       set nombre_negocio = 'qa-c2-pro',
           dueno_id = v_uid_c2,
           plan_pro = true,
           plan_codigo = 'pro',
           landing_publicada = true,
           landing_tema = 'libreta',
           landing_diseno = 'clasico',
           landing_tema_variante = 0,
           landing_descripcion = 'Comercio de prueba qa- para validar landing publicada.',
           landing_whatsapp = '1100000002',
           instagram_url = 'https://instagram.com/qa-c2',
           moneda = 'ARS',
           moneda_confirmada_en = timezone('utc'::text, now()),
           tema_catalogo = 'libreta',
           modo_catalogo = 'dia',
           actualizado_en = timezone('utc'::text, now())
     where slug = 'qa-c2-pro';

    select id into v_neg_c2 from public.negocios where slug = 'qa-c2-pro';

    if v_neg_c1 is null or v_neg_b1 is null or v_neg_c2 is null then
        raise exception 'No se pudieron crear/resolver los negocios qa- (revisar RLS o slugs duplicados).';
    end if;

    -- ------------------------------------------------------------------
    -- 5. Miembros (C2: duena admin, R1 revendedor, E1 empleado)
    -- ------------------------------------------------------------------
    insert into public.miembros_negocio (negocio_id, usuario_id, rol, activo)
    values
        (v_neg_c1, v_uid_c1, 'admin', true),
        (v_neg_b1, v_uid_b1, 'admin', true),
        (v_neg_c2, v_uid_c2, 'admin', true),
        (v_neg_c2, v_uid_r1, 'revendedor', true),
        (v_neg_c2, v_uid_e1, 'empleado', true)
    on conflict (negocio_id, usuario_id) do update
        set rol = excluded.rol,
            activo = true,
            actualizado_en = timezone('utc'::text, now());

    -- ------------------------------------------------------------------
    -- 6. Suscripciones (C1/B1 Freemium sin vencimiento, C2 Pro activo)
    -- ------------------------------------------------------------------
    insert into public.suscripciones (
        negocio_id, plan_id, estado, fecha_inicio, fecha_vencimiento,
        fecha_visible_hasta, saldo_disponible, es_lifetime
    )
    values
        (v_neg_c1, v_plan_free, 'activo', timezone('utc'::text, now()),
         timezone('utc'::text, now()) + interval '100 years',
         timezone('utc'::text, now()) + interval '100 years', 0, false),
        (v_neg_b1, v_plan_free, 'activo', timezone('utc'::text, now()),
         timezone('utc'::text, now()) + interval '100 years',
         timezone('utc'::text, now()) + interval '100 years', 0, false),
        (v_neg_c2, v_plan_pro, 'activo', timezone('utc'::text, now()),
         timezone('utc'::text, now()) + interval '30 days',
         timezone('utc'::text, now()) + interval '30 days', 35000, false)
    on conflict (negocio_id) do update
        set plan_id = excluded.plan_id,
            estado = excluded.estado,
            fecha_vencimiento = excluded.fecha_vencimiento,
            fecha_visible_hasta = excluded.fecha_visible_hasta,
            saldo_disponible = excluded.saldo_disponible,
            es_lifetime = excluded.es_lifetime,
            actualizado_en = timezone('utc'::text, now());

    -- ------------------------------------------------------------------
    -- 7. Productos: C1 29, B1 29, C2 8 (todos con prefijo qa-)
    -- ------------------------------------------------------------------
    insert into public.productos (
        user_id, negocio_id, nombre, categoria, precio_costo, precio_venta,
        stock_actual, activo
    )
    select v_uid_c1, v_neg_c1,
           'qa-c1-producto-' || lpad(n::text, 2, '0'),
           'qa-prueba', 5000, 9000, 10, true
      from generate_series(1, 29) as g(n)
     where not exists (
           select 1 from public.productos p
            where p.negocio_id = v_neg_c1
              and p.nombre = 'qa-c1-producto-' || lpad(n::text, 2, '0')
     );

    insert into public.productos (
        user_id, negocio_id, nombre, categoria, precio_costo, precio_venta,
        stock_actual, activo
    )
    select v_uid_b1, v_neg_b1,
           'qa-b1-producto-' || lpad(n::text, 2, '0'),
           'qa-prueba', 5000, 9000, 10, true
      from generate_series(1, 29) as g(n)
     where not exists (
           select 1 from public.productos p
            where p.negocio_id = v_neg_b1
              and p.nombre = 'qa-b1-producto-' || lpad(n::text, 2, '0')
     );

    insert into public.productos (
        user_id, negocio_id, nombre, categoria, descripcion,
        precio_costo, precio_venta, precio_oferta, stock_actual, activo, etiquetas
    )
    select v_uid_c2, v_neg_c2,
           'qa-c2-producto-' || lpad(n::text, 2, '0'),
           'qa-prueba',
           'Producto qa- para la landing publicada.',
           5000,
           9000,
           case when n % 3 = 0 then 7900 else null end,
           10,
           true,
           case when n % 2 = 0 then '["nuevo"]'::jsonb else '["oferta"]'::jsonb end
      from generate_series(1, 8) as g(n)
     where not exists (
           select 1 from public.productos p
            where p.negocio_id = v_neg_c2
              and p.nombre = 'qa-c2-producto-' || lpad(n::text, 2, '0')
     );

    -- ------------------------------------------------------------------
    -- 8. Lead de prueba
    -- ------------------------------------------------------------------
    insert into public.solicitudes_acceso (
        nombre, whatsapp, negocio_nombre, rubro, equipo,
        trabajo_actual, acepta_prueba, origen, estado
    )
    select
        'qa-lead-simulado',
        '1100000001',
        'qa-lead-negocio',
        'ropa',
        'sola',
        array['cuaderno']::text[],
        true,
        'qa-simulados',
        'nuevo'
    where not exists (
        select 1 from public.solicitudes_acceso s
         where s.origen = 'qa-simulados'
           and s.whatsapp = '1100000001'
    );

    -- Resumen interno en el log del SQL Editor
    select count(*) into v_total from public.productos where negocio_id = v_neg_c1;
    raise notice 'C1 qa-c1-freemium: % productos (esperado 29)', v_total;
    select count(*) into v_total from public.productos where negocio_id = v_neg_b1;
    raise notice 'B1 qa-b1-borde: % productos (esperado 29)', v_total;
    select count(*) into v_total from public.productos where negocio_id = v_neg_c2;
    raise notice 'C2 qa-c2-pro: % productos (esperado 8)', v_total;
end
$qa_seed$;

-- ============================================================================
-- VERIFICACION FINAL (solo lectura)
-- ============================================================================
select
    (select count(*) from public.negocios
      where slug in ('qa-c1-freemium', 'qa-b1-borde', 'qa-c2-pro')) as negocios_qa,
    (select count(*) from public.productos p
       join public.negocios n on n.id = p.negocio_id
      where n.slug = 'qa-c1-freemium') as productos_c1,
    (select count(*) from public.productos p
       join public.negocios n on n.id = p.negocio_id
      where n.slug = 'qa-b1-borde') as productos_b1,
    (select count(*) from public.productos p
       join public.negocios n on n.id = p.negocio_id
      where n.slug = 'qa-c2-pro') as productos_c2,
    (select count(*) from public.miembros_negocio m
       join public.negocios n on n.id = m.negocio_id
      where n.slug = 'qa-c2-pro' and m.activo) as miembros_c2,
    (select count(*) from public.suscripciones s
       join public.negocios n on n.id = s.negocio_id
       join public.planes p on p.id = s.plan_id
      where n.slug = 'qa-c1-freemium' and p.codigo = 'freemium') as c1_plan_free,
    (select count(*) from public.suscripciones s
       join public.negocios n on n.id = s.negocio_id
       join public.planes p on p.id = s.plan_id
      where n.slug = 'qa-b1-borde' and p.codigo = 'freemium') as b1_plan_free,
    (select count(*) from public.suscripciones s
       join public.negocios n on n.id = s.negocio_id
       join public.planes p on p.id = s.plan_id
      where n.slug = 'qa-c2-pro' and p.codigo = 'pro' and p.libera_landing) as c2_plan_pro,
    (select count(*) from public.usuarios u
       join auth.users a on a.id = u.user_id
      where lower(a.email) = 'qa-s1@qa.local' and u.rol = 'superadmin') as s1_superadmin,
    (select count(*) from public.solicitudes_acceso
      where origen = 'qa-simulados') as lead_qa;
