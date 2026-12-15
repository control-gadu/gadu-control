import { test } from "node:test";
import assert from "node:assert/strict";

import { conTimeout } from "../src/lib/conTimeout.ts";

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
