import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";

/**
 * Esqueleto de /ventas/nueva. Se usa en `loading.tsx` (navegación) y mientras
 * la página resuelve la precarga de clientes/productos, para no mostrar un
 * Paso 1 vacío que después salta a Paso 2.
 */
export function NuevaVentaCargando() {
  return (
    <div
      className="min-w-0 space-y-6 overflow-x-clip pb-8"
      role="status"
      aria-label="Cargando nueva venta"
      aria-busy="true"
    >
      <PageHeader
        backHref="/ventas"
        eyebrow="Operaciones"
        title="Nueva venta"
        subtitle="Preparando el formulario…"
      />

      <div className="space-y-1.5">
        <Skeleton className="h-2.5 w-28" />
        <Skeleton className="h-10 w-full rounded-md" />
      </div>

      <div className="grid w-full grid-cols-3 gap-1 sm:flex sm:items-center sm:gap-2">
        {[0, 1, 2].map((paso) => (
          <div key={paso} className="flex min-w-0 flex-1 items-center gap-2">
            <Skeleton className="h-7 w-7 shrink-0 rounded-sm" />
            <Skeleton className="h-3 w-16 max-w-full" />
          </div>
        ))}
      </div>

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <Card className="min-w-0">
            <div className="min-w-0 space-y-4 p-4 md:p-5">
              <Skeleton className="h-6 w-44" />
              <ListSkeleton rows={4} />
            </div>
          </Card>
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-11 w-24 rounded-md" />
            <Skeleton className="h-11 w-32 rounded-md" />
          </div>
        </div>

        <aside className="min-w-0">
          <Card className="min-w-0">
            <div className="min-w-0 space-y-4 p-4 md:p-5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-6 w-28" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-4 w-40" />
              <div className="space-y-2 border-t border-line pt-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
              </div>
              <Skeleton className="h-8 w-32" />
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
