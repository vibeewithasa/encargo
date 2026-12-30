/**
 * La única actualización optimista: En preparación → Listo. Mientras el PATCH está en el aire las
 * cachés enseñan una proyección, y aquí se guarda lo último que de verdad dijo el servidor para
 * volver a ello si falla.
 */
import { changeOrderStatus, type OrderStatus, type OrderView } from '@encargo/shared';
import type { MutationFilters, QueryClient } from '@tanstack/react-query';
import { readMark, writeMark } from './ready-mark.ts';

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
  /** Repite un envío del que no se supo el resultado: el anterior puede seguir en camino. */
  retry: boolean;
  /** El envío falló y se está releyendo el pedido. */
  failed?: boolean;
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
 * Lo que una versión posterior al envío sí demuestra: se llegó a «Listo» (a «En reparto» solo se
 * llega desde ahí), o el pedido ya no admite cambios de estado. Ver todavía el estado anterior no
 * demuestra nada.
 */
const PROOF: readonly OrderStatus[] = [
  'ready',
  'out_for_delivery',
  'partially_delivered',
  'delivered',
  'cancelled',
];

export function settle(order: OrderView) {
  const since = readMark(order.id);
  if (since !== null && order.updatedAt > since && PROOF.includes(order.status)) {
    writeMark(order.id, null);
  }
}

/**
 * Pasa por aquí todo lo que se lee del servidor. Una lectura hecha mientras se guarda puede traer
 * todavía el estado anterior: se anota como confirmada y se sigue enseñando la proyección.
 * `project` es falso en los listados filtrados por estado, que no admiten filas supuestas.
 */
export function received(client: QueryClient, order: OrderView, project: boolean): OrderView {
  settle(order);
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
  if (lastReady(client, id)?.status === 'pending') return 'saving';
  return readMark(id) === null ? undefined : 'unverified';
}

/**
 * «Listo» no se encola detrás de otra escritura: su efecto optimista llegaría antes de tiempo. Con el
 * resultado en duda sí se puede repetir: es la misma operación, no una incompatible.
 */
export const canMarkReady = (client: QueryClient, id: string) =>
  client.isMutating({ mutationKey: writeKey(id) }) === 0;

/**
 * Si se puede soltar a mano la pausa: el resultado sigue en duda, no hay envío en curso y el pedido se
 * leyó bien después del último envío. `askedAt` es cuándo se pidió esa lectura.
 */
export function canReleaseReady(client: QueryClient, id: string, askedAt: number): boolean {
  const read = client.getQueryState(orderKey(id));
  return (
    orderLock(client, id) === 'unverified' &&
    read?.status === 'success' &&
    read.dataUpdatedAt >= askedAt &&
    askedAt >= (lastReady(client, id)?.submittedAt ?? 0)
  );
}

/** Quita solo la marca de este pedido. No envía nada ni demuestra que aquella petición terminara. */
export function releaseReady(client: QueryClient, id: string, askedAt: number): boolean {
  if (!canReleaseReady(client, id, askedAt)) return false;
  writeMark(id, null);
  return true;
}
