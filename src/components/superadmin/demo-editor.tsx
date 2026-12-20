"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import {
  Plus,
  X,
  Trash2,
  Edit,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuperadminDemo } from "./demo";
import { DemoProductModal } from "./DemoProductModal";
import { type DemoProductoForm } from "./DemoProductForm";
import { getSupabaseSessionConTiempo } from "@/lib/supabase/client";
import {
  DEMO_DUENA,
  DEMO_NEGOCIO,
  DEMO_PRODUCTOS,
  DEMO_PROMO,
  DEMO_VENDEDORA,
} from "@/lib/demoData";
import {
  EVENTO_DEMO_DEFAULT,
  EVENTO_DEMO_DIAS_MAX,
  EVENTO_DEMO_DIAS_MIN,
  EVENTO_DEMO_PORCENTAJE_MAX,
  EVENTO_DEMO_PRODUCTOS_MAX,
  normalizarEventoDemo,
  productosHuerfanos,
  productosSugeridosParaEvento,
  TIPOS_EVENTO_DEMO,
  vencimientoEventoDemo,
  type EventoDemoConfig,
} from "@/lib/demoEvento";
import { todayISO } from "@/lib/format";

/** Etiquetas legibles de los tipos de evento (sin librerías extra). */
const ETIQUETA_TIPO_EVENTO: Record<string, string> = {
  "black-friday": "Black Friday",
  "cyber-monday": "Cyber Monday",
  liquidacion: "Liquidación",
  personalizado: "Personalizado",
};

interface ErrorHttpDemo {
  status: number;
  mensaje: string;
  codigo: string | null;
  esAal2: boolean;
}

/**
 * Conserva el status/mensaje/código reales de la API. El editor antes
 * descartaba los GET no-ok y el usuario sólo veía un toast genérico o una
 * lista publicada/estática que parecía un borrador.
 */
async function leerErrorHttpDemo(
  response: Response,
  mensajePorDefecto: string,
): Promise<ErrorHttpDemo> {
  let cuerpo: Record<string, unknown> | null = null;
  try {
    const leido: unknown = await response.json();
    if (leido && typeof leido === "object") {
      cuerpo = leido as Record<string, unknown>;
    }
  } catch {
    /* respuesta sin JSON */
  }

  const mensaje =
    typeof cuerpo?.error === "string" && cuerpo.error.trim()
      ? cuerpo.error
      : mensajePorDefecto;
  const codigo = typeof cuerpo?.code === "string" ? cuerpo.code : null;

  return {
    status: response.status,
    mensaje,
    codigo,
    esAal2:
      response.status === 403 &&
      /(segundo factor|aal2|verific)/i.test(mensaje),
  };
}

function tituloErrorHttpDemo(
  error: ErrorHttpDemo,
  accion: string,
): string {
  if (error.esAal2) return "Verificá el segundo factor";
  if (error.status === 403) return "No tenés permiso para esta acción";
  if (error.status === 409) return "Guardá un borrador antes de publicar";
  if (error.status >= 500) return `Error del servidor al ${accion}`;
  return `No pudimos ${accion}`;
}

function descripcionErrorHttpDemo(error: ErrorHttpDemo): string {
  const partes = [error.mensaje];
  if (error.codigo) partes.push(`código ${error.codigo}`);
  partes.push(`HTTP ${error.status}`);
  return partes.join(" · ");
}

interface DemoProducto {
  id: string;
  slug: string;
  nombre: string;
  categoria: string;
  codigo: string;
  descripcion: string;
  precio: number;
  stock: number;
  imagen: string;
  etiquetas: string[];
  precioOferta?: number | null;
  precioCuotas?: number | null;
  cantidadCuotas?: number | null;
  imagenes?: string[];
  foto_estado?: "verde" | "amarillo" | "rojo" | null;
  foto_actualizada_en?: string | null;
  modoCuotas?: "contado" | "cuotas";
  montoCuota?: number | null;
}

/**
 * Producto tal como puede venir del API (snake_case) o de un borrador ya
 * guardado por el editor (camelCase). Se normaliza a `DemoProducto`.
 */
interface ProductoApi {
  id: string;
  slug?: string | null;
  nombre?: string | null;
  categoria?: string | null;
  codigo?: string | null;
  descripcion?: string | null;
  precio_venta?: number;
  precio?: number;
  stock_actual?: number;
  stock?: number;
  imagen_url?: string | null;
  imagen?: string;
  imagenes?: string[] | null;
  etiquetas?: string[] | null;
  precio_oferta?: number | null;
  precioOferta?: number | null;
  precio_cuotas?: number | null;
  precioCuotas?: number | null;
  cantidad_cuotas?: number | null;
  cantidadCuotas?: number | null;
  foto_estado?: "verde" | "amarillo" | "rojo" | null;
  foto_actualizada_en?: string | null;
}

/**
 * Normaliza un producto del API/borrador al modelo del editor.
 *
 * Ojo con las cuotas: la API y `/demo` guardan el **total** del plan
 * (`precio_cuotas`) mientras que el editor trabaja con el **monto por cuota**.
 * Si el dato viene en snake_case se divide por la cantidad de cuotas.
 */
function aDemoProducto(p: ProductoApi): DemoProducto {
  const cantidadCuotas = p.cantidad_cuotas ?? p.cantidadCuotas ?? null;
  const totalPlan = p.precio_cuotas ?? null;
  const montoCuota =
    p.precioCuotas ??
    (totalPlan != null && cantidadCuotas != null && cantidadCuotas > 0
      ? Math.round(totalPlan / cantidadCuotas)
      : totalPlan);
  const imagen = p.imagen_url ?? p.imagen ?? p.imagenes?.[0] ?? "";

  return {
    id: p.id,
    slug: p.slug ?? "",
    nombre: p.nombre ?? "",
    categoria: p.categoria ?? "Ropa",
    codigo: p.codigo ?? "",
    descripcion: p.descripcion ?? "",
    precio: p.precio_venta ?? p.precio ?? 0,
    stock: p.stock_actual ?? p.stock ?? 0,
    imagen,
    etiquetas: (p.etiquetas ?? []).filter(Boolean),
    precioOferta: p.precio_oferta ?? p.precioOferta ?? null,
    precioCuotas: montoCuota ?? null,
    cantidadCuotas,
    imagenes: p.imagenes ?? undefined,
    foto_estado: p.foto_estado ?? null,
    foto_actualizada_en: p.foto_actualizada_en ?? null,
  };
}

/** Productos que `/demo` muestra cuando todavía no hay nada guardado. */
function productosDemoEstaticos(): DemoProducto[] {
  return DEMO_PRODUCTOS.map((p) => ({ ...p, etiquetas: [...p.etiquetas] }));
}

export function DemoEditor() {
  const { esSuperadmin, userId } = useAcceso();
  const { toast } = useToast();
  const { isEditorOpen, closeEditor } = useSuperadminDemo();

  const [activeTab, setActiveTab] = useState("productos");
  const [searchTerm, setSearchTerm] = useState("");
  const [productoModalOpen, setProductoModalOpen] = useState(false);
  const [productoModal, setProductoModal] = useState<DemoProducto | null>(null);
  const [guardando, setGuardando] = useState(false);
  const cargandoRef = useRef(false);

  const [editor, setEditor] = useState<{
    version: number;
    publicada: boolean;
    negocio: any;
    vendedora: any;
    duena: any;
    promo: any;
    productos: DemoProducto[];
    ventas: any[];
    caja: any;
  }>({
    version: 1,
    publicada: false,
    negocio: {},
    vendedora: {},
    duena: {},
    promo: {},
    productos: [],
    ventas: [],
    caja: {},
  });

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const sesion = await getSupabaseSessionConTiempo(5000);
    if (!sesion?.access_token) return {};
    return { Authorization: `Bearer ${sesion.access_token}` };
  }, []);

  const loadDemo = useCallback(async () => {
    try {
      const headers = await getAuthHeaders();

      // 1) Borrador guardado por el editor (si existe).
      let data: Record<string, unknown> | null = null;
      try {
        const response = await fetch("/api/superadmin/demo", { headers });
        if (response.ok) {
          data = (await response.json()) as Record<string, unknown>;
        } else {
          const errorHttp = await leerErrorHttpDemo(
            response,
            "No se pudo cargar el borrador de la demo.",
          );
          toast({
            title: tituloErrorHttpDemo(errorHttp, "cargar el borrador"),
            description: descripcionErrorHttpDemo(errorHttp),
            tone: "error",
          });
        }
      } catch {
        /* seguimos con el fallback */
      }

      // 2) Versión publicada actual: lo mismo que muestra /demo.
      const guardados = Array.isArray(data?.productos)
        ? (data.productos as ProductoApi[])
        : [];
      if (guardados.length === 0) {
        try {
          const response = await fetch("/api/superadmin/demo?public=true");
          if (response.ok) {
            const publicado = (await response.json()) as Record<string, unknown>;
            const publicados = Array.isArray(publicado?.productos)
              ? (publicado.productos as ProductoApi[])
              : [];
            if (publicados.length > 0) data = publicado;
          }
        } catch {
          /* seguimos con el fallback */
        }
      }

      const productosApi = Array.isArray(data?.productos)
        ? (data.productos as ProductoApi[])
        : [];

      // 3) Catálogo demo estático: la lista que /demo muestra hoy.
      const productos =
        productosApi.length > 0
          ? productosApi.map(aDemoProducto)
          : productosDemoEstaticos();

      setEditor({
        version: Number(data?.version) || 1,
        publicada: Boolean(data?.publicada),
        negocio: (data?.negocio as Record<string, unknown>) ?? DEMO_NEGOCIO,
        vendedora: data?.vendedora ?? {
          nombre: DEMO_VENDEDORA.nombre,
          rol: DEMO_VENDEDORA.rol,
          ref: DEMO_VENDEDORA.ref,
        },
        duena: data?.duena ?? DEMO_DUENA,
        promo: data?.promo ?? DEMO_PROMO,
        productos,
        ventas: Array.isArray(data?.ventas) ? data.ventas : [],
        caja: (data?.caja as Record<string, unknown>) ?? {},
      });
    } catch {
      setEditor((prev) => ({
        ...prev,
        negocio: DEMO_NEGOCIO,
        productos: productosDemoEstaticos(),
      }));
      toast({
        title: "Aviso",
        description:
          "No se pudo cargar el borrador; se muestran los productos publicados de la demo.",
        tone: "info",
      });
    }
  }, [toast, getAuthHeaders]);

  // Cargar cada vez que se abre el editor: los botones del header llaman a
  // `openEditor()` directo, sin pasar por este componente.
  useEffect(() => {
    if (!isEditorOpen || cargandoRef.current) return;
    cargandoRef.current = true;
    void loadDemo().finally(() => {
      cargandoRef.current = false;
    });
  }, [isEditorOpen, loadDemo]);

  // Escape + bloqueo de scroll del body mientras el editor está abierto.
  useEffect(() => {
    if (!isEditorOpen) return;
    const alPresionar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        closeEditor();
      }
    };
    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", alPresionar);
    return () => {
      document.removeEventListener("keydown", alPresionar);
      document.body.style.overflow = overflowPrevio;
    };
  }, [isEditorOpen, closeEditor]);

  const publish = useCallback(async () => {
    if (!userId) return;
    try {
      const headers = await getAuthHeaders();
      const response = await fetch("/api/superadmin/demo/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ actualizada_por: userId }),
      });
      if (!response.ok) {
        const errorHttp = await leerErrorHttpDemo(
          response,
          "No se pudo publicar la demo.",
        );
        toast({
          title: tituloErrorHttpDemo(errorHttp, "publicar la demo"),
          description: descripcionErrorHttpDemo(errorHttp),
          tone: "error",
        });
        return;
      }
      const data = await response.json();
      setEditor(prev => ({
        ...prev,
        version: Number(data.version) || prev.version,
        publicada: true,
        productos: Array.isArray(data.productos)
          ? (data.productos as ProductoApi[]).map(aDemoProducto)
          : prev.productos,
      }));
      toast({ title: "Demo publicada", tone: "success" });
    } catch (error) {
      toast({ title: "Error", description: "No se pudo publicar", tone: "error" });
    }
  }, [userId, toast, getAuthHeaders]);

  const saveDemo = useCallback(async () => {
    if (!userId) return;
    setGuardando(true);
    try {
      const headers = await getAuthHeaders();

      // `/demo` consume snake_case (`precio_venta`, `stock_actual`,
      // `imagen_url`, `precio_cuotas` como TOTAL del plan). El editor trabaja
      // en camelCase y con el monto por cuota, así que normalizamos acá y
      // mantenemos también los campos del editor para el round-trip.
      const productosNormalizados = editor.productos.map((p) => {
        const cantidadCuotas = p.cantidadCuotas ?? null;
        const montoCuota = p.precioCuotas ?? null;
        const totalPlan =
          cantidadCuotas != null &&
          cantidadCuotas > 0 &&
          montoCuota != null &&
          montoCuota > 0
            ? cantidadCuotas * montoCuota
            : null;
        const imagenPrincipal = p.imagen || p.imagenes?.[0] || null;

        return {
          ...p,
          precio_venta: p.precio,
          stock_actual: p.stock,
          imagen_url: imagenPrincipal,
          imagenes: p.imagenes?.length
            ? p.imagenes
            : imagenPrincipal
              ? [imagenPrincipal]
              : [],
          precio_oferta: p.precioOferta ?? null,
          precio_cuotas: totalPlan,
          cantidad_cuotas: cantidadCuotas,
        };
      });

      const response = await fetch("/api/superadmin/demo", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
        body: JSON.stringify({
          version: editor.version,
          negocio: editor.negocio,
          vendedora: editor.vendedora,
          duena: editor.duena,
          promo: editor.promo,
          productos: productosNormalizados,
          ventas: editor.ventas,
          caja: editor.caja,
        }),
      });
      if (!response.ok) {
        const errorHttp = await leerErrorHttpDemo(
          response,
          "No se pudo guardar el borrador.",
        );
        toast({
          title: tituloErrorHttpDemo(errorHttp, "guardar el borrador"),
          description: descripcionErrorHttpDemo(errorHttp),
          tone: "error",
        });
        return;
      }
      const data = await response.json();
      setEditor({
        version: Number(data.version) || editor.version,
        publicada: Boolean(data.publicada),
        negocio: data.negocio ?? editor.negocio,
        vendedora: data.vendedora ?? editor.vendedora,
        duena: data.duena ?? editor.duena,
        promo: data.promo ?? editor.promo,
        productos: Array.isArray(data.productos)
          ? (data.productos as ProductoApi[]).map(aDemoProducto)
          : editor.productos,
        ventas: Array.isArray(data.ventas) ? data.ventas : editor.ventas,
        caja: data.caja ?? editor.caja,
      });
      toast({ title: "Cambios guardados", tone: "success" });
    } catch (error) {
      toast({ title: "Error", description: error instanceof Error ? error.message : "No se pudo guardar", tone: "error" });
    } finally {
      setGuardando(false);
    }
  }, [editor, userId, getAuthHeaders, toast]);

  const addProducto = () => {
    setProductoModal(null);
    setProductoModalOpen(true);
  };

  /* ------------------------------------------------------------------ */
  /* Evento del demo (Fase 91): vive en `promo.evento`, sin SQL nuevo.   */
  /* ------------------------------------------------------------------ */

  /** Config vigente del evento (del borrador o derivada de los productos). */
  const eventoActual = normalizarEventoDemo(
    editor.promo?.evento ?? {
      ...EVENTO_DEMO_DEFAULT,
      productoIds: productosSugeridosParaEvento(editor.productos),
    },
  );
  const huerfanosEvento = productosHuerfanos(eventoActual, editor.productos);

  const cambiarEvento = useCallback((cambio: Partial<EventoDemoConfig>) => {
    setEditor((prev) => {
      const base = normalizarEventoDemo(
        prev.promo?.evento ?? {
          ...EVENTO_DEMO_DEFAULT,
          productoIds: productosSugeridosParaEvento(prev.productos),
        },
      );
      return {
        ...prev,
        promo: {
          ...prev.promo,
          evento: normalizarEventoDemo({ ...base, ...cambio }),
        },
      };
    });
  }, []);

  const alternarProductoEvento = useCallback((id: string) => {
    setEditor((prev) => {
      const base = normalizarEventoDemo(
        prev.promo?.evento ?? {
          ...EVENTO_DEMO_DEFAULT,
          productoIds: productosSugeridosParaEvento(prev.productos),
        },
      );
      const activo = base.productoIds.includes(id);
      const productoIds = activo
        ? base.productoIds.filter((actual) => actual !== id)
        : [...base.productoIds, id].slice(0, EVENTO_DEMO_PRODUCTOS_MAX);
      return {
        ...prev,
        promo: { ...prev.promo, evento: { ...base, productoIds } },
      };
    });
  }, []);

  const sugerirProductosEvento = useCallback(() => {
    setEditor((prev) => {
      const base = normalizarEventoDemo(
        prev.promo?.evento ?? {
          ...EVENTO_DEMO_DEFAULT,
          productoIds: productosSugeridosParaEvento(prev.productos),
        },
      );
      return {
        ...prev,
        promo: {
          ...prev.promo,
          evento: {
            ...base,
            productoIds: productosSugeridosParaEvento(prev.productos),
          },
        },
      };
    });
  }, []);

  const quitarHuerfanosEvento = useCallback(() => {
    setEditor((prev) => {
      const base = normalizarEventoDemo(
        prev.promo?.evento ?? {
          ...EVENTO_DEMO_DEFAULT,
          productoIds: productosSugeridosParaEvento(prev.productos),
        },
      );
      const vigentes = new Set(prev.productos.map((p) => p.id));
      return {
        ...prev,
        promo: {
          ...prev.promo,
          evento: {
            ...base,
            productoIds: base.productoIds.filter((id) => vigentes.has(id)),
          },
        },
      };
    });
    toast({
      title: "IDs huérfanos quitados",
      description: "El evento ya no apunta a productos que no existen.",
      tone: "success",
    });
  }, [toast]);

  const updateProducto = (id: string, field: string, value: any) => {
    setEditor(prev => ({
      ...prev,
      productos: prev.productos.map(p =>
        p.id === id ? { ...p, [field]: value } : p
      ),
    }));
  };

  const deleteProducto = (id: string) => {
    setEditor(prev => ({
      ...prev,
      productos: prev.productos.filter(p => p.id !== id),
    }));
  };

  const openProductoModal = (producto?: DemoProducto) => {
    setProductoModal(producto ?? null);
    setProductoModalOpen(true);
  };

  const handleSaveProducto = useCallback((productoGuardado: DemoProductoForm) => {
    setEditor(prev => ({
      ...prev,
      productos: prev.productos.some(p => p.id === productoGuardado.id)
        ? prev.productos.map(p => p.id === productoGuardado.id ? { ...p, ...productoGuardado } as DemoProducto : p)
        : [...prev.productos, productoGuardado as DemoProducto],
    }));
    setProductoModalOpen(false);
  }, []);

  const filteredProductos = editor.productos.filter(p =>
    p.nombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
    p.codigo.toLowerCase().includes(searchTerm.toLowerCase()) ||
    p.categoria.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Después de todos los hooks: un `return` temprano antes de ellos rompía
  // el orden cuando `esSuperadmin` pasaba de `false` a `true`.
  if (!esSuperadmin) return null;

  return (
    <>
      {isEditorOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 sm:items-center sm:p-6"
          onMouseDown={(evento) => {
            if (evento.target === evento.currentTarget) closeEditor();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="demo-editor-titulo"
            className="relative flex max-h-[calc(100dvh-1rem)] w-full max-w-2xl flex-col overflow-hidden rounded-t-xl border border-line bg-surface shadow-lg sm:max-h-[90vh] sm:rounded-xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-start justify-between border-b border-line p-4 sm:p-5">
              <div>
                <h2 id="demo-editor-titulo" className="font-display text-lg text-ink">Editor de Catálogo Demo</h2>
                <p className="text-sm text-ink-2 mt-1">Gestiona productos, negocio y promos</p>
              </div>
              <button
                type="button"
                onClick={closeEditor}
                className="flex h-8 w-8 items-center justify-center rounded-md text-ink-3 hover:bg-surface-2"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex shrink-0 overflow-x-auto border-b border-line px-1">
              {["productos", "evento", "negocio", "promo", "publicar"].map(tab => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={activeTab === tab}
                  onClick={() => setActiveTab(tab)}
                  className={cn(
                    "flex-1 min-w-0 rounded-t-lg border-b-2 px-4 py-2.5 text-xs font-semibold transition",
                    activeTab === tab
                      ? "border-ink bg-ink text-paper"
                      : "border-transparent text-ink-2 hover:bg-surface-2 hover:text-ink"
                  )}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>

            {/* Content */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
              {activeTab === "productos" && (
                <>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <Input
                      placeholder="Buscar producto..."
                      value={searchTerm}
                      onChange={e => setSearchTerm(e.target.value)}
                      className="max-w-xs"
                    />
                    <Button type="button" variant="outline" size="sm" onClick={addProducto}>
                      <Plus className="h-4 w-4" /> Nuevo
                    </Button>
                  </div>
                  
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-surface-2">
                        <tr>
                          <th className="px-3 py-2 font-medium">Imagen</th>
                          <th className="px-3 py-2 font-medium">Nombre</th>
                          <th className="px-3 py-2 font-medium">Precio</th>
                          <th className="px-3 py-2 font-medium">Stock</th>
                          <th className="px-3 py-2 font-medium">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredProductos.map(producto => (
                          <tr key={producto.id} className="border-t border-line/70">
                            <td className="px-3 py-2">
                              {producto.imagen ? (
                                <img src={producto.imagen} alt="" className="h-10 w-10 object-cover rounded" />
                              ) : (
                                <div className="h-10 w-10 bg-surface-2 rounded flex items-center justify-center text-ink-3">
                                  {producto.nombre?.slice(0, 1)}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <Input
                                value={producto.nombre || ""}
                                onChange={e => updateProducto(producto.id, "nombre", e.target.value)}
                                className="h-8 text-sm"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <Input
                                type="number"
                                value={producto.precio || 0}
                                onChange={e => updateProducto(producto.id, "precio", parseFloat(e.target.value) || 0)}
                                className="h-8 w-20 text-sm"
                              />
                            </td>
                            <td className="px-3 py-2">
                              <Input
                                type="number"
                                value={producto.stock || 0}
                                onChange={e => updateProducto(producto.id, "stock", parseInt(e.target.value) || 0)}
                                className="h-8 w-16 text-sm"
                              />
                            </td>
                            <td className="px-3 py-2 flex items-center gap-1">
                              <Button variant="ghost" size="icon" onClick={() => openProductoModal(producto)} className="text-ink-2" title="Editar">
                                <Edit className="h-4 w-4" />
                              </Button>
                              <Button variant="ghost" size="icon" onClick={() => deleteProducto(producto.id)} className="text-danger">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {activeTab === "evento" && (
                <div className="space-y-4">
                  <div>
                    <h3 className="font-semibold text-base text-ink">
                      Evento promocional
                    </h3>
                    <p className="mt-1 text-sm text-ink-2">
                      Es el bloque “Black Friday Demo” de la demo. Se guarda en el
                      borrador (<code className="text-xs">promo.evento</code>), sin
                      SQL nuevo. Los precios no se guardan: se calculan con el % y
                      el precio actual de cada producto.
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-xs font-medium text-ink-2">
                      Nombre
                      <Input
                        className="mt-1"
                        value={eventoActual.nombre}
                        onChange={(e) => cambiarEvento({ nombre: e.target.value })}
                        maxLength={60}
                      />
                    </label>
                    <label className="text-xs font-medium text-ink-2">
                      Tipo
                      <select
                        className="mt-1 w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
                        value={eventoActual.tipo}
                        onChange={(e) =>
                          cambiarEvento({
                            tipo: e.target.value as EventoDemoConfig["tipo"],
                          })
                        }
                      >
                        {TIPOS_EVENTO_DEMO.map((tipo) => (
                          <option key={tipo} value={tipo}>
                            {ETIQUETA_TIPO_EVENTO[tipo] ?? tipo}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-medium text-ink-2">
                      Descuento (%)
                      <Input
                        className="mt-1"
                        type="number"
                        min="0"
                        max={EVENTO_DEMO_PORCENTAJE_MAX}
                        value={eventoActual.porcentaje}
                        onChange={(e) =>
                          cambiarEvento({ porcentaje: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="text-xs font-medium text-ink-2">
                      Vigencia (días)
                      <Input
                        className="mt-1"
                        type="number"
                        min={EVENTO_DEMO_DIAS_MIN}
                        max={EVENTO_DEMO_DIAS_MAX}
                        value={eventoActual.diasVigencia}
                        onChange={(e) =>
                          cambiarEvento({ diasVigencia: Number(e.target.value) })
                        }
                      />
                    </label>
                  </div>

                  <label className="block text-xs font-medium text-ink-2">
                    Mensaje
                    <Textarea
                      className="mt-1"
                      rows={2}
                      maxLength={160}
                      value={eventoActual.mensaje}
                      onChange={(e) => cambiarEvento({ mensaje: e.target.value })}
                    />
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface-2/40 px-3 py-2">
                    <p className="text-xs text-ink-2">
                      <strong className="text-ink">
                        {eventoActual.productoIds.length}
                      </strong>{" "}
                      de {EVENTO_DEMO_PRODUCTOS_MAX} productos · vence el{" "}
                      <strong className="text-ink">
                        {vencimientoEventoDemo(eventoActual, todayISO())
                          .split("-")
                          .reverse()
                          .join("/")}
                      </strong>
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={sugerirProductosEvento}
                      >
                        Sugerir 4
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={quitarHuerfanosEvento}
                        disabled={huerfanosEvento.length === 0}
                      >
                        Quitar huérfanos ({huerfanosEvento.length})
                      </Button>
                    </div>
                  </div>

                  {huerfanosEvento.length > 0 ? (
                    <p className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-xs text-ink-2">
                      {huerfanosEvento.length === 1
                        ? "1 producto del evento ya no existe en el borrador."
                        : `${huerfanosEvento.length} productos del evento ya no existen en el borrador.`}{" "}
                      La demo los ignora; podés quitarlos acá.
                    </p>
                  ) : null}

                  <div>
                    <p className="mb-2 text-xs font-medium uppercase tracking-[0.1em] text-ink-3">
                      Productos del evento
                    </p>
                    <ul className="max-h-72 divide-y divide-line overflow-y-auto rounded-md border border-line">
                      {filteredProductos.map((producto) => {
                        const activo = eventoActual.productoIds.includes(producto.id);
                        return (
                          <li key={producto.id}>
                            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
                              <input
                                type="checkbox"
                                checked={activo}
                                onChange={() => alternarProductoEvento(producto.id)}
                                className="h-4 w-4 shrink-0 [accent-color:rgb(var(--accent))]"
                              />
                              <span className="min-w-0 flex-1 truncate text-ink">
                                {producto.nombre}
                              </span>
                              <span className="shrink-0 text-xs text-ink-3">
                                stock {producto.stock}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                      {filteredProductos.length === 0 ? (
                        <li className="px-3 py-3 text-sm text-ink-3">
                          Ningún producto coincide con la búsqueda.
                        </li>
                      ) : null}
                    </ul>
                    <p className="mt-2 text-xs text-ink-3">
                      Comparte la búsqueda de la pestaña Productos para encontrar
                      rápido.
                    </p>
                  </div>
                </div>
              )}

              {activeTab === "negocio" && (
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-medium text-ink-2">Nombre del negocio</label>
                    <Input 
                      value={editor.negocio?.nombre_negocio || ""} 
                      onChange={e => setEditor(p => ({ ...p, negocio: { ...p.negocio, nombre_negocio: e.target.value } }))} 
                      placeholder="Ej. Couture Boutique"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink-2">Teléfono</label>
                    <Input 
                      value={editor.negocio?.telefono || ""} 
                      onChange={e => setEditor(p => ({ ...p, negocio: { ...p.negocio, telefono: e.target.value } }))} 
                      placeholder="Ej. 11 5555-0101"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink-2">Slug</label>
                    <Input 
                      value={editor.negocio?.slug || ""} 
                      onChange={e => setEditor(p => ({ ...p, negocio: { ...p.negocio, slug: e.target.value } }))} 
                      placeholder="slug-del-negocio"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink-2">Instagram</label>
                    <Input 
                      value={editor.negocio?.instagram_url || ""} 
                      onChange={e => setEditor(p => ({ ...p, negocio: { ...p.negocio, instagram_url: e.target.value } }))} 
                      placeholder="https://instagram.com/ejemplo"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink-2">Envíos</label>
                    <Textarea 
                      value={editor.negocio?.envios_texto || ""} 
                      onChange={e => setEditor(p => ({ ...p, negocio: { ...p.negocio, envios_texto: e.target.value } }))} 
                      rows={2}
                    />
                  </div>
                </div>
              )}

              {activeTab === "promo" && (
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-medium text-ink-2">Producto ID</label>
                    <Input 
                      value={editor.promo?.productoId || ""} 
                      onChange={e => setEditor(p => ({ ...p, promo: { ...p.promo, productoId: e.target.value } }))} 
                      placeholder="UUID del producto en promo"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink-2">Descuento %</label>
                    <Input 
                      type="number" 
                      min="0" 
                      max="90" 
                      value={editor.promo?.descuentoPorcentaje || 0} 
                      onChange={e => setEditor(p => ({ ...p, promo: { ...p.promo, descuentoPorcentaje: parseInt(e.target.value) || 0 } }))} 
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink-2">Duración (días)</label>
                    <Input 
                      type="number" 
                      value={editor.promo?.duracionDias || 2} 
                      onChange={e => setEditor(p => ({ ...p, promo: { ...p.promo, duracionDias: parseInt(e.target.value) || 2 } }))} 
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink-2">Mensaje</label>
                    <Textarea 
                      value={editor.promo?.mensaje || ""} 
                      onChange={e => setEditor(p => ({ ...p, promo: { ...p.promo, mensaje: e.target.value } }))} 
                      rows={3}
                    />
                  </div>
                </div>
              )}

              {activeTab === "publicar" && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-lg">Publicar versión {editor.version}</h3>
                      <p className="text-sm text-ink-2">
                        La demo pública usará esta versión. Incrementa el número de versión.
                      </p>
                    </div>
                    <Badge tone={editor.publicada ? "accent" : "outline"}>
                      {editor.publicada ? "Publicada" : "Borrador"}
                    </Badge>
                  </div>
                  
                  <div className="flex items-center gap-4">
                    <label className="text-xs font-medium text-ink-2">Versión</label>
                    <Input
                      type="number"
                      min="1"
                      value={editor.version}
                      onChange={e => setEditor(p => ({ ...p, version: parseInt(e.target.value) || 1 }))}
                      className="w-24"
                    />
                    <Button
                      onClick={publish}
                      variant="primary"
                    >
                      Publicar versión
                    </Button>
                    <Button
                      onClick={saveDemo}
                      disabled={guardando}
                      variant="outline"
                    >
                      {guardando ? "Guardando..." : "Guardar cambios"}
                    </Button>
                  </div>
                  
                  <p className="text-xs text-ink-3">
                    Publicar crea una nueva versión publicada. La demo pública (/demo) leerá estos datos.
                  </p>
                </div>
              )}
            </div>

            {/* Footer siempre visible */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line bg-surface px-4 py-3 sm:px-5">
              <p className="hidden text-xs text-ink-3 sm:block">
                Los cambios de productos y negocio se guardan con “Guardar cambios”.
              </p>
              <div className="flex w-full gap-2 sm:w-auto sm:justify-end">
                <Button variant="outline" onClick={saveDemo} disabled={guardando}>
                  {guardando ? "Guardando..." : "Guardar cambios"}
                </Button>
                <Button onClick={closeEditor}>Cerrar</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal edición producto */}
      {productoModalOpen && (
        <DemoProductModal
          open={productoModalOpen}
          onClose={() => setProductoModalOpen(false)}
          producto={productoModal}
          negocioId={editor.negocio?.id ?? "demo"}
          onSave={handleSaveProducto}
        />
      )}
    </>
  );
}
