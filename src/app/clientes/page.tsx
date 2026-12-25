"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ChevronRight,
  MessageCircle,
  Phone,
  Plus,
  Search,
  SearchX,
  Users,
} from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Segmented } from "@/components/ui/segmented";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { ListSkeleton } from "@/components/ui/skeleton";
import {
  daysFromToday,
  dueLabel,
  formatDateShort,
  formatMoney,
  formatPhone,
  whatsappPhone,
} from "@/lib/format";
import { useClientes } from "@/hooks/useData";
import { NuevoClienteModal } from "@/components/clientes/NuevoClienteModal";
import { useAcceso } from "@/components/auth/AccesoProvider";
import { useSuscripcion } from "@/components/auth/SuscripcionProvider";
import type { ClienteConDeuda, Cuota } from "@/types/models";

type Filtro = "todas" | "con-deuda" | "vencidas";

/** La forma exacta la define datos-core; leemos de forma tolerante. */
type ClienteFila = ClienteConDeuda & {
  proxima_cuota?: Cuota | null;
  fecha_proxima_cuota?: string | null;
  proximaCuota?: { fecha?: string; fecha_vencimiento?: string } | null;
};

const ES_FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function fechaProximaCuota(cliente: ClienteConDeuda): string | null {
  const fila = cliente as ClienteFila;
  const candidatas = [
    fila.fecha_proxima_cuota,
    fila.proxima_cuota?.fecha_vencimiento,
    fila.proximaCuota?.fecha,
    fila.proximaCuota?.fecha_vencimiento,
  ];
  for (const fecha of candidatas) {
    if (fecha && ES_FECHA_ISO.test(fecha)) return fecha;
  }
  return null;
}

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export default function ClientesPage() {
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busqueda, setBusqueda] = useState("");
  const [modalAbierto, setModalAbierto] = useState(false);
  // La revendedora solo ve los clientes que cargó ella (el filtro real está en
  // la capa de datos y, del lado del servidor, en RLS).
  const { soloPropios } = useAcceso();
  const { bloqueado, abrirAviso } = useSuscripcion();
  const { clientes, isLoading } = useClientes(filtro);

  const abrirNuevoCliente = () => {
    // Si el plan está vencido o sin saldo, la capa de datos rechazaría el alta:
    // mostramos el aviso de suscripción y no abrimos el formulario.
    if (bloqueado) {
      abrirAviso();
      return;
    }
    setModalAbierto(true);
  };

  const visibles = useMemo(() => {
    const consulta = normalizar(busqueda.trim());
    if (!consulta) return clientes;
    return clientes.filter((cliente) => {
      const campos = [
        cliente.nombre,
        cliente.telefono ?? "",
        cliente.direccion ?? "",
      ];
      return campos.some((campo) => normalizar(campo).includes(consulta));
    });
  }, [clientes, busqueda]);

  const deudaVisible = visibles.reduce(
    (total, cliente) => total + (cliente.total_deuda ?? 0),
    0
  );

  const tituloVacio =
    filtro === "vencidas"
      ? "Sin clientes vencidos"
      : filtro === "con-deuda"
        ? "Nadie debe nada"
        : "Todavía no tenés clientes";

  const accionVacio = (): React.ReactNode => {
    if (busqueda.trim()) {
      return (
        <Button
          variant="outline"
          onClick={() => setBusqueda("")}
          className="min-h-11"
        >
          Limpiar búsqueda
        </Button>
      );
    }
    if (filtro !== "todas" && clientes.length === 0) {
      return (
        <Button
          variant="outline"
          onClick={() => setFiltro("todas")}
          className="min-h-11"
        >
          Ver todas
        </Button>
      );
    }
    return (
      <Button
        variant="primary"
        onClick={abrirNuevoCliente}
        iconLeft={<Plus className="h-4 w-4" aria-hidden="true" />}
        className="min-h-11"
      >
        Nuevo cliente
      </Button>
    );
  };

  return (
    <div className="mx-auto max-w-[1120px] space-y-6 pb-8">
      <PageHeader
        eyebrow="Libreta"
        title="Clientes"
        subtitle={
          isLoading
            ? "Cargando tu libreta…"
            : clientes.length === 1
              ? "1 cliente en tu libreta."
              : `${clientes.length} clientes en tu libreta.`
        }
        action={
          <Button
            variant="primary"
            onClick={abrirNuevoCliente}
            iconLeft={<Plus className="h-4 w-4" aria-hidden="true" />}
            className="min-h-11"
          >
            Nuevo cliente
          </Button>
        }
        size="lg"
      />

      {soloPropios ? (
        <p className="rounded-[14px] border border-accent/20 bg-accent-soft/50 px-4 py-3 text-sm leading-relaxed text-ink-2">
          Solo ves los clientes que cargaste vos. Los de la dueña y los de otras
          vendedoras no aparecen en tu libreta.
        </p>
      ) : null}

      <div className="space-y-3 rounded-[22px] border border-line bg-surface p-3 shadow-paper sm:p-4">
        <div className="relative">
          <label htmlFor="buscar-cliente" className="sr-only">
            Buscar cliente por nombre, teléfono o dirección
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-3"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <Input
            id="buscar-cliente"
            type="search"
            inputMode="search"
            placeholder="Buscar por nombre, teléfono o dirección"
            value={busqueda}
            maxLength={80}
            onChange={(event) => setBusqueda(event.target.value)}
            className="min-h-11 rounded-[14px] bg-paper pl-11"
          />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Segmented
            value={filtro}
            onChange={(valor) => setFiltro(valor as Filtro)}
            options={[
              { value: "todas", label: "Todas" },
              { value: "con-deuda", label: "Con deuda" },
              { value: "vencidas", label: "Vencidas" },
            ]}
          />

          {!isLoading ? (
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 sm:justify-end">
              <p className="text-sm text-ink-3">
                {visibles.length === 1
                  ? "1 cliente"
                  : `${visibles.length} clientes`}
                {busqueda.trim() ? ` para “${busqueda.trim()}”` : ""}
              </p>
              {deudaVisible > 0 ? (
                <p className="tabular text-sm font-semibold text-ink-2">
                  {formatMoney(deudaVisible)} por cobrar
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <ListSkeleton rows={6} />
      ) : visibles.length === 0 ? (
        <EmptyState
          icon={busqueda.trim() ? SearchX : filtro === "todas" ? Users : CheckCircle2}
          title={busqueda.trim() ? "Sin resultados" : tituloVacio}
          description={
            busqueda.trim()
              ? `No encontramos a nadie con “${busqueda.trim()}”. Probá con otro nombre o el teléfono.`
              : filtro === "todas"
                ? "Agregá a tu primer cliente para empezar a vender a crédito."
                : filtro === "vencidas"
                  ? "Ningún cliente tiene cuotas vencidas: todo lo atrasado está cobrado."
                  : "Ningún cliente tiene saldo pendiente."
          }
          tone={busqueda.trim() ? "default" : filtro === "vencidas" ? "accent" : "default"}
          action={accionVacio()}
        />
      ) : (
        <>
          {/* Móvil: renglones de libreta */}
          <ul className="surface overflow-hidden rounded-[22px] lg:hidden">
            {visibles.map((cliente) => (
              <FilaCliente key={cliente.id} cliente={cliente} />
            ))}
          </ul>

          {/* Escritorio: tabla ordenada */}
          <div className="surface hidden overflow-hidden rounded-[22px] lg:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-line bg-surface-2/50">
                  <th scope="col" className="eyebrow px-5 py-3">
                    Cliente
                  </th>
                  <th scope="col" className="eyebrow px-5 py-3 text-right">
                    Deuda
                  </th>
                  <th scope="col" className="eyebrow px-5 py-3">
                    Próxima cuota
                  </th>
                  <th scope="col" className="eyebrow px-5 py-3">
                    Estado
                  </th>
                  <th scope="col" className="eyebrow px-5 py-3 text-right">
                    Contacto
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibles.map((cliente) => (
                  <FilaTabla key={cliente.id} cliente={cliente} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <NuevoClienteModal
        isOpen={modalAbierto}
        onClose={() => setModalAbierto(false)}
      />
    </div>
  );
}

function FilaCliente({ cliente }: { cliente: ClienteConDeuda }) {
  const deuda = cliente.total_deuda ?? 0;
  const atrasadas = cliente.cuotas_atrasadas ?? 0;
  const proxima = fechaProximaCuota(cliente);

  return (
    <li className="ledger-row">
      <div className="flex items-center gap-2 px-4 py-3">
        <Link
          href={`/clientes/${cliente.id}`}
          className="focus-ring flex min-w-0 flex-1 items-center gap-3 rounded-md py-1"
        >
          <Avatar name={cliente.nombre} size={40} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-body font-semibold text-ink">
                {cliente.nombre}
              </p>
              {atrasadas > 0 ? (
                <Badge tone="danger" stamp>
                  {atrasadas === 1 ? "1 vencida" : `${atrasadas} vencidas`}
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-sm text-ink-3">
              {deuda > 0 ? (
                <>
                  Debe{" "}
                  <span className="tabular font-semibold text-ink">
                    {formatMoney(deuda)}
                  </span>
                </>
              ) : (
                "Sin saldo pendiente"
              )}
            </p>
            {proxima ? (
              <p className="truncate text-sm text-ink-3">
                Próxima:{" "}
                <span className={`tabular ${tonoProxima(proxima)}`}>
                  {formatDateShort(proxima)}
                </span>
                <span aria-hidden="true"> · </span>
                {dueLabel(proxima).label}
              </p>
            ) : null}
          </div>
        </Link>

        <AccionesContacto cliente={cliente} />
      </div>
    </li>
  );
}

function FilaTabla({ cliente }: { cliente: ClienteConDeuda }) {
  const deuda = cliente.total_deuda ?? 0;
  const atrasadas = cliente.cuotas_atrasadas ?? 0;
  const proxima = fechaProximaCuota(cliente);

  return (
    <tr className="border-b border-line transition-colors duration-150 last:border-b-0 hover:bg-surface-2/40">
      <td className="px-5 py-3">
        <Link
          href={`/clientes/${cliente.id}`}
          className="focus-ring flex items-center gap-3 rounded-md"
        >
          <Avatar name={cliente.nombre} size={36} />
          <div className="min-w-0">
            <p className="truncate text-body font-semibold text-ink">
              {cliente.nombre}
            </p>
            <p className="truncate text-sm text-ink-3">
              {cliente.direccion ||
                (cliente.telefono ? formatPhone(cliente.telefono) : "") ||
                "Sin datos de contacto"}
            </p>
          </div>
        </Link>
      </td>
      <td className="px-5 py-3 text-right">
        <span className="amount tabular text-h2 text-ink">
          {formatMoney(deuda)}
        </span>
      </td>
      <td className="px-5 py-3">
        {proxima ? (
          <div>
            <p className={`tabular text-sm ${tonoProxima(proxima)}`}>
              {formatDateShort(proxima)}
            </p>
            <p className="text-sm text-ink-3">{dueLabel(proxima).label}</p>
          </div>
        ) : (
          <p className="text-sm text-ink-3">—</p>
        )}
      </td>
      <td className="px-5 py-3">
        {atrasadas > 0 ? (
          <Badge tone="danger" stamp>
            {atrasadas === 1 ? "1 vencida" : `${atrasadas} vencidas`}
          </Badge>
        ) : deuda > 0 ? (
          <Badge tone="amber">Con deuda</Badge>
        ) : (
          <Badge tone="accent">Al día</Badge>
        )}
      </td>
      <td className="px-5 py-3">
        <div className="flex items-center justify-end gap-1.5">
          <AccionesContacto cliente={cliente} conFicha />
        </div>
      </td>
    </tr>
  );
}

function AccionesContacto({
  cliente,
  conFicha = false,
}: {
  cliente: ClienteConDeuda;
  conFicha?: boolean;
}) {
  const telefono = whatsappPhone(cliente.telefono);

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {telefono ? (
        <>
          <a
            href={`https://wa.me/${telefono}?text=${encodeURIComponent(
              `Hola ${cliente.nombre}, te escribo de GADU Control.`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Escribir por WhatsApp a ${cliente.nombre}`}
            className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-md border border-line text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-accent"
          >
            <MessageCircle
              className="h-[18px] w-[18px]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
          <a
            href={`tel:${telefono}`}
            aria-label={`Llamar a ${cliente.nombre}`}
            className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-md border border-line text-ink-2 transition-colors duration-150 hover:bg-surface-2 hover:text-accent"
          >
            <Phone
              className="h-[18px] w-[18px]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </a>
        </>
      ) : null}

      {conFicha ? (
        <Link
          href={`/clientes/${cliente.id}`}
          aria-label={`Ver ficha de ${cliente.nombre}`}
          className="focus-ring inline-flex h-11 w-11 items-center justify-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-surface-2 hover:text-ink"
        >
          <ChevronRight
            className="h-[18px] w-[18px]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </Link>
      ) : null}
    </div>
  );
}

function tonoProxima(fecha: string): string {
  const dias = daysFromToday(fecha);
  if (dias < 0) return "font-semibold text-danger";
  if (dias === 0) return "font-semibold text-amber";
  if (dias <= 3) return "font-semibold text-amber";
  return "text-ink-2";
}
