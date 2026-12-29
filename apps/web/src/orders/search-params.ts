/** La URL es la fuente de verdad del listado: aquí se lee y se escribe. */
import { orderListQuerySchema, type OrderListQuery } from '@encargo/shared';

const { shape } = orderListQuerySchema;

/** Un valor inválido se ignora sin arrastrar a los demás; un parámetro desconocido no se lee. */
export function readListQuery(params: URLSearchParams): OrderListQuery {
  const value = (name: string) => params.get(name) ?? undefined;
  return {
    q: shape.q.safeParse(value('q')).data,
    status: shape.status.safeParse(value('status')).data,
    fulfillmentMode: shape.fulfillmentMode.safeParse(value('fulfillmentMode')).data,
    page: shape.page.safeParse(value('page')).data ?? 1,
  };
}

/** Forma canónica, sin `?`. Sirve igual para la URL del navegador y para la de la API. */
export function listSearch({ q, status, fulfillmentMode, page }: OrderListQuery): string {
  const params = new URLSearchParams();
  if (q !== undefined) params.set('q', q);
  if (status !== undefined) params.set('status', status);
  if (fulfillmentMode !== undefined) params.set('fulfillmentMode', fulfillmentMode);
  if (page > 1) params.set('page', String(page));
  return params.toString();
}
