/** Datos ficticios y atajos para las pruebas del dominio. No se exporta desde el paquete. */
import { expect } from 'vitest';
import { preparedDelivery } from './calculations.ts';
import type { PaymentAgreement } from './catalog.ts';
import type { DomainContext } from './commit.ts';
import { confirmDelivery, prepareDelivery } from './delivery-operations.ts';
import { orderSchema, type Order, type OrderItem } from './entities.ts';
import type { DomainErrorCode, DomainResult } from './errors.ts';
import { createOrderSchema } from './inputs.ts';
import { createOrder } from './order-operations.ts';

let sequence = 0;

export const context: DomainContext = {
  now: '2026-01-15T18:00:00.000Z',
  newId: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
};

export const shampoo = {
  name: 'Champú ficticio',
  requestedQuantity: 5,
  availableQuantity: 3,
  unitPriceCents: 10_000,
  expectedArrivalDate: null,
};

export const dye = {
  name: 'Tinte ficticio',
  requestedQuantity: 2,
  availableQuantity: 2,
  unitPriceCents: 5_000,
  expectedArrivalDate: null,
};

export const orderInput = {
  customerName: 'Clienta de Prueba',
  customerPhone: '667 000 0000',
  fulfillmentMode: 'local_delivery',
  deliveryPreference: 'partial',
  deliveryAddress: 'Calle Ficticia 123, Culiacán',
  notes: null,
  items: [shampoo],
};

export function newOrder(overrides: Record<string, unknown> = {}): Order {
  const order = createOrder(createOrderSchema.parse({ ...orderInput, ...overrides }), context);
  return orderSchema.parse(order);
}

export function item(order: Order, index = 0): OrderItem {
  const found = order.items[index];
  if (!found) throw new Error(`No hay producto ${index}`);
  return found;
}

/** Exige éxito y que el pedido resultante siga cumpliendo todas las invariantes. */
export function done(result: DomainResult): Order {
  if (!result.ok) throw new Error(`Rechazado: ${result.error.code}`);
  return orderSchema.parse(result.order);
}

export function rejects(result: DomainResult, code: DomainErrorCode): void {
  expect(result.ok ? 'ok' : result.error.code).toBe(code);
}

export function prepare(
  order: Order,
  quantities: Record<number, number>,
  paymentAgreement: PaymentAgreement | null = 'courier_collects_shipping',
  shippingCostCents: number | null = null,
): Order {
  return done(
    prepareDelivery(
      order,
      {
        items: Object.entries(quantities).map(([index, quantity]) => ({
          orderItemId: item(order, Number(index)).id,
          quantity,
        })),
        paymentAgreement,
        shippingCostCents,
      },
      context,
    ),
  );
}

export function preparedId(order: Order): string {
  const prepared = preparedDelivery(order);
  if (!prepared) throw new Error('No hay entrega preparada');
  return prepared.id;
}

export const confirm = (order: Order): DomainResult =>
  confirmDelivery(order, { deliveryId: preparedId(order) }, context);

export function deliver(
  order: Order,
  quantities: Record<number, number>,
  paymentAgreement?: PaymentAgreement | null,
  shippingCostCents?: number | null,
): Order {
  return done(confirm(prepare(order, quantities, paymentAgreement, shippingCostCents)));
}
