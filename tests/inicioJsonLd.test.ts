import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  crearFaqJsonLd,
  serializarJsonLd,
} from "../src/lib/inicioJsonLd.ts";

const inicio = readFileSync(
  new URL("../src/app/inicio/page.tsx", import.meta.url),
  "utf8",
);

test("FAQPage se arma como Question/Answer desde las preguntas recibidas", () => {
  const faq = crearFaqJsonLd([
    { pregunta: "¿Cómo empiezo?", respuesta: "Creando tu cuenta gratis." },
    { pregunta: "¿Hay tarjeta?", respuesta: "No, el Plan Freemium no pide tarjeta." },
  ]);

  assert.equal(faq["@context"], "https://schema.org");
  assert.equal(faq["@type"], "FAQPage");
  assert.deepEqual(faq.mainEntity, [
    {
      "@type": "Question",
      name: "¿Cómo empiezo?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Creando tu cuenta gratis.",
      },
    },
    {
      "@type": "Question",
      name: "¿Hay tarjeta?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "No, el Plan Freemium no pide tarjeta.",
      },
    },
  ]);
});

test("el JSON-LD se serializa seguro y no agrega ratings ni reseñas", () => {
  const json = serializarJsonLd(
    crearFaqJsonLd([
      {
        pregunta: "¿Se puede cerrar el script?",
        respuesta: "Un texto con <script> se escapa antes de publicarse.",
      },
    ]),
  );

  assert.equal(json.includes("</script>"), false);
  assert.match(json, /\\u003cscript/);
  const parsed = JSON.parse(json);
  assert.equal(parsed["@type"], "FAQPage");
  assert.equal(parsed.aggregateRating, undefined);
  assert.equal(parsed.review, undefined);
  assert.equal(parsed.mainEntity.length, 1);
});

test("/inicio publica FAQPage generado desde preguntasComerciales", () => {
  assert.match(
    inicio,
    /import \{ crearFaqJsonLd, serializarJsonLd \} from "@\/lib\/inicioJsonLd";/,
  );
  assert.match(
    inicio,
    /const preguntas = preguntasComerciales\(planes, pruebaProHabilitada\);/,
  );
  assert.match(
    inicio,
    /const faqJsonLd = serializarJsonLd\(crearFaqJsonLd\(preguntas\)\);/,
  );
  assert.match(inicio, /<script\s+type="application\/ld\+json"/);
  assert.match(inicio, /dangerouslySetInnerHTML=\{\{ __html: faqJsonLd \}\}/);
  assert.doesNotMatch(inicio, /aggregateRating|reviewBody|"@type": "Review"/);
});
