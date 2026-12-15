/**
 * Dependencias que necesita el deep link de `/ventas/nueva` antes de decidir el
 * paso inicial. Se separaron de la página para no bloquear la precarga de
 * productos esperando la lista de clientes (ni al revés).
 */
export interface DependenciasPrecargaVenta {
  clientes: boolean;
  productos: boolean;
  hay: boolean;
}

export function dependenciasPrecargaVenta({
  clienteIdUrl,
  productoIdUrl,
  cantidadItemsPrecargados,
}: {
  clienteIdUrl?: string | null;
  productoIdUrl?: string | null;
  cantidadItemsPrecargados?: number | null;
}): DependenciasPrecargaVenta {
  const clientes = Boolean(String(clienteIdUrl ?? "").trim());
  const productos =
    Boolean(String(productoIdUrl ?? "").trim()) ||
    Number(cantidadItemsPrecargados ?? 0) > 0;
  return { clientes, productos, hay: clientes || productos };
}
