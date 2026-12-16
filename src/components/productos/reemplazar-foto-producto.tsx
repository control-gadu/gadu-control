"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { Camera, LoaderCircle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { EditorFotoProducto } from "@/components/productos/editor-foto-producto";
import { actualizarProductoLocal } from "@/hooks/useData";
import {
  MAX_FOTOS_PRODUCTO,
  agregarFoto,
  normalizarGaleria,
} from "@/lib/galeriaProducto";
import {
  AVISO_FOTO_VERTICAL,
  esFotoVertical,
  medirFoto,
} from "@/lib/fotosOrientacion";
import { subirImagenProductoProcesada } from "@/lib/storageProductos";
import { validarArchivoImagen } from "@/lib/imagenes";
import type { Producto } from "@/types/models";

const MAX_BYTES = 8 * 1024 * 1024;

type EdicionNueva = { archivo: File; restantes: File[] };

/**
 * Acción de cámara de la tarjeta: agrega fotos a la galería sin borrar las
 * existentes. Cada foto pasa por el mismo editor 4:5 del modal; la primera
 * sigue siendo la principal y el semáforo queda verde porque la foto se acaba
 * de subir.
 */
export function ReemplazarFotoProducto({
  producto,
  negocioId,
}: {
  producto: Producto;
  negocioId: string | null;
}) {
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [edicion, setEdicion] = useState<EdicionNueva | null>(null);
  const galeriaRef = useRef<string[]>([]);
  const subidasRef = useRef(0);
  const guardadaLocalRef = useRef(false);
  const avisoOrientacionRef = useRef(false);

  const ocupado = subiendo || Boolean(edicion);

  const elegir = () => {
    if (ocupado) return;
    input.current?.click();
  };

  const finalizarLote = () => {
    const subidas = subidasRef.current;
    if (subidas > 0) {
      toast({
        title: subidas === 1 ? "Foto agregada" : `${subidas} fotos agregadas`,
        description: guardadaLocalRef.current
          ? "Se guardaron localmente; se subirán cuando configures Supabase."
          : "La galería se actualizó y la principal sigue primero.",
        tone: guardadaLocalRef.current ? "info" : "success",
      });
      if (avisoOrientacionRef.current) {
        toast({
          title: "Foto cuadrada u horizontal",
          description: AVISO_FOTO_VERTICAL,
          tone: "info",
        });
      }
    }
    subidasRef.current = 0;
    guardadaLocalRef.current = false;
    avisoOrientacionRef.current = false;
  };

  const agregar = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivos = Array.from(evento.target.files ?? []);
    evento.target.value = "";
    if (archivos.length === 0 || ocupado) return;

    galeriaRef.current = normalizarGaleria(
      producto.imagenes,
      producto.imagen_url,
    );
    const cupo = MAX_FOTOS_PRODUCTO - galeriaRef.current.length;
    if (cupo <= 0) {
      toast({
        title: "Llegaste al máximo",
        description: `Un producto puede tener hasta ${MAX_FOTOS_PRODUCTO} fotos.`,
        tone: "error",
      });
      return;
    }

    const validos: File[] = [];
    let avisoOrientacion = false;
    let excedidos = false;

    for (const archivo of archivos) {
      if (validos.length >= cupo) {
        excedidos = true;
        break;
      }
      if (!archivo.type.startsWith("image/")) {
        toast({
          title: "Archivo no válido",
          description: "Elegí una imagen JPG, PNG o WebP.",
          tone: "error",
        });
        continue;
      }
      if (archivo.size > MAX_BYTES) {
        toast({
          title: "La foto es muy grande",
          description: "Usá una imagen de hasta 8 MB.",
          tone: "error",
        });
        continue;
      }

      const validacion = await validarArchivoImagen(archivo);
      if (!validacion.ok) {
        toast({
          title: "Archivo no válido",
          description: validacion.error ?? "Elegí una imagen JPG, PNG o WebP válida.",
          tone: "error",
        });
        continue;
      }

      const dimensiones = await medirFoto(archivo);
      if (
        dimensiones &&
        !esFotoVertical(dimensiones.ancho, dimensiones.alto)
      ) {
        avisoOrientacion = true;
      }
      validos.push(archivo);
    }

    if (excedidos) {
      toast({
        title: "Ya tenés el máximo de fotos",
        description: `Solo agregamos las primeras ${cupo} para no superar las ${MAX_FOTOS_PRODUCTO}.`,
        tone: "info",
      });
    }
    if (validos.length === 0) return;

    subidasRef.current = 0;
    guardadaLocalRef.current = false;
    avisoOrientacionRef.current = avisoOrientacion;
    setEdicion({
      archivo: validos[0],
      restantes: validos.slice(1),
    });
  };

  const confirmar = async (recorte: Blob) => {
    if (!edicion) return;
    setSubiendo(true);
    try {
      const subida = await subirImagenProductoProcesada(recorte, negocioId);
      if (!subida.ok || !subida.url) {
        throw new Error(subida.error ?? "Probá de nuevo en unos segundos.");
      }
      const nuevaGaleria = agregarFoto(galeriaRef.current, subida.url);

      await actualizarProductoLocal(producto.id, {
        nombre: producto.nombre,
        categoria: producto.categoria,
        codigo: producto.codigo ?? null,
        descripcion: producto.descripcion ?? null,
        variantes: producto.variantes ?? [],
        etiquetas: producto.etiquetas ?? [],
        precio_oferta: producto.precio_oferta ?? null,
        guia_talles: producto.guia_talles ?? null,
        precio_costo: producto.precio_costo,
        precio_venta: producto.precio_venta,
        precio_cuotas: producto.precio_cuotas ?? null,
        cantidad_cuotas: producto.cantidad_cuotas ?? null,
        stock_actual: producto.stock_actual,
        imagen_url: nuevaGaleria[0] ?? null,
        imagenes: nuevaGaleria,
        foto_estado: "verde",
        foto_actualizada_en: new Date().toISOString(),
      });

      galeriaRef.current = nuevaGaleria;
      subidasRef.current += 1;
      if (subida.local) guardadaLocalRef.current = true;

      if (edicion.restantes.length > 0) {
        const [siguiente, ...resto] = edicion.restantes;
        setEdicion({ archivo: siguiente, restantes: resto });
        return;
      }

      setEdicion(null);
      finalizarLote();
    } finally {
      setSubiendo(false);
    }
  };

  const cerrarEditor = () => {
    if (subiendo) return;
    if (edicion) finalizarLote();
    setEdicion(null);
  };

  return (
    <>
      <Button
        size="icon"
        variant="ghost"
        onClick={elegir}
        loading={subiendo}
        aria-label={`Agregar fotos de ${producto.nombre}`}
        title="Agregar fotos"
      >
        {subiendo ? (
          <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Camera className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
        )}
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        onChange={(evento) => void agregar(evento)}
        aria-label={`Agregar fotos de ${producto.nombre}`}
        className="sr-only"
        tabIndex={-1}
      />
      <EditorFotoProducto
        open={Boolean(edicion)}
        origen={edicion?.archivo ?? null}
        titulo="Ajustar nueva foto"
        onClose={cerrarEditor}
        onConfirm={confirmar}
      />
    </>
  );
}
