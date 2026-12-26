/**
 * Operaciones sobre pedido y productos. Reciben entradas ya validadas por su esquema, no mutan
 * el pedido original y devuelven uno nuevo o el motivo del rechazo.
 */
import { availableQuantity, deliveredQuantity, preparedDelivery } from './calculations.ts';
import { MAX_ITEMS } from './catalog.ts';
import { commit, isClosed, type DomainContext } from './commit.ts';
import type { Order, OrderItem } from './entities.ts';
import { failure, type DomainResult } from './errors.ts';
import type {
  CreateItemInput,
  CreateOrderInput,
  ItemOperationInput,
  RemoveItemInput,
  StatusChangeInput,
  UpdateItemInput,
  UpdateOrderInput,
} from './inputs.ts';
import { completenessError, deriveStatus } from './rules.ts';

function newItem(input: CreateItemInput, orderId: string, context: DomainContext): OrderItem {
  const { availableQuantity: available, ...fields } = input;
  return {
    ...fields,
    id: context.newId(),
    orderId,
    pendingQuantity: input.requestedQuantity - available,
    orderedQuantity: 0,
    rejectedQuantity: 0,
  };
}

export function createOrder(input: CreateOrderInput, context: DomainContext): Order {
  const id = context.newId();
  const order: Order = {
    ...input,
    id,
    status: 'pending',
    createdAt: context.now,
    updatedAt: context.now,
    items: input.items.map((item) => newItem(item, id, context)),
    deliveries: [],
  };
  return { ...order, status: deriveStatus(order) };
}

export function updateOrder(
  order: Order,
  input: UpdateOrderInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  const changesMode =
    input.fulfillmentMode !== order.fulfillmentMode ||
    input.deliveryPreference !== order.deliveryPreference;
  if (changesMode && order.deliveries.some((delivery) => delivery.deliveredAt !== null)) {
    return failure('MODE_LOCKED');
  }
  return commit({ ...order, ...input }, context);
}

export function addItem(
  order: Order,
  input: CreateItemInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  if (order.items.length >= MAX_ITEMS) return failure('ITEM_LIMIT');
  return commit({ ...order, items: [...order.items, newItem(input, order.id, context)] }, context);
}

const replaceItem = (order: Order, item: OrderItem): Order => ({
  ...order,
  items: order.items.map((current) => (current.id === item.id ? item : current)),
});

/**
 * Edición general de un producto. Las unidades nuevas quedan pendientes; las que se quitan salen
 * de pendientes, luego de encargadas y por último de disponibles.
 */
export function updateItem(
  order: Order,
  input: UpdateItemInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  const { itemId, ...fields } = input;
  const item = order.items.find((current) => current.id === itemId);
  if (!item) return failure('ITEM_NOT_FOUND');

  const delivered = deliveredQuantity(order.deliveries, itemId);
  if (delivered > 0 && fields.unitPriceCents !== item.unitPriceCents) {
    return failure('PRICE_LOCKED');
  }
  if (delivered > 0 && fields.name !== item.name) return failure('NAME_LOCKED');
  if (fields.requestedQuantity < delivered + item.rejectedQuantity) {
    return failure('QUANTITY_BELOW_COMMITTED');
  }

  let { pendingQuantity, orderedQuantity } = item;
  const change = fields.requestedQuantity - item.requestedQuantity;
  if (change > 0) {
    pendingQuantity += change;
  } else {
    const fromPending = Math.min(pendingQuantity, -change);
    pendingQuantity -= fromPending;
    orderedQuantity -= Math.min(orderedQuantity, -change - fromPending);
  }

  return commit(
    replaceItem(order, { ...item, ...fields, pendingQuantity, orderedQuantity }),
    context,
  );
}

export function removeItem(
  order: Order,
  { itemId }: RemoveItemInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  const item = order.items.find((current) => current.id === itemId);
  if (!item) return failure('ITEM_NOT_FOUND');
  if (item.rejectedQuantity > 0 || deliveredQuantity(order.deliveries, itemId) > 0) {
    return failure('ITEM_HAS_HISTORY');
  }
  if (order.items.length === 1) return failure('LAST_ITEM');
  return commit({ ...order, items: order.items.filter((current) => current.id !== itemId) }, context);
}

export function applyItemOperation(
  order: Order,
  operation: ItemOperationInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  const item = order.items.find((current) => current.id === operation.itemId);
  if (!item) return failure('ITEM_NOT_FOUND');

  const amounts = {
    pending: item.pendingQuantity,
    ordered: item.orderedQuantity,
    available: availableQuantity(item, order.deliveries),
  };
  let rejectedQuantity = item.rejectedQuantity;

  switch (operation.type) {
    case 'accept_wait':
      amounts.pending -= operation.quantity;
      amounts.ordered += operation.quantity;
      break;
    case 'register_arrival':
      amounts.ordered -= operation.quantity;
      amounts.available += operation.quantity;
      break;
    case 'reject':
      amounts[operation.from] -= operation.quantity;
      rejectedQuantity += operation.quantity;
      break;
    case 'correct_availability':
      amounts[operation.counterpart] -= operation.availableQuantity - amounts.available;
      amounts.available = operation.availableQuantity;
      break;
  }

  if (Object.values(amounts).some((amount) => amount < 0)) {
    return failure('INSUFFICIENT_QUANTITY');
  }
  return commit(
    replaceItem(order, {
      ...item,
      pendingQuantity: amounts.pending,
      orderedQuantity: amounts.ordered,
      rejectedQuantity,
    }),
    context,
  );
}

/** Cancelar es rechazar todo lo restante; solo antes de la primera entrega. */
function cancelOrder(order: Order, context: DomainContext): DomainResult {
  if (order.deliveries.some((delivery) => delivery.deliveredAt !== null)) {
    return failure('CANCEL_AFTER_DELIVERY');
  }
  if (preparedDelivery(order)) return failure('PREPARED_DELIVERY_CONFLICT');
  const items = order.items.map((item) => ({
    ...item,
    pendingQuantity: 0,
    orderedQuantity: 0,
    rejectedQuantity: item.requestedQuantity,
  }));
  return commit({ ...order, items }, context);
}

const STAGE_CHANGES: Partial<Record<Order['status'], readonly Order['status'][]>> = {
  preparing: ['ready'],
  ready: ['preparing', 'out_for_delivery'],
  out_for_delivery: ['preparing', 'ready'],
};

export function changeOrderStatus(
  order: Order,
  { status }: StatusChangeInput,
  context: DomainContext,
): DomainResult {
  if (isClosed(order)) return failure('ORDER_CLOSED');
  if (status === 'cancelled') return cancelOrder(order, context);

  if (!STAGE_CHANGES[order.status]?.includes(status)) return failure('INVALID_STATUS_CHANGE');
  if (status === 'out_for_delivery' && order.fulfillmentMode !== 'local_delivery') {
    return failure('INVALID_STATUS_CHANGE');
  }
  const prepared = preparedDelivery(order);
  if (status === 'ready' && prepared) {
    const incomplete = completenessError(order, prepared.items);
    if (incomplete) return failure(incomplete);
  }
  return commit({ ...order, status }, context);
}
