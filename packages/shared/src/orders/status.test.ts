import { describe, expect, it } from 'vitest';
import { toOrderView } from './calculations.ts';
import { ORDER_STATUS_LABELS, ORDER_STATUSES } from './catalog.ts';
import {
  discardPreparedDelivery,
  prepareDelivery,
  updatePreparedDelivery,
} from './delivery-operations.ts';
import { orderSchema, type Order } from './entities.ts';
import type { StatusChangeInput } from './inputs.ts';
import {
  addItem,
  applyItemOperation,
  changeOrderStatus,
  removeItem,
  updateItem,
  updateOrder,
} from './order-operations.ts';
import {
  confirm,
  context,
  deliver,
  done,
  dye,
  item,
  newOrder,
  prepare,
  preparedId,
  rejects,
} from './test-support.ts';

const change = (order: Order, status: StatusChangeInput['status']) =>
  changeOrderStatus(order, { status }, context);

const operate = (order: Order, type: 'accept_wait' | 'register_arrival', quantity: number) =>
  done(applyItemOperation(order, { type, itemId: item(order).id, quantity }, context));

const reject = (order: Order, from: 'pending' | 'available', quantity: number) =>
  done(
    applyItemOperation(order, { type: 'reject', itemId: item(order).id, from, quantity }, context),
  );

describe('estados del pedido', () => {
  it('conserva los ocho estados con su etiqueta', () => {
    expect(ORDER_STATUSES.map((status) => ORDER_STATUS_LABELS[status])).toEqual([
      'Pendiente',
      'Por encargar',
      'En preparación',
      'Listo',
      'En reparto',
      'Parcialmente entregado',
      'Entregado',
      'Cancelado',
    ]);
  });

  it('recorre un reparto de principio a fin', () => {
    let order = newOrder({ deliveryPreference: 'complete' });
    expect(order.status).toBe('pending');
    order = operate(order, 'accept_wait', 2);
    expect(order.status).toBe('to_order');
    order = operate(order, 'register_arrival', 2);
    expect(order.status).toBe('pending');
    order = prepare(order, { 0: 5 });
    expect(order.status).toBe('preparing');
    order = done(change(order, 'ready'));
    order = done(change(order, 'out_for_delivery'));
    expect(order.status).toBe('out_for_delivery');
    expect(done(confirm(order)).status).toBe('delivered');
  });

  it('no salta etapas ni marca listo sin preparación', () => {
    rejects(change(newOrder(), 'ready'), 'INVALID_STATUS_CHANGE');
    rejects(change(prepare(newOrder(), { 0: 1 }), 'out_for_delivery'), 'INVALID_STATUS_CHANGE');
  });

  it('reserva "en reparto" para el reparto local', () => {
    const pickup = newOrder({ fulfillmentMode: 'store_pickup' });
    const ready = done(change(prepare(pickup, { 0: 1 }, null), 'ready'));
    rejects(change(ready, 'out_for_delivery'), 'INVALID_STATUS_CHANGE');
    expect(
      orderSchema.safeParse({ ...ready, status: 'out_for_delivery' }).success,
    ).toBe(false);
  });

  it('no marca listo una entrega completa que aún no lo es', () => {
    const order = prepare(newOrder({ deliveryPreference: 'complete' }), { 0: 3 });
    rejects(change(order, 'ready'), 'ORDER_NOT_COMPLETE');
  });

  it('vuelve a preparación si cambian los productos preparados, no si cambia el envío', () => {
    const ready = done(change(prepare(newOrder(), { 0: 1 }), 'ready'));
    const prepared = ready.deliveries[0];
    const update = (quantity: number, shippingCostCents: number) =>
      done(
        updatePreparedDelivery(
          ready,
          {
            deliveryId: preparedId(ready),
            items: [{ orderItemId: item(ready).id, quantity }],
            paymentAgreement: prepared?.paymentAgreement ?? null,
            deliveryAddress: prepared?.deliveryAddress ?? null,
            shippingCostCents,
          },
          context,
        ),
      );
    expect(update(1, 4_000).status).toBe('ready');
    expect(update(2, 4_000).status).toBe('preparing');
    const discarded = discardPreparedDelivery(ready, { deliveryId: preparedId(ready) }, context);
    expect(done(discarded).status).toBe('pending');
  });

  it('deja de estar listo si una entrega completa deja de cubrir el pedido', () => {
    const ready = done(
      change(prepare(newOrder({ deliveryPreference: 'complete', items: [dye] }), { 0: 2 }), 'ready'),
    );
    expect(done(addItem(ready, dye, context)).status).toBe('preparing');
  });

  it('se mantiene parcialmente entregado hasta resolver todo', () => {
    let order = deliver(newOrder(), { 0: 3 });
    expect(order.status).toBe('partially_delivered');
    order = operate(order, 'accept_wait', 2);
    order = operate(order, 'register_arrival', 2);
    order = prepare(order, { 0: 1 });
    expect(order.status).toBe('partially_delivered');
    rejects(change(order, 'ready'), 'INVALID_STATUS_CHANGE');
    order = done(confirm(order));
    expect(order.status).toBe('partially_delivered');
    expect(deliver(order, { 0: 1 }).status).toBe('delivered');
  });

  it('queda entregado al rechazar lo que falta después de una parcial', () => {
    const order = reject(deliver(newOrder(), { 0: 3 }), 'pending', 2);
    expect(order.status).toBe('delivered');
  });

  it('cancela sin tocar las cantidades históricas', () => {
    const order = operate(newOrder(), 'accept_wait', 1);
    const cancelled = done(change(order, 'cancelled'));
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.items).toEqual(order.items);
    expect(cancelled.deliveries).toEqual([]);
    expect(toOrderView(cancelled).totals).toMatchObject({
      knownSubtotalCents: 40_000,
      historicalOnly: true,
    });
  });

  it('el contrato no admite un cancelado con entregas o preparación', () => {
    for (const order of [prepare(newOrder(), { 0: 1 }), deliver(newOrder(), { 0: 1 })]) {
      expect(orderSchema.safeParse({ ...order, status: 'cancelled' }).success).toBe(false);
    }
  });

  it('cancela solo si se rechazan todas las unidades', () => {
    const order = reject(newOrder(), 'pending', 2);
    expect(order.status).toBe('pending');
    expect(reject(order, 'available', 3).status).toBe('cancelled');
  });

  it('no cancela con entregas realizadas ni con una preparada', () => {
    rejects(change(deliver(newOrder(), { 0: 1 }), 'cancelled'), 'CANCEL_AFTER_DELIVERY');
    rejects(change(prepare(newOrder(), { 0: 1 }), 'cancelled'), 'PREPARED_DELIVERY_CONFLICT');
  });

  it.each([
    ['entregado', () => reject(deliver(newOrder(), { 0: 3 }), 'pending', 2)],
    ['cancelado', () => done(change(newOrder(), 'cancelled'))],
    ['anulado por rechazo total', () => reject(reject(newOrder(), 'pending', 2), 'available', 3)],
  ])('un pedido %s es de solo lectura', (_label, build) => {
    const order = build();
    const itemId = item(order).id;
    const deliveryId = context.newId();
    const draft = {
      items: [{ orderItemId: itemId, quantity: 1 }],
      paymentAgreement: null,
      shippingCostCents: null,
    };
    const { name, requestedQuantity, unitPriceCents, expectedArrivalDate } = item(order);
    const results = [
      change(order, 'cancelled'),
      updateOrder(order, order, context),
      addItem(order, dye, context),
      updateItem(
        order,
        { itemId, name, requestedQuantity, unitPriceCents, expectedArrivalDate },
        context,
      ),
      removeItem(order, { itemId }, context),
      applyItemOperation(order, { type: 'accept_wait', itemId, quantity: 1 }, context),
      prepareDelivery(order, draft, context),
      updatePreparedDelivery(order, { deliveryId, ...draft, deliveryAddress: null }, context),
      discardPreparedDelivery(order, { deliveryId }, context),
    ];
    for (const result of results) rejects(result, 'ORDER_CLOSED');
  });

  it('el contrato rechaza un estado incoherente con las cantidades', () => {
    expect(orderSchema.safeParse({ ...newOrder(), status: 'delivered' }).success).toBe(false);
  });
});
