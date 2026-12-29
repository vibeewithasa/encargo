import { PAGE_SIZE, type OrderListQuery, type OrderPage } from '@encargo/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Icon } from '../ui/Icon.tsx';
import { Notice } from '../ui/Notice.tsx';
import { OrderFilters } from './OrderFilters.tsx';
import { OrderList } from './OrderList.tsx';
import { OrderSkeleton } from './OrderSkeleton.tsx';
import { Pagination } from './Pagination.tsx';
import { ordersQueryOptions } from './query.ts';
import { listSearch, readListQuery } from './search-params.ts';

/** La URL vigente, no la del último render: un cambio no puede deshacer otro. */
const currentQuery = () => readListQuery(new URLSearchParams(window.location.search));

const count = (total: number) => `${total} ${total === 1 ? 'pedido' : 'pedidos'}`;

/** Huecos cuando todavía no se sabe cuántas filas llegarán. */
const UNKNOWN_ROWS = 6;

function summary({ items, page, total }: OrderPage) {
  if (items.length === 0) return count(total);
  const first = (page - 1) * PAGE_SIZE + 1;
  return `Mostrando ${first}–${first + items.length - 1} de ${count(total)}`;
}

function Results({ data, query }: { data: OrderPage; query: OrderListQuery }) {
  const filtered = Boolean(query.q ?? query.status ?? query.fulfillmentMode);

  if (data.total === 0) {
    return filtered ? (
      <Notice
        icon="noMatch"
        title="Sin coincidencias"
        action={
          <Link to="/pedidos" className="button">
            Limpiar filtros
          </Link>
        }
      >
        Ningún pedido cumple la búsqueda y los filtros elegidos.
      </Notice>
    ) : (
      <Notice icon="inbox" title="Todavía no hay pedidos">
        Cuando se registre el primero aparecerá en esta lista.
      </Notice>
    );
  }

  if (data.items.length === 0) {
    return (
      <Notice
        icon="page"
        title={`La página ${data.page} no existe`}
        action={
          <Link to={{ search: listSearch({ ...query, page: data.totalPages }) }} className="button">
            Ir a la última página
          </Link>
        }
      >
        Hay {count(data.total)} en {data.totalPages}{' '}
        {data.totalPages === 1 ? 'página' : 'páginas'}.
      </Notice>
    );
  }

  return <OrderList orders={data.items} search={query.q} />;
}

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const query = readListQuery(params);
  const orders = useQuery(ordersQueryOptions(query));
  const results = useRef<HTMLElement>(null);

  // Los parámetros inválidos o desconocidos desaparecen de la barra sin crear historial.
  const canonical = listSearch(query);
  const current = params.toString();
  useEffect(() => {
    if (current !== canonical) setParams(canonical, { replace: true });
  }, [current, canonical, setParams]);

  const filtered = canonical !== listSearch({ page: query.page });
  // Solo son resultados los de esta consulta. `orders.data` puede ser de otra página de los mismos
  // filtros: vale para saber cuántas hay, no para mostrarla.
  const data = orders.isPlaceholderData ? undefined : orders.data;
  const known = orders.data;
  const totalPages = known?.totalPages ?? 0;
  const expectedRows = known
    ? Math.min(Math.max(known.total - (query.page - 1) * PAGE_SIZE, 1), PAGE_SIZE)
    : UNKNOWN_ROWS;
  const loading = !data && !orders.isError;

  function search(q: string) {
    const previous = currentQuery();
    if ((previous.q ?? '') === q) return;
    // Afinar una búsqueda reemplaza la entrada; empezarla o borrarla crea una.
    const replace = previous.q !== undefined && q !== '';
    setParams(listSearch({ ...previous, q: q || undefined, page: 1 }), { replace });
  }

  function filter(changes: Pick<OrderListQuery, 'status' | 'fulfillmentMode'>) {
    setParams(listSearch({ ...currentQuery(), ...changes, page: 1 }));
  }

  async function retry() {
    if (orders.isFetching) return;
    const result = await orders.refetch();
    // El botón desaparece al recuperarse: el foco pasa a lo que se recuperó.
    if (result.isSuccess) results.current?.focus({ preventScroll: true });
  }

  const retryButton = (
    <button
      type="button"
      className="button"
      aria-disabled={orders.isFetching}
      onClick={() => void retry()}
    >
      {orders.isFetching ? 'Reintentando…' : 'Reintentar'}
    </button>
  );

  // Una actualización en segundo plano no se anuncia: repetiría el mismo recuento sin motivo.
  let announcement = '';
  if (loading) announcement = 'Cargando pedidos…';
  else if (data) announcement = `${count(data.total)} en el resultado.`;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Pedidos</h1>
          <p className="text-muted mt-1 flex min-h-5 flex-wrap items-center gap-x-3 text-sm tabular-nums">
            {data ? summary(data) : loading && <span aria-hidden="true" className="skeleton h-3.5 w-48" />}
            {data && orders.isFetching && !orders.isError && (
              <span aria-hidden="true" className="motion-delayed inline-flex items-center gap-1.5">
                <span className="bg-accent size-1.5 rounded-full motion-safe:animate-pulse" />
                Actualizando…
              </span>
            )}
          </p>
        </div>
        {filtered && data?.total !== 0 && (
          <Link to="/pedidos" className="button button-quiet motion-fade">
            <Icon name="close" />
            Limpiar filtros
          </Link>
        )}
      </div>

      <OrderFilters query={query} onSearch={search} onFilter={filter} />

      <p role="status" className="sr-only">
        {announcement}
      </p>

      <section
        ref={results}
        tabIndex={-1}
        aria-label="Resultados"
        aria-busy={orders.isFetching}
        className="rounded-panel"
      >
        {orders.isError && data && (
          <div
            role="alert"
            className="motion-enter border-line border-l-tone-pending bg-surface rounded-panel mb-3 flex flex-wrap items-center gap-3 border border-l-4 p-3 pl-4 text-sm"
          >
            <Icon name="alert" className="text-tone-pending size-5" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">No se pudo actualizar</p>
              <p className="text-muted">Se muestran los últimos datos cargados.</p>
            </div>
            {retryButton}
          </div>
        )}

        {/* Otra consulta, otro contenido: la clave hace que entre con un fundido. */}
        <div key={canonical}>
          {data ? (
            <Results data={data} query={query} />
          ) : orders.isError ? (
            <Notice
              role="alert"
              icon="alert"
              title="No pudimos cargar los pedidos"
              action={retryButton}
            >
              Revisa tu conexión y vuelve a intentarlo.
            </Notice>
          ) : (
            <OrderSkeleton rows={expectedRows} />
          )}
        </div>

        {/* Fuera del bloque con clave para que el foco no se pierda al cambiar de página. */}
        {totalPages > 1 && query.page <= totalPages && (
          <Pagination query={query} totalPages={totalPages} />
        )}
      </section>
    </div>
  );
}
