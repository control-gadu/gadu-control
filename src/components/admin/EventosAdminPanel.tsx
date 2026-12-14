"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, CalendarRange, ChevronDown, Copy, Edit, Eye, LoaderCircle, Plus, Save, Trash2, X } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { formatDateShort, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { productosVisibles, type ProductoCatalogo } from "@/lib/catalogo";
import {
  PRESETS_EVENTOS_UI,
  formatearCierreEvento,
  formatearContadorCompleto,
  type CrearEventoInput,
  type ActualizarEventoInput,
  type EventoPromocionalAdmin,
  type EventoProductoAdmin,
} from "@/lib/eventosAdmin";
import { getSupabaseClient, getSupabaseSession } from "@/lib/supabase/client";

const MAX_PRODUCTOS_EVENTO = 20;

async function cabecerasEventos(): Promise<Record<string, string>> {
  const cabeceras: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const sesion = await getSupabaseSession();
  if (sesion?.access_token) {
    cabeceras.Authorization = `Bearer ${sesion.access_token}`;
  }
  return cabeceras;
}

interface EventosAdminPanelProps {
  /** ID del negocio actual */
  negocioId: string | null;
  /** Callback cuando se abre la gestión de un evento específico */
  onAbrirGestion?: (eventoId: string) => void;
  /** Callback para recargar lista de eventos */
  onRecargar?: () => void;
}

export function EventosAdminPanel({ 
  negocioId, 
  onAbrirGestion, 
  onRecargar 
}: EventosAdminPanelProps) {
  const { toast } = useToast();
  const [eventos, setEventos] = useState<EventoPromocionalAdmin[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [editando, setEditando] = useState<EventoPromocionalAdmin | null>(null);
  const [nuevoEvento, setNuevoEvento] = useState(false);
  const [eliminandoId, setEliminandoId] = useState<string | null>(null);

  // Estados para crear/editar
  const [formNombre, setFormNombre] = useState("");
  const [formTipo, setFormTipo] = useState<"black-friday" | "cyber-monday" | "liquidacion" | "personalizado">("personalizado");
  const [formFechaInicio, setFormFechaInicio] = useState("");
  const [formFechaFin, setFormFechaFin] = useState("");
  const [formPorcentajeDescuento, setFormPorcentajeDescuento] = useState("");
  const [formMensaje, setFormMensaje] = useState("");
  const [formActivo, setFormActivo] = useState(false);
  const [productosSeleccionados, setProductosSeleccionados] = useState<Array<{ producto_id: string; precio_promocional?: number | null }>>([]);
  const [buscadorProductos, setBuscadorProductos] = useState("");
  const [categoriaFiltro, setCategoriaFiltro] = useState<string>("");
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState("");
  const [productosDelNegocio, setProductosDelNegocio] = useState<ProductoCatalogo[]>([]);
  const [cargandoProductos, setCargandoProductos] = useState(false);

  // Cargar eventos del negocio
  const cargarEventos = useMemo(() => async () => {
    if (!negocioId) return;
    setCargando(true);
    setError(null);
    try {
      const cliente = getSupabaseClient();
      if (!cliente) {
        setError("Supabase no configurado");
        setCargando(false);
        return;
      }
      const { data, error } = await cliente
        .from("eventos_promocionales")
        .select(`
          *,
          evento_productos (
            id,
            producto_id,
            precio_promocional,
            productos:productos (id, nombre, categoria, precio_venta, imagen_url, stock_actual)
          )
        `)
        .eq("negocio_id", negocioId)
        .order("creado_en", { ascending: false });
      
      if (error) {
        setError(error.message);
      } else {
        setEventos(data as EventoPromocionalAdmin[] || []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar eventos");
    } finally {
      setCargando(false);
    }
  }, [negocioId]);

  // Cargar productos del negocio para el selector
  const cargarProductos = useMemo(() => async () => {
    if (!negocioId) return;
    setCargandoProductos(true);
    try {
      const cliente = getSupabaseClient();
      if (!cliente) return;
      const { data, error } = await cliente
        .from("productos_equipo")
        .select("id, nombre, categoria, precio_venta, imagen_url, stock_actual")
        .eq("negocio_id", negocioId)
        .eq("activo", true)
        .gt("stock_actual", 0)
        .order("categoria", { ascending: true })
        .order("nombre", { ascending: true })
        .limit(200);
      
      if (!error && data) {
        setProductosDelNegocio(data as ProductoCatalogo[]);
      }
    } catch (e) {
      console.warn("[eventos] Error cargando productos:", e);
    } finally {
      setCargandoProductos(false);
    }
  }, [negocioId]);

  useEffect(() => {
    void cargarEventos();
  }, [cargarEventos]);

  useEffect(() => {
    void cargarProductos();
  }, [cargarProductos]);

  // Filtrar productos para el selector
  const productosFiltrados = useMemo(() => {
    let base = productosDelNegocio;
    if (buscadorProductos.trim()) {
      const texto = buscadorProductos.trim().toLowerCase();
      base = base.filter(p => 
        p.nombre.toLowerCase().includes(texto) ||
        (p.categoria ?? "").toLowerCase().includes(texto) ||
        (p.codigo ?? "").toLowerCase().includes(texto)
      );
    }
    if (categoriaFiltro) {
      base = base.filter(p => p.categoria === categoriaFiltro);
    }
    return base;
  }, [productosDelNegocio, buscadorProductos, categoriaFiltro]);

  const categoriasDisponibles = useMemo(() => {
    const cats = new Set(productosDelNegocio.map(p => p.categoria).filter((c): c is string => c !== null));
    return Array.from(cats).sort();
  }, [productosDelNegocio]);

  // Abrir para crear nuevo evento
  const abrirNuevo = () => {
    limpiarFormulario();
    setNuevoEvento(true);
    setEditando(null);
    setAbierto(true);
  };

  // Abrir para editar
  const abrirEdicion = (evento: EventoPromocionalAdmin) => {
    limpiarFormulario();
    setFormNombre(evento.nombre);
    setFormTipo(evento.tipo as "black-friday" | "cyber-monday" | "liquidacion" | "personalizado");
    setFormFechaInicio(evento.fecha_inicio);
    setFormFechaFin(evento.fecha_fin);
    setFormPorcentajeDescuento(evento.porcentaje_descuento?.toString() ?? "");
    setFormMensaje(evento.mensaje ?? "");
    setFormActivo(evento.activo);
    setProductosSeleccionados(
      (evento.productos ?? []).map(p => ({
        producto_id: p.producto_id,
        precio_promocional: p.precio_promocional ?? undefined,
      }))
    );
    setEditando(evento);
    setNuevoEvento(false);
    setAbierto(true);
  };

  const limpiarFormulario = () => {
    setFormNombre("");
    setFormTipo("personalizado");
    setFormFechaInicio("");
    setFormFechaFin("");
    setFormPorcentajeDescuento("");
    setFormMensaje("");
    setFormActivo(false);
    setProductosSeleccionados([]);
    setBuscadorProductos("");
    setCategoriaFiltro("");
    setErrorForm("");
  };

  const cerrarFormulario = () => {
    setAbierto(false);
    limpiarFormulario();
  };

  const toggleProductoSeleccionado = (producto: ProductoCatalogo) => {
    setProductosSeleccionados(actual => {
      const existe = actual.find(p => p.producto_id === producto.id);
      if (existe) {
        return actual.filter(p => p.producto_id !== producto.id);
      }
      return [...actual, { producto_id: producto.id, precio_promocional: undefined }];
    });
  };

  const actualizarPrecioPromocional = (productoId: string, valor: string) => {
    const num = valor.replace(",", ".");
    setProductosSeleccionados(actual => 
      actual.map(p => 
        p.producto_id === productoId 
          ? { ...p, precio_promocional: num ? Number(num) : undefined }
          : p
      )
    );
  };

  const guardarEvento = async () => {
    setErrorForm("");
    
    if (!formNombre.trim()) {
      setErrorForm("El nombre es obligatorio");
      return;
    }
    if (!formFechaInicio) {
      setErrorForm("La fecha de inicio es obligatoria");
      return;
    }
    if (!formFechaFin) {
      setErrorForm("La fecha de fin es obligatoria");
      return;
    }
    if (new Date(formFechaFin) < new Date(formFechaInicio)) {
      setErrorForm("La fecha de fin no puede ser anterior a la de inicio");
      return;
    }
    if (productosSeleccionados.length === 0) {
      setErrorForm("Debés agregar al menos un producto al evento");
      return;
    }
    if (!negocioId) {
      setErrorForm("No se encontró el negocio");
      return;
    }

    setGuardando(true);

    const payload: CrearEventoInput | ActualizarEventoInput = {
      nombre: formNombre.trim(),
      tipo: formTipo,
      fecha_inicio: formFechaInicio,
      fecha_fin: formFechaFin,
      porcentaje_descuento: formPorcentajeDescuento ? Number(formPorcentajeDescuento.replace(",", ".")) : undefined,
      mensaje: formMensaje.trim() || undefined,
      activo: formActivo,
      productos: productosSeleccionados.map(p => ({
        producto_id: p.producto_id,
        precio_promocional: p.precio_promocional ?? undefined,
      })),
    };

    try {
      const cliente = getSupabaseClient();
      if (!cliente) throw new Error("Supabase no configurado");

      let url = `/api/admin/eventos?negocioId=${negocioId}`;
      let metodo = "POST";
      
      if (editando) {
        url = `/api/admin/eventos/${editando.id}?negocioId=${negocioId}`;
        metodo = "PUT";
      }

      const response = await fetch(url, {
        method: metodo,
        headers: await cabecerasEventos(),
        body: JSON.stringify({ negocioId, ...payload }),
      });

      const resultado = await response.json();
      
      if (!resultado.ok) {
        setErrorForm(resultado.error ?? "Error al guardar");
        return;
      }

      toast({
        title: editando ? "Evento actualizado" : "Evento creado",
        tone: "success",
      });
      
      cerrarFormulario();
      void cargarEventos();
      onRecargar?.();
    } catch (e) {
      setErrorForm(e instanceof Error ? e.message : "Error al guardar");
    } finally {
      setGuardando(false);
    }
  };

  const confirmarEliminar = (id: string) => {
    setEliminandoId(id);
  };

  const ejecutarEliminar = async () => {
    if (!eliminandoId || !negocioId) return;
    
    try {
      const cliente = getSupabaseClient();
      if (!cliente) throw new Error("Supabase no configurado");

      const response = await fetch(`/api/admin/eventos/${eliminandoId}?negocioId=${negocioId}`, {
        method: "DELETE",
        headers: await cabecerasEventos(),
      });

      const resultado = await response.json();
      
      if (!resultado.ok) {
        toast({ title: "Error al eliminar", description: resultado.error, tone: "error" });
        return;
      }

      toast({ title: "Evento eliminado", tone: "success" });
      void cargarEventos();
      onRecargar?.();
    } catch (e) {
      toast({ title: "Error al eliminar", description: e instanceof Error ? e.message : "Error", tone: "error" });
    } finally {
      setEliminandoId(null);
    }
  };

  // Helpers para badges
  const getEstadoBadge = (evento: EventoPromocionalAdmin): { texto: string; tono: BadgeTone } => {
    if (!evento.activo) return { texto: "Inactivo", tono: "neutral" };
    if (!evento.aprobado) return { texto: "Borrador", tono: "amber" };
    const ahora = new Date();
    const inicio = new Date(evento.fecha_inicio);
    const fin = new Date(evento.fecha_fin);
    if (ahora < inicio) return { texto: "Programado", tono: "accent" };
    if (ahora > fin) return { texto: "Finalizado", tono: "neutral" };
    return { texto: "Activo", tono: "accent" };
  };

  const getTipoPreset = (tipo: string) => {
    return PRESETS_EVENTOS_UI[tipo as keyof typeof PRESETS_EVENTOS_UI] || PRESETS_EVENTOS_UI.personalizado;
  };

  // Render
  return (
    <section className="space-y-4">
      <Card>
        <div className="space-y-4 p-4 md:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-h2 text-ink">Eventos Promocionales</h2>
              <p className="mt-0.5 text-sm text-ink-3">
                Creá campañas con descuento grupal o precio por producto. No se toca el precio base.
              </p>
            </div>
            <Button onClick={abrirNuevo} iconLeft={<Plus className="h-4 w-4" />}>
              Nuevo Evento
            </Button>
          </div>

          {error ? (
            <div className="rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger">
              {error}
              <Button variant="ghost" size="sm" onClick={() => void cargarEventos()} className="ml-2">
                Reintentar
              </Button>
            </div>
          ) : null}

          {cargando ? (
            <div className="space-y-3" style={{ height: "200px" }}>
              {[1, 2, 3].map((i) => (
                <div key={i} className="animate-pulse flex items-center gap-4 p-3 rounded-lg border border-line bg-surface">
                  <div className="h-5 w-48 bg-surface-2 rounded" />
                  <div className="flex-1 h-4 w-1/3 bg-surface-2 rounded" />
                  <div className="h-4 w-24 bg-surface-2 rounded" />
                </div>
              ))}
            </div>
          ) : eventos.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line p-8 text-center">
              <p className="font-semibold text-ink">Todavía no hay eventos</p>
              <p className="mt-1 text-sm text-ink-2">
                Creá tu primera campaña promocional (Black Friday, Liquidación, etc.)
              </p>
              <Button onClick={abrirNuevo} className="mt-3" iconLeft={<Plus className="h-4 w-4" />}>
                Crear mi primer evento
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {eventos.map((evento) => {
                const estado = getEstadoBadge(evento);
                const preset = getTipoPreset(evento.tipo);
                const contador = formatearContadorCompleto(evento.fecha_fin);
                
                return (
                  <li key={evento.id} className="flex flex-col gap-4 py-4 xl:flex-row xl:items-start xl:justify-between">
                    <div className="min-w-0 flex-1 space-y-1 xl:min-w-[280px]">
                      {/* Fila 1: Nombre del negocio + badges de estado */}
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-display text-h2 text-ink truncate">
                          {evento.nombre}
                        </p>
                        <Badge tone={estado.tono} className="shrink-0">
                          {estado.texto}
                        </Badge>
                        <Badge tone={preset.color as BadgeTone} className="shrink-0">
                          {preset.nombre}
                        </Badge>
                        {evento.aprobado && evento.activo && !contador.vencido && (
                          <Badge tone="accent" className="shrink-0 animate-pulse">
                            {contador.texto}
                          </Badge>
                        )}
                      </div>

                      {/* Fila 2: Dueño */}
                      <p className="text-sm text-ink-2 truncate">
                        <span className="font-medium text-ink">
                          {evento.creado_por ? "Evento creado" : "Sin autor"}
                        </span>
                      </p>
                      {evento.mensaje && (
                        <p className="text-xs font-semibold text-amber truncate">
                          {evento.mensaje}
                        </p>
                      )}
                      {evento.porcentaje_descuento && (
                        <p className="text-xs font-semibold text-amber truncate">
                          Descuento grupal: {evento.porcentaje_descuento}%
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between xl:flex-col xl:items-end xl:gap-4 w-full xl:w-auto xl:min-w-[320px]">
                      <dl className="grid grid-cols-2 gap-x-5 gap-y-2 text-sm xl:grid-cols-4 xl:min-w-[420px] w-full">
                        <div className="min-w-0">
                          <dt className="text-ink-3">Activo</dt>
                          <dd className="font-medium text-ink-2 truncate">
                            {evento.activo ? "Sí" : "No"}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-3">Aprobado</dt>
                          <dd className="font-medium text-ink-2 truncate">
                            {evento.aprobado ? "Sí" : "No"}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-3">Creado</dt>
                          <dd className="font-medium text-ink-2 truncate">
                            {formatDateShort(evento.creado_en)}
                          </dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-ink-3">Productos</dt>
                          <dd className="font-medium text-ink-2 truncate">
                            {evento.productos?.length ?? 0}
                          </dd>
                        </div>
                      </dl>

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onAbrirGestion?.(evento.id)}
                        iconLeft={<Eye className="h-4 w-4" />}
                      >
                        Ver detalle
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => abrirEdicion(evento)}
                        iconLeft={<Edit className="h-4 w-4" />}
                      >
                        Editar
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => confirmarEliminar(evento.id)}
                        iconLeft={<Trash2 className="h-4 w-4" />}
                        disabled={eliminandoId === evento.id}
                        loading={eliminandoId === evento.id}
                      >
                        Eliminar
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Card>

      {/* Formulario modal */}
      <Sheet
        open={abierto}
        onClose={cerrarFormulario}
        title={nuevoEvento ? "Nuevo Evento Promocional" : "Editar Evento"}
        description={nuevoEvento 
          ? "Configurá tu campaña: tipo, fechas, descuento y productos. Se guarda como borrador."
          : "Modificá los datos. Los cambios en productos y precios se aplican al guardar."
        }
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={cerrarFormulario} disabled={guardando}>
              Cancelar
            </Button>
            <Button 
              onClick={guardarEvento} 
              loading={guardando}
              disabled={guardando}
            >
              {guardando ? "Guardando…" : (nuevoEvento ? "Crear evento" : "Guardar cambios")}
            </Button>
          </div>
        }
      >
        <form onSubmit={e => { e.preventDefault(); void guardarEvento(); }} className="space-y-4">
          {errorForm && (
            <div className="rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger">
              {errorForm}
            </div>
          )}

          <Field label="Nombre del evento" htmlFor="evt-nombre" required>
            <Input
              id="evt-nombre"
              value={formNombre}
              onChange={e => setFormNombre(e.target.value)}
              placeholder="Ej. Black Friday 2026"
              maxLength={80}
              required
            />
          </Field>

          <Field label="Tipo de evento" htmlFor="evt-tipo">
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {Object.entries(PRESETS_EVENTOS_UI).map(([key, preset]) => {
                const activo = formTipo === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFormTipo(key as typeof formTipo)}
                    aria-pressed={activo}
                    className={cn(
                      "focus-ring relative p-3 rounded-lg border text-left transition",
                      activo
                        ? `border-${preset.color} bg-${preset.color}-soft`
                        : "border-line bg-surface hover:border-line-strong"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xl">{preset.icono}</span>
                      <div>
                        <p className="font-medium text-sm text-ink">{preset.nombre}</p>
                        <p className="text-[11px] text-ink-3">{preset.descripcion}</p>
                      </div>
                    </div>
                    {activo && (
                      <span className="absolute right-2 top-2 h-4 w-4 rounded-full bg-accent" />
                    )}
                  </button>
                );
              })}
            </div>
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Fecha de inicio" htmlFor="evt-inicio" required>
              <Input
                id="evt-inicio"
                type="date"
                value={formFechaInicio}
                onChange={e => setFormFechaInicio(e.target.value)}
                required
              />
            </Field>
            <Field label="Fecha de fin" htmlFor="evt-fin" required>
              <Input
                id="evt-fin"
                type="date"
                value={formFechaFin}
                onChange={e => setFormFechaFin(e.target.value)}
                required
              />
            </Field>
          </div>

          <Field label="Descuento grupal (%)" htmlFor="evt-descuento" hint="Opcional. Se aplica a todos los productos del evento salvo los que tengan precio promocional individual.">
            <Input
              id="evt-descuento"
              type="number"
              min="0.01"
              max="90"
              step="0.01"
              inputMode="decimal"
              value={formPorcentajeDescuento}
              onChange={e => setFormPorcentajeDescuento(e.target.value)}
              placeholder="Ej. 20"
            />
          </Field>

          <Field label="Mensaje (opcional)" htmlFor="evt-mensaje" hint="Se muestra en la tarjeta del evento. Máx. 180 caracteres.">
            <Textarea
              id="evt-mensaje"
              value={formMensaje}
              onChange={e => setFormMensaje(e.target.value)}
              maxLength={180}
              rows={2}
              placeholder="Solo por tiempo limitado..."
            />
          </Field>

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={formActivo}
                onChange={e => setFormActivo(e.target.checked)}
                className="h-4 w-4 accent-ink"
              />
              <span className="text-sm text-ink">
                Activar ahora (y aprobar si sos dueña)
              </span>
            </label>
          </div>

          {/* Selector de productos */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-medium text-ink">Productos del evento</h4>
              <span className="text-xs font-semibold text-ink-2">
                {productosSeleccionados.length} / {MAX_PRODUCTOS_EVENTO}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <Input
                placeholder="Buscar por nombre, categoría o código…"
                value={buscadorProductos}
                onChange={e => setBuscadorProductos(e.target.value)}
                className="flex-1 min-w-[200px]"
              />
              <select
                value={categoriaFiltro}
                onChange={e => setCategoriaFiltro(e.target.value)}
                className="focus-ring min-h-[40px] rounded-md border border-line bg-surface px-3 text-sm text-ink"
              >
                <option value="">Todas las categorías</option>
                {categoriasDisponibles.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            {cargandoProductos ? (
              <div className="h-48 flex items-center justify-center text-ink-3">
                <LoaderCircle className="h-6 w-6 animate-spin text-accent" />
              </div>
            ) : productosFiltrados.length === 0 ? (
              <div className="rounded-md border border-dashed border-line p-4 text-center text-sm text-ink-2">
                No hay productos que coincidan con la búsqueda.
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-1.5 rounded-md border border-line p-2 bg-surface">
                {productosFiltrados.map((producto) => {
                  const seleccionado = productosSeleccionados.find(p => p.producto_id === producto.id);
                  const precioPromo = seleccionado?.precio_promocional;
                  
                  return (
                    <div
                      key={producto.id}
                      className={cn(
                        "flex flex-col gap-1.5 p-2 rounded-lg border transition",
                        seleccionado ? "border-accent bg-accent-soft/30" : "border-line bg-surface"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2 cursor-pointer flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={!!seleccionado}
                            onChange={() => toggleProductoSeleccionado(producto)}
                            className="h-4 w-4 accent-ink"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-ink">{producto.nombre}</p>
                            <p className="text-xs text-ink-3">{producto.categoria} · {formatMoney(producto.precio_venta)}</p>
                          </div>
                        </label>
                        
                        {seleccionado && (
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-ink-3">Precio promo:</span>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              inputMode="decimal"
                              value={precioPromo ?? ""}
                              onChange={e => actualizarPrecioPromocional(producto.id, e.target.value)}
                              placeholder="Opcional"
                              className="w-28"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {productosSeleccionados.length === 0 && (
              <p className="text-xs text-amber">Agregá al menos un producto al evento.</p>
            )}
          </div>
        </form>
      </Sheet>

      {/* Confirmación eliminar */}
      <ConfirmDialog
        open={!!eliminandoId}
        title="Eliminar evento"
        description="Esta acción no se puede deshacer. Se eliminará el evento y todos sus productos asociados."
        confirmLabel="Eliminar"
        cancelLabel="Cancelar"
        tone="danger"
        loading={Boolean(eliminandoId && guardando)}
        confirmDisabled={guardando}
        onConfirm={ejecutarEliminar}
        onClose={() => setEliminandoId(null)}
      />
    </section>
  );
}