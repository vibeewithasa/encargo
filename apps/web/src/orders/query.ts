import { orderPageSchema, type OrderListQuery, type OrderPage } from '@encargo/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { listSearch } from './search-params.ts';

async function fetchOrders(query: OrderListQuery, signal: AbortSignal): Promise<OrderPage> {
  const search = listSearch(query);
  const response = await fetch(search ? `/api/orders?${search}` : '/api/orders', { signal });
  if (!response.ok) throw new Error(`El listado respondió ${response.status}.`);
  return orderPageSchema.parse(await response.json());
}

/**
 * Cada combinación de parámetros tiene su propia entrada de caché, así que una respuesta tardía no
 * puede ocupar el sitio de otra consulta, aunque el transporte ignore la cancelación.
 */
export const ordersQueryOptions = (query: OrderListQuery) =>
  queryOptions({
    queryKey: ['orders', query],
    queryFn: ({ signal }) => fetchOrders(query, signal),
    // Mientras llega la página nueva se conserva la anterior, marcada como desactualizada.
    placeholderData: keepPreviousData,
    retry: 1,
    // Sin conexión debe fallar y ofrecer reintento, no quedarse cargando en pausa.
    networkMode: 'always',
  });
