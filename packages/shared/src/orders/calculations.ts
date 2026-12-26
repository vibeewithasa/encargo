/** Cantidades y totales calculados; nada de esto se persiste. */
import type { Delivery, Order, OrderItem, OrderTotals, OrderView } from './entities.ts';

export const preparedDelivery = (order: Order): Delivery | undefined =>
  order.deliveries.find((delivery) => delivery.deliveredAt === null);

/** Solo cuentan las entregas completadas. */
export function deliveredQuantity(deliveries: readonly Delivery[], itemId: string): number {
  return deliveries
    .filter((delivery) => delivery.deliveredAt !== null)
    .flatMap((delivery) => delivery.items)
    .filter((line) => line.orderItemId === itemId)
    .reduce((total, line) => total + line.quantity, 0);
}

export const availableQuantity = (item: OrderItem, deliveries: readonly Delivery[]): number =>
  item.requestedQuantity -
  item.pendingQuantity -
  item.orderedQuantity -
  item.rejectedQuantity -
  deliveredQuantity(deliveries, item.id);

export const confirmedQuantity = (item: OrderItem): number =>
  item.requestedQuantity - item.pendingQuantity - item.rejectedQuantity;

/** Subtotal de lo confirmado con precio conocido, indicando cuánto queda sin precio. */
export function calculateTotals(items: readonly OrderItem[]): OrderTotals {
  let knownSubtotalCents = 0;
  let unpricedQuantity = 0;
  for (const item of items) {
    const confirmed = confirmedQuantity(item);
    if (item.unitPriceCents === null) unpricedQuantity += confirmed;
    else knownSubtotalCents += confirmed * item.unitPriceCents;
  }
  return { knownSubtotalCents, unpricedQuantity, hasUnknownPrices: unpricedQuantity > 0 };
}

export function toOrderView(order: Order): OrderView {
  return {
    ...order,
    items: order.items.map((item) => ({
      ...item,
      deliveredQuantity: deliveredQuantity(order.deliveries, item.id),
      availableQuantity: availableQuantity(item, order.deliveries),
      confirmedQuantity: confirmedQuantity(item),
    })),
    totals: calculateTotals(order.items),
  };
}
