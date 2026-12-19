"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Download,
  FileJson,
  FileSpreadsheet,
  LogIn,
  MessageSquare,
  Package,
  RefreshCw,
  ShieldCheck,
  Store,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  Banknote,
  Receipt,
  Calculator,
  Minus,
  Plus,
  CheckCircle2,
  LockKeyhole,
  X,
  Sheet as SheetIcon,
  CreditCard,
} from "lucide-react";

import { PageHeader } from "@/components/ui/page-header";
import { SectionHeading } from "@/components/ui/section";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { SinPermiso } from "@/components/auth/SinPermiso";
import { BalanceVault, useBoveda } from "@/components/balance/balance-vault";
import { GastosProveedores } from "@/components/admin/gastos-proveedores";
import { VentasPorLink } from "@/components/admin/ventas-por-link";
import { DevolucionesReporte } from "@/components/admin/devoluciones-reporte";
import { InformeTenencia } from "@/components/admin/informe-tenencia";
import { InteresCatalogo } from "@/components/admin/interes-catalogo";
import { TraficoCatalogo } from "@/components/admin/trafico-catalogo";
import { GestionDuenia } from "@/components/admin/gestion-duenia";
import { CerrarDiaModal } from "@/components/balance/CerrarDiaModal";
import { actualizarNegocio, cambiarMonedaNegocio } from "@/lib/negocioNube";
import { MONEDAS, etiquetaMonedaConCodigo, type Moneda } from "@/lib/monedas";
import { CatalogoPublicoCard } from "@/components/cuenta/CatalogoPublicoCard";
import { LiquidacionesRevendedoras } from "@/components/admin/liquidaciones-revendedoras";
import { EventosAdminPanel } from "@/components/admin/EventosAdminPanel";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Stat } from "@/components/ui/stat";
import { Avatar } from "@/components/ui/avatar";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatSkeleton, ListSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { Sheet } from "@/components/ui/sheet";
import {
  ThemeColorPicker,
  useTheme,
  type TemaPreferencia,
} from "@/components/ui/theme-toggle";
import {
  useAdminMetrics,
  useClientes,
  useSettings,
  useSyncStatus,
} from "@/hooks/useData";
import { useAccesoSuperadmin } from "@/hooks/useUsuarios";
import {
  limpiarColaErroresYRecargar,
} from "@/db/syncEngine";
import { clearLocalData } from "@/db/seedLocalData";
import { sincronizarUnaVez } from "@/lib/backgroundSync";
import { cerrarSesion } from "@/lib/supabase/client";
import {
  exportarClientesExcel,
  exportarCobrosExcel,
  exportarInventarioExcel,
  exportarRespaldoJSON,
  leerRespaldoJSON,
  restaurarRespaldoJSON,
  type RespaldoLocal,
} from "@/lib/exportExcel";
import { DEFAULT_SETTINGS, VARIABLES_PLANTILLA } from "@/lib/constants";
import { formatDateShort, formatDateTime, formatMoney, parseISODate, formatPhone } from "@/lib/format";
import { cerrarCajaLocal, calcularCierreDelDia, obtenerHistorialCierres } from "@/hooks/useData";

const DIAS_CORTOS = ["D", "L", "M", "M", "J", "V", "S"] as const;

type Seccion =
  | "balance"
  | "proveedores"
  | "reportes"
  | "links"
  | "devoluciones"
  | "tenencia"
  | "interes"
  | "trafico"
  | "gestion"
  | "mensajes"
  | "liquidaciones"
  | "cuenta"
  | "eventos";

const SECCIONES: Array<{ value: Seccion; label: string }> = [
  { value: "balance", label: "Balance" },
  { value: "proveedores", label: "Proveedores" },
  { value: "reportes", label: "Reportes" },
  { value: "links", label: "Ventas por link" },
  { value: "devoluciones", label: "Devoluciones" },
  { value: "tenencia", label: "Tenencia revendedoras" },
  { value: "interes", label: "Interés del catálogo" },
  { value: "trafico", label: "Tráfico del catálogo" },
  { value: "gestion", label: "Gestión de la dueña" },
  { value: "mensajes", label: "Mensajes" },
  { value: "liquidaciones", label: "Liquidación Revendedoras" },
  { value: "cuenta", label: "Cuenta" },
  { value: "eventos", label: "Eventos Promocionales" },
];

const OPCIONES_TEMA: Array<{ value: TemaPreferencia; label: string }> = [
  { value: "light", label: "Claro" },
  { value: "dark", label: "Oscuro" },
  { value: "system", label: "Sistema" },
];

function mensajeCorto(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message;
  return "Probá de nuevo en unos segundos.";
}

function textoFecha(valor: unknown): string {
  if (!valor) return "Todavía no sincronizaste";
  const fecha =
    valor instanceof Date
      ? valor
      : typeof valor === "string"
        ? new Date(valor)
        : null;
  if (!fecha || Number.isNaN(fecha.getTime())) return "Todavía no sincronizaste";
  return formatDateTime(fecha.toISOString());
}


function AdminContenido({ negocioId }: { negocioId: string | null }) {
  const [seccion, setSeccion] = useState<Seccion>("balance");
  const [mostrarCerrarDia, setMostrarCerrarDia] = useState(false);
  const boveda = useBoveda();

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        eyebrow="Administración"
        title="Balance y ajustes"
        subtitle="Las cuentas del negocio, los reportes y la configuración del dispositivo."
      />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Segmented
          value={seccion}
          onChange={(valor) => setSeccion(valor as Seccion)}
          options={SECCIONES}
          className="w-full xl:w-auto"
          ariaLabel="Secciones de administración"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/equipo"
            className={buttonVariants({ variant: "outline", size: "md" })}
          >
            <Users className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Mi equipo
          </Link>
          <Link
            href="/suscripcion"
            className={buttonVariants({ variant: "outline", size: "md" })}
          >
            <CreditCard className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Mi suscripción
          </Link>
          {boveda ? (
            <Button
              variant="outline"
              onClick={() => boveda.bloquear("manual")}
              title={`La bóveda se bloquea sola en ${boveda.minutos} min`}
              className="gap-2 min-h-10"
            >
              <LockKeyhole className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Bloquear ahora
            </Button>
          ) : null}
          <Button
            onClick={() => setMostrarCerrarDia(true)}
            variant="primary"
            className="gap-2 min-h-10"
          >
            <Calculator className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Cerrar Día
          </Button>
        </div>
      </div>

      {/* El Balance queda montado al cambiar de pestaña: volver es instantáneo
          y no se repite el escaneo de IndexedDB. */}
      <div
        className={seccion === "balance" ? "contents" : "hidden"}
        aria-hidden={seccion !== "balance"}
      >
        <SeccionBalance />
      </div>
      {seccion === "proveedores" ? <GastosProveedores /> : null}
      {seccion === "reportes" ? <SeccionReportes /> : null}
      {seccion === "links" ? <VentasPorLink /> : null}
      {seccion === "devoluciones" ? <DevolucionesReporte /> : null}
      {seccion === "tenencia" ? <InformeTenencia /> : null}
      {seccion === "interes" ? <InteresCatalogo /> : null}
      {seccion === "trafico" ? <TraficoCatalogo /> : null}
      {seccion === "gestion" ? <GestionDuenia /> : null}
      {seccion === "mensajes" ? <SeccionMensajes /> : null}
      {seccion === "liquidaciones" ? <LiquidacionesRevendedoras /> : null}
      {seccion === "cuenta" ? <SeccionCuenta /> : null}
      {seccion === "eventos" ? <EventosAdminPanel negocioId={negocioId} /> : null}
      
      {/* Modal Cerrar Día */}
      <CerrarDiaModal 
        open={mostrarCerrarDia} 
        onClose={() => setMostrarCerrarDia(false)}
      />
    </div>
  );
}

/* ==========================================================================
 * Balance
 * ======================================================================== */

function SeccionBalance() {
  const { metrics, isLoading } = useAdminMetrics();
  const { clientes } = useClientes();

  const topDeudores = useMemo(
    () =>
      [...clientes]
        .filter((cliente) => (cliente.total_deuda ?? 0) > 0.01)
        .sort((a, b) => (b.total_deuda ?? 0) - (a.total_deuda ?? 0))
        .slice(0, 5),
    [clientes],
  );

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatSkeleton />
          <StatSkeleton />
          <StatSkeleton />
          <StatSkeleton />
        </div>
        <ListSkeleton rows={4} />
      </div>
    );
  }

  const variacionMes =
    metrics.cobradoMesAnterior > 0
      ? Math.round(
          ((metrics.cobradoMes - metrics.cobradoMesAnterior) /
            metrics.cobradoMesAnterior) *
            100,
        )
      : null;

  const maxPrevision = Math.max(
    1,
    ...metrics.prevision.map((dia) => dia.monto),
  );

  const previsionVacia = metrics.prevision.every((dia) => dia.monto <= 0);

  // Morosidad de cartera (monto vencido / cartera), que es lo que dice el texto.
  const morosidadMontoPct =
    metrics.carteraTotal > 0
      ? Math.round((metrics.vencidoTotal / metrics.carteraTotal) * 100)
      : 0;

  const tonoMorosidad =
    morosidadMontoPct > 25
      ? "bg-danger"
      : morosidadMontoPct > 10
        ? "bg-amber"
        : "bg-accent";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Card>
          <div className="p-4 md:p-5">
            <Stat
              label="Cobrado hoy"
              value={formatMoney(metrics.cobradoHoy)}
              hint="Pagos registrados en el día"
              icon={Wallet}
              tone="accent"
            />
          </div>
        </Card>
        <Card>
          <div className="p-4 md:p-5">
            <Stat
              label="Cobrado este mes"
              value={formatMoney(metrics.cobradoMes)}
              hint={
                variacionMes === null
                  ? `Mes anterior: ${formatMoney(metrics.cobradoMesAnterior)}`
                  : `${variacionMes >= 0 ? "+" : ""}${variacionMes}% contra el mes anterior`
              }
              icon={
                variacionMes !== null && variacionMes < 0 ? TrendingDown : TrendingUp
              }
            />
          </div>
        </Card>
        <Card>
          <div className="p-4 md:p-5">
            <Stat
              label="Cartera por cobrar"
              value={formatMoney(metrics.carteraTotal)}
              hint={`${metrics.totalClientes} clientes en la libreta`}
              icon={Users}
            />
          </div>
        </Card>
        <Card>
          <div className="p-4 md:p-5">
            <Stat
              label="Vencido"
              value={formatMoney(metrics.vencidoTotal)}
              hint={`${metrics.clientesConAtraso} ${
                metrics.clientesConAtraso === 1
                  ? "cliente con atraso"
                  : "clientes con atraso"
              }`}
              icon={AlertTriangle}
              tone="danger"
            />
          </div>
        </Card>
      </div>

      {/* Fase 47: egresos y utilidad real del mes (cobrado − egresos). */}
      <div className="grid grid-cols-2 gap-3">
        <Card>
          <div className="p-4 md:p-5">
            <Stat
              label="Egresos del mes"
              value={formatMoney(metrics.egresosMes)}
              hint={
                metrics.egresosHoy > 0
                  ? `Hoy: ${formatMoney(metrics.egresosHoy)}`
                  : "Pagos a proveedores"
              }
              icon={Receipt}
              tone="danger"
            />
          </div>
        </Card>
        <Card>
          <div className="p-4 md:p-5">
            <Stat
              label="Utilidad del mes"
              value={formatMoney(metrics.utilidadMes)}
              hint="Cobrado del mes − egresos del mes"
              icon={Banknote}
              tone={metrics.utilidadMes < 0 ? "danger" : "accent"}
            />
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">

        <Card>
          <div className="p-4 md:p-5 space-y-3">
            <SectionHeading
              title="Morosidad"
              hint="Parte de la cartera que ya venció"
              action={
                <Badge tone={morosidadMontoPct > 25 ? "danger" : "neutral"}>
                  <span className="tabular">{morosidadMontoPct}%</span>
                </Badge>
              }
            />
            <div
              className="h-2 w-full overflow-hidden rounded-sm bg-surface-2"
              role="img"
              aria-label={`Morosidad del ${morosidadMontoPct}%`}
            >
              <div
                className={`h-full rounded-sm ${tonoMorosidad}`}
                style={{
                  width: `${Math.min(100, Math.max(morosidadMontoPct, 2))}%`,
                }}
              />
            </div>
            <p className="text-sm text-ink-2 tabular">
              {metrics.clientesConAtraso} de {metrics.totalClientes}{" "}
              {metrics.totalClientes === 1 ? "cliente" : "clientes"}{" "}
              {metrics.clientesConAtraso === 1 ? "tiene" : "tienen"} cuotas
              vencidas
              {metrics.totalClientes > 0
                ? ` · ${metrics.totalClientes - metrics.clientesConAtraso} sin atrasos`
                : ""}
              .
            </p>
          </div>
        </Card>

        <Card>
          <div className="p-4 md:p-5 space-y-3">
            <SectionHeading
              title="Previsión de 7 días"
              hint="Cuotas que vencen, según el cronograma"
            />
            <div className="flex items-end gap-1.5 sm:gap-2">
              {metrics.prevision.map((dia) => {
                const alto =
                  dia.monto > 0
                    ? Math.max(6, Math.round((dia.monto / maxPrevision) * 100))
                    : 2;
                const fechaDia = parseISODate(dia.fecha);
                const diaCorto = `${DIAS_CORTOS[fechaDia.getDay()]} ${fechaDia.getDate()}`;
                return (
                  <div
                    key={dia.fecha}
                    className="flex min-w-0 flex-1 flex-col items-center gap-1.5"
                  >
                    <span className="text-micro text-ink-3 tabular">
                      {dia.monto > 0 ? formatMoney(dia.monto, { compact: true }) : "—"}
                    </span>
                    <div className="flex h-20 w-full items-end sm:h-24">
                      <div
                        className={`w-full rounded-t-sm ${
                          dia.esHoy
                            ? "bg-accent"
                            : dia.monto > 0
                              ? "bg-accent/35"
                              : "bg-line"
                        }`}
                        style={{ height: `${alto}%` }}
                      />
                    </div>
                    <span
                      className={`eyebrow w-full truncate text-center text-[9px] sm:hidden ${
                        dia.esHoy ? "text-accent" : ""
                      }`}
                    >
                      {dia.esHoy ? "Hoy" : diaCorto}
                    </span>
                    <span
                      className={`eyebrow hidden w-full truncate text-center sm:block ${
                        dia.esHoy ? "text-accent" : ""
                      }`}
                    >
                      {dia.label}
                    </span>
                    <span className="sr-only">
                      {`${dia.label}: ${formatMoney(dia.monto)} en ${dia.cuotas} ${
                        dia.cuotas === 1 ? "cuota" : "cuotas"
                      }`}
                    </span>
                  </div>
                );
              })}
            </div>
            {previsionVacia ? (
              <p className="text-sm text-ink-3">
                No hay cuotas programadas para los próximos siete días.
              </p>
            ) : null}
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card>
          <div className="p-4 md:p-5 space-y-2">
            <SectionHeading
              title="Top 5 deudores"
              hint="A quién conviene visitar primero"
              action={
                topDeudores.length > 0 ? (
                  <Link href="/clientes" className="text-sm font-semibold text-accent hover:text-accent-ink focus-ring">
                    Ver todas
                  </Link>
                ) : null
              }
            />
            {topDeudores.length === 0 ? (
              <p className="py-3 text-sm text-ink-3">
                Nadie tiene deuda pendiente en este momento.
              </p>
            ) : (
              <ul className="-mx-1">
                {topDeudores.map((cliente) => (
                  <li key={cliente.id} className="ledger-row">
                    <Link
                      href={`/clientes/${cliente.id}`}
                      className="flex items-center gap-3 px-1 py-2.5 focus-ring"
                    >
                      <Avatar name={cliente.nombre} size={32} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">
                          {cliente.nombre}
                        </p>
                        <p className="text-sm text-ink-3 tabular">
                          {(cliente.cuotas_atrasadas ?? 0) > 0
                            ? `${cliente.cuotas_atrasadas} ${
                                cliente.cuotas_atrasadas === 1
                                  ? "cuota vencida"
                                  : "cuotas vencidas"
                              }`
                            : cliente.fecha_proxima_cuota
                              ? `Próxima: ${formatDateShort(cliente.fecha_proxima_cuota)}`
                              : "Sin saldo pendiente"}
                        </p>
                      </div>
                      <span className="amount text-[1.05rem] text-ink">
                        {formatMoney(cliente.total_deuda ?? 0)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card>
          <div className="p-4 md:p-5 space-y-3">
            <SectionHeading title="Inventario" hint="Lo que hay en stock" />
            <dl className="space-y-2 text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-3">Costo del stock</dt>
                <dd className="font-semibold text-ink tabular">
                  {formatMoney(metrics.valorCostoInventario)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-3">Valor a la venta</dt>
                <dd className="font-semibold text-ink tabular">
                  {formatMoney(metrics.valorVentaInventario)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-3">Ganancia proyectada</dt>
                <dd className="font-semibold text-accent tabular">
                  {formatMoney(metrics.gananciaProyectada)}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-ink-3">Unidades</dt>
                <dd className="font-semibold text-ink tabular">
                  {metrics.unidadesStock}
                </dd>
              </div>
            </dl>
            <Link
              href="/productos"
              className="inline-flex items-center gap-1 text-sm font-semibold text-accent hover:text-accent-ink focus-ring"
            >
              <Package className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Ir al catálogo
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

/* ==========================================================================
 * Reportes
 * ======================================================================== */

function SeccionReportes() {
  const { toast } = useToast();
  const inputRespaldo = useRef<HTMLInputElement>(null);

  const [descargando, setDescargando] = useState<string | null>(null);
  const [ultimoArchivo, setUltimoArchivo] = useState<string | null>(null);
  const [restaurando, setRestaurando] = useState(false);
  const [pendiente, setPendiente] = useState<{
    respaldo: RespaldoLocal;
    nombre: string;
    tablas: number;
    registros: number;
  } | null>(null);

  const descargar = async (tipo: "clientes" | "cobros" | "inventario") => {
    setDescargando(tipo);
    try {
      const nombre =
        tipo === "clientes"
          ? await exportarClientesExcel()
          : tipo === "cobros"
            ? await exportarCobrosExcel()
            : await exportarInventarioExcel();

      setUltimoArchivo(nombre);
      toast({
        title: "Planilla descargada",
        description: nombre,
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "No pudimos generar la planilla",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setDescargando(null);
    }
  };

  const respaldar = async () => {
    setDescargando("respaldo");
    try {
      const nombre = await exportarRespaldoJSON();
      setUltimoArchivo(nombre);
      toast({
        title: "Respaldo descargado",
        description: nombre,
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "No pudimos crear el respaldo",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setDescargando(null);
    }
  };

  const elegirRespaldo = async (evento: ChangeEvent<HTMLInputElement>) => {
    const archivo = evento.target.files?.[0];
    evento.target.value = "";
    if (!archivo) return;

    try {
      const respaldo = await leerRespaldoJSON(archivo);
      const tablas = Object.keys(respaldo.tablas).length;
      const registros = Object.values(respaldo.tablas).reduce(
        (total, filas) => total + (Array.isArray(filas) ? filas.length : 0),
        0,
      );
      setPendiente({ respaldo, nombre: archivo.name, tablas, registros });
    } catch (error) {
      toast({
        title: "Ese archivo no se puede usar",
        description: mensajeCorto(error),
        tone: "error",
      });
    }
  };

  const restaurar = async () => {
    if (!pendiente) return;
    setRestaurando(true);
    try {
      const resultado = await restaurarRespaldoJSON(pendiente.respaldo, {
        reemplazar: true,
      });
      toast({
        title: "Respaldo restaurado",
        description: `${resultado.registros} registros en ${resultado.tablas} tablas.`,
        tone: "success",
      });
      setPendiente(null);
    } catch (error) {
      toast({
        title: "No pudimos restaurar el respaldo",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setRestaurando(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Planillas para Excel"
            hint="Se descargan como CSV, listas para abrir en Excel o Google Sheets."
          />

          <ul className="divide-y divide-line rounded-md border border-line">
            <li className="flex flex-wrap items-center gap-3 px-3 py-3">
              <Users
                className="h-5 w-5 shrink-0 text-ink-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">Clientes y deudas</p>
                <p className="text-sm text-ink-3">
                  Nombre, teléfono, dirección, saldo y situación de cada cliente.
                </p>
              </div>
              <Button
                variant="outline"
                loading={descargando === "clientes"}
                onClick={() => descargar("clientes")}
                className="gap-2"
              >
                <Download className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Descargar
              </Button>
            </li>

            <li className="flex flex-wrap items-center gap-3 px-3 py-3">
              <FileSpreadsheet
                className="h-5 w-5 shrink-0 text-ink-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">Cobros realizados</p>
                <p className="text-sm text-ink-3">
                  Fecha, cliente, cuota, monto y método de cada pago registrado.
                </p>
              </div>
              <Button
                variant="outline"
                loading={descargando === "cobros"}
                onClick={() => descargar("cobros")}
                className="gap-2"
              >
                <Download className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Descargar
              </Button>
            </li>

            <li className="flex flex-wrap items-center gap-3 px-3 py-3">
              <Package
                className="h-5 w-5 shrink-0 text-ink-3"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">Inventario y stock</p>
                <p className="text-sm text-ink-3">
                  Costo, precio, margen, stock y unidades vendidas por producto.
                </p>
              </div>
              <Button
                variant="outline"
                loading={descargando === "inventario"}
                onClick={() => descargar("inventario")}
                className="gap-2"
              >
                <Download className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Descargar
              </Button>
            </li>
          </ul>

          {ultimoArchivo ? (
            <p className="text-sm text-ink-3">
              Último archivo descargado:{" "}
              <span className="font-medium text-ink-2">{ultimoArchivo}</span>
            </p>
          ) : null}
        </div>
      </Card>

      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Respaldo completo"
            hint="Todo lo que hay en el dispositivo, en un solo archivo JSON."
          />

          <p className="text-sm text-ink-2">
            Sirve para mudar los datos a otro teléfono o para guardar una copia antes
            de un cambio importante. El respaldo incluye clientes, productos, ventas,
            cuotas, pagos y la configuración del negocio.
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={respaldar}
              loading={descargando === "respaldo"}
              className="gap-2"
            >
              <FileJson className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Descargar respaldo
            </Button>

            <Button
              variant="outline"
              onClick={() => inputRespaldo.current?.click()}
              className="gap-2"
            >
              <Upload className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Restaurar respaldo
            </Button>

            <input
              ref={inputRespaldo}
              type="file"
              accept="application/json,.json"
              onChange={elegirRespaldo}
              className="sr-only"
              aria-label="Elegir archivo de respaldo"
            />
          </div>

          <p className="flex items-start gap-2 rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber"
              strokeWidth={2}
              aria-hidden="true"
            />
            Restaurar un respaldo reemplaza los datos actuales del dispositivo.
          </p>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(pendiente)}
        title="¿Restaurar este respaldo?"
        description={
          pendiente
            ? `${pendiente.nombre} · ${pendiente.registros} registros en ${pendiente.tablas} tablas. Se reemplazan los datos actuales de este dispositivo.`
            : ""
        }
        confirmLabel="Restaurar"
        cancelLabel="Cancelar"
        tone="danger"
        loading={restaurando}
        onConfirm={restaurar}
        onClose={() => {
          if (!restaurando) setPendiente(null);
        }}
      />
    </div>
  );
}

/* ==========================================================================
 * Mensajes
 * ======================================================================== */

function previsualizar(plantilla: string, negocio: string): string {
  const valores: Record<string, string> = {
    nombre: "María González",
    producto: "Vestido floreado",
    monto: formatMoney(18500),
    cuota: "2 de 4",
    fecha: "11 nov",
    negocio: negocio || "Mi negocio",
  };

  return plantilla.replace(
    /\{(nombre|producto|monto|cuota|fecha|negocio)\}/g,
    (coincidencia: string, clave: string) => valores[clave] ?? coincidencia,
  );
}

function SeccionMensajes() {
  const { settings, updateSettings, isLoading } = useSettings();
  const { toast } = useToast();

  const [plantillaHoy, setPlantillaHoy] = useState(settings.plantillaHoy);
  const [plantillaVencida, setPlantillaVencida] = useState(settings.plantillaVencida);
  const [campoActivo, setCampoActivo] = useState<"hoy" | "vencida">("hoy");
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (isLoading) return;
    setPlantillaHoy(settings.plantillaHoy);
    setPlantillaVencida(settings.plantillaVencida);
  }, [isLoading, settings.plantillaHoy, settings.plantillaVencida]);

  const agregarVariable = (token: string) => {
    if (campoActivo === "hoy") {
      setPlantillaHoy((texto) => `${texto}${texto.endsWith(" ") ? "" : " "}${token}`);
    } else {
      setPlantillaVencida((texto) => `${texto}${texto.endsWith(" ") ? "" : " "}${token}`);
    }
  };

  const guardar = async () => {
    setGuardando(true);
    try {
      await updateSettings({ plantillaHoy, plantillaVencida });
      toast({
        title: "Plantillas guardadas",
        description: "Se van a usar al recordar cuotas por WhatsApp.",
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "No pudimos guardar las plantillas",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setGuardando(false);
    }
  };

  const restaurarSugeridas = () => {
    setPlantillaHoy(DEFAULT_SETTINGS.plantillaHoy);
    setPlantillaVencida(DEFAULT_SETTINGS.plantillaVencida);
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Plantillas de WhatsApp"
            hint="El texto que se propone al recordar una cuota."
          />

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Insertar variable en la plantilla"
          >
            {VARIABLES_PLANTILLA.map((variable) => (
              <button
                key={variable.clave}
                type="button"
                onClick={() => agregarVariable(variable.clave)}
                title={variable.descripcion}
                className="focus-ring rounded-sm border border-line bg-surface px-2 py-1 text-sm font-semibold text-accent transition-colors hover:bg-accent-soft"
              >
                {variable.clave}
              </button>
            ))}
            <span className="text-sm text-ink-3">
              Se insertan en la plantilla activa
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <Field
                label="Recordatorio del día"
                htmlFor="plantilla-hoy"
                hint="Se usa cuando la cuota vence hoy."
              >
                <Textarea
                  id="plantilla-hoy"
                  rows={4}
                  value={plantillaHoy}
                  onChange={(evento) => setPlantillaHoy(evento.target.value)}
                  placeholder="Hola {nombre}, te recuerdo la cuota {cuota} de {totalCuotas} por {monto}. Vence {fecha}."
                  disabled={isLoading}
                  className="font-mono text-sm"
                />
              </Field>
            </div>
            <div className="space-y-3">
              <Field
                label="Recordatorio de cuota vencida"
                htmlFor="plantilla-vencida"
                hint="Se usa cuando la cuota ya venció."
              >
                <Textarea
                  id="plantilla-vencida"
                  rows={4}
                  value={plantillaVencida}
                  onChange={(evento) => setPlantillaVencida(evento.target.value)}
                  placeholder="Hola {nombre}, tu cuota {cuota} de {totalCuotas} por {monto} venció el {fecha}. Por favor avisanos cuando puedas pagar. ¡Gracias!"
                  disabled={isLoading}
                  className="font-mono text-sm"
                />
              </Field>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button onClick={guardar} loading={guardando} className="gap-2">
              <MessageSquare className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Guardar plantillas
            </Button>
            <Button variant="ghost" onClick={restaurarSugeridas} disabled={guardando}>
              Volver a las sugeridas
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

/* ==========================================================================
 * Cuenta
 * ======================================================================== */

function SeccionCuenta() {
  const { settings, updateSettings, isLoading } = useSettings();
  const { theme, setTheme } = useTheme();
  const sync = useSyncStatus();
  const { toast } = useToast();
  const accesoSuperadmin = useAccesoSuperadmin();
  const { negocio, refrescar } = useAcceso();

  const [negocioNombre, setNegocioNombre] = useState(settings.negocioNombre);
  const [negocioTelefono, setNegocioTelefono] = useState(settings.negocioTelefono);
  const [moneda, setMoneda] = useState<Moneda>(negocio.moneda);
  const [guardando, setGuardando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [limpiandoCola, setLimpiandoCola] = useState(false);
  /** Fase 49: limpiar la cola descarta cambios; pedir confirmación explícita. */
  const [confirmarLimpiarCola, setConfirmarLimpiarCola] = useState(false);
  const [cerrandoSesion, setCerrandoSesion] = useState(false);
  const [confirmandoBorrado, setConfirmandoBorrado] = useState(false);
  const [textoBorrado, setTextoBorrado] = useState("");
  const [borrandoLocal, setBorrandoLocal] = useState(false);

  useEffect(() => {
    if (isLoading) return;
    setNegocioNombre(negocio.nombre ?? settings.negocioNombre);
    setNegocioTelefono(negocio.telefono ?? settings.negocioTelefono);
    setMoneda(negocio.moneda);
  }, [
    isLoading,
    settings.negocioNombre,
    settings.negocioTelefono,
    negocio.nombre,
    negocio.telefono,
    negocio.moneda,
  ]);

  const guardarNegocio = async () => {
    setGuardando(true);
    try {
      // La identidad vive en `negocios` (Fase 5): la ven cabecera y tickets.
      const resultado = await actualizarNegocio({
        nombre: negocioNombre.trim() || "GADU Control",
        telefono: negocioTelefono.trim(),
      });
      if (!resultado.ok) {
        toast({
          title: "No pudimos guardar los datos del negocio",
          description:
            resultado.motivo === "sin_sql"
              ? "Falta aplicar la Fase 5 en Supabase (supabase/sql/fase5-identidad-negocio.sql)."
              : resultado.error ?? "Revisá la conexión y probá de nuevo.",
          tone: "error",
        });
        return;
      }

      await updateSettings({ negocioNombre, negocioTelefono });

      // Fase 85: la moneda se cambia aparte (se bloquea si ya hay ventas).
      if (moneda !== negocio.moneda) {
        const monedaRes = await cambiarMonedaNegocio(moneda);
        if (!monedaRes.ok) {
          toast({
            title: "No pudimos cambiar la moneda",
            description:
              monedaRes.motivo === "sin_sql"
                ? "Falta aplicar la Fase 85 (moneda del negocio) en Supabase."
                : monedaRes.error ?? "Probá de nuevo en unos segundos.",
            tone: "error",
          });
          return;
        }
      }

      await refrescar();
      toast({
        title: "Datos del negocio guardados",
        description: "Se usan en la cabecera, los recibos y los mensajes.",
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "No pudimos guardar los datos",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setGuardando(false);
    }
  };

  const sincronizar = async () => {
    setSincronizando(true);
    try {
      const resultado = await sincronizarUnaVez({ force: true });
      const conError = resultado.failedCount > 0 || !resultado.pullOk;

      toast({
        title: conError ? "Sincronización incompleta" : "Sincronización terminada",
        description:
          resultado.failedCount > 0 && resultado.lastError
            ? `${resultado.failedCount} con error: ${resultado.lastError}`
            : `${resultado.successCount} ${
                resultado.successCount === 1
                  ? "operación subida"
                  : "operaciones subidas"
              }${resultado.pullOk ? " · datos actualizados" : " · no se pudieron bajar los últimos datos de la nube"}.`,
        tone: conError ? "error" : "success",
      });
    } catch (error) {
      toast({
        title: "No pudimos sincronizar",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setSincronizando(false);
    }
  };

  const limpiarCola = async () => {
    setLimpiandoCola(true);
    try {
      const resultado = await limpiarColaErroresYRecargar();
      toast({
        title: "Cola de errores limpiada",
        description: `${resultado.eliminados} cambio(s) fallido(s) eliminado(s). ${
          resultado.pullOk ? "Datos recargados desde Supabase." : "No se pudo recargar desde Supabase."
        }`,
        tone: resultado.pullOk ? "success" : "error",
      });
    } catch (error) {
      toast({
        title: "No pudimos limpiar la cola",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setLimpiandoCola(false);
    }
  };

  const borrarDatosLocales = async () => {
    // Doble guarda: aunque el botón se habilite por error, la función no corre
    // si no se escribió la palabra exacta.
    if (textoBorrado.trim().toUpperCase() !== "BORRAR") {
      toast({
        title: "Falta la confirmación",
        description: 'Escribí la palabra BORRAR para continuar.',
        tone: "error",
      });
      return;
    }

    setBorrandoLocal(true);
    try {
      await clearLocalData();
      toast({
        title: "Datos del dispositivo borrados",
        description:
          "La libreta local quedó en cero. La copia en Supabase no se tocó.",
        tone: "success",
      });
      setConfirmandoBorrado(false);
      setTextoBorrado("");
      // Recargamos para que todas las pantallas vuelvan a leer la base vacía.
      setTimeout(() => window.location.reload(), 500);
    } catch (error) {
      toast({
        title: "No pudimos borrar los datos",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setBorrandoLocal(false);
    }
  };

  const salir = async () => {
    setCerrandoSesion(true);
    try {
      await cerrarSesion();
      toast({
        title: "Sesión cerrada",
        description: "Los datos siguen disponibles en este dispositivo.",
        tone: "success",
      });
    } catch (error) {
      toast({
        title: "No pudimos cerrar la sesión",
        description: mensajeCorto(error),
        tone: "error",
      });
    } finally {
      setCerrandoSesion(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Datos del negocio"
            hint="Aparecen en los recibos y en los mensajes a las clientas."
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nombre del negocio" htmlFor="negocio-nombre">
              <Input
                id="negocio-nombre"
                value={negocioNombre}
                onChange={(evento) => setNegocioNombre(evento.target.value)}
                placeholder="Ej. GADU Control"
                autoComplete="organization"
              />
            </Field>

            <Field
              label="WhatsApp del negocio"
              htmlFor="negocio-telefono"
              hint="Con o sin código de área."
            >
              <Input
                id="negocio-telefono"
                value={negocioTelefono}
                onChange={(evento) => setNegocioTelefono(evento.target.value)}
                placeholder="11 2345 6789"
                inputMode="tel"
                autoComplete="tel"
              />
            </Field>

            <Field
              label="Moneda del negocio"
              htmlFor="negocio-moneda"
              hint="Sólo formato: no convierte importes. Si ya hay ventas, queda fija."
            >
              <select
                id="negocio-moneda"
                value={moneda}
                onChange={(evento) => setMoneda(evento.target.value as Moneda)}
                className="focus-ring h-11 w-full appearance-none rounded-md border border-line bg-surface px-3 text-body text-ink transition-colors hover:border-line-strong"
              >
                {MONEDAS.map((codigo) => (
                  <option key={codigo} value={codigo}>
                    {etiquetaMonedaConCodigo(codigo)}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Button onClick={guardarNegocio} loading={guardando} className="gap-2">
            <Store className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Guardar datos
          </Button>
        </div>
      </Card>

      <CatalogoPublicoCard />

      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Apariencia"
            hint="El tema se aplica a toda la app y a los comprobantes."
          />
          <Segmented
            value={theme}
            onChange={(valor) => setTheme(valor as TemaPreferencia)}
            options={OPCIONES_TEMA}
          />

          <div className="space-y-2 pt-1">
            <p className="text-sm font-medium text-ink">Tema global</p>
            <ThemeColorPicker />
            <p className="text-xs text-ink-2">
              Cinco temas (Libreta, Noir, Tinta, Rosé y Bosque) con versión de
              día y de noche. No modifica tus datos.
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Nube y sincronización"
            hint="Tu cuenta de Google guarda la libreta y la abre en otros equipos."
          />

          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={sync.configured ? "accent" : "neutral"}>
              {sync.configured ? "Supabase configurado" : "Solo modo local"}
            </Badge>
            <Badge tone={sync.authenticated ? "accent" : "neutral"}>
              {sync.authenticated ? "Sesión activa" : "Sin sesión"}
            </Badge>
            <Badge tone={sync.online ? "accent" : "neutral"}>
              {sync.online ? "Con conexión" : "Sin conexión"}
            </Badge>
          </div>

          <dl className="space-y-2 text-sm">
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-3">Última sincronización</dt>
              <dd className="font-medium text-ink-2">
                {textoFecha(sync.lastSyncedAt)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <dt className="text-ink-3">Operaciones pendientes</dt>
              <dd className="font-medium text-ink-2 tabular">
                {sync.configured ? (
                  <>
                    {sync.pendingCount}
                    {sync.waitingCount > 0
                      ? ` · ${sync.waitingCount} esperando la venta`
                      : ""}
                    {sync.failedCount > 0
                      ? ` · ${sync.failedCount} con error`
                      : ""}
                  </>
                ) : (
                  "Modo local"
                )}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={sincronizar}
              loading={sincronizando}
              disabled={!sync.configured || !sync.authenticated}
              className="gap-2"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Sincronizar ahora
            </Button>

            <Link href="/cuenta" className={buttonVariants({ variant: "outline" })}>
              <LogIn className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
              Ir a mi cuenta
            </Link>

            {sync.failedCount > 0 ? (
              <Button
                variant="danger"
                onClick={() => setConfirmarLimpiarCola(true)}
                loading={limpiandoCola}
                className="gap-2"
              >
                <AlertTriangle className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Limpiar cola de errores
              </Button>
            ) : null}

            {sync.authenticated ? (
              <Button
                variant="ghost"
                onClick={salir}
                loading={cerrandoSesion}
                className="gap-2 text-danger"
              >
                <ShieldCheck className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                Cerrar sesión
              </Button>
            ) : null}
          </div>

          {!sync.configured ? (
            <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
              Esta instalación no tiene Supabase configurado, así que no se puede
              iniciar sesión con Google. Revisá las variables de entorno.
            </p>
          ) : !sync.authenticated ? (
            <p className="rounded-md border border-line bg-surface-2/60 px-3 py-2 text-sm text-ink-2">
              Iniciá sesión con Google para sincronizar. Mientras tanto, los datos
              siguen guardados en este dispositivo.
            </p>
          ) : null}
        </div>
      </Card>

      <ConfirmDialog
        open={confirmarLimpiarCola}
        title="¿Limpiar la cola de errores?"
        description={`Se van a descartar ${sync.failedCount} cambio${
          sync.failedCount === 1 ? "" : "s"
        } que no se pudieron subir.`}
        confirmLabel="Limpiar cola"
        cancelLabel="Cancelar"
        tone="danger"
        loading={limpiandoCola}
        onConfirm={() => {
          setConfirmarLimpiarCola(false);
          void limpiarCola();
        }}
        onClose={() => {
          if (!limpiandoCola) setConfirmarLimpiarCola(false);
        }}
      >
        <div className="space-y-3 text-sm text-ink-2">
          <p>
            Estos cambios <strong className="text-ink">no se suben</strong> a la
            nube y quedan solo en este dispositivo hasta que se vuelvan a cargar.
          </p>
          <p>
            Si alguna cuota de esos cambios no existe en Supabase, la próxima
            sincronización también la <strong className="text-ink">borra de este
            dispositivo</strong>, porque deja de estar protegida por la cola.
          </p>
          <p className="text-xs text-ink-3">
            Probá primero con «Sincronizar ahora»: la cola se ordena y los cambios
            se corrigen solos antes de recurrir a limpiarla.
          </p>
        </div>
      </ConfirmDialog>

      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Superadmin"
            hint="Cuentas, apps, roles y verificación de todos los módulos."
          />

          {accesoSuperadmin.esSuperadmin ? (
            <>
              <p className="text-sm text-ink-2">
                Creá apps y cuentas, asigná roles y corré un chequeo funcional de la
                libreta (clientes, catálogo, ventas, cobros, cierre de caja y recibos).
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/superadmin" className={buttonVariants({ variant: "outline" })}>
                  <Users className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Abrir panel superadmin
                </Link>
                <Badge tone="accent">
                  {accesoSuperadmin.fuente === "nube" ? "Nube" : "Local"}
                </Badge>
              </div>
            </>
          ) : accesoSuperadmin.esSuperadmin === undefined ? (
            <p className="text-sm text-ink-2">Verificando tu acceso al panel…</p>
          ) : (
            <>
              <p className="text-sm text-ink-2">
                Tu cuenta no figura como superadmin. El panel de cuentas y roles
                sigue disponible: ahí podés ver el estado de tu rol y recuperar el
                acceso con el SQL o el script de reparación.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/superadmin" className={buttonVariants({ variant: "outline" })}>
                  <Users className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
                  Ver acceso al panel
                </Link>
                <Badge tone="neutral">
                  Rol: {accesoSuperadmin.rol ?? "sin asignar"}
                </Badge>
              </div>
            </>
          )}
        </div>
      </Card>

      <Card>
        <div className="p-4 md:p-5 space-y-4">
          <SectionHeading
            title="Datos de este dispositivo"
            hint="Limpiar la libreta local sin tocar la nube."
          />
          <p className="text-sm text-ink-2">
            Borra clientes, productos, ventas, cuotas, pagos y la cola de
            sincronización de este navegador. La copia en Supabase no se toca.
          </p>
          <Button
            variant="danger"
            onClick={() => setConfirmandoBorrado(true)}
            className="gap-2"
          >
            <AlertTriangle className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            Borrar datos locales
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmandoBorrado}
        title="¿Borrar los datos de este dispositivo?"
        description="Esto deja la libreta local en cero. No borra la copia en Supabase. No se puede deshacer."
        confirmLabel="Sí, borrar todo"
        cancelLabel="Cancelar"
        tone="danger"
        loading={borrandoLocal}
        confirmDisabled={textoBorrado.trim().toUpperCase() !== "BORRAR"}
        onConfirm={borrarDatosLocales}
        onClose={() => {
          if (!borrandoLocal) {
            setConfirmandoBorrado(false);
            setTextoBorrado("");
          }
        }}
      >
        <div className="space-y-3">
          <div className="rounded-md border border-danger/30 bg-danger-soft/40 px-3 py-2 text-sm text-ink">
            <p className="font-semibold text-danger">Confirmación obligatoria</p>
            <p className="mt-1 text-ink-2">
              Escribí <strong className="font-mono">BORRAR</strong> para habilitar
              el botón rojo. Después no hay forma de recuperar estos datos desde
              este dispositivo.
            </p>
          </div>

          <Field label="Escribí BORRAR" htmlFor="confirmar-borrado">
            <Input
              id="confirmar-borrado"
              value={textoBorrado}
              onChange={(evento) => setTextoBorrado(evento.target.value)}
              placeholder="BORRAR"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </Field>
        </div>
      </ConfirmDialog>
    </div>
  );
}

/**
 * Guard de `/admin` (Balance y ajustes).
 *
 * El balance, la caja y la contabilidad son solo de la dueña. El hook se llama
 * en este componente chico, antes de cualquier return, y recién después se
 * monta `AdminContenido` (que tiene decenas de hooks propios y no puede quedar
 * detrás de un return condicional).
 */
export default function AdminPage() {
  const acceso = useAcceso();
  const negocioId = acceso.negocioId;

  // Mientras se resuelve el rol no negamos: mostramos carga. Si no, la dueña
  // vería "sin permiso" durante el primer instante de cada apertura.
  if (acceso.cargando && !acceso.acceso) {
    return (
      <p role="status" className="py-16 text-center text-sm text-ink-3">
        Verificando tu acceso…
      </p>
    );
  }

  if (!acceso.verBalance) {
    return (
      <SinPermiso motivo="El balance y la caja son solo para la dueña." />
    );
  }

  return (
    <BalanceVault>
      <AdminContenido negocioId={negocioId} />
    </BalanceVault>
  );
}
