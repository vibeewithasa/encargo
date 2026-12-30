/**
 * Qué admite cada línea, para ofrecer solo lo que aplica y decir cuántas unidades caben. Las reglas
 * son del dominio: donde se puede, se le pregunta; las cifras se comprueban contra él en las pruebas.
 * La API vuelve a decidir siempre.
 */
import {
  applyItemOperation,
  preparedDelivery,
  removeItem,
  type DomainContext,
  type ItemOperationInput,
  type OrderStatus,
  type OrderView,
} from '@encargo/shared';

export type ItemView = OrderView['items'][number];

/** Para preguntar al dominio sin cambiar nada: el resultado se descarta. */
const probe: DomainContext = { now: '1970-01-01T00:00:00.000Z', newId: () => '' };

export function itemLimits(order: OrderView, item: ItemView) {
  const prepared =
    preparedDelivery(order)?.items.find((line) => line.orderItemId === item.id)?.quantity ?? 0;
  const removal = removeItem(order, { itemId: item.id }, probe);
  return {
    /** Unidades en la entrega preparada: siguen disponibles, pero no se pueden retirar. */
    prepared,
    canRemove: removal.ok,
    /** Con unidades encargadas, rechazadas o entregadas, lo solicitado solo puede subir. */
    hasHistory: !removal.ok && removal.error.code === 'ITEM_HAS_HISTORY',
    /** Tras la primera entrega de la línea no cambian su nombre ni su precio. */
    delivered: item.deliveredQuantity > 0,
    rejectable: {
      pending: item.pendingQuantity,
      ordered: item.orderedQuantity,
      available: item.availableQuantity - prepared,
    },
    /** Cuántas disponibles puede acabar teniendo según de dónde salga la diferencia. */
    availability: {
      min: prepared,
      max: {
        pending: item.availableQuantity + item.pendingQuantity,
        ordered: item.availableQuantity + item.orderedQuantity,
      },
    },
  };
}

/** Estado en el que quedaría el pedido, para avisar antes de cerrarlo. */
export function statusAfter(
  order: OrderView,
  operation: ItemOperationInput,
): OrderStatus | undefined {
  const result = applyItemOperation(order, operation, probe);
  return result.ok ? result.order.status : undefined;
}
