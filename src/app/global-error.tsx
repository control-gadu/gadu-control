"use client";

/**
 * Última red de contención: captura errores del root layout.
 *
 * Debe declarar html/body porque reemplaza al layout raíz cuando éste falla.
 * Usa estilos inline para no depender de una hoja de estilos que tampoco pudo
 * cargarse.
 */
export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="es-AR">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          background: "#F7F6F2",
          color: "#121F1A",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <main
          style={{
            minHeight: "100dvh",
            display: "grid",
            placeItems: "center",
            padding: "24px",
            boxSizing: "border-box",
          }}
        >
          <div
            role="alert"
            style={{
              width: "100%",
              maxWidth: "28rem",
              border: "1px solid #DDD8CC",
              borderRadius: "4px",
              background: "#FFFFFF",
              padding: "32px 24px",
              textAlign: "center",
              boxShadow: "0 10px 30px rgba(23, 21, 18, 0.08)",
            }}
          >
            <p
              style={{
                margin: 0,
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.16em",
                textTransform: "uppercase",
                color: "#5F6B63",
              }}
            >
              GADU Control
            </p>
            <h1
              style={{
                margin: "14px 0 0",
                fontFamily:
                  '"Iowan Old Style", "Palatino Linotype", Palatino, Cambria, Charter, serif',
                fontSize: "1.6rem",
                lineHeight: 1.2,
              }}
            >
              No pudimos cargar esta pantalla
            </h1>
            <p
              style={{
                margin: "10px 0 0",
                fontSize: "0.9rem",
                lineHeight: 1.5,
                color: "#5F6B63",
              }}
            >
              Fue un problema momentáneo. Tus datos siguen guardados.
            </p>
            <button
              type="button"
              onClick={reset}
              style={{
                marginTop: "24px",
                minHeight: "44px",
                width: "100%",
                border: 0,
                borderRadius: "2px",
                background: "#0F2E26",
                color: "#F7F6F2",
                font: "inherit",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Reintentar
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
