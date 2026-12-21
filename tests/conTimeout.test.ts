import { test } from "node:test";
import assert from "node:assert/strict";

import { conTimeout, conTimeoutYAborto } from "../src/lib/conTimeout.ts";

test("conTimeout devuelve el resultado si llega antes del límite", async () => {
  assert.equal(await conTimeout(Promise.resolve("ok"), 100), "ok");
});

test("conTimeout rechaza con el mensaje del watchdog si no llega", async () => {
  await assert.rejects(
    conTimeout(new Promise<string>(() => undefined), 5, "comprobante demorado"),
    /comprobante demorado/,
  );
});

test("conTimeout propaga el error original", async () => {
  await assert.rejects(
    conTimeout(Promise.reject(new Error("generación falló")), 100),
    /generación falló/,
  );
});

test("conTimeout ignora una resolución tardía sin dejar el rechazo colgado", async () => {
  let resolver: ((valor: string) => void) | undefined;
  const tarde = new Promise<string>((resolve) => {
    resolver = resolve;
  });

  await assert.rejects(
    conTimeout(tarde, 5, "timeout de prueba"),
    /timeout de prueba/,
  );
  resolver?.("resultado tardío");
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test("conTimeoutYAborto entrega el signal y devuelve el resultado a tiempo", async () => {
  let recibido: AbortSignal | undefined;
  const resultado = await conTimeoutYAborto((signal) => {
    recibido = signal;
    return Promise.resolve("ok");
  }, 100);

  assert.equal(resultado, "ok");
  assert.ok(recibido);
  assert.equal(recibido?.aborted, false);
});

test("conTimeoutYAborto aborta el signal y rechaza si la consulta no llega", async () => {
  let recibido: AbortSignal | undefined;
  await assert.rejects(
    conTimeoutYAborto(
      (signal) => {
        recibido = signal;
        return new Promise<string>(() => undefined);
      },
      5,
      "acceso demorado",
    ),
    /acceso demorado/,
  );
  assert.equal(recibido?.aborted, true);
});
