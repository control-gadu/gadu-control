"use client";

import { useState, useMemo, useCallback } from "react";
import { Clock, X, Sun, Moon, CalendarX } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  DIAS_HORARIO,
  HORAS_HORARIO,
  ATAJOS_HORARIO,
  EXTRAS_HORARIO,
  agregarTurnoHorario,
  agregarEstadoHorario,
  agregarHorario,
  aplicarAtajoHorario,
  resumenHorarios,
  type AtajoHorario,
} from "@/lib/landing";

interface HorarioTurno {
  dia: string;
  apertura: string;
  cierre: string;
}

interface HorarioEstado {
  dia: string;
  estado: "Cerrado" | "24 hs";
}

interface HorariosEditorProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

const GRUPOS_DIAS: readonly (readonly string[])[] = [
  ["Lun a Vie", "Lun a Sáb"],
  ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"],
  ["Sábado", "Domingo", "Feriados"],
  ["Todos los días"],
];

const ESTADOS_ESPECIALES: readonly { label: string; value: "Cerrado" | "24 hs"; icon: React.ReactNode }[] = [
  { label: "Cerrado", value: "Cerrado", icon: <CalendarX className="h-3.5 w-3.5" aria-hidden="true" /> },
  { label: "24 hs", value: "24 hs", icon: <Clock className="h-3.5 w-3.5" aria-hidden="true" /> },
];

function HoraSelect({
  value,
  onChange,
  label,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      aria-label={label}
      className={cn(
        "focus-ring h-10 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink",
        disabled && "opacity-50 cursor-not-allowed"
      )}
    >
      {HORAS_HORARIO.map((hora) => (
        <option key={hora} value={hora}>
          {label} {hora}
        </option>
      ))}
    </select>
  );
}

function DiaChip({
  dia,
  activo,
  onClick,
  disabled,
}: {
  dia: string;
  activo: boolean;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "focus-ring min-h-8 rounded-full px-2.5 text-xs font-medium transition-colors",
        activo
          ? "border-accent bg-accent-soft/60 text-accent"
          : "border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink"
      )}
    >
      {dia}
    </button>
  );
}

function AtajoChip({
  atajo,
  onClick,
  disabled,
}: {
  atajo: { id: AtajoHorario; label: string };
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="focus-ring min-h-8 rounded-full border border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
    >
      {atajo.label}
    </button>
  );
}

function ExtraChip({
  extra,
  onClick,
  disabled,
}: {
  extra: { label: string; texto: string };
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="focus-ring min-h-8 rounded-full border border-dashed border-line bg-surface px-2.5 text-xs font-medium text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
    >
      {extra.label}
    </button>
  );
}

function EstadoChip({
  estado,
  onClick,
  disabled,
}: {
  estado: { label: string; value: "Cerrado" | "24 hs"; icon: React.ReactNode };
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={onClick}
      disabled={disabled}
      iconLeft={estado.icon}
      className="gap-1.5"
    >
      {estado.label}
    </Button>
  );
}

function ResumenHorarios({ horarios }: { horarios: string }) {
  const lineas = resumenHorarios(horarios).split("\n").filter(Boolean);
  if (lineas.length === 0) return null;

  return (
    <div className="rounded-md border border-line bg-surface-2/50 px-3 py-2">
      <p className="text-xs font-semibold text-ink">Resumen</p>
      <div className="mt-1 space-y-0.5">
        {lineas.map((linea, i) => (
          <div key={i} className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-2">
            <span className="shrink-0 text-ink">{linea.split(" · ")[0] ?? linea}:</span>
            <span className="truncate">
              {linea.includes(" · ") ? linea.split(" · ").slice(1).join(" · ") : ""}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HorariosEditor({ value, onChange, disabled = false }: HorariosEditorProps) {
  const [diaSeleccionado, setDiaSeleccionado] = useState(DIAS_HORARIO[0]);
  const [apertura, setApertura] = useState("09:00");
  const [cierre, setCierre] = useState("13:00");
  const [error, setError] = useState("");

  const puedeAgregarTurno = useMemo(
    () => apertura < cierre,
    [apertura, cierre]
  );

  const handleAtajo = useCallback(
    (atajo: AtajoHorario) => {
      if (disabled) return;
      onChange(aplicarAtajoHorario(value, atajo));
    },
    [onChange, value, disabled]
  );

  const handleExtra = useCallback(
    (extra: { label: string; texto: string }) => {
      if (disabled) return;
      onChange(agregarHorario(value, extra.texto));
    },
    [onChange, value, disabled]
  );

  const handleAgregarTurno = useCallback(() => {
    if (disabled) return;
    if (!puedeAgregarTurno) {
      setError("La apertura tiene que ser anterior al cierre.");
      return;
    }
    setError("");
    onChange(agregarTurnoHorario(value, diaSeleccionado, apertura, cierre));
  }, [onChange, value, diaSeleccionado, apertura, cierre, puedeAgregarTurno, disabled]);

  const handleEstado = useCallback(
    (estado: "Cerrado" | "24 hs") => {
      if (disabled) return;
      onChange(agregarEstadoHorario(value, diaSeleccionado, estado));
    },
    [onChange, value, diaSeleccionado, disabled]
  );

  return (
    <Field
      label="Horarios"
      htmlFor="landing-horarios"
      hint="Organizá por bloques: días, apertura/cierre, días cerrados o 24 hs. Se suma al texto actual."
      error={error}
    >
      <div className="space-y-3">
        {/* Selector de día */}
        <div className="flex flex-wrap gap-1.5">
          <span className="self-center text-[11px] text-ink-3">Día:</span>
          {GRUPOS_DIAS.map((grupo, gi) => (
            <span key={gi} className="flex flex-wrap gap-1">
              {grupo.map((dia) => (
                <DiaChip
                  key={dia}
                  dia={dia}
                  activo={diaSeleccionado === dia}
                  onClick={() => setDiaSeleccionado(dia)}
                  disabled={disabled}
                />
              ))}
            </span>
          ))}
        </div>

        {/* Atajos rápidos */}
        <div className="flex flex-wrap gap-1.5">
          <span className="self-center text-[11px] text-ink-3">Atajos:</span>
          {ATAJOS_HORARIO.map((atajo) => (
            <AtajoChip
              key={atajo.id}
              atajo={atajo}
              onClick={() => handleAtajo(atajo.id)}
              disabled={disabled}
            />
          ))}
        </div>

        {/* Extras (Sábado, Domingo, Feriados) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-ink-3">Sumar:</span>
          {EXTRAS_HORARIO.map((extra) => (
            <ExtraChip
              key={extra.label}
              extra={extra}
              onClick={() => handleExtra(extra)}
              disabled={disabled}
            />
          ))}
        </div>

        {/* Armador de turno con horas exactas */}
        <div className="space-y-2 rounded-md border border-line bg-surface p-2.5">
          <p className="text-xs font-semibold text-ink">Armar turno</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <select
              value={diaSeleccionado}
              onChange={(e) => setDiaSeleccionado(e.target.value)}
              disabled={disabled}
              aria-label="Día del horario"
              className="focus-ring h-10 w-full rounded-md border border-line bg-surface px-2 text-sm text-ink"
            >
              {DIAS_HORARIO.map((dia) => (
                <option key={dia} value={dia}>
                  {dia}
                </option>
              ))}
            </select>
            <HoraSelect
              value={apertura}
              onChange={setApertura}
              label="Apertura"
              disabled={disabled}
            />
            <HoraSelect
              value={cierre}
              onChange={setCierre}
              label="Cierre"
              disabled={disabled}
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              type="button"
              size="sm"
              onClick={handleAgregarTurno}
              disabled={disabled || !puedeAgregarTurno}
              className="gap-1.5"
              iconLeft={<Sun className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Agregar turno
            </Button>
            {ESTADOS_ESPECIALES.map((estado) => (
              <EstadoChip
                key={estado.value}
                estado={estado}
                onClick={() => handleEstado(estado.value)}
                disabled={disabled}
              />
            ))}
          </div>
          {error && (
            <p role="alert" className="text-xs font-medium text-danger">
              {error}
            </p>
          )}
          <p className="text-[11px] text-ink-3">
            Se suma al texto. Podés agregar un segundo turno para el mismo día
            (mañana y tarde).
          </p>
        </div>

        {/* Resumen */}
        {value && <ResumenHorarios horarios={value} />}

        {/* Input oculto para compatibilidad con form submit */}
        <input
          type="hidden"
          id="landing-horarios"
          name="horarios"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      </div>
    </Field>
  );
}