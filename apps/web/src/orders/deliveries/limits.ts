/**
 * Qué admite ahora un pedido sobre sus entregas y su estado. No decide nada por su cuenta: pregunta
 * a las operaciones del dominio y descarta el resultado. La API vuelve a decidir siempre.
 */
import {
  changeOrderStatus,
  confirmDelivery,
  preparedDelivery,
  type Delivery,
  type DomainContext,
  type DomainErrorCode,
  type OrderStatus,
  type OrderView,
  type StatusChangeInput,
} from '@encargo/shared';

const probe: DomainContext = { now: '1970-01-01T00:00:00.000Z', newId: () => '' };

/** Se puede empezar otra preparación: no hay una activa y queda algo disponible. */
export const canPrepare = (order: OrderView) =>
  order.status !== 'delivered' &&
  order.status !== 'cancelled' &&
  !preparedDelivery(order) &&
  order.items.some((item) => item.availableQuantity > 0);

const patchDelivery = (order: OrderView, id: string, changes: Partial<Delivery>): OrderView => ({
  ...order,
  deliveries: order.deliveries.map((delivery) =>
    delivery.id === id ? { ...delivery, ...changes } : delivery,
  ),
});

/**
 * El dominio responde con el primer impedimento. Para enseñarlos todos, se supone resuelto cada uno
 * en una copia que se tira y se vuelve a preguntar.
 */
const SUPPOSE: Partial<Record<DomainErrorCode, (order: OrderView, id: string) => OrderView>> = {
  // Sin las unidades que faltan por llegar, lo disponible no cambia y se ve si además está todo.
  ORDER_NOT_COMPLETE: (order) => ({
    ...order,
    items: order.items.map((item) => ({
      ...item,
      requestedQuantity: item.requestedQuantity - item.pendingQuantity - item.orderedQuantity,
      pendingQuantity: 0,
      orderedQuantity: 0,
    })),
  }),
  DELIVERY_NOT_COMPLETE: (order) => ({ ...order, deliveryPreference: 'partial' }),
  UNKNOWN_PRICE: (order) => ({
    ...order,
    items: order.items.map((item) => ({ ...item, unitPriceCents: item.unitPriceCents ?? 0 })),
  }),
  DELIVERY_ADDRESS_REQUIRED: (order, id) => patchDelivery(order, id, { deliveryAddress: 'x' }),
  PAYMENT_AGREEMENT_REQUIRED: (order, id) =>
    patchDelivery(order, id, { paymentAgreement: 'courier_collects_shipping' }),
  SHIPPING_COST_REQUIRED: (order, id) => patchDelivery(order, id, { shippingCostCents: 0 }),
};

/** Todo lo que impide confirmar la entrega preparada, con los mensajes del dominio. */
export function confirmationBlockers(order: OrderView, deliveryId: string) {
  const blockers: { code: DomainErrorCode; message: string }[] = [];
  let draft = order;
  for (;;) {
    const result = confirmDelivery(draft, { deliveryId }, probe);
    if (result.ok || blockers.some(({ code }) => code === result.error.code)) return blockers;
    blockers.push(result.error);
    const suppose = SUPPOSE[result.error.code];
    if (!suppose) return blockers;
    draft = suppose(draft, deliveryId);
  }
}

/** Estado en el que quedaría el pedido al confirmar, para avisar antes de cerrarlo. */
export function statusAfterConfirm(
  order: OrderView,
  deliveryId: string,
): OrderStatus | undefined {
  const result = confirmDelivery(order, { deliveryId }, probe);
  return result.ok ? result.order.status : undefined;
}

/** Cambios manuales que el dominio aceptaría ahora, y por qué no se puede cancelar. */
export function statusOptions(order: OrderView) {
  const attempt = (status: StatusChangeInput['status']) =>
    changeOrderStatus(order, { status }, probe);
  const cancel = attempt('cancelled');
  return {
    preparing: attempt('preparing').ok,
    ready: attempt('ready').ok,
    out_for_delivery: attempt('out_for_delivery').ok,
    cancelled: cancel.ok,
    cancelBlocker: cancel.ok ? undefined : cancel.error,
  };
}
