import type { NegocioCatalogo } from "./catalogo.ts";

/**
 * Datos estáticos del modo demo (Fase 12, ampliado para el catálogo vivo).
 *
 * Nada de esto toca Supabase, IndexedDB ni la base real: es un sandbox de solo
 * lectura. Las fotos son locales (`/catalogo/*.jpg`) para que la demo cargue
 * igual sin internet y para que cada producto se vea como lo que es.
 */

export interface DemoProducto {
  id: string;
  slug: string;
  nombre: string;
  categoria: string;
  codigo: string;
  descripcion: string;
  precio: number;
  stock: number;
  imagen: string;
  /** Etiquetas comerciales y de ocasión (`ocasion:navidad`, etc.). */
  etiquetas: readonly string[];
  /** Precio de oferta vigente (menor al de lista). */
  precioOferta?: number;
  /** Total del plan en cuotas. */
  precioCuotas?: number;
  /** Cantidad de cuotas del plan (N). */
  cantidadCuotas?: number;
}

export interface DemoVenta {
  id: string;
  fecha: string;
  cliente: string;
  detalle: string;
  total: number;
  medio: "Efectivo" | "Transferencia" | "Cuenta corriente";
  estado: "Pagada" | "Pendiente";
}

export interface DemoCaja {
  ventasDelDia: number;
  efectivo: number;
  transferencias: number;
  gastos: number;
  saldo: number;
  cierre: string;
}

/** Negocio ficticio que da contexto a todo el catálogo de ejemplo. */
export const DEMO_NEGOCIO: NegocioCatalogo = {
  id: "99999999-9999-4999-8999-999999999999",
  nombre_negocio: "Couture Estudio",
  slug: "couture-estudio",
  telefono: "11 5555-0101",
  logo_url: null,
  tema_catalogo: "libreta",
  modo_catalogo: "dia",
  instagram_url: "https://instagram.com/couture.estudio",
  envios_texto:
    "Envíos a todo el país por Correo Argentino. Retiro en el local sin cargo.",
};

/** Revendedora de ejemplo: muestra la atribución por link. */
export const DEMO_VENDEDORA = {
  nombre: "Sofía",
  rol: "revendedor",
  ref: "11111111-1111-4111-8111-000000000099",
} as const;

/** Dueña de ejemplo (destino de la consulta sin `ref`). */
export const DEMO_DUENA = { nombre: "Lucía" } as const;

/** Promo relámpago de ejemplo; el vencimiento se calcula por escenario. */
export const DEMO_PROMO = {
  productoId: "11111111-1111-4111-8111-000000000006",
  descuentoPorcentaje: 15,
  duracionDias: 2,
  mensaje:
    "Solo por tiempo limitado: 15% en carteras seleccionadas. Hasta agotar stock.",
} as const;

export const DEMO_PRODUCTOS: readonly DemoProducto[] = [
  {
    id: "11111111-1111-4111-8111-000000000001",
    slug: "remera-algodon-blanca",
    nombre: "Remera de algodón blanca",
    categoria: "Ropa",
    codigo: "COU-ROP-001",
    descripcion: "Algodón peinado, calce relajado y cuello redondo.",
    precio: 28900,
    stock: 5,
    imagen: "/catalogo/ropa-1.jpg",
    etiquetas: ["Nuevo", "Oferta"],
    precioOferta: 24900,
  },
  {
    id: "11111111-1111-4111-8111-000000000002",
    slug: "conjunto-deportivo-amarillo",
    nombre: "Conjunto deportivo amarillo",
    categoria: "Ropa",
    codigo: "COU-ROP-002",
    descripcion: "Hoodie cropped y pantalón jogger en frisa liviana.",
    precio: 64900,
    stock: 2,
    imagen: "/catalogo/ropa-2.jpg",
    etiquetas: ["Nuevo", "Temporada"],
  },
  {
    id: "11111111-1111-4111-8111-000000000003",
    slug: "trench-azul",
    nombre: "Trench azul",
    categoria: "Ropa",
    codigo: "COU-ROP-003",
    descripcion: "Gabardina liviana, cinto y largo midi.",
    precio: 118000,
    stock: 8,
    imagen: "/catalogo/ropa-4.jpg",
    etiquetas: ["Más vendido", "ocasion:dia-madre", "ocasion:navidad"],
    precioCuotas: 139000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000004",
    slug: "tapado-pano-bordo",
    nombre: "Tapado de paño bordó",
    categoria: "Ropa",
    codigo: "COU-ROP-004",
    descripcion: "Paño de lana con solapa ancha y forrería.",
    precio: 132000,
    stock: 3,
    imagen: "/catalogo/ropa-5.jpg",
    etiquetas: ["Nuevo", "ocasion:navidad", "ocasion:dia-madre"],
    precioCuotas: 155000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000005",
    slug: "camisa-lino-natural",
    nombre: "Camisa de lino natural",
    categoria: "Ropa",
    codigo: "COU-ROP-005",
    descripcion: "Lino arrugado natural, botones de nácar.",
    precio: 45200,
    stock: 6,
    imagen: "/catalogo/ropa-3.jpg",
    etiquetas: ["Temporada", "ocasion:dia-madre"],
  },
  {
    id: "11111111-1111-4111-8111-000000000006",
    slug: "cartera-roja-cuero",
    nombre: "Cartera roja de cuero",
    categoria: "Accesorios",
    codigo: "COU-ACC-001",
    descripcion: "Cuero rígido con asa y correa desmontable.",
    precio: 124000,
    stock: 1,
    imagen: "/catalogo/cartera-1.jpg",
    etiquetas: [
      "Oferta",
      "ocasion:dia-madre",
      "ocasion:navidad",
      "ocasion:reyes",
    ],
    precioOferta: 112000,
    precioCuotas: 146000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000007",
    slug: "cartera-negra-matelasse",
    nombre: "Cartera negra matelassé",
    categoria: "Accesorios",
    codigo: "COU-ACC-002",
    descripcion: "Acolchado matelassé, cadena y bolsillo interno.",
    precio: 138000,
    stock: 2,
    imagen: "/catalogo/cartera-2.jpg",
    etiquetas: ["Más vendido", "ocasion:navidad", "ocasion:reyes"],
    precioOferta: 118000,
    precioCuotas: 160000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000008",
    slug: "cartera-rosa-cadena",
    nombre: "Cartera rosa con cadena",
    categoria: "Accesorios",
    codigo: "COU-ACC-003",
    descripcion: "Cadena dorada y formato mini para la noche.",
    precio: 89900,
    stock: 3,
    imagen: "/catalogo/cartera-3.jpg",
    etiquetas: ["Nuevo", "ocasion:dia-madre"],
  },
  {
    id: "11111111-1111-4111-8111-000000000009",
    slug: "aros-piedra-azul",
    nombre: "Aros con piedra azul",
    categoria: "Accesorios",
    codigo: "COU-ACC-004",
    descripcion: "Piedra azul engarzada y terminación dorada.",
    precio: 26900,
    stock: 7,
    imagen: "/catalogo/cartera-4.jpg",
    etiquetas: ["Nuevo", "ocasion:dia-madre", "ocasion:reyes"],
  },
  {
    id: "11111111-1111-4111-8111-000000000010",
    slug: "perfume-ambar-50",
    nombre: "Perfume Ámbar 50 ml",
    categoria: "Perfumes",
    codigo: "COU-PER-001",
    descripcion: "Ámbar, vainilla y madera. Dura todo el día en la piel.",
    precio: 63700,
    stock: 4,
    imagen: "/catalogo/perfume-2.jpg",
    etiquetas: [
      "Más vendido",
      "ocasion:dia-madre",
      "ocasion:navidad",
      "ocasion:reyes",
    ],
    precioCuotas: 75000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000011",
    slug: "perfume-azul-50",
    nombre: "Perfume Azul 50 ml",
    categoria: "Perfumes",
    codigo: "COU-PER-002",
    descripcion: "Cítrico, cedro y un fondo amaderado.",
    precio: 58900,
    stock: 9,
    imagen: "/catalogo/perfume-3.jpg",
    etiquetas: ["Nuevo", "ocasion:navidad"],
  },
  {
    id: "11111111-1111-4111-8111-000000000012",
    slug: "set-minis-perfumes",
    nombre: "Set de minis 3 × 10 ml",
    categoria: "Perfumes",
    codigo: "COU-PER-003",
    descripcion: "Tres fragancias de 10 ml para probar.",
    precio: 42500,
    stock: 2,
    imagen: "/catalogo/perfume-4.jpg",
    etiquetas: ["Oferta", "ocasion:navidad", "ocasion:reyes"],
    precioOferta: 38900,
  },
  {
    id: "11111111-1111-4111-8111-000000000013",
    slug: "eau-parfum-jardin",
    nombre: "Eau de parfum Jardín",
    categoria: "Perfumes",
    codigo: "COU-PER-004",
    descripcion: "Notas verdes y florales, fresco y liviano.",
    precio: 52400,
    stock: 15,
    imagen: "/catalogo/perfume-5.jpg",
    etiquetas: ["Temporada", "ocasion:dia-madre", "ocasion:navidad"],
  },
  {
    id: "11111111-1111-4111-8111-000000000014",
    slug: "zapatilla-marron-retro",
    nombre: "Zapatilla marrón retro",
    categoria: "Calzado",
    codigo: "COU-CAL-001",
    descripcion: "Gamuza y lona, suela blanca.",
    precio: 98900,
    stock: 4,
    imagen: "/catalogo/zapatilla-1.jpg",
    etiquetas: ["Nuevo", "ocasion:dia-madre"],
    precioCuotas: 116000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000015",
    slug: "zapatilla-blanca-naranja",
    nombre: "Zapatilla blanca y naranja",
    categoria: "Calzado",
    codigo: "COU-CAL-002",
    descripcion: "Running liviana con detalle naranja.",
    precio: 74900,
    stock: 6,
    imagen: "/catalogo/zapatilla-2.jpg",
    etiquetas: ["Oferta", "Temporada"],
    precioOferta: 63900,
  },
  {
    id: "11111111-1111-4111-8111-000000000016",
    slug: "zapatilla-blanca-clasica",
    nombre: "Zapatilla blanca clásica",
    categoria: "Calzado",
    codigo: "COU-CAL-003",
    descripcion: "Cuero sintético y suela de goma.",
    precio: 88900,
    stock: 10,
    imagen: "/catalogo/zapatilla-3.jpg",
    etiquetas: ["Más vendido"],
    precioCuotas: 104000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000017",
    slug: "zapatilla-roja-running",
    nombre: "Zapatilla roja running",
    categoria: "Calzado",
    codigo: "COU-CAL-004",
    descripcion: "Tejido técnico y suela de alto agarre.",
    precio: 76900,
    stock: 1,
    imagen: "/catalogo/zapatilla-4.jpg",
    etiquetas: ["Oferta", "Nuevo"],
    precioOferta: 63900,
  },
  {
    id: "11111111-1111-4111-8111-000000000018",
    slug: "zapatilla-negra-liviana",
    nombre: "Zapatilla negra liviana",
    categoria: "Calzado",
    codigo: "COU-CAL-005",
    descripcion: "Malla liviana, para todos los días.",
    precio: 69900,
    stock: 8,
    imagen: "/catalogo/zapatilla-5.jpg",
    etiquetas: ["Temporada"],
  },
  {
    id: "11111111-1111-4111-8111-000000000019",
    slug: "lampara-escritorio-negra",
    nombre: "Lámpara de escritorio negra",
    categoria: "Hogar",
    codigo: "COU-HOG-001",
    descripcion: "Metal negro mate, luz cálida y brazo articulado.",
    precio: 61900,
    stock: 3,
    imagen: "/catalogo/hogar-5.jpg",
    etiquetas: ["Nuevo", "ocasion:navidad", "ocasion:reyes"],
    precioCuotas: 72000,
    cantidadCuotas: 3,
  },
  {
    id: "11111111-1111-4111-8111-000000000020",
    slug: "set-marcos-plantas",
    nombre: "Set de marcos y plantas",
    categoria: "Hogar",
    codigo: "COU-HOG-002",
    descripcion: "Set de tres marcos y dos plantas de interior.",
    precio: 38900,
    stock: 2,
    imagen: "/catalogo/hogar-1.jpg",
    etiquetas: ["Temporada", "ocasion:navidad", "ocasion:reyes", "ocasion:dia-madre"],
    precioOferta: 32900,
  },
];

export const DEMO_VENTAS: readonly DemoVenta[] = [
  { id: "V-1042", fecha: "Hoy · 10:24", cliente: "Marina López", detalle: "Remera + aros", total: 55800, medio: "Transferencia", estado: "Pagada" },
  { id: "V-1041", fecha: "Hoy · 09:58", cliente: "Sofía Pereyra", detalle: "Cartera roja", total: 124000, medio: "Efectivo", estado: "Pagada" },
  { id: "V-1040", fecha: "Ayer · 18:30", cliente: "Lucía Fernández", detalle: "Perfume Ámbar x2", total: 127400, medio: "Cuenta corriente", estado: "Pendiente" },
  { id: "V-1039", fecha: "Ayer · 16:05", cliente: "Camila Ruiz", detalle: "Zapatillas + set de minis", total: 138800, medio: "Transferencia", estado: "Pagada" },
  { id: "V-1038", fecha: "Ayer · 12:12", cliente: "Valentina Soto", detalle: "Trench azul", total: 118000, medio: "Efectivo", estado: "Pagada" },
  { id: "V-1037", fecha: "12 nov · 11:40", cliente: "Josefina Díaz", detalle: "Lámpara + set de marcos", total: 100800, medio: "Transferencia", estado: "Pagada" },
];

export const DEMO_CAJA: DemoCaja = {
  ventasDelDia: 231800,
  efectivo: 124000,
  transferencias: 107800,
  gastos: 18500,
  saldo: 213300,
  cierre: "Cierre de hoy · 20:00",
};
