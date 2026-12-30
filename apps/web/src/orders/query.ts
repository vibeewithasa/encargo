import { orderPageSchema, type OrderListQuery, type OrderPage } from '@encargo/shared';
import { queryOptions } from '@tanstack/react-query';
import { received } from './optimistic.ts';
import { listSearch } from './search-params.ts';

async function fetchOrders(query: OrderListQuery, signal: AbortSignal): Promise<OrderPage> {
  const search = listSearch(query);
  const response = await fetch(search ? `/api/orders?${search}` : '/api/orders', { signal });
  if (!response.ok) throw new Error(`El listado respondió ${response.status}.`);
  return orderPageSchema.parse(await response.json());
}

const filtersOf = (query: OrderListQuery) => listSearch({ ...query, page: 1 });

/**
 * Cada combinación de parámetros tiene su propia entrada de caché, así que una respuesta tardía no
 * puede ocupar el sitio de otra consulta, aunque el transporte ignore la cancelación.
 */
export const ordersQueryOptions = (query: OrderListQuery) =>
  queryOptions({
    queryKey: ['orders', query] as const,
    queryFn: async ({ signal, client }) => {
      const page = await fetchOrders(query, signal);
      const project = query.status === undefined;
      return { ...page, items: page.items.map((order) => received(client, order, project)) };
    },
    // Al cambiar solo de página, la anterior sirve para el total de páginas, nunca como resultado:
    // llega marcada con `isPlaceholderData`. Con otros filtros no se hereda nada.
    placeholderData: (previous: OrderPage | undefined, previousQuery) => {
      const before = previousQuery?.queryKey[1];
      return before && filtersOf(before) === filtersOf(query) ? previous : undefined;
    },
    retry: 1,
    // Sin conexión debe fallar y ofrecer reintento, no quedarse cargando en pausa.
    networkMode: 'always',
  });
