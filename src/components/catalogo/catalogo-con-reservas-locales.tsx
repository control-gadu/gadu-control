"use client";

import type { ComponentProps } from "react";

import { useReservasEncargo } from "@/hooks/useReservasEncargo";
import { VidrieraCatalogo } from "./vidriera-catalogo";

/**
 * Puente cliente para el catálogo público.
 *
 * `src/app/catalogo/[slug]/page.tsx` es un Server Component y no puede leer el
 * IndexedDB local donde viven las reservas por encargo. Este wrapper se hidrata
 * en el navegador, lee las reservas locales y se las pasa a `VidrieraCatalogo`
 * para que calcule el stock visible y muestre el indicador de reservado.
 *
 * Sin reservas locales (visitantes, o base sin reservas) el resultado es el
 * mismo catálogo de siempre.
 */
export function CatalogoConReservasLocales(
  props: ComponentProps<typeof VidrieraCatalogo>,
) {
  const { reservas } = useReservasEncargo();
  return <VidrieraCatalogo {...props} reservas={reservas} />;
}
