"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, CreditCard, Plus, ReceiptText, RotateCcw } from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState } from "@/components/ui/empty-state";
import { ListSkeleton } from "@/components/ui/skeleton";
import { ProgressBar } from "@/components/ui/progress";
import { Avatar } from "@/components/ui/avatar";
import { useClientes, useVentas } from "@/hooks/useData";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { listarEquipo, type MiembroEquipo } from "@/lib/negocioNube";
import {
  TOLERANCIA_MONTO,
  estadoEfectivoCuota,
  resumenVenta,
  saldoNetoVenta,
  saldosNetosPorCuota,
} from "@/lib/domain";
import {
  esDevolucionTotal,
  totalNetoVenta,
  ventaSinEfecto,
} from "@/lib/devoluciones";
import { DevolverVentaSheet } from "@/components/ventas/devolver-venta-sheet";
import { formatDateShort, formatMoney, todayISO } from "@/lib/format";
import type { Cliente, Cuota, Venta, VentaItem } from "@/types/models";

type Filtro = "todas" | "activa" | "completada" | "cancelada" | "devuelta";

/** Lo mínimo que necesita la lista; se completa según lo que entregue la capa local. */
type VentaLista = Venta & {
  cliente?: Cliente | null;
  cuotas?: Cuota[] | null;
  items?: VentaItem[] | null;
};

const SEGMENTOS: Array<{ value: Filtro; label: string }> = [
  { value: "todas", label: "Todas" },
  { value: "activa", label: "En cobro" },
  { value: "completada", label: "Completadas" },
  { value: "cancelada", label: "Canceladas" },
  { value: "devuelta", label: "Devueltas" },
];

function estadoDeVenta(estado: Venta["estado"]): {
  texto: string;
  tono: "accent" | "neutral" | "danger" | "amber";
} {
  if (estado === "completada") return { texto: "Completada", tono: "accent" };
  if (estado === "cancelada") return { texto: "Cancelada", tono: "danger" };
  if (estado === "devuelta") return { texto: "Devuelta", tono: "amber" };
  return { texto: "En cobro", tono: "neutral" };
}

export default function VentasPage() {
  const { ventas: ventasCrudas, isLoading } = useVentas();
  const { clientes } = useClientes();
  const { acceso, esAdmin } = useAcceso();
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [vendedorFiltro, setVendedorFiltro] = useState<string>("todos");
  const [equipo, setEquipo] = useState<MiembroEquipo[]>([]);
  const [devolucionPara, setDevolucionPara] = useState<VentaLista | null>(null);

  useEffect(() => {
    if (!esAdmin) return;
    let activo = true;
    void listarEquipo().then((resultado) => {
      if (activo && resultado.ok) setEquipo(resultado.miembros);
    });
    return () => {
      activo = false;
    };
  }, [esAdmin]);

  const ventas = useMemo(
    () => ([...(ventasCrudas ?? [])] as VentaLista[]).sort((a, b) => (a.fecha < b.fecha ? 1 : -1)),
    [ventasCrudas],
  );

  const clientePorId = useMemo(
    () => new Map(clientes.map((cliente) => [cliente.id, cliente])),
    [clientes],
  );

  const hoy = todayISO();

  const filas = useMemo(() => {
    return ventas.map((venta) => {
      const cuotas = venta.cuotas ?? [];
      const resumen = resumenVenta(cuotas);
      // D2: el saldo de la venta descuenta lo ya devuelto (devolución parcial).
      const saldosNetos = saldosNetosPorCuota(venta, cuotas);
      const saldoNeto = saldoNetoVenta(venta, cuotas);
      const totalCuotas = cuotas.length || venta.cantidad_cuotas || 0;
      const pagadas =
        cuotas.length > 0
          ? resumen.pagadas
          : venta.estado === "completada"
            ? totalCuotas
            : 0;
      const vencidas =
        cuotas.length > 0
          ? cuotas.filter(
              (cuota) =>
                estadoEfectivoCuota(cuota, hoy) === "vencida" &&
                (saldosNetos.get(cuota.id) ?? 0) > TOLERANCIA_MONTO,
            ).length
          : 0;
      const nombreCliente =
        venta.cliente?.nombre ??
        clientePorId.get(venta.cliente_id)?.nombre ??
        "Cliente sin nombre";

      // Los préstamos se guardan como un ítem sin producto.
      const esPrestamo = (venta.items ?? []).some(
        (item) => item.producto_id == null,
      );

      // El estado guardado puede quedar viejo (p. ej. una cuota reabierta o una
      // migración que reparó un pago parcial). Mandan las cuotas.
      const estadoEfectivo: Venta["estado"] = ventaSinEfecto(venta)
        ? venta.estado
        : cuotas.length > 0 && saldoNeto <= 0.01
          ? "completada"
          : "activa";

      return {
        venta,
        nombreCliente,
        esPrestamo,
        totalCuotas,
        pagadas,
        vencidas,
        estadoEfectivo,
        totalNeto: totalNetoVenta(venta),
        saldo:
          ventaSinEfecto(venta)
            ? 0
            : cuotas.length > 0
              ? saldoNeto
              : estadoEfectivo === "completada"
                ? 0
                : totalNetoVenta(venta),
        progreso: totalCuotas > 0 ? Math.min(1, pagadas / totalCuotas) : 0,
        estado: estadoDeVenta(estadoEfectivo),
      };
    });
  }, [ventas, clientePorId, hoy]);

  const conteos = useMemo(() => {
    return {
      todas: filas.length,
      activa: filas.filter((f) => f.estadoEfectivo === "activa").length,
      completada: filas.filter((f) => f.estadoEfectivo === "completada").length,
      cancelada: filas.filter((f) => f.estadoEfectivo === "cancelada").length,
      devuelta: filas.filter((f) => f.estadoEfectivo === "devuelta").length,
    };
  }, [filas]);

  const filtradas = useMemo(
    () =>
      filas.filter((fila) => {
        if (filtro !== "todas" && fila.estadoEfectivo !== filtro) return false;
        if (vendedorFiltro === "todos") return true;
        if (vendedorFiltro === "mios") {
          return fila.venta.creado_por === acceso?.userId;
        }
        return fila.venta.creado_por === vendedorFiltro;
      }),
    [filas, filtro, vendedorFiltro, acceso?.userId],
  );

  const nombreVendedor = (id: string | null | undefined): string => {
    if (!id) return "Sin identificar";
    if (id === acceso?.userId) return "Vos";
    const miembro = equipo.find((fila) => fila.usuarioId === id);
    return miembro?.nombre?.trim() || miembro?.email || "Vendedora";
  };

  const puedeDevolver = (fila: { venta: VentaLista }) =>
    Boolean(acceso) &&
    !ventaSinEfecto(fila.venta) &&
    (fila.venta.items?.length ?? 0) > 0;

  const acciones = (
    <Link href="/ventas/nueva" className={buttonVariants({ variant: "primary" })}>
      <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
      Nueva venta
    </Link>
  );

  return (
    <div className="mx-auto max-w-[1120px] space-y-6 pb-8">
      <PageHeader
        eyebrow="Créditos"
        title="Ventas a crédito"
        subtitle="Cada venta con su plan de cuotas y el saldo que queda por cobrar."
        action={acciones}
        size="lg"
      />

      <div className="rounded-[22px] border border-line bg-surface p-3 shadow-paper sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Segmented
            value={filtro}
            onChange={(valor) => setFiltro(valor as Filtro)}
            className="flex-wrap overflow-x-visible sm:flex-nowrap sm:overflow-x-auto"
            options={SEGMENTOS.map((segmento) => ({
              ...segmento,
              count: conteos[segmento.value],
            }))}
          />
          <div className="flex flex-wrap items-center gap-2">
            {esAdmin ? (
              <select
                value={vendedorFiltro}
                onChange={(evento) => setVendedorFiltro(evento.target.value)}
                aria-label="Filtrar ventas por vendedor"
                className="focus-ring min-h-[44px] rounded-full border border-line bg-paper px-3.5 text-sm text-ink"
              >
                <option value="todos">Todas las ventas</option>
                <option value="mios">Mis ventas</option>
                {equipo
                  .filter((miembro) => miembro.usuarioId !== acceso?.userId)
                  .map((miembro) => (
                    <option key={miembro.usuarioId} value={miembro.usuarioId}>
                      Ventas de {miembro.nombre?.trim() || miembro.email || "vendedora"}
                    </option>
                  ))}
              </select>
            ) : null}
            {isLoading ? null : (
            <p className="text-sm text-ink-3 tabular">
              {conteos.todas}{" "}
              {conteos.todas === 1 ? "crédito registrado" : "créditos registrados"}
            </p>
            )}
          </div>
        </div>
      </div>

      {isLoading ? (
        <ListSkeleton rows={5} />
      ) : filtradas.length === 0 ? (
        conteos.todas === 0 ? (
          <EmptyState
            icon={CreditCard}
            title="Todavía no registraste ventas a crédito"
            description="Cuando vendas en cuotas, acá vas a ver el plan, lo cobrado y lo que falta."
            action={
              <Link
                href="/ventas/nueva"
                className={buttonVariants({ variant: "primary" })}
              >
                <Plus className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Registrar primera venta
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={ReceiptText}
            title="No hay créditos en este estado"
            description="Probá con otro filtro para ver el resto de las ventas."
            action={
              <Button variant="outline" onClick={() => setFiltro("todas")}>
                Ver todas
              </Button>
            }
          />
        )
      ) : (
        <>
          {/* Móvil: renglones de libreta */}
          <ul className="surface overflow-hidden rounded-[22px] lg:hidden">
            {filtradas.map((fila) => (
              <li key={fila.venta.id} className="ledger-row">
                <Link
                  href={`/clientes/${fila.venta.cliente_id}`}
                  className="flex items-center gap-3 px-4 py-4 focus-ring"
                >
                  <Avatar name={fila.nombreCliente} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="truncate text-body font-semibold text-ink">
                        {fila.nombreCliente}
                      </p>
                      <span className="amount shrink-0 text-[1.05rem] text-ink">
                        {formatMoney(fila.totalNeto)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="truncate text-sm text-ink-3 tabular">
                        {fila.esPrestamo ? "Préstamo · " : ""}
                        {fila.pagadas} de {fila.totalCuotas} cuotas ·{" "}
                        {formatDateShort(fila.venta.fecha)}
                      </p>
                      <Badge tone={fila.estado.tono} stamp className="shrink-0">
                        {fila.estado.texto}
                      </Badge>
                    </div>
                    {!esDevolucionTotal(fila.venta) &&
                    Number(fila.venta.devuelto_total ?? 0) > 0 ? (
                      <p className="mt-1 text-xs font-medium text-amber">
                        Devolución parcial ·{" "}
                        {formatMoney(Number(fila.venta.devuelto_total ?? 0))}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-ink-3">
                      Cargada por {nombreVendedor(fila.venta.creado_por)}
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <ProgressBar value={fila.progreso} />
                      <span className="shrink-0 text-micro text-ink-3 tabular">
                        {Math.round(fila.progreso * 100)}%
                      </span>
                    </div>
                    {fila.vencidas > 0 ? (
                      <p className="mt-1.5 text-sm font-medium text-danger tabular">
                        {fila.vencidas === 1
                          ? "1 cuota vencida"
                          : `${fila.vencidas} cuotas vencidas`}
                      </p>
                    ) : null}
                  </div>
                </Link>
                {puedeDevolver(fila) ? (
                  <div className="px-4 pb-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDevolucionPara(fila.venta)}
                      iconLeft={<RotateCcw className="h-4 w-4" />}
                    >
                      Devolver
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>

          {/* Escritorio: tabla */}
          <div className="surface hidden overflow-hidden rounded-[22px] lg:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-paper/60">
                  <th className="eyebrow px-5 py-3 font-semibold" scope="col">
                    Cliente
                  </th>
                  <th className="eyebrow px-5 py-3 font-semibold" scope="col">
                    Venta
                  </th>
                  <th className="eyebrow px-5 py-3 text-right font-semibold" scope="col">
                    Total
                  </th>
                  <th className="eyebrow px-5 py-3 font-semibold" scope="col">
                    Progreso
                  </th>
                  <th className="eyebrow px-5 py-3 font-semibold" scope="col">
                    Estado
                  </th>
                  <th className="px-5 py-3" scope="col">
                    <span className="sr-only">Abrir ficha</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtradas.map((fila) => (
                  <tr
                    key={fila.venta.id}
                    className="ledger-row transition-colors hover:bg-surface-2/60"
                  >
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        <Avatar name={fila.nombreCliente} size={34} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-ink">
                            {fila.nombreCliente}
                          </p>
                          <p className="text-sm text-ink-3 tabular">
                            {fila.saldo > 0
                              ? `Saldo ${formatMoney(fila.saldo)}`
                              : "Sin saldo pendiente"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm text-ink-2 tabular">
                      {formatDateShort(fila.venta.fecha)}
                      <span className="block text-ink-3">
                        {fila.esPrestamo ? "Préstamo · " : ""}
                        {fila.totalCuotas} cuotas · {fila.venta.frecuencia_cuotas}
                      </span>
                      <span className="block text-xs text-ink-3">
                        Cargada por {nombreVendedor(fila.venta.creado_por)}
                      </span>
                    </td>
                    <td className="amount px-5 py-4 text-right text-[1.05rem] text-ink">
                      {formatMoney(fila.totalNeto)}
                      {!esDevolucionTotal(fila.venta) &&
                      Number(fila.venta.devuelto_total ?? 0) > 0 ? (
                        <span className="block text-xs font-medium text-amber">
                          −{formatMoney(Number(fila.venta.devuelto_total ?? 0))}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex w-40 items-center gap-2">
                        <ProgressBar value={fila.progreso} />
                        <span className="shrink-0 text-sm text-ink-3 tabular">
                          {fila.pagadas} de {fila.totalCuotas}
                        </span>
                      </div>
                      {fila.vencidas > 0 ? (
                        <p className="mt-1 text-sm text-danger tabular">
                          {fila.vencidas}{" "}
                          {fila.vencidas === 1 ? "vencida" : "vencidas"}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-4">
                      <Badge tone={fila.estado.tono} stamp>
                        {fila.estado.texto}
                      </Badge>
                    </td>
                    <td className="px-5 py-4 text-right">
                      <Link
                        href={`/clientes/${fila.venta.cliente_id}`}
                        className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-ink focus-ring"
                      >
                        Ver ficha
                        <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                      </Link>
                      {puedeDevolver(fila) ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="mt-1"
                          onClick={() => setDevolucionPara(fila.venta)}
                          iconLeft={<RotateCcw className="h-4 w-4" />}
                        >
                          Devolver
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <DevolverVentaSheet
        open={Boolean(devolucionPara)}
        onClose={() => setDevolucionPara(null)}
        venta={devolucionPara}
        items={devolucionPara?.items ?? []}
      />
    </div>
  );
}
