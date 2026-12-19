"use client";

import {
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { FileDown, FileUp, LoaderCircle, ShieldAlert, Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { pullDataFromSupabase } from "@/db/syncEngine";
import { getSupabaseClient } from "@/lib/supabase/client";
import type { Producto } from "@/types/models";
import {
  detalleErrorImportacion,
  mensajeErrorImportacion,
  planificarImportacion,
  validarFilas,
  valorCuotaExportable,
  type ErrorFila,
  type ErrorSupabase,
  type FilaImportada,
  type ModoImportacion,
  type PlanImportacion,
  type ProductoExistente,
} from "@/components/productos/importacion";
import { cn } from "@/lib/utils";

const COLUMNAS = [
  "Nombre",
  "SKU",
  "Categoria",
  "Descripcion",
  "Precio_Venta",
  "Precio_Cuotas",
  "Cantidad_Cuotas",
  "Valor_Cuota",
  "Precio_Costo",
  "Stock_Actual",
  "Imagen_URL",
] as const;

/**
 * Columnas que el archivo DEBE traer para importar.
 *
 * Las columnas del plan de cuotas (Fases 41/42) quedan afuera a propósito: los
 * archivos exportados antes de esas fases no las tienen y tienen que seguir
 * funcionando. Si están, se importan; si no, el producto queda sólo al contado.
 */
const COLUMNAS_OPCIONALES_CUOTAS = [
  "Precio_Cuotas",
  "Cantidad_Cuotas",
  "Valor_Cuota",
] as const;

const COLUMNAS_OBLIGATORIAS = COLUMNAS.filter(
  (columna) =>
    !(COLUMNAS_OPCIONALES_CUOTAS as readonly string[]).includes(columna),
);

/**
 * Acepta Excel moderno, Excel 97-2003 y CSV.
 *
 * En móvil el MIME que entrega el proveedor de archivos no es confiable
 * (Drive/Descargas/WhatsApp suelen devolver `text/plain` u
 * `application/octet-stream`), por eso se declaran extensiones + los MIME
 * habituales. La validación real se hace por extensión y por parseo.
 */
const ACEPTA_ARCHIVOS = [
  ".csv",
  ".xlsx",
  ".xls",
  "text/csv",
  "text/plain",
  "application/csv",
  "text/comma-separated-values",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
].join(",");

const EXTENSIONES = new Set(["csv", "xlsx", "xls"]);
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_MB = Math.round(MAX_BYTES / (1024 * 1024));
const MAX_FILAS = 5000;

/** Estado del chequeo previo de columnas (preflight). */
type EstadoEsquema =
  | { estado: "verificando" }
  | { estado: "ok" }
  | { estado: "falta"; mensaje: string; detalle: string };

/** Columnas que se leen para comparar contra el archivo (sin costo para no-admin). */
const COLUMNAS_EXISTENTES =
  "id, nombre, codigo, activo, categoria, descripcion, imagen_url, precio_venta, precio_cuotas, cantidad_cuotas, stock_actual";

interface FilaCsv {
  Nombre?: string;
  SKU?: string;
  Categoria?: string;
  Descripcion?: string;
  Precio_Venta?: string;
  Precio_Cuotas?: string;
  Cantidad_Cuotas?: string;
  Valor_Cuota?: string;
  Precio_Costo?: string;
  Stock_Actual?: string;
  Imagen_URL?: string;
}

interface ArchivoImportado {
  filas: FilaCsv[];
  columnas: string[];
}

const MODOS: ReadonlyArray<{
  valor: ModoImportacion;
  titulo: string;
  detalle: string;
}> = [
  {
    valor: "agregar",
    titulo: "Sólo agregar",
    detalle: "Suma productos nuevos. Si uno ya existe, no importa nada.",
  },
  {
    valor: "actualizar",
    titulo: "Actualizar existentes y agregar nuevos",
    detalle: "Pisa precios, plan de cuotas y categoría de los que ya están.",
  },
  {
    valor: "reemplazar",
    titulo: "Reemplazar catálogo",
    detalle:
      "El archivo manda: los que no están se desactivan (no se borran).",
  },
];

function celda(valor: unknown): string {
  const crudo = String(valor ?? "");
  const seguro = /^[=+\-@\t\r]/.test(crudo) ? `'${crudo}` : crudo;
  return `"${seguro.replace(/"/g, '""')}"`;
}

/** Extensión en minúsculas, sin depender del MIME que informa el móvil. */
function extensionDe(nombre: string): string {
  const partes = String(nombre ?? "").toLowerCase().trim().split(".");
  return partes.length > 1 ? partes[partes.length - 1] : "";
}

function normalizarEncabezado(valor: unknown): string {
  return String(valor ?? "")
    .replace(/^\uFEFF/, "")
    .trim();
}

/**
 * Convierte una matriz (primera fila = encabezados) en filas tipadas.
 * Ignora filas vacías, recorta BOM/espacios de los encabezados y rechaza
 * encabezados repetidos para no pisar columnas silenciosamente.
 */
function filasDesdeMatriz(matriz: readonly unknown[][]): ArchivoImportado {
  const [encabezadoCrudo, ...resto] = matriz;
  if (!encabezadoCrudo) return { filas: [], columnas: [] };
  if (matriz.length > MAX_FILAS + 1) {
    throw new Error(`El archivo supera el máximo de ${MAX_FILAS} filas.`);
  }

  const columnas = encabezadoCrudo.map(normalizarEncabezado);
  const vistos = new Set<string>();
  const repetidas = new Set<string>();
  for (const columna of columnas) {
    if (!columna) continue;
    if (vistos.has(columna)) repetidas.add(columna);
    vistos.add(columna);
  }
  if (repetidas.size > 0) {
    throw new Error(`El archivo tiene columnas repetidas: ${[...repetidas].join(", ")}.`);
  }

  const filas: FilaCsv[] = [];
  for (const fila of resto) {
    if (!fila || fila.every((celda) => String(celda ?? "").trim() === "")) continue;

    const objeto: Record<string, string> = {};
    columnas.forEach((columna, indice) => {
      if (!columna) return;
      objeto[columna] = String(fila[indice] ?? "");
    });
    filas.push(objeto as FilaCsv);
  }

  return { filas, columnas };
}

async function leerCsv(archivo: File): Promise<ArchivoImportado> {
  // Import dinámico: Papa Parse sólo se descarga si el archivo es CSV.
  const modulo = await import("papaparse").catch(() => {
    throw new Error(
      "No pudimos cargar el lector de CSV. Revisá tu conexión e intentá de nuevo.",
    );
  });
  const Papa = modulo.default ?? modulo;

  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(archivo, {
      header: false,
      skipEmptyLines: "greedy",
      complete: (resultado) => {
        if (resultado.errors.length > 0) {
          reject(new Error(resultado.errors[0].message));
          return;
        }
        try {
          resolve(filasDesdeMatriz(resultado.data));
        } catch (fallo) {
          reject(fallo instanceof Error ? fallo : new Error("No pudimos leer el CSV."));
        }
      },
      error: (fallo) => reject(new Error(fallo.message)),
    });
  });
}

async function leerExcel(archivo: File): Promise<ArchivoImportado> {
  // Import dinámico: SheetJS sólo se descarga cuando el usuario elige Excel.
  const XLSX = await import("xlsx").catch(() => {
    throw new Error(
      "No pudimos cargar el lector de Excel. Revisá tu conexión e intentá de nuevo.",
    );
  });
  const buffer = await archivo.arrayBuffer();
  const libro = (() => {
    try {
      return XLSX.read(buffer, {
        type: "array",
        cellFormula: false,
        cellHTML: false,
        cellStyles: false,
        bookVBA: false,
      });
    } catch {
      throw new Error(
        "No pudimos leer el Excel. Verificá que no esté dañado ni protegido con contraseña.",
      );
    }
  })();

  const nombreHoja = libro.SheetNames[0];
  const hoja = nombreHoja ? libro.Sheets[nombreHoja] : undefined;
  if (!hoja) throw new Error("El archivo Excel no tiene hojas para importar.");

  // `raw: true` conserva los números de Excel como números (sin separadores
  // de miles del formato de celda, que romperían la validación de precios).
  const matriz = XLSX.utils.sheet_to_json<unknown[]>(hoja, {
    header: 1,
    defval: "",
    raw: true,
    blankrows: false,
  });

  return filasDesdeMatriz(matriz);
}

function descargarCsv(contenido: string, nombre: string): void {
  const blob = new Blob([`\uFEFF${contenido}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  document.body.removeChild(enlace);
  URL.revokeObjectURL(url);
}

/** Copia al portapapeles cuando el navegador lo permite. */
async function copiarAlPortapapeles(texto: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    /* permiso denegado o contexto no seguro */
  }
  return false;
}

/** Mensaje corto del plan para el pie del modal. */
function textoBoton(plan: PlanImportacion, modo: ModoImportacion): string {
  if (modo === "reemplazar") {
    const total = plan.resumen.nuevos + plan.resumen.actualizados;
    return `Reemplazar catálogo (${total} del archivo)`;
  }
  const total = plan.resumen.nuevos + plan.resumen.actualizados;
  return total > 0 ? `Importar ${total} producto${total === 1 ? "" : "s"}` : "Importar";
}

export function ImportExportProductos({
  productos,
  negocioId,
  userId,
  onImported,
  enMenu = false,
  esAdmin = false,
}: {
  productos: Producto[];
  negocioId: string | null;
  userId: string | null;
  onImported?: () => void;
  /** Cuando true, los botones se muestran como ítems de un menú. */
  enMenu?: boolean;
  /**
   * La importación completa (incluido Precio_Costo) es exclusiva de la dueña.
   * La página ya la oculta para otros roles; este flag es defensa en profundidad.
   */
  esAdmin?: boolean;
}) {
  const { toast } = useToast();
  const inputId = useId();
  const lecturaId = useRef(0);
  const [abierto, setAbierto] = useState(false);
  const [filas, setFilas] = useState<FilaImportada[]>([]);
  const [erroresFilas, setErroresFilas] = useState<ErrorFila[]>([]);
  const [nombreArchivo, setNombreArchivo] = useState("");
  const [modo, setModo] = useState<ModoImportacion>("agregar");
  const [conservarStock, setConservarStock] = useState(true);
  const [confirmarReemplazo, setConfirmarReemplazo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Detalle técnico (sanitizado) del último error, para copiar a soporte. */
  const [detalleError, setDetalleError] = useState<string | null>(null);
  const [esquema, setEsquema] = useState<EstadoEsquema | null>(null);
  /** Aviso cuando la comparación no pudo leer el catálogo completo. */
  const [avisoCatalogo, setAvisoCatalogo] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [importando, setImportando] = useState(false);
  /**
   * Lista completa para comparar (incluye inactivos). `useProductos` sólo
   * devuelve activos, así que se pide aparte al abrir el modal; si falla, se
   * cae al listado activo que ya tiene la página.
   */
  const [existentesRemotos, setExistentesRemotos] = useState<
    ProductoExistente[] | null
  >(null);

  const existentes = existentesRemotos ?? productos;

  const plan = useMemo(
    () =>
      planificarImportacion({
        filas,
        existentes,
        modo,
        conservarStock,
        esAdmin,
      }),
    [filas, existentes, modo, conservarStock, esAdmin],
  );

  const bloqueado = plan.conflictos.length > 0 || erroresFilas.length > 0;
  const hayCambios =
    plan.nuevos.length + plan.actualizaciones.length + plan.desactivar.length > 0;

  const cargarExistentes = async () => {
    const cliente = getSupabaseClient();
    if (!cliente) {
      setExistentesRemotos(null);
      return;
    }
    try {
      const columnas = esAdmin
        ? `${COLUMNAS_EXISTENTES}, precio_costo`
        : COLUMNAS_EXISTENTES;
      const { data, error: errorLectura } = await cliente
        .from("productos_equipo")
        .select(columnas);
      if (errorLectura || !Array.isArray(data)) {
        setExistentesRemotos(null);
        if (errorLectura) {
          setAvisoCatalogo(
            `No pudimos leer el catálogo completo de Supabase: ${mensajeErrorImportacion(errorLectura)}` +
              " La comparación usa sólo los productos activos de este dispositivo.",
          );
          setDetalleError(detalleErrorImportacion(errorLectura));
        }
        return;
      }
      setAvisoCatalogo(null);
      setExistentesRemotos(data as unknown as ProductoExistente[]);
    } catch {
      setExistentesRemotos(null);
      setAvisoCatalogo(
        "No pudimos leer el catálogo completo de Supabase. La comparación usa sólo los productos activos de este dispositivo.",
      );
    }
  };

  /**
   * Preflight: verifica que las columnas del plan existan antes de dejar
   * importar. Evita el caso "el preview está bien y el INSERT explota".
   */
  const verificarEsquema = async () => {
    const cliente = getSupabaseClient();
    if (!cliente) {
      setEsquema({ estado: "ok" });
      return;
    }
    setEsquema({ estado: "verificando" });
    try {
      const { error: errorEsquema } = await cliente
        .from("productos_equipo")
        .select("precio_cuotas, cantidad_cuotas", { head: true, count: "exact" })
        .limit(1);
      if (!errorEsquema) {
        setEsquema({ estado: "ok" });
        return;
      }
      setEsquema({
        estado: "falta",
        mensaje: mensajeErrorImportacion(errorEsquema),
        detalle: detalleErrorImportacion(errorEsquema),
      });
    } catch {
      setEsquema({ estado: "ok" });
    }
  };

  const abrirImportacion = () => {
    setAbierto(true);
    setError(null);
    setDetalleError(null);
    setAvisoCatalogo(null);
    setEsquema(null);
    void cargarExistentes();
    void verificarEsquema();
  };

  const cerrarImportacion = () => {
    // Invalida cualquier lectura en vuelo para que no repueble la hoja.
    lecturaId.current += 1;
    setAbierto(false);
    setError(null);
    setDetalleError(null);
    setAvisoCatalogo(null);
    setEsquema(null);
    setFilas([]);
    setErroresFilas([]);
    setNombreArchivo("");
    setModo("agregar");
    setConservarStock(true);
    setConfirmarReemplazo(false);
    setLeyendo(false);
  };

  const exportar = () => {
    const contenido = productos
      .map((producto) => {
        // Fase 42: el plan se exporta en N x $M (además del total legado).
        const cantidad = producto.cantidad_cuotas ?? "";
        const valorCuota = valorCuotaExportable(
          producto.precio_cuotas,
          producto.cantidad_cuotas,
        );
        return [
          celda(producto.nombre),
          celda(producto.codigo ?? ""),
          celda(producto.categoria ?? ""),
          celda(producto.descripcion ?? ""),
          celda(producto.precio_venta),
          celda(producto.precio_cuotas ?? ""),
          celda(cantidad),
          celda(valorCuota),
          celda(esAdmin ? producto.precio_costo : 0),
          celda(producto.stock_actual),
          celda(producto.imagen_url ?? ""),
        ].join(",");
      })
      .join("\r\n");

    descargarCsv(
      [COLUMNAS.map(celda).join(","), contenido].join("\r\n"),
      `catalogo-${new Date().toISOString().slice(0, 10)}.csv`,
    );
    toast({ title: "Catálogo exportado", tone: "success" });
  };

  const leerArchivo = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivo = evento.target.files?.[0];
    // Permite volver a elegir el mismo archivo en móvil (change no se repite).
    evento.target.value = "";
    if (!archivo) return;

    const id = ++lecturaId.current;
    setError(null);
    setDetalleError(null);
    setFilas([]);
    setErroresFilas([]);
    setNombreArchivo(archivo.name);
    setLeyendo(true);

    try {
      const extension = extensionDe(archivo.name);
      if (!EXTENSIONES.has(extension)) {
        throw new Error("Formato no permitido. Elegí un archivo .xlsx, .xls o .csv.");
      }
      if (archivo.size === 0) {
        throw new Error("El archivo está vacío.");
      }
      if (archivo.size > MAX_BYTES) {
        throw new Error(`El archivo supera el máximo de ${MAX_MB} MB.`);
      }

      const leido =
        extension === "csv"
          ? await leerCsv(archivo)
          : await leerExcel(archivo);
      if (id !== lecturaId.current) return;

      const requeridas = esAdmin
        ? COLUMNAS_OBLIGATORIAS
        : COLUMNAS_OBLIGATORIAS.filter((columna) => columna !== "Precio_Costo");
      const faltantes = requeridas.filter(
        (columna) => !leido.columnas.includes(columna),
      );
      if (faltantes.length > 0) {
        throw new Error(`Faltan columnas: ${faltantes.join(", ")}.`);
      }
      if (leido.filas.length === 0) {
        throw new Error("El archivo no tiene productos.");
      }
      if (leido.filas.length > MAX_FILAS) {
        throw new Error(`El archivo supera el máximo de ${MAX_FILAS} filas.`);
      }

      const validacion = validarFilas(
        leido.filas as unknown as Array<Record<string, unknown>>,
        { esAdmin },
      );
      setFilas(validacion.validas);
      setErroresFilas(validacion.errores);
    } catch (fallo) {
      if (id === lecturaId.current) {
        setError(fallo instanceof Error ? fallo.message : "No pudimos leer el archivo.");
      }
    } finally {
      if (id === lecturaId.current) setLeyendo(false);
    }
  };

  const ejecutarImportacion = async () => {
    if (!negocioId || !userId) {
      setError("No encontramos el negocio o la sesión activa.");
      return;
    }
    if (esquema?.estado === "falta") {
      setError(esquema.mensaje);
      setDetalleError(esquema.detalle);
      return;
    }
    if (bloqueado) {
      setError("Hay filas con problemas o productos repetidos: corregí el archivo antes de importar.");
      return;
    }
    if (!hayCambios) {
      setError("El archivo no tiene cambios para aplicar.");
      return;
    }

    const cliente = getSupabaseClient();
    if (!cliente) {
      setError("Supabase no está configurado.");
      return;
    }

    setImportando(true);
    setError(null);
    setDetalleError(null);
    const ahora = new Date().toISOString();
    let nuevos = 0;
    let actualizados = 0;
    let desactivados = 0;
    let fallidos = 0;
    /** Primer error real de la nube: es el que explica el fallo. */
    let primerError: ErrorSupabase | null = null;

    try {
      // 1. Altas: un solo INSERT (si falla, no se aplicó nada más).
      if (plan.nuevos.length > 0) {
        const payload = plan.nuevos.map((nuevo) => ({
          id: crypto.randomUUID(),
          negocio_id: negocioId,
          user_id: userId,
          created_at: ahora,
          updated_at: ahora,
          ...nuevo.payload,
        }));
        const { error: errorInsert } = await cliente
          .from("productos")
          .insert(payload);
        if (errorInsert) {
          setError(mensajeErrorImportacion(errorInsert));
          setDetalleError(detalleErrorImportacion(errorInsert));
          return;
        }
        nuevos = payload.length;
      }

      // 2. Actualizaciones: una por producto (así una fila mala no tumba el resto).
      for (const actualizacion of plan.actualizaciones) {
        const { error: errorUpdate } = await cliente
          .from("productos")
          .update({ ...actualizacion.payload, updated_at: ahora })
          .eq("id", actualizacion.id);
        if (errorUpdate) {
          fallidos += 1;
          if (!primerError) primerError = errorUpdate;
        } else {
          actualizados += 1;
        }
      }

      // 3. Desactivaciones (soft delete: nunca DELETE).
      if (plan.desactivar.length > 0) {
        const ids = plan.desactivar.map((producto) => producto.id);
        const { error: errorBaja } = await cliente
          .from("productos")
          .update({ activo: false, updated_at: ahora })
          .in("id", ids);
        if (errorBaja) {
          fallidos += ids.length;
          if (!primerError) primerError = errorBaja;
        } else {
          desactivados = ids.length;
        }
      }

      const pullOk = await pullDataFromSupabase();
      onImported?.();

      const resumen = [
        nuevos > 0 ? `${nuevos} nuevo${nuevos === 1 ? "" : "s"}` : null,
        actualizados > 0 ? `${actualizados} actualizado${actualizados === 1 ? "" : "s"}` : null,
        desactivados > 0 ? `${desactivados} desactivado${desactivados === 1 ? "" : "s"}` : null,
        fallidos > 0 ? `${fallidos} con error` : null,
      ]
        .filter(Boolean)
        .join(" · ");

      if (fallidos > 0) {
        setError(
          `Se aplicaron cambios parciales: ${resumen}. ${
            primerError ? mensajeErrorImportacion(primerError) : "Revisá la conexión y volvé a intentar."
          } Lo ya importado no se duplica.`,
        );
        setDetalleError(primerError ? detalleErrorImportacion(primerError) : null);
        // Refresca la lista de comparación para que el próximo intento no repita.
        void cargarExistentes();
        return;
      }

      if (!pullOk) {
        setError(
          "Los cambios se guardaron en Supabase, pero no pudimos actualizar el catálogo local. Recargá la página o sincronizá de nuevo.",
        );
        return;
      }

      toast({
        title: "Importación lista",
        description: `${resumen}. El catálogo local se actualizó desde Supabase.`,
        tone: "success",
      });
      cerrarImportacion();
    } catch (fallo) {
      const objeto =
        fallo && typeof fallo === "object"
          ? (fallo as {
              code?: unknown;
              message?: unknown;
              details?: unknown;
              hint?: unknown;
            })
          : null;
      const errorTecnico: ErrorSupabase = {
        code: typeof objeto?.code === "string" ? objeto.code : null,
        message:
          fallo instanceof Error
            ? fallo.message
            : typeof objeto?.message === "string"
              ? objeto.message
              : String(fallo ?? ""),
        details: typeof objeto?.details === "string" ? objeto.details : null,
        hint: typeof objeto?.hint === "string" ? objeto.hint : null,
      };
      const resumenParcial = [
        nuevos > 0 ? `${nuevos} nuevo${nuevos === 1 ? "" : "s"}` : null,
        actualizados > 0 ? `${actualizados} actualizado${actualizados === 1 ? "" : "s"}` : null,
        desactivados > 0 ? `${desactivados} desactivado${desactivados === 1 ? "" : "s"}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      setError(
        `${
          resumenParcial ? `Se aplicaron cambios parciales: ${resumenParcial}. ` : ""
        }${mensajeErrorImportacion(errorTecnico)}${
          resumenParcial ? " Lo ya importado no se duplica." : ""
        }`,
      );
      setDetalleError(detalleErrorImportacion(errorTecnico));
      if (resumenParcial) void cargarExistentes();
    } finally {
      setImportando(false);
    }
  };

  const pedirConfirmacion = () => {
    if (modo === "reemplazar") {
      setConfirmarReemplazo(true);
      return;
    }
    void ejecutarImportacion();
  };

  const total = filas.length;
  const formatoArchivo = nombreArchivo
    ? extensionDe(nombreArchivo).toUpperCase()
    : "";

  return (
    <>
      <div className={enMenu ? "flex flex-col gap-1" : "flex flex-wrap gap-2"}>
        <Button
          variant={enMenu ? "ghost" : "outline"}
          onClick={exportar}
          className={enMenu ? "w-full justify-start gap-2" : "gap-2"}
        >
          <FileDown className="h-4 w-4" aria-hidden="true" />
          Exportar Catálogo
        </Button>
        <Button
          variant={enMenu ? "ghost" : "outline"}
          onClick={abrirImportacion}
          className={enMenu ? "w-full justify-start gap-2" : "gap-2"}
        >
          <FileUp className="h-4 w-4" aria-hidden="true" />
          Importar Catálogo
        </Button>
      </div>

      <Sheet
        open={abierto}
        onClose={() => {
          if (!importando) cerrarImportacion();
        }}
        title="Importar Catálogo"
        size="md"
        description="Subí un archivo Excel (.xlsx/.xls) o CSV (.csv) con las mismas columnas que exportaste."
      >
        <div className="space-y-4">
          <Card className="border-amber/30 bg-amber-soft/40 p-4">
            <p className="text-sm font-semibold text-ink">
              Imágenes enlazadas desde otras tiendas
            </p>
            <p className="mt-1 text-sm text-ink-2">
              Las imágenes por URL dependen del catálogo original. Si el dueño
              original borra la imagen, dejará de verse.
            </p>
          </Card>

          <label
            htmlFor={inputId}
            className="focus-ring relative flex w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-line-strong bg-surface-2/40 px-4 py-8 text-center transition hover:bg-surface-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/30"
          >
            {/*
              El input real cubre todo el recuadro (opacity-0). Así el picker
              nativo se abre con un tap directo en Android, iOS y PWA, sin el
              `click()` programático sobre un input `sr-only` que iOS ignora.
            */}
            <input
              id={inputId}
              type="file"
              accept={ACEPTA_ARCHIVOS}
              onChange={(evento) => void leerArchivo(evento)}
              aria-label="Elegir archivo Excel o CSV"
              aria-busy={leyendo}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            />
            {leyendo ? (
              <LoaderCircle
                aria-hidden="true"
                className="h-7 w-7 animate-spin text-ink-3"
              />
            ) : (
              <Upload aria-hidden="true" className="h-7 w-7 text-ink-3" />
            )}
            <span className="mt-2 text-sm font-semibold text-ink">
              {leyendo
                ? "Leyendo archivo…"
                : nombreArchivo || "Elegir archivo Excel o CSV"}
            </span>
            <span className="mt-1 text-xs text-ink-2">
              {leyendo
                ? "Un momento"
                : total > 0
                  ? `${total} filas válidas${formatoArchivo ? ` · ${formatoArchivo}` : ""}`
                  : `Formatos .xlsx, .xls y .csv · máx. ${MAX_MB} MB`}
            </span>
          </label>

          <p className="text-xs text-ink-3">
            Columnas: {COLUMNAS.join(", ")}.
          </p>

          {esquema?.estado === "falta" ? (
            <div
              role="alert"
              className="space-y-1 rounded-md border border-danger/40 bg-danger-soft/50 px-3 py-2 text-sm text-danger"
            >
              <p className="font-semibold">{esquema.mensaje}</p>
              <p className="text-xs">
                La importación está bloqueada hasta que el esquema esté al día.
              </p>
            </div>
          ) : null}

          {avisoCatalogo ? (
            <p
              role="status"
              className="rounded-md border border-amber/40 bg-amber-soft/50 px-3 py-2 text-sm text-ink"
            >
              {avisoCatalogo}
            </p>
          ) : null}

          {erroresFilas.length > 0 ? (
            <div
              role="alert"
              className="space-y-1 rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger"
            >
              <p className="font-semibold">
                {erroresFilas.length} fila{erroresFilas.length === 1 ? "" : "s"} con
                problemas (no se importan)
              </p>
              <ul className="list-disc space-y-0.5 pl-4">
                {erroresFilas.slice(0, 5).map((filaError) => (
                  <li key={`${filaError.fila}-${filaError.motivo}`}>
                    {filaError.motivo}
                  </li>
                ))}
              </ul>
              {erroresFilas.length > 5 ? (
                <p className="text-xs">…y {erroresFilas.length - 5} más.</p>
              ) : null}
            </div>
          ) : null}

          {total > 0 ? (
            <div className="space-y-3 rounded-lg border border-line p-3">
              <div>
                <p className="text-sm font-semibold text-ink">¿Qué hacemos con el catálogo actual?</p>
                <div
                  className="mt-2 space-y-2"
                  role="group"
                  aria-label="Modo de importación"
                >
                  {MODOS.map((opcion) => {
                    const activo = modo === opcion.valor;
                    return (
                      <button
                        key={opcion.valor}
                        type="button"
                        aria-pressed={activo}
                        onClick={() => setModo(opcion.valor)}
                        className={cn(
                          "flex w-full flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition",
                          activo
                            ? "border-accent bg-accent-soft/40"
                            : "border-line bg-surface hover:bg-surface-2",
                        )}
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                          <span
                            aria-hidden="true"
                            className={cn(
                              "h-3 w-3 shrink-0 rounded-full border",
                              activo ? "border-accent bg-accent" : "border-line-strong",
                            )}
                          />
                          {opcion.titulo}
                        </span>
                        <span className="pl-5 text-xs text-ink-2">{opcion.detalle}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {modo !== "agregar" ? (
                <label className="flex items-start gap-2 text-sm text-ink-2">
                  <input
                    type="checkbox"
                    checked={conservarStock}
                    onChange={(evento) => setConservarStock(evento.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-ink"
                  />
                  <span>
                    Conservar el stock actual
                    <span className="block text-xs text-ink-3">
                      El archivo actualiza precios y datos, pero no el stock.
                    </span>
                  </span>
                </label>
              ) : null}

              <div className="rounded-md border border-line bg-surface-2/40 px-3 py-2 text-sm">
                <p className="font-semibold text-ink">
                  {plan.resumen.nuevos} nuevo{plan.resumen.nuevos === 1 ? "" : "s"} ·{" "}
                  {plan.resumen.actualizados} a actualizar ·{" "}
                  {plan.resumen.desactivados} a desactivar
                </p>
                {plan.resumen.sinCambios > 0 ? (
                  <p className="mt-0.5 text-xs text-ink-2">
                    {plan.resumen.sinCambios} sin cambios (no se escriben).
                  </p>
                ) : null}
              </div>

              {plan.desactivar.length > 0 ? (
                <div className="rounded-md border border-amber/40 bg-amber-soft/40 px-3 py-2 text-sm text-ink">
                  <p className="flex items-start gap-1.5 font-semibold">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber" aria-hidden="true" />
                    Se van a desactivar {plan.desactivar.length} producto
                    {plan.desactivar.length === 1 ? "" : "s"}
                  </p>
                  <p className="mt-1 text-xs text-ink-2">
                    {plan.desactivar
                      .slice(0, 5)
                      .map((producto) => producto.nombre)
                      .join(" · ")}
                    {plan.desactivar.length > 5
                      ? ` …y ${plan.desactivar.length - 5} más`
                      : ""}
                  </p>
                  <p className="mt-1 text-xs text-ink-2">
                    No se borran: dejan de verse en el catálogo y las ventas
                    históricas quedan intactas.
                  </p>
                </div>
              ) : null}

              {plan.conflictos.length > 0 ? (
                <div
                  role="alert"
                  className="space-y-1 rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger"
                >
                  <p className="font-semibold">
                    {plan.conflictos.length} producto
                    {plan.conflictos.length === 1 ? "" : "s"} ya existe
                    {plan.conflictos.length === 1 ? "" : "n"} o está repetido
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4">
                    {plan.conflictos.slice(0, 5).map((conflicto) => (
                      <li key={`${conflicto.fila}-${conflicto.motivo}`}>
                        {conflicto.motivo}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs">
                    Elegí «Actualizar existentes» o corregí el archivo.
                  </p>
                </div>
              ) : null}
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          ) : null}

          {detalleError ? (
            <details className="rounded-md border border-line bg-surface-2/40 px-3 py-2 text-xs text-ink-2">
              <summary className="cursor-pointer select-none font-semibold text-ink">
                Detalle técnico
              </summary>
              <p className="mt-1.5 break-words font-mono text-[11px] leading-relaxed">
                {detalleError}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void copiarAlPortapapeles(detalleError).then((ok) => {
                      toast({
                        title: ok ? "Detalle copiado" : "No pudimos copiar",
                        description: ok
                          ? "Pegalo en el reporte para soporte."
                          : "Seleccioná el texto y copialo a mano.",
                        tone: ok ? "success" : "error",
                      });
                    });
                  }}
                >
                  Copiar detalle
                </Button>
                <span className="text-[11px] text-ink-3">
                  No incluye datos de clientas ni claves.
                </span>
              </div>
            </details>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={cerrarImportacion}
              disabled={importando}
            >
              Cancelar
            </Button>
            <Button
              onClick={pedirConfirmacion}
              loading={importando}
              disabled={
                total === 0 ||
                leyendo ||
                bloqueado ||
                !hayCambios ||
                esquema?.estado === "falta" ||
                esquema?.estado === "verificando"
              }
              variant={modo === "reemplazar" ? "danger" : "primary"}
              iconLeft={
                importando ? (
                  <LoaderCircle className="h-4 w-4" />
                ) : (
                  <FileUp className="h-4 w-4" />
                )
              }
            >
              {textoBoton(plan, modo)}
            </Button>
          </div>
        </div>
      </Sheet>

      <ConfirmDialog
        open={confirmarReemplazo}
        title="Reemplazar catálogo"
        description={`${plan.desactivar.length} producto${
          plan.desactivar.length === 1 ? "" : "s"
        } quedará${plan.desactivar.length === 1 ? "" : "n"} desactivado${
          plan.desactivar.length === 1 ? "" : "s"
        }.`}
        confirmLabel="Reemplazar catálogo"
        cancelLabel="Cancelar"
        tone="danger"
        loading={importando}
        confirmDisabled={bloqueado || !hayCambios}
        onConfirm={() => {
          setConfirmarReemplazo(false);
          void ejecutarImportacion();
        }}
        onClose={() => {
          if (!importando) setConfirmarReemplazo(false);
        }}
      >
        <div className="space-y-3 text-sm text-ink-2">
          <p>
            Se van a <strong className="text-ink">actualizar</strong> los{" "}
            {plan.resumen.actualizados} productos del archivo,{" "}
            <strong className="text-ink">agregar</strong> {plan.resumen.nuevos}{" "}
            nuevos y <strong className="text-ink">desactivar</strong> los{" "}
            {plan.desactivar.length} que no están en el archivo.
          </p>
          <p>
            Los productos desactivados <strong>no se borran</strong>: dejan de
            verse en el catálogo y en la lista, y podés reactivarlos desde el
            editor.
          </p>
          <p>
            Las ventas y cuotas ya registradas <strong>no se modifican</strong>.
          </p>
          {conservarStock ? (
            <p className="text-xs text-ink-3">
              El stock actual se conserva (no se pisa con el del archivo).
            </p>
          ) : (
            <p className="text-xs text-amber">
              El stock se va a pisar con el del archivo.
            </p>
          )}
        </div>
      </ConfirmDialog>
    </>
  );
}
