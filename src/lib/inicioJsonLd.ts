export interface PreguntaFaqJsonLd {
  pregunta: string;
  respuesta: string;
}

/**
 * FAQPage para el JSON-LD de /inicio.
 *
 * Se construye desde las mismas preguntas que renderiza la FAQ visible:
 * sin reseñas, ratings ni respuestas duplicadas a mano.
 */
export function crearFaqJsonLd(preguntas: readonly PreguntaFaqJsonLd[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: preguntas.map(({ pregunta, respuesta }) => ({
      "@type": "Question",
      name: pregunta,
      acceptedAnswer: {
        "@type": "Answer",
        text: respuesta,
      },
    })),
  } as const;
}

/** Evita cerrar el <script> si un texto incluyera "<". */
export function serializarJsonLd(valor: unknown): string {
  return (JSON.stringify(valor) ?? "").replace(/</g, "\\u003c");
}
