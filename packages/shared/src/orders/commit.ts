/** Cierre común de toda modificación de un pedido. */
import { preparedDelivery } from './calculations.ts';
import type { Order } from './entities.ts';
import { failure, type DomainResult } from './errors.ts';
import { deriveStatus, lineError, shippingError } from './rules.ts';

/** El llamador aporta reloj e identificadores para que las operaciones sean deterministas. */
export interface DomainContext {
  now: string;
  newId: () => string;
}

export const isClosed = (order: Order): boolean =>
  order.status === 'delivered' || order.status === 'cancelled';

/** Rechaza cambios que rompan la entrega preparada y recalcula el estado. */
export function commit(next: Order, context: DomainContext): DomainResult {
  const prepared = preparedDelivery(next);
  if (
    prepared &&
    (lineError(next, prepared.items) || shippingError(next.fulfillmentMode, prepared, false))
  ) {
    return failure('PREPARED_DELIVERY_CONFLICT');
  }
  return { ok: true, order: { ...next, status: deriveStatus(next), updatedAt: context.now } };
}
