import { PAGE_SIZE, type OrderListQuery, type OrderPage } from '@encargo/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Notice } from '../ui/Notice.tsx';
import { OrderFilters } from './OrderFilters.tsx';
import { OrderList } from './OrderList.tsx';
import { Pagination } from './Pagination.tsx';
import { ordersQueryOptions } from './query.ts';
import { listSearch, readListQuery } from './search-params.ts';

/** La URL vigente, no la del último render: un cambio no puede deshacer otro. */
const currentQuery = () => readListQuery(new URLSearchParams(window.location.search));

const count = (total: number) => `${total} ${total === 1 ? 'pedido' : 'pedidos'}`;

function Loading() {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Cargando pedidos…</span>
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="panel h-20 motion-safe:animate-pulse" />
      ))}
    </div>
  );
}

function Results({
  data,
  query,
  stale,
}: {
  data: OrderPage;
  query: OrderListQuery;
  stale: boolean;
}) {
  const filtered = Boolean(query.q ?? query.status ?? query.fulfillmentMode);

  if (data.total === 0) {
    return filtered ? (
      <Notice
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
      <Notice title="Todavía no hay pedidos">
        Cuando se registre el primero aparecerá en esta lista.
      </Notice>
    );
  }

  if (data.items.length === 0) {
    return (
      <Notice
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

  const first = (data.page - 1) * PAGE_SIZE + 1;
  return (
    <div className="space-y-3">
      <p className="text-muted text-sm">
        Mostrando {first}–{first + data.items.length - 1} de {count(data.total)}
      </p>
      <div className={stale ? 'opacity-60' : undefined}>
        <OrderList orders={data.items} search={stale ? undefined : query.q} />
      </div>
      <Pagination query={query} totalPages={data.totalPages} busy={stale} />
    </div>
  );
}

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const query = readListQuery(params);
  const orders = useQuery(ordersQueryOptions(query));

  // Los parámetros inválidos o desconocidos desaparecen de la barra sin crear historial.
  const canonical = listSearch(query);
  const current = params.toString();
  useEffect(() => {
    if (current !== canonical) setParams(canonical, { replace: true });
  }, [current, canonical, setParams]);

  const filtered = canonical !== listSearch({ page: query.page });
  // Un vacío de la consulta anterior no dice nada sobre la nueva.
  const data = orders.isPlaceholderData && !orders.data?.items.length ? undefined : orders.data;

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

  let announcement = '';
  if (orders.isFetching) announcement = data ? 'Actualizando pedidos…' : '';
  else if (data) announcement = `${count(data.total)} en el resultado.`;

  const retry = (
    <button type="button" className="button" onClick={() => void orders.refetch()}>
      Reintentar
    </button>
  );

  return (
    <div className="space-y-5">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Pedidos</h1>
        {filtered && data?.total !== 0 && (
          <Link to="/pedidos" className="button">
            Limpiar filtros
          </Link>
        )}
      </div>

      <OrderFilters query={query} onSearch={search} onFilter={filter} />

      <p role="status" className="sr-only">
        {announcement}
      </p>

      <section aria-label="Resultados" aria-busy={orders.isFetching}>
        {orders.isError && data && (
          <div role="alert" className="panel mb-3 flex flex-wrap items-center gap-3 p-4 text-sm">
            <p className="flex-1">No se pudo actualizar: se muestran los últimos datos.</p>
            {retry}
          </div>
        )}
        {data ? (
          <Results data={data} query={query} stale={orders.isPlaceholderData} />
        ) : orders.isError ? (
          <Notice role="alert" title="No pudimos cargar los pedidos" action={retry}>
            Revisa tu conexión y vuelve a intentarlo.
          </Notice>
        ) : (
          <Loading />
        )}
      </section>
    </div>
  );
}
