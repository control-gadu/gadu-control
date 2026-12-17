"use client";

import { useEffect, useState } from "react";
import { Banknote, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { formatDateShort, formatMoney } from "@/lib/format";
import {
  excedeSaldoPendiente,
  excesoLiquidacion,
} from "@/lib/liquidaciones";
import {
  listarRendimientoRevendedoras,
  registrarLiquidacion,
  type RendimientoRevendedora,
} from "@/lib/rendimientoNube";

export function LiquidacionesRevendedoras() {
  const { toast } = useToast();
  const [filas, setFilas] = useState<RendimientoRevendedora[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seleccionada, setSeleccionada] = useState<RendimientoRevendedora | null>(null);
  const [monto, setMonto] = useState("");
  const [notas, setNotas] = useState("");
  const [guardando, setGuardando] = useState(false);
  // D7: control explícito para registrar un monto mayor al saldo pendiente.
  const [confirmarExceso, setConfirmarExceso] = useState(false);

  const cargar = async () => {
    setCargando(true);
    const resultado = await listarRendimientoRevendedoras();
    setCargando(false);
    if (!resultado.ok) {
      setError(resultado.error ?? "No pudimos calcular las comisiones.");
      setFilas([]);
      return;
    }
    setError(null);
    setFilas(resultado.revendedoras);
  };

  useEffect(() => {
    void cargar();
  }, []);

  const abrir = (fila: RendimientoRevendedora) => {
    setSeleccionada(fila);
    setMonto(fila.saldoPendiente > 0 ? fila.saldoPendiente.toFixed(2) : "");
    setNotas("");
    setConfirmarExceso(false);
  };

  const saldoPendienteSeleccionado = Math.max(
    0,
    seleccionada?.saldoPendiente ?? 0,
  );
  const montoNumero = Number(monto.replace(",", "."));
  const excedeMonto = excedeSaldoPendiente(
    montoNumero,
    saldoPendienteSeleccionado,
  );
  const excesoMonto = excesoLiquidacion(montoNumero, saldoPendienteSeleccionado);

  const guardar = async () => {
    if (!seleccionada) return;
    const valor = montoNumero;
    if (!Number.isFinite(valor) || valor <= 0) {
      toast({ title: "Ingresá un monto mayor a cero", tone: "error" });
      return;
    }
    // D7: si el monto supera el saldo pendiente, avisar y exigir confirmación
    // explícita. La RPC también lo controla (motivo 'excede_pendiente').
    if (excedeMonto && !confirmarExceso) {
      toast({
        title: "El monto supera el saldo pendiente",
        description: `Pendiente: ${formatMoney(
          saldoPendienteSeleccionado,
        )}. Exceso: ${formatMoney(
          excesoMonto,
        )}. Confirmá el exceso para registrarlo como saldo a favor.`,
        tone: "error",
      });
      return;
    }
    setGuardando(true);
    const resultado = await registrarLiquidacion(
      seleccionada.revendedoraId,
      valor,
      notas,
      { permitirExceso: excedeMonto },
    );
    setGuardando(false);
    if (!resultado.ok) {
      toast({
        title: "No pudimos registrar la transferencia",
        description: resultado.error,
        tone: "error",
      });
      return;
    }
    toast({
      title: "Transferencia registrada",
      description: `${seleccionada.nombre}: ${formatMoney(valor)}`,
      tone: "success",
    });
    setSeleccionada(null);
    setConfirmarExceso(false);
    await cargar();
  };

  return (
    <Card>
      <div className="space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-h3 text-ink">Liquidación Revendedoras</h2>
            <p className="mt-1 text-sm text-ink-2">
              Ventas atribuidas, comisión y neto que cada revendedora debe
              transferirte.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void cargar()}
            loading={cargando}
            iconLeft={<RefreshCw className="h-4 w-4" />}
          >
            Actualizar
          </Button>
        </div>

        {error ? (
          <p className="rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}

        {cargando ? (
          <p className="py-8 text-center text-sm text-ink-3">Calculando…</p>
        ) : filas.length === 0 ? (
          <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center">
            <p className="font-semibold text-ink">No hay revendedoras activas.</p>
            <p className="mt-1 text-sm text-ink-2">
              Invitá una desde Mi equipo para empezar a liquidar comisiones.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="border-b border-line bg-surface-2/60 text-[10px] uppercase tracking-[0.12em] text-ink-3">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Revendedora</th>
                  <th className="px-3 py-2.5 font-semibold">Ventas totales</th>
                  <th className="px-3 py-2.5 font-semibold">Comisión</th>
                  <th className="px-3 py-2.5 font-semibold">A transferir</th>
                  <th className="px-3 py-2.5 font-semibold">Saldo pendiente</th>
                  <th className="px-3 py-2.5 font-semibold">Saldo a favor</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filas.map((fila) => (
                  <tr key={fila.revendedoraId}>
                    <td className="px-3 py-3">
                      <p className="font-semibold text-ink">{fila.nombre}</p>
                      <p className="text-xs text-ink-3">
                        {fila.email ?? fila.revendedoraId}
                      </p>
                    </td>
                    <td className="px-3 py-3 tabular">{formatMoney(fila.ventasTotales)}</td>
                    <td className="px-3 py-3 tabular">
                      {formatMoney(fila.comision)}
                      <span className="block text-xs text-ink-3">
                        {fila.porcentajeComision}%
                      </span>
                    </td>
                    <td className="px-3 py-3 tabular">{formatMoney(fila.montoATransferir)}</td>
                    <td className="px-3 py-3 font-semibold text-ink tabular">
                      {formatMoney(fila.saldoPendiente)}
                    </td>
                    <td
                      className={`px-3 py-3 tabular ${
                        fila.saldoAFavor > 0
                          ? "font-semibold text-amber"
                          : "text-ink-3"
                      }`}
                    >
                      {fila.saldoAFavor > 0
                        ? formatMoney(fila.saldoAFavor)
                        : "—"}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => abrir(fila)}
                        disabled={fila.saldoPendiente <= 0}
                        iconLeft={<Banknote className="h-4 w-4" />}
                      >
                        Registrar transferencia
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Sheet
        open={Boolean(seleccionada)}
        onClose={() => setSeleccionada(null)}
        title="Registrar transferencia"
        description={
          seleccionada
            ? `Registrá lo que ${seleccionada.nombre} le transfirió a la dueña.`
            : ""
        }
      >
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-sm">
            Saldo pendiente actual:{" "}
            <strong>{formatMoney(seleccionada?.saldoPendiente ?? 0)}</strong>
          </div>
          {seleccionada && seleccionada.saldoAFavor > 0 ? (
            <div className="rounded-lg border border-amber/40 bg-amber-soft/40 px-3 py-2 text-sm text-ink-2">
              <p className="font-semibold text-ink">
                Saldo a favor: {formatMoney(seleccionada.saldoAFavor)}
              </p>
              <p className="mt-1">
                La revendedora ya transfirió de más tras una devolución.
                Descontalo de sus próximas comisiones o devolvéselo; no hace
                falta registrar otra transferencia.
              </p>
            </div>
          ) : null}
          <Field label="Monto transferido" htmlFor="liquidacion-monto" required>
            <Input
              id="liquidacion-monto"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={monto}
              onChange={(evento) => {
                setMonto(evento.target.value);
                setConfirmarExceso(false);
              }}
            />
          </Field>
          {excedeMonto ? (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-danger/40 bg-danger-soft/40 px-3 py-2 text-sm text-ink-2"
            >
              <p className="font-semibold text-ink">
                El monto supera el saldo pendiente
              </p>
              <p>
                Pendiente: {formatMoney(saldoPendienteSeleccionado)} · Exceso:{" "}
                {formatMoney(excesoMonto)}
              </p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={confirmarExceso}
                  onChange={(evento) =>
                    setConfirmarExceso(evento.target.checked)
                  }
                  disabled={guardando}
                  className="mt-0.5 h-4 w-4 accent-ink"
                />
                <span>
                  Confirmo registrar el exceso: quedará como saldo a favor de la
                  revendedora.
                </span>
              </label>
            </div>
          ) : null}
          <Field label="Notas (opcional)" htmlFor="liquidacion-notas">
            <Textarea
              id="liquidacion-notas"
              value={notas}
              onChange={(evento) => setNotas(evento.target.value)}
              placeholder="Ej. transferencia del 15/11"
              rows={3}
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setSeleccionada(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void guardar()} loading={guardando}>
              Guardar transferencia
            </Button>
          </div>
        </div>
      </Sheet>
    </Card>
  );
}
