/**
 * Control de secuencia para recargas asíncronas.
 *
 * Cada llamada a `iniciar()` obtiene un id nuevo. Al resolver un fetch, solo
 * se aplica el resultado si sigue siendo el último iniciado; así una respuesta
 * vieja no pisa una recarga posterior (por ejemplo, después de marcar Founder).
 */
export interface ControlSecuenciaCarga {
  iniciar(): number;
  esVigente(id: number): boolean;
  invalidar(): void;
}

export function crearControlSecuenciaCarga(): ControlSecuenciaCarga {
  let ultimo = 0;
  return {
    iniciar() {
      ultimo += 1;
      return ultimo;
    },
    esVigente(id: number) {
      return id === ultimo;
    },
    invalidar() {
      ultimo += 1;
    },
  };
}
