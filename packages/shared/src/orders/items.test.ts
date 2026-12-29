import { describe, expect, it } from 'vitest';
import { availableQuantity, calculateTotals, toOrderView } from './calculations.ts';
import { MAX_AMOUNT_CENTS, MAX_ITEMS, MAX_QUANTITY } from './catalog.ts';
import { orderViewSchema, type Order } from './entities.ts';
import type { ItemOperationInput, UpdateItemInput, UpdateOrderInput } from './inputs.ts';
import {
  addItem,
  applyItemOperation,
  removeItem,
  updateItem,
  updateOrder,
} from './order-operations.ts';
import {
  context,
  deliver,
  done,
  dye,
  item,
  newOrder,
  prepare,
  rejects,
  shampoo,
} from './test-support.ts';

/** [solicitadas, pendientes, encargadas, rechazadas, disponibles] */
const quantities = (order: Order, index = 0) => {
  const line = item(order, index);
  return [
    line.requestedQuantity,
    line.pendingQuantity,
    line.orderedQuantity,
    line.rejectedQuantity,
    availableQuantity(line, order.deliveries),
  ];
};

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

const operate = (order: Order, operation: DistributiveOmit<ItemOperationInput, 'itemId'>) =>
  applyItemOperation(order, { ...operation, itemId: item(order).id }, context);

const edit = (order: Order, changes: Partial<UpdateItemInput>) => {
  const { id, name, requestedQuantity, unitPriceCents, expectedArrivalDate } = item(order);
  return updateItem(
    order,
    { itemId: id, name, requestedQuantity, unitPriceCents, expectedArrivalDate, ...changes },
    context,
  );
};

const editOrder = (order: Order, changes: Partial<UpdateOrderInput>) => {
  const { customerName, customerPhone, fulfillmentMode, deliveryPreference } = order;
  const { deliveryAddress, notes } = order;
  return updateOrder(
    order,
    {
      customerName,
      customerPhone,
      fulfillmentMode,
      deliveryPreference,
      deliveryAddress,
      notes,
      ...changes,
    },
    context,
  );
};

describe('operaciones sobre cantidades', () => {
  it('deja pendiente lo que no está disponible al crear', () => {
    expect(quantities(newOrder())).toEqual([5, 2, 0, 0, 3]);
  });

  it('acepta la espera y registra la llegada', () => {
    const waiting = done(operate(newOrder(), { type: 'accept_wait', quantity: 2 }));
    expect(quantities(waiting)).toEqual([5, 0, 2, 0, 3]);
    const arrived = done(operate(waiting, { type: 'register_arrival', quantity: 1 }));
    expect(quantities(arrived)).toEqual([5, 0, 1, 0, 4]);
  });

  it('rechaza unidades pendientes, encargadas y disponibles', () => {
    let order = done(operate(newOrder(), { type: 'accept_wait', quantity: 1 }));
    order = done(operate(order, { type: 'reject', from: 'pending', quantity: 1 }));
    order = done(operate(order, { type: 'reject', from: 'ordered', quantity: 1 }));
    order = done(operate(order, { type: 'reject', from: 'available', quantity: 1 }));
    expect(quantities(order)).toEqual([5, 0, 0, 3, 2]);
  });

  it('no mueve más unidades de las que hay en cada situación', () => {
    const order = newOrder();
    rejects(operate(order, { type: 'accept_wait', quantity: 3 }), 'INSUFFICIENT_QUANTITY');
    rejects(operate(order, { type: 'register_arrival', quantity: 1 }), 'INSUFFICIENT_QUANTITY');
    rejects(
      operate(order, { type: 'reject', from: 'available', quantity: 4 }),
      'INSUFFICIENT_QUANTITY',
    );
  });

  it('corrige la disponibilidad contra pendientes o encargadas', () => {
    const fewer = done(
      operate(newOrder(), {
        type: 'correct_availability',
        availableQuantity: 1,
        counterpart: 'pending',
      }),
    );
    expect(quantities(fewer)).toEqual([5, 4, 0, 0, 1]);
    rejects(
      operate(fewer, {
        type: 'correct_availability',
        availableQuantity: 6,
        counterpart: 'pending',
      }),
      'INSUFFICIENT_QUANTITY',
    );
  });

  it('corrige solo unidades no entregadas', () => {
    const delivered = deliver(newOrder(), { 0: 2 });
    const corrected = done(
      operate(delivered, {
        type: 'correct_availability',
        availableQuantity: 0,
        counterpart: 'pending',
      }),
    );
    expect(quantities(corrected)).toEqual([5, 3, 0, 0, 0]);
  });

  it('no permite rechazar unidades ya entregadas', () => {
    const delivered = deliver(newOrder(), { 0: 3 });
    rejects(
      operate(delivered, { type: 'reject', from: 'available', quantity: 1 }),
      'INSUFFICIENT_QUANTITY',
    );
  });

  it('exige corregir la preparación antes de tocar sus unidades', () => {
    const prepared = prepare(newOrder(), { 0: 3 });
    rejects(
      operate(prepared, { type: 'reject', from: 'available', quantity: 1 }),
      'PREPARED_DELIVERY_CONFLICT',
    );
    done(operate(prepared, { type: 'reject', from: 'pending', quantity: 2 }));
  });
});

describe('edición de productos', () => {
  it('manda las unidades añadidas a pendientes', () => {
    expect(quantities(done(edit(newOrder(), { requestedQuantity: 7 })))).toEqual([7, 4, 0, 0, 3]);
  });

  it('reduce primero pendientes y después disponibles si no hay seguimiento', () => {
    expect(quantities(done(edit(newOrder(), { requestedQuantity: 4 })))).toEqual([4, 1, 0, 0, 3]);
    expect(quantities(done(edit(newOrder(), { requestedQuantity: 2 })))).toEqual([2, 0, 0, 0, 2]);
  });

  it.each([
    ['encargadas', () => done(operate(newOrder(), { type: 'accept_wait', quantity: 1 }))],
    ['rechazadas', () => done(operate(newOrder(), { type: 'reject', from: 'pending', quantity: 1 }))],
    ['entregadas', () => deliver(newOrder(), { 0: 1 })],
  ])('no reduce lo solicitado si hay unidades %s', (_label, build) => {
    const order = build();
    rejects(edit(order, { requestedQuantity: 4 }), 'QUANTITY_REDUCTION_BLOCKED');
    expect(done(edit(order, { requestedQuantity: 6 })).items[0]?.requestedQuantity).toBe(6);
  });

  it('cambia precio y nombre solo hasta la primera entrega de la línea', () => {
    const order = newOrder({ items: [shampoo, dye] });
    done(edit(order, { unitPriceCents: null, name: 'Otro champú ficticio' }));
    const delivered = deliver(order, { 0: 1 });
    rejects(edit(delivered, { unitPriceCents: 11_000 }), 'PRICE_LOCKED');
    rejects(edit(delivered, { unitPriceCents: null }), 'PRICE_LOCKED');
    rejects(edit(delivered, { name: 'Otro' }), 'NAME_LOCKED');
    const other = item(delivered, 1);
    done(
      updateItem(
        delivered,
        {
          itemId: other.id,
          name: other.name,
          requestedQuantity: 2,
          unitPriceCents: 6_000,
          expectedArrivalDate: '2026-02-01',
        },
        context,
      ),
    );
  });

  it('agrega y quita productos preservando el historial', () => {
    const order = done(addItem(newOrder(), dye, context));
    expect(quantities(order, 1)).toEqual([2, 0, 0, 0, 2]);
    expect(done(removeItem(order, { itemId: item(order, 1).id }, context)).items).toHaveLength(1);

    const delivered = deliver(order, { 0: 1 });
    rejects(removeItem(delivered, { itemId: item(delivered).id }, context), 'ITEM_HAS_HISTORY');
    const waiting = done(operate(order, { type: 'accept_wait', quantity: 1 }));
    rejects(removeItem(waiting, { itemId: item(waiting).id }, context), 'ITEM_HAS_HISTORY');
    rejects(removeItem(newOrder(), { itemId: context.newId() }, context), 'ITEM_NOT_FOUND');
    const single = newOrder();
    rejects(removeItem(single, { itemId: item(single).id }, context), 'LAST_ITEM');
  });

  it('no quita un producto incluido en la entrega preparada', () => {
    const order = prepare(newOrder({ items: [shampoo, dye] }), { 1: 1 });
    rejects(
      removeItem(order, { itemId: item(order, 1).id }, context),
      'PREPARED_DELIVERY_CONFLICT',
    );
  });
});

describe('edición del pedido', () => {
  it('bloquea modalidad y preferencia después de la primera entrega', () => {
    const delivered = deliver(newOrder(), { 0: 1 });
    rejects(editOrder(delivered, { fulfillmentMode: 'store_pickup' }), 'MODE_LOCKED');
    rejects(editOrder(delivered, { deliveryPreference: 'complete' }), 'MODE_LOCKED');
    done(editOrder(delivered, { notes: 'Nota ficticia' }));
  });

  it('no pasa a recogida si la preparación tiene datos de reparto', () => {
    const prepared = prepare(newOrder(), { 0: 1 }, null);
    rejects(
      editOrder(prepared, { fulfillmentMode: 'store_pickup' }),
      'PREPARED_DELIVERY_CONFLICT',
    );
  });
});

describe('totales', () => {
  it('excluye pendientes y rechazadas, e incluye encargadas y entregadas', () => {
    let order = deliver(newOrder(), { 0: 1 });
    expect(calculateTotals(order.items).knownSubtotalCents).toBe(30_000);
    order = done(operate(order, { type: 'accept_wait', quantity: 1 }));
    order = done(operate(order, { type: 'reject', from: 'available', quantity: 1 }));
    expect(calculateTotals(order.items)).toEqual({
      knownSubtotalCents: 30_000,
      unpricedQuantity: 0,
      hasUnknownPrices: false,
    });
  });

  it('avisa de cantidades confirmadas sin precio, sin contarlas como cero', () => {
    const order = newOrder({ items: [{ ...shampoo, unitPriceCents: null }, dye] });
    expect(calculateTotals(order.items)).toEqual({
      knownSubtotalCents: 10_000,
      unpricedQuantity: 3,
      hasUnknownPrices: true,
    });
  });

  it('representa totales acumulados muy por encima del límite de un importe', () => {
    const line = {
      ...shampoo,
      requestedQuantity: MAX_QUANTITY,
      availableQuantity: MAX_QUANTITY,
      unitPriceCents: MAX_AMOUNT_CENTS,
    };
    const order = newOrder({ items: Array.from({ length: MAX_ITEMS }, () => line) });
    const { totals } = orderViewSchema.parse(toOrderView(order));
    expect(totals.knownSubtotalCents).toBe(MAX_ITEMS * MAX_QUANTITY * MAX_AMOUNT_CENTS);
    expect(Number.isSafeInteger(totals.knownSubtotalCents)).toBe(true);
  });

  it('expone las cantidades calculadas en la salida', () => {
    const view = orderViewSchema.parse(toOrderView(deliver(newOrder(), { 0: 1 })));
    expect(view.items[0]).toMatchObject({
      deliveredQuantity: 1,
      availableQuantity: 2,
      confirmedQuantity: 3,
    });
  });
});
