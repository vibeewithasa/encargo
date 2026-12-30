/**
 * La única actualización optimista: En preparación → Listo. Mientras el PATCH está en el aire las
 * cachés enseñan una proyección, y aquí se guarda lo último que de verdad dijo el servidor para
 * volver a ello si falla.
 */
import { changeOrderStatus, type OrderView } from '@encargo/shared';
import type { MutationFilters, QueryClient } from '@tanstack/react-query';

export const orderKey = (id: string) => ['order', id] as const;
/** Todas las escrituras de un pedido cuelgan de aquí. */
export const writeKey = (id: string) => ['order-write', id] as const;
export const readyKey = (id: string) => [...writeKey(id), 'ready'] as const;
/** Los «Marcar como listo» de cualquier pedido. */
export const anyReady: MutationFilters = {
  mutationKey: ['order-write'],
  predicate: (mutation) => mutation.options.mutationKey?.[2] === 'ready',
};

/** Lo que acompaña a un «Marcar como listo» mientras dura. */
export interface ReadyChange {
  /** La versión más reciente recibida del servidor. */
  confirmed: OrderView | undefined;
  /** Las cachés enseñan «Listo» sin que el servidor lo haya dicho. */
  projecting: boolean;
  /** El envío falló y se está releyendo el pedido. */
  failed?: boolean;
  /** No se supo el resultado ni se pudo releer el pedido: desde cuándo. */
  unreadSince?: number;
}

/** El pedido como quedaría en «Listo», si estaba en preparación y el dominio lo admite. */
export function projectReady(order: OrderView): OrderView {
  if (order.status !== 'preparing') return order;
  const probe = { now: order.updatedAt, newId: () => '' };
  const result = changeOrderStatus(order, { status: 'ready' }, probe);
  // Solo el estado: fechas, cantidades e importes siguen siendo los del servidor.
  return result.ok ? { ...order, status: result.order.status } : order;
}

/** La más reciente de dos versiones; a igual fecha, la segunda. */
export const newest = (current: OrderView | undefined, candidate: OrderView) =>
  current && current.updatedAt > candidate.updatedAt ? current : candidate;

const lastReady = (client: QueryClient, id: string) =>
  client.getMutationCache().findAll({ mutationKey: readyKey(id) }).at(-1)?.state;

/**
 * Pasa por aquí todo lo que se lee del servidor. Una lectura hecha mientras se guarda puede traer
 * todavía el estado anterior: se anota como confirmada y se sigue enseñando la proyección.
 * `project` es falso en los listados filtrados por estado, que no admiten filas supuestas.
 */
export function received(client: QueryClient, order: OrderView, project: boolean): OrderView {
  const change = lastReady(client, order.id)?.context as ReadyChange | undefined;
  if (!change?.projecting) return order;
  change.confirmed = newest(change.confirmed, order);
  return project ? projectReady(order) : order;
}

/**
 * Por qué no se puede escribir ahora en el pedido: se está guardando su estado, o no se sabe cómo
 * quedó. Se consulta al enviar, no solo al pintar.
 */
export function orderLock(client: QueryClient, id: string): 'saving' | 'unverified' | undefined {
  const last = lastReady(client, id);
  if (last?.status === 'pending') return 'saving';
  const since = (last?.context as ReadyChange | undefined)?.unreadSince;
  // Cualquier lectura posterior que sí llegue deshace la duda.
  const readAt = client.getQueryState(orderKey(id))?.dataUpdatedAt ?? 0;
  return since !== undefined && readAt <= since ? 'unverified' : undefined;
}

/** «Listo» no se encola detrás de otra escritura: su efecto optimista llegaría antes de tiempo. */
export const canMarkReady = (client: QueryClient, id: string) =>
  client.isMutating({ mutationKey: writeKey(id) }) === 0 && orderLock(client, id) === undefined;
