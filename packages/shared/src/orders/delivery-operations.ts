/** Preparar, corregir, descartar y confirmar entregas. Las completadas no se tocan nunca. */
import { preparedDelivery } from './calculations.ts';
import { commit, isClosed, type DomainContext } from './commit.ts';
import type { Delivery, Order } from './entities.ts';
import { failure, type DomainResult } from './errors.ts';
import type {
  DeliveryReferenceInput,
  PrepareDeliveryInput,
  UpdateDeliveryInput,
} from './inputs.ts';
import { completenessError, destinationOf, lineError, shippingError } from './rules.ts';

const draftError = (order: Order, delivery: Delivery) =>
  lineError(order, delivery.items) ?? shippingError(order.fulfillmentMode, delivery, false);

export function prepareDelivery(
  order: Order,
  input: PrepareDeliveryInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  if (preparedDelivery(order)) return failure('PREPARED_DELIVERY_EXISTS');
  const delivery: Delivery = {
    ...input,
    id: context.newId(),
    orderId: order.id,
    deliveredAt: null,
    deliveryAddress: destinationOf(order),
  };
  const error = draftError(order, delivery);
  if (error) return failure(error);
  return commit({ ...order, deliveries: [...order.deliveries, delivery] }, context);
}

export function updatePreparedDelivery(
  order: Order,
  input: UpdateDeliveryInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  const { deliveryId, ...fields } = input;
  const prepared = preparedDelivery(order);
  if (prepared?.id !== deliveryId) return failure('DELIVERY_NOT_FOUND');
  const error = draftError(order, { ...prepared, ...fields });
  if (error) return failure(error);

  const linesChanged =
    fields.items.length !== prepared.items.length ||
    fields.items.some(
      (line) =>
        !prepared.items.some(
          (old) => old.orderItemId === line.orderItemId && old.quantity === line.quantity,
        ),
    );
  return commit(
    {
      ...order,
      // Cambiar los productos deshace la marca de listo o en reparto.
      status: linesChanged ? 'preparing' : order.status,
      deliveries: order.deliveries.map((delivery) =>
        delivery.id === deliveryId ? { ...delivery, ...fields } : delivery,
      ),
    },
    context,
  );
}

export function discardPreparedDelivery(
  order: Order,
  { deliveryId }: DeliveryReferenceInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  if (preparedDelivery(order)?.id !== deliveryId) return failure('DELIVERY_NOT_FOUND');
  const deliveries = order.deliveries.filter((delivery) => delivery.id !== deliveryId);
  return commit({ ...order, deliveries }, context);
}

/** Revalida todas las reglas: lo preparado pudo quedar obsoleto. */
export function confirmDelivery(
  order: Order,
  { deliveryId }: DeliveryReferenceInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  const prepared = preparedDelivery(order);
  if (prepared?.id !== deliveryId) return failure('DELIVERY_NOT_FOUND');

  const unpriced = prepared.items.some((line) =>
    order.items.some((item) => item.id === line.orderItemId && item.unitPriceCents === null),
  );
  const error =
    lineError(order, prepared.items) ??
    completenessError(order, prepared.items) ??
    (unpriced ? 'UNKNOWN_PRICE' : undefined) ??
    shippingError(order.fulfillmentMode, prepared, true);
  if (error) return failure(error);

  const deliveries = order.deliveries.map((delivery) =>
    delivery.id === deliveryId ? { ...delivery, deliveredAt: context.now } : delivery,
  );
  return commit({ ...order, deliveries }, context);
}
