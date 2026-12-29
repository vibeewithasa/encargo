/** Reglas puras que comparten las operaciones y las invariantes del pedido. */
import { availableQuantity, deliveredQuantity, preparedDelivery } from './calculations.ts';
import type { FulfillmentMode, OrderStatus } from './catalog.ts';
import type { Delivery, DeliveryLine, Order } from './entities.ts';
import type { DomainErrorCode } from './errors.ts';

/** Solo se pueden incluir en una entrega unidades disponibles de productos del pedido. */
export function lineError(
  order: Order,
  lines: readonly DeliveryLine[],
): DomainErrorCode | undefined {
  for (const line of lines) {
    const item = order.items.find((candidate) => candidate.id === line.orderItemId);
    if (!item) return 'ITEM_NOT_FOUND';
    if (line.quantity > availableQuantity(item, order.deliveries)) return 'INSUFFICIENT_QUANTITY';
  }
  return undefined;
}

/** Con preferencia de entrega completa, la entrega debe cubrir todo lo confirmado restante. */
export function completenessError(
  order: Order,
  lines: readonly DeliveryLine[],
): DomainErrorCode | undefined {
  if (order.deliveryPreference !== 'complete') return undefined;
  if (order.items.some((item) => item.pendingQuantity > 0 || item.orderedQuantity > 0)) {
    return 'ORDER_NOT_COMPLETE';
  }
  const covered = order.items.every(
    (item) =>
      availableQuantity(item, order.deliveries) ===
      (lines.find((line) => line.orderItemId === item.id)?.quantity ?? 0),
  );
  return covered ? undefined : 'DELIVERY_NOT_COMPLETE';
}

/** Dirección a la que va un pedido: solo el reparto local tiene una. */
export const destinationOf = (
  order: Pick<Order, 'fulfillmentMode' | 'deliveryAddress'>,
): string | null => (order.fulfillmentMode === 'local_delivery' ? order.deliveryAddress : null);

/** Mientras se prepara, los datos de reparto pueden faltar; al confirmar, no siempre. */
export function shippingError(
  mode: FulfillmentMode,
  delivery: Pick<Delivery, 'deliveryAddress' | 'shippingCostCents' | 'paymentAgreement'>,
  confirming: boolean,
): DomainErrorCode | undefined {
  const { deliveryAddress, shippingCostCents, paymentAgreement } = delivery;
  if (mode === 'store_pickup') {
    return deliveryAddress === null && shippingCostCents === null && paymentAgreement === null
      ? undefined
      : 'SHIPPING_NOT_APPLICABLE';
  }
  if (!confirming) return undefined;
  if (deliveryAddress === null) return 'DELIVERY_ADDRESS_REQUIRED';
  if (paymentAgreement === null) return 'PAYMENT_AGREEMENT_REQUIRED';
  if (paymentAgreement === 'business_collects_all' && shippingCostCents === null) {
    return 'SHIPPING_COST_REQUIRED';
  }
  return undefined;
}

/**
 * Estado general a partir de las cantidades. Tres valores vienen de una decisión manual y se leen
 * de `order.status`: `cancelled` se conserva; `ready` y `out_for_delivery`, mientras la entrega
 * preparada siga siendo compatible con ellos.
 */
export function deriveStatus(order: Order): OrderStatus {
  const delivered = order.items.some((item) => deliveredQuantity(order.deliveries, item.id) > 0);
  const outstanding = order.items.some(
    (item) =>
      item.pendingQuantity + item.orderedQuantity + availableQuantity(item, order.deliveries) > 0,
  );

  if (!delivered && order.status === 'cancelled') return 'cancelled';
  if (!outstanding) return delivered ? 'delivered' : 'cancelled';
  if (delivered) return 'partially_delivered';

  const prepared = preparedDelivery(order);
  if (prepared) {
    const compatible = !completenessError(order, prepared.items);
    if (compatible && order.status === 'ready') return 'ready';
    if (
      compatible &&
      order.status === 'out_for_delivery' &&
      order.fulfillmentMode === 'local_delivery'
    ) {
      return 'out_for_delivery';
    }
    return 'preparing';
  }

  if (order.items.some((item) => item.pendingQuantity > 0)) return 'pending';
  return order.items.some((item) => item.orderedQuantity > 0) ? 'to_order' : 'pending';
}
