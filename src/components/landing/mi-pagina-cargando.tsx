import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { ListSkeleton, Skeleton } from "@/components/ui/skeleton";

/**
 * Esqueleto de /mi-pagina. Se usa en `loading.tsx` y antes de resolver el
 * acceso: evita adelantar el cartel "Solo la dueña" o una preview vacía.
 */
export function MiPaginaCargando() {
  return (
    <div
      className="min-w-0 space-y-6 pb-10"
      role="status"
      aria-label="Cargando Mi Página Web"
      aria-busy="true"
    >
      <PageHeader
        backHref="/cuenta"
        eyebrow="Mi Página Web"
        title="Tu página web oficial"
        subtitle="Preparando tu página…"
      />

      <Card className="min-w-0">
        <div className="flex flex-col gap-4 p-4 md:flex-row md:items-start md:justify-between md:p-5">
          <div className="flex min-w-0 items-start gap-3">
            <Skeleton className="h-10 w-10 shrink-0 rounded-lg" />
            <div className="min-w-0 space-y-2">
              <Skeleton className="h-6 w-48 max-w-full" />
              <Skeleton className="h-3.5 w-72 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-8 w-28 rounded-md" />
        </div>
      </Card>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] lg:items-start">
        <Card className="order-1 min-w-0">
          <div className="min-w-0 space-y-5 p-4 md:p-5">
            <div className="space-y-2">
              <Skeleton className="h-2.5 w-24" />
              <Skeleton className="h-6 w-44" />
            </div>
            <ListSkeleton rows={4} />
          </div>
        </Card>

        <div className="order-2 min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-5 w-28 rounded-full" />
          </div>
          <Card className="min-w-0">
            <div className="min-w-0 space-y-4 p-4 md:p-5">
              <Skeleton className="h-32 w-full rounded-md" />
              <Skeleton className="h-6 w-2/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-5/6" />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
