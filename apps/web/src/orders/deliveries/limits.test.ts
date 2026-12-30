/**
 * Lo que la pantalla ofrece sobre entregas y estados tiene que ser lo que acepta el dominio. Todo
 * con datos ficticios construidos con las propias operaciones.
 */
import {
  applyItemOperation,
  changeOrderStatus,
  confirmDelivery,
  createOrder,
  createOrderSchema,
  prepareDelivery,
  preparedDelivery,
  REQUESTABLE_STATUSES,
  toOrderView,
  type DomainContext,
  type DomainResult,
  type Order,
  type PrepareDeliveryInput,
} from '@encargo/shared';
import { describe, expect, it } from 'vitest';
import { canPrepare, confirmationBlockers, statusAfterConfirm, statusOptions } from './limits.ts';

let sequence = 0;
const context: DomainContext = {
  now: '2026-01-15T18:00:00.000Z',
  newId: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
};

const done = (result: DomainResult): Order => {
  if (!result.ok) throw new Error(result.error.code);
  return result.order;
};

const product = (name: string, requested: number, available: number, price: number | null) => ({
  name,
  requestedQuantity: requested,
  availableQuantity: available,
  unitPriceCents: price,
  expectedArrivalDate: null,
});

const newOrder = (overrides: Record<string, unknown> = {}) =>
  createOrder(
    createOrderSchema.parse({
      customerName: 'Clienta de Prueba',
      customerPhone: '6670000000',
      fulfillmentMode: 'local_delivery',
      deliveryPreference: 'partial',
      deliveryAddress: 'Calle Ficticia 123',
      notes: null,
      items: [product('Champú ficticio', 3, 2, 1_000)],
      ...overrides,
    }),
    context,
  );

const prepare = (order: Order, fields: Partial<PrepareDeliveryInput> = {}, quantity = 1) =>
  done(
    prepareDelivery(
      order,
      {
        items: [{ orderItemId: order.items[0]!.id, quantity }],
        paymentAgreement: 'courier_collects_shipping',
        shippingCostCents: null,
        ...fields,
      },
      context,
    ),
  );

const deliveryId = (order: Order) => preparedDelivery(order)!.id;
const confirm = (order: Order) =>
  done(confirmDelivery(order, { deliveryId: deliveryId(order) }, context));
const blockers = (order: Order) =>
  confirmationBlockers(toOrderView(order), deliveryId(order)).map(({ code }) => code);

const scenarios: [string, () => Order][] = [
  ['nuevo', () => newOrder()],
  ['preparado', () => prepare(newOrder())],
  [
    'listo',
    () => done(changeOrderStatus(prepare(newOrder()), { status: 'ready' }, context)),
  ],
  ['parcialmente entregado', () => confirm(prepare(newOrder()))],
  ['con entrega completa sin resolver', () => newOrder({ deliveryPreference: 'complete' })],
  [
    'cancelado',
    () => done(changeOrderStatus(newOrder(), { status: 'cancelled' }, context)),
  ],
];

describe('cambios de estado ofrecidos', () => {
  it.each(scenarios)('coinciden con el dominio: %s', (_name, build) => {
    const order = build();
    const options = statusOptions(toOrderView(order));
    for (const status of REQUESTABLE_STATUSES) {
      expect([status, options[status]]).toEqual([
        status,
        changeOrderStatus(order, { status }, context).ok,
      ]);
    }
  });

  it('dice por qué no se puede cancelar', () => {
    const blocker = (order: Order) => statusOptions(toOrderView(order)).cancelBlocker?.code;
    expect(blocker(newOrder())).toBeUndefined();
    expect(blocker(prepare(newOrder()))).toBe('PREPARED_DELIVERY_CONFLICT');
    expect(blocker(confirm(prepare(newOrder())))).toBe('CANCEL_AFTER_DELIVERY');
  });
});

describe('preparación', () => {
  it('solo se ofrece con unidades disponibles y sin otra activa', () => {
    const offered = (order: Order) => canPrepare(toOrderView(order));
    expect(offered(newOrder())).toBe(true);
    expect(offered(prepare(newOrder()))).toBe(false);
    expect(offered(newOrder({ items: [product('Crema ficticia', 2, 0, 500)] }))).toBe(false);
    const partly = confirm(prepare(newOrder(), {}, 2));
    expect(offered(partly)).toBe(false);
    const arrived = done(
      applyItemOperation(
        done(
          applyItemOperation(
            partly,
            { type: 'accept_wait', itemId: partly.items[0]!.id, quantity: 1 },
            context,
          ),
        ),
        { type: 'register_arrival', itemId: partly.items[0]!.id, quantity: 1 },
        context,
      ),
    );
    expect(offered(arrived)).toBe(true);
  });
});

describe('impedimentos para confirmar', () => {
  it('no hay ninguno cuando el dominio confirmaría', () => {
    expect(blockers(prepare(newOrder()))).toEqual([]);
  });

  it('enseña todos a la vez, no solo el primero', () => {
    const order = newOrder({
      deliveryPreference: 'complete',
      items: [product('Champú ficticio', 3, 2, null)],
    });
    expect(blockers(prepare(order, { paymentAgreement: null }))).toEqual([
      'ORDER_NOT_COMPLETE',
      'DELIVERY_NOT_COMPLETE',
      'UNKNOWN_PRICE',
      'PAYMENT_AGREEMENT_REQUIRED',
    ]);
  });

  it('pide el costo solo cuando lo cobra el negocio, y cero vale', () => {
    const business = { paymentAgreement: 'business_collects_all' } as const;
    expect(blockers(prepare(newOrder(), business))).toEqual(['SHIPPING_COST_REQUIRED']);
    expect(blockers(prepare(newOrder(), { ...business, shippingCostCents: 0 }))).toEqual([]);
    expect(blockers(prepare(newOrder(), { paymentAgreement: 'courier_advances_products' }))).toEqual(
      [],
    );
  });

  it('en recogida no exige nada de reparto', () => {
    const pickup = newOrder({ fulfillmentMode: 'store_pickup', deliveryAddress: null });
    expect(blockers(prepare(pickup, { paymentAgreement: null }))).toEqual([]);
  });

  it('adelanta el estado en que quedaría el pedido', () => {
    const partial = prepare(newOrder());
    expect(statusAfterConfirm(toOrderView(partial), deliveryId(partial))).toBe(
      'partially_delivered',
    );
    const all = prepare(newOrder({ items: [product('Champú ficticio', 2, 2, 1_000)] }), {}, 2);
    expect(statusAfterConfirm(toOrderView(all), deliveryId(all))).toBe('delivered');
  });
});
