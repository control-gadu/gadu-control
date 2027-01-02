export type TipoPago = 'credito' | 'contado';
export type FrecuenciaCuota = 'diario' | 'semanal' | 'quincenal' | 'mensual' | 'personalizado';
export type EstadoCuota = 'pendiente' | 'pagada' | 'atrasada';
export type EstadoVenta = 'activa' | 'completada' | 'cancelada' | 'devuelta';
export type MetodoPago = 'efectivo' | 'transferencia' | 'otro';
/**
 * Rol de la CUENTA en el panel global (public.usuarios).
 * `superadmin` es soporte de la plataforma; `admin` es la dueña del negocio.
 */
export type RolUsuario = 'superadmin' | 'admin' | 'user';

/**
 * Rol de la persona DENTRO de un negocio (public.miembros_negocio).
 *
 * - `admin`: la dueña (Paula). Ve y gestiona todo el negocio.
 * - `empleado`: mostrador. Carga clientes/ventas/pagos y edita catálogo.
 * - `revendedor`: calle. Solo ve los clientes que ella misma creó.
 */
export type RolNegocio = 'admin' | 'empleado' | 'revendedor' | 'gestor_catalogo';

/** Rol que gobierna la navegación y los permisos de la UI. */
export type RolEfectivo = RolNegocio | 'superadmin';

/** Negocio (tenant). Todos los datos cuelgan de un negocio. */
export interface Negocio {
  id: string;
  nombre_negocio: string;
  /** Cuenta dueña del negocio (auth.uid() de Paula). */
  dueno_id: string;
  /**
   * Slug público del catálogo (`/catalogo/<slug>`). Se genera del nombre y es
   * único; null solo si la Fase 2.1 todavía no se aplicó en la base.
   */
  slug?: string | null;
  /** Teléfono del negocio para los botones de WhatsApp del catálogo. */
  telefono?: string | null;
  /**
   * Logo del negocio (Fase 5). Puede ser una data URL comprimida o una URL de
   * Storage. Es la fuente de la identidad visual en cabeceras y comprobantes.
   */
  logo_url?: string | null;
  /**
   * PIN de contabilidad. Fase 1 lo guarda como texto; Fase 2 debe guardar un
   * hash (pgcrypto/crypt) y nunca devolverlo al cliente.
   */
  pin_contabilidad?: string | null;
  creado_en: string;
  actualizado_en?: string;
}

/** Membresía de una cuenta en un negocio, con su rol. */
export interface MiembroNegocio {
  id: string;
  negocio_id: string;
  usuario_id: string;
  rol: RolNegocio;
  activo: boolean;
  creado_en: string;
  actualizado_en?: string;
}

export interface Profile {
  id: string;
  user_id: string;
  email: string | null;
  nombre: string | null;
  negocio_nombre?: string;
  telefono?: string;
  /** Email de contacto personal (distinto del email de Google). */
  contacto_email?: string | null;
  /** Dirección que se imprime en los comprobantes. */
  perfil_direccion?: string | null;
  /** Foto de perfil (data URL JPEG). */
  foto_url?: string | null;
  rol: RolUsuario;
  creado_en: string;
  actualizado_en?: string;
}

export interface Cliente {
  id: string;
  user_id: string;
  /** Negocio (tenant) al que pertenece la fila. */
  negocio_id?: string | null;
  /** Cuenta que cargó el cliente. La revendedora solo ve los suyos. */
  creado_por?: string | null;
  nombre: string;
  telefono: string | null;
  direccion: string | null;
  notas: string | null;
  activo: boolean;
  created_at: string;
  updated_at?: string;
}

export interface VarianteProducto {
  /** Color visible para la clienta (ej. "Negro"). */
  color: string;
  /** Foto opcional de esta variante. */
  imagen?: string | null;
}

export interface Producto {
  id: string;
  user_id: string;
  negocio_id?: string | null;
  nombre: string;
  categoria: string;
  /** SKU/código interno (Fase 10). Único por negocio, opcional. */
  codigo?: string | null;
  /** Slug legible generado por Supabase (Fase 13); puede faltar en local. */
  slug?: string | null;
  /** Descripción libre para el catálogo público (opcional). */
  descripcion?: string | null;
  /** Colores/variantes disponibles (Fase 17). */
  variantes?: VarianteProducto[];
  precio_costo: number;
  /** Precio de contado (Fase 41 lo consagra como el precio "al contado"). */
  precio_venta: number;
  /**
   * Precio total del plan en cuotas (Fase 41/42). `null`/`undefined` = sólo contado.
   * Con `cantidad_cuotas` cargada, el valor por cuota es `precio_cuotas / N`.
   */
  precio_cuotas?: number | null;
  /** Cantidad de cuotas del plan (N, Fase 42). `null` = sin plan (o legado). */
  cantidad_cuotas?: number | null;
  /** Precio promocional (Fase 34). */
  precio_oferta?: number | null;
  /** Etiquetas comerciales (Fase 34). */
  etiquetas?: string[];
  /** Guía de talles (Fase 34). */
  guia_talles?: string | null;
  stock_actual: number;
  /** R4-B1: ubicación/almacén físico interno (no se expone en el catálogo público). */
  ubicacion?: string | null;
  imagen_url: string | null;
  /** Fase 62: galería de hasta 10 fotos (la principal sigue en `imagen_url`). */
  imagenes?: string[] | null;
  /** Fase 63: semáforo interno de fotos (null = automático). */
  foto_estado?: "rojo" | "amarillo" | "verde" | null;
  /** Fase 63: cuándo se subió/cambió la foto (para el verde automático). */
  foto_actualizada_en?: string | null;
  /** Fase 56: si es true, no aparece en el catálogo público. */
  oculto?: boolean;
  /** Fase 56: fecha hasta la que queda oculto (NULL = indefinido). */
  oculto_hasta?: string | null;
  /** Fase 115: pausado por el límite del plan (se conserva y se puede reactivar). */
  pausado_por_plan?: boolean;
  activo: boolean;
  created_at: string;
  updated_at?: string;
}

export interface Venta {
  id: string;
  user_id: string;
  /** Fase 35: cuenta que cargó la venta. */
  creado_por?: string | null;
  negocio_id?: string | null;
  cliente_id: string;
  fecha: string;
  total: number;
  tipo_pago: TipoPago;
  frecuencia_cuotas: FrecuenciaCuota;
  cantidad_cuotas: number;
  estado: EstadoVenta;
  notas: string | null;
  /**
   * Fase 55: miembro que compartió el link (`?ref=`) que originó la venta.
   * Atribución interna para el reporte "Ventas por link"; no genera comisiones.
   */
  origen_ref?: string | null;
  /** P1.6: miembro que atendió la venta, separado del link y sin comisión. */
  atendio_id?: string | null;
  /** Fase 90: trazabilidad de devoluciones (parciales o total). */
  devuelta_en?: string | null;
  devuelta_por?: string | null;
  devolucion_total?: boolean | null;
  devuelto_total?: number | null;
  devolucion_items?: DevolucionItemVenta[] | null;
  created_at: string;
  updated_at?: string;
}

/** Entrada de devolución guardada dentro de `ventas.devolucion_items`. */
export interface DevolucionItemVenta {
  clave?: string | null;
  fecha: string;
  autor?: string | null;
  motivo: string;
  venta_item_id: string;
  producto_id?: string | null;
  cantidad: number;
  subtotal?: number | null;
}

export interface VentaItem {
  id: string;
  user_id: string;
  negocio_id?: string | null;
  venta_id: string;
  producto_id: string | null;
  nombre_producto: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  created_at: string;
}

export interface Cuota {
  id: string;
  user_id: string;
  negocio_id?: string | null;
  venta_id: string;
  numero_cuota: number;
  monto: number;
  monto_pagado: number;
  fecha_vencimiento: string; // YYYY-MM-DD
  estado: EstadoCuota;
  fecha_pago: string | null;
  /** Nota corta de acuerdo/promesa de pago (Fase 71). */
  nota_promesa?: string | null;
  /** Última reprogramación (ISO). */
  reprogramada_en?: string | null;
  /** Historial de acuerdos; se sincroniza junto con la cuota. */
  historial_reprogramaciones?: ReprogramacionCuota[];
  created_at: string;
  updated_at?: string;
}

export interface ReprogramacionCuota {
  id: string;
  fecha_original: string;
  fecha_nueva: string;
  nota: string | null;
  reprogramada_en: string;
  reprogramada_por?: string | null;
}

export interface Pago {
  id: string;
  user_id: string;
  negocio_id?: string | null;
  cuota_id: string;
  venta_id: string;
  monto: number;
  fecha_pago: string;
  metodo_pago: MetodoPago;
  comprobante_numero?: string;
  notas?: string;
  /**
   * Anulación (borrado lógico). Si tiene fecha, el pago NO cuenta en saldos,
   * totales ni cierre de caja, pero se conserva para auditoría.
   */
  anulado_en?: string | null;
  /** Quién anuló (uid). */
  anulado_por?: string | null;
  created_at: string;
}

// Tipos compuestos para la UI (después de joins)
export interface ClienteConDeuda extends Cliente {
  total_deuda?: number;
  cuotas_atrasadas?: number;
}

export interface VentaConRelaciones extends Venta {
  cliente?: Cliente;
  items?: VentaItem[];
  cuotas?: Cuota[];
}

export interface CuotaConRelaciones extends Cuota {
  clienteNombre?: string;
  clienteTelefono?: string;
  productoNombre?: string;
  totalCuotas?: number;
}

/** Cierre de caja / arqueo diario (coincide con schema.sql cash_closures) */
export interface CashClosure {
  id: string;
  user_id: string;
  /** Tenant. En Fase 1 solo el admin del negocio puede ver/crear cierres. */
  negocio_id?: string | null;
  fecha: string; // YYYY-MM-DD (fecha del día que se cierra)
  // Montos del sistema
  total_cobrado: number;        // Total cobrado (efectivo + transferencia)
  efectivo_sistema: number;     // Total cobrado en efectivo según el sistema
  transferencia_sistema: number; // Total cobrado en transferencia según el sistema
  // Arqueo físico
  efectivo_real: number;        // Lo que la dueña cuenta en la mano
  // Diferencia
  diferencia: number;           // efectivo_real - efectivo_sistema (positivo = sobra, negativo = falta)
  // Estado y notas
  estado: "abierto" | "cerrado";
  notas?: string | null;
  // Auditoría
  creado_por: string;           // uid de creación
  creado_en: string;            // ISO timestamp
  cerrado_en?: string;          // ISO timestamp del cierre
  actualizado_en?: string;      // ISO timestamp
}

/** Tipo para el formulario de cierre */
export interface CashClosureInput {
  fecha: string;                // YYYY-MM-DD
  efectivo_real: number;
  notas?: string | null;
}

/** Resultado del cálculo de cierre del día */
export interface CashClosureCalculado {
  fecha: string;
  total_cobrado: number;
  efectivo_sistema: number;
  transferencia_sistema: number;
  // Fase 47: egresos del día que se descuentan del efectivo esperado.
  gastos_total: number;
  gastos_efectivo: number;
  gastos_transferencia: number;
  // Para que la UI pueda mostrar el desglose antes de guardar
}

/** Alias para compatibilidad hacia atrás */
export type CierreCaja = CashClosure;
export type CierreCajaInput = CashClosureInput;
export type CierreCajaResultado = CashClosure;

/* -------------------------------------------------------------------------- */
/* Egresos / pagos a proveedores (Fase 47)                                    */
/* -------------------------------------------------------------------------- */

/** Medio con el que se pagó un egreso. */
export type MedioGasto = "efectivo" | "transferencia" | "otro";

/**
 * Egreso del negocio: pago a proveedor, insumos o compras.
 *
 * Sólo la dueña lo ve y lo carga (RLS + UI). Nunca se borra físicamente:
 * `activo = false` lo saca de los totales sin perder el historial.
 */
export interface Gasto {
  id: string;
  user_id: string;
  /** Tenant. Obligatorio en la nube; `null` permitido en modo local viejo. */
  negocio_id?: string | null;
  proveedor: string;
  categoria: string;
  monto: number;
  medio: MedioGasto;
  /** Día del gasto en hora local (YYYY-MM-DD). */
  fecha: string;
  notas?: string | null;
  activo: boolean;
  created_at: string;
  updated_at: string;
}

/** Datos del formulario de alta/edición de un gasto. */
export interface GastoInput {
  proveedor: string;
  categoria: string;
  monto: number;
  medio: MedioGasto;
  /** YYYY-MM-DD (día local del negocio). */
  fecha: string;
  notas?: string | null;
}

/** Usuario con rol de superadmin, admin o user (para panel de superadmin) */
export interface Usuario {
  id: string;
  user_id: string;
  email: string | null;
  nombre: string | null;
  negocio_nombre?: string;
  telefono?: string;
  rol: RolUsuario;
  creado_en: string;
  actualizado_en?: string;
}

/** Tipo de aviso del centro de notificaciones. */
export type TipoNotificacion =
  | "deuda_vencida"
  | "vence_hoy"
  | "stock_bajo"
  | "sin_stock";

/**
 * Aviso local (campanita de la app).
 *
 * `clave` es estable por evento (cuota o producto) para no duplicar avisos en
 * cada barrido: si ya existe, se actualiza; si el evento desaparece (se cobró o
 * se repuso stock), se borra.
 */
export interface Notificacion {
  id: string;
  user_id: string;
  clave: string;
  tipo: TipoNotificacion;
  titulo: string;
  detalle: string;
  href: string;
  severidad: "alta" | "media";
  creada_en: string;
  leida_en: string | null;
}
