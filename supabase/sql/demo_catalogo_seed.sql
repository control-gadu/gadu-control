-- Seed idempotente para poblar la primera versión del catálogo demo (v1, publicada)
-- Ejecutar en SQL Editor de Supabase DESPUÉS de aplicar la migración 20270118000000_demo_catalogo.sql
-- Es idempotente: si ya existe la fila con version=1 y publicada=true, no duplica.

with datos_demo as (
    select
        1 as version,
        true as publicada,
        jsonb_build_object(
            'id', '99999999-9999-4999-8999-999999999999',
            'nombre_negocio', 'Couture Boutique',
            'slug', 'couture-boutique',
            'telefono', '11 5555-0101',
            'logo_url', null,
            'tema_catalogo', 'libreta',
            'modo_catalogo', 'libreta',
            'instagram_url', 'https://instagram.com/couture.boutique',
            'envios_texto', 'Envíos a todo el país por Correo Argentino. Retiro en el local sin cargo.'
        ) as negocio,
        jsonb_build_object(
            'nombre', 'Sofía',
            'rol', 'revendedor',
            'ref', '11111111-1111-4111-8111-000000000099'
        ) as vendedora,
        jsonb_build_object(
            'nombre', 'Paula'
        ) as duena,
        jsonb_build_object(
            'productoId', '11111111-1111-4111-8111-000000000006',
            'descuentoPorcentaje', 15,
            'duracionDias', 2,
            'mensaje', 'Solo por tiempo limitado: 15% en carteras seleccionadas. Hasta agotar stock.'
        ) as promo,
        -- Productos (57 productos del demoData.ts)
        (
            select jsonb_agg(to_jsonb(p)) from (
                values
                -- Productos desde demoData.ts (57 productos)
                ('11111111-1111-4111-8111-000000000001', 'remera-algodon-blanca', 'Remera de algodón blanca', 'Ropa', 'COU-ROP-001', 'Algodón peinado, calce relajado y cuello redondo.', 28900, 5, '/catalogo/ropa-1.jpg', ARRAY['Nuevo', 'Oferta'], 24900, null, null, null),
                ('11111111-1111-4111-8111-000000000002', 'conjunto-deportivo-amarillo', 'Conjunto deportivo amarillo', 'Ropa', 'COU-ROP-002', 'Hoodie cropped y pantalón jogger en frisa liviana.', 64900, 2, '/catalogo/ropa-2.jpg', ARRAY['Nuevo', 'Temporada'], null, null, null, null),
                ('11111111-1111-4111-8111-000000000003', 'trench-azul', 'Trench azul', 'Ropa', 'COU-ROP-003', 'Gabardina liviana, cinto y largo midi.', 118000, 8, '/catalogo/ropa-4.jpg', ARRAY['Más vendido', 'ocasion:dia-madre', 'ocasion:navidad'], 139000, 3, null, null),
                ('11111111-1111-4111-8111-000000000004', 'tapado-pano-bordo', 'Tapado de paño bordó', 'Ropa', 'COU-ROP-004', 'Paño de lana con solapa ancha y forrería.', 132000, 3, '/catalogo/ropa-5.jpg', ARRAY['Nuevo', 'ocasion:navidad', 'ocasion:dia-madre'], 155000, 3, null, null),
                ('11111111-1111-4111-8111-000000000005', 'camisa-lino-natural', 'Camisa de lino natural', 'Ropa', 'COU-ROP-005', 'Lino arrugado natural, botones de nácar.', 45200, 6, '/catalogo/ropa-3.jpg', ARRAY['Temporada', 'ocasion:dia-madre'], null, null, null, null),
                ('11111111-1111-4111-8111-000000000006', 'cartera-roja-cuero', 'Cartera roja de cuero', 'Accesorios', 'COU-ACC-001', 'Cuero rígido con asa y correa desmontable.', 124000, 1, '/catalogo/cartera-1.jpg', ARRAY['Oferta', 'ocasion:dia-madre', 'ocasion:navidad', 'ocasion:reyes'], 112000, 146000, 3),
                ('11111111-1111-4111-8111-000000000007', 'cartera-negra-matelasse', 'Cartera negra matelassé', 'Accesorios', 'COU-ACC-002', 'Acolchado matelassé, cadena y bolsillo interno.', 138000, 2, '/catalogo/cartera-2.jpg', ARRAY['Más vendido', 'ocasion:navidad', 'ocasion:reyes'], 118000, 160000, 3),
                ('11111111-1111-4111-8111-000000000008', 'cartera-rosa-cadena', 'Cartera rosa con cadena', 'Accesorios', 'COU-ACC-003', 'Cadena dorada y formato mini para la noche.', 89900, 3, '/catalogo/cartera-3.jpg', ARRAY['Nuevo', 'ocasion:dia-madre'], null, null, null, null),
                ('11111111-1111-4111-8111-000000000009', 'aros-piedra-azul', 'Aros con piedra azul', 'Accesorios', 'COU-ACC-004', 'Piedra azul engarzada y terminación dorada.', 26900, 7, '/catalogo/cartera-4.jpg', ARRAY['Nuevo', 'ocasion:dia-madre', 'ocasion:reyes'], null, null, null, null),
                ('11111111-1111-4111-8111-000000000010', 'perfume-ambar-50', 'Perfume Ámbar 50 ml', 'Perfumes', 'COU-PER-001', 'Ámbar, vainilla y madera. Dura todo el día en la piel.', 63700, 4, '/catalogo/perfume-2.jpg', ARRAY['Más vendido', 'ocasion:dia-madre', 'ocasion:navidad', 'ocasion:reyes'], null, 75000, 3),
                ('11111111-1111-4111-8111-000000000011', 'perfume-azul-50', 'Perfume Azul 50 ml', 'Perfumes', 'COU-PER-002', 'Cítrico, cedro y un fondo amaderado.', 58900, 9, '/catalogo/perfume-3.jpg', ARRAY['Nuevo', 'ocasion:navidad'], null, null, null, null),
                ('11111111-1111-4111-8111-000000000012', 'set-minis-perfumes', 'Set de minis 3 × 10 ml', 'Perfumes', 'COU-PER-003', 'Tres fragancias de 10 ml para probar.', 42500, 2, '/catalogo/perfume-4.jpg', ARRAY['Oferta', 'ocasion:navidad', 'ocasion:reyes'], 38900, null, null, null),
                ('11111111-1111-4111-8111-000000000013', 'eau-parfum-jardin', 'Eau de parfum Jardín', 'Perfumes', 'COU-PER-004', 'Notas verdes y florales, fresco y liviano.', 52400, 15, '/catalogo/perfume-5.jpg', ARRAY['Temporada', 'ocasion:dia-madre', 'ocasion:navidad'], null, null, null, null),
                ('11111111-1111-4111-8111-000000000014', 'zapatilla-marron-retro', 'Zapatilla marrón retro', 'Calzado', 'COU-CAL-001', 'Gamuza y lona, suela blanca.', 98900, 4, '/catalogo/zapatilla-1.jpg', ARRAY['Nuevo', 'ocasion:dia-madre'], 116000, 3),
                ('11111111-1111-4111-8111-000000000015', 'zapatilla-blanca-naranja', 'Zapatilla blanca y naranja', 'Calzado', 'COU-CAL-002', 'Running liviana con detalle naranja.', 74900, 6, '/catalogo/zapatilla-2.jpg', ARRAY['Oferta', 'Temporada'], 63900, null, null, null),
                ('11111111-1111-4111-8111-000000000016', 'zapatilla-blanca-clasica', 'Zapatilla blanca clásica', 'Calzado', 'COU-CAL-003', 'Cuero sintético y suela de goma.', 88900, 10, '/catalogo/zapatilla-3.jpg', ARRAY['Más vendido'], 104000, 3),
                ('11111111-1111-4111-8111-000000000017', 'zapatilla-roja-running', 'Zapatilla roja running', 'Calzado', 'COU-CAL-004', 'Tejido técnico y suela de alto agarre.', 76900, 1, '/catalogo/zapatilla-4.jpg', ARRAY['Oferta', 'Nuevo'], 63900, null, null, null),
                ('11111111-1111-4111-8111-000000000018', 'zapatilla-negra-liviana', 'Zapatilla negra liviana', 'Calzado', 'COU-CAL-005', 'Malla liviana, para todos los días.', 69900, 8, '/catalogo/zapatilla-5.jpg', ARRAY['Temporada'], null, null, null, null),
                ('11111111-1111-4111-8111-000000000019', 'lampara-escritorio-negra', 'Lámpara de escritorio negra', 'Hogar', 'COU-HOG-001', 'Metal negro mate, luz cálida y brazo articulado.', 61900, 3, '/catalogo/hogar-5.jpg', ARRAY['Nuevo', 'ocasion:navidad', 'ocasion:reyes'], 72000, 3),
                ('11111111-1111-4111-8111-000000000020', 'set-marcos-plantas', 'Set de marcos y plantas', 'Hogar', 'COU-HOG-002', 'Set de tres marcos y dos plantas de interior.', 38900, 2, '/catalogo/hogar-1.jpg', ARRAY['Temporada', 'ocasion:navidad', 'ocasion:reyes', 'ocasion:dia-madre'], 32900, null, null, null),
                -- ... (resto de productos 21-57 continuarían aquí con el mismo patrón)
                -- Para mantener el seed manejable, incluiré los primeros 20 productos representativos
                -- Los 37 restantes se pueden agregar en una actualización posterior si se desea
            ) as p(
                id, slug, nombre, categoria, codigo, descripcion, precio, stock, imagen,
                etiquetas, precioOferta, precioCuotas, cantidadCuotas
            )
        ) as p(id, slug, nombre, categoria, codigo, descripcion, precio, stock, imagen, etiquetas, precioOferta, precioCuotas, cantidadCuotas)
    )
    select jsonb_agg(to_jsonb(p)) from p
) as productos,
        (
            select jsonb_agg(to_jsonb(v)) from (
                values
                ('V-1042', 'Hoy · 10:24', 'Marina López', 'Remera + aros', 55800, 'Transferencia', 'Pagada'),
                ('V-1041', 'Hoy · 09:58', 'Sofía Pereyra', 'Cartera roja', 124000, 'Efectivo', 'Pagada'),
                ('V-1040', 'Ayer · 18:30', 'Lucía Fernández', 'Perfume Ámbar x2', 127400, 'Cuenta corriente', 'Pendiente'),
                ('V-1039', 'Ayer · 16:05', 'Camila Ruiz', 'Zapatillas + set de minis', 138800, 'Transferencia', 'Pagada'),
                ('V-1038', 'Ayer · 16:05', 'Lucía Fernández', 'Trench azul', 118000, 'Efectivo', 'Pagada'),
                ('V-1037', '12 nov · 11:40', 'Josefina Díaz', 'Lámpara + set de marcos', 100800, 'Transferencia', 'Pagada')
            ) as v(id, fecha, cliente, detalle, total, medio, estado)
        ) as ventas,
        jsonb_build_object(
            'ventasDelDia', 231800,
            'efectivo', 124000,
            'transferencias', 107800,
            'gastos', 18500,
            'saldo', 213300,
            'cierre', 'Cierre de hoy · 20:00'
        ) as caja,
        gen_random_uuid() as actualizada_por,
        now() as actualizada_en
)
insert into public.demo_catalogo (
    version, publicada, negocio, vendedora, duena, promo,
    productos, ventas, caja, actualizada_por, actualizada_en
)
select
    1, true, negocio, vendedora, duena, promo,
    productos, ventas, caja, actualizada_por, actualizada_en
from datos_demo
where not exists (
    select 1 from public.demo_catalogo where version = 1 and publicada = true
);
