import { describe, expect, it } from 'vitest';
import { deliveredQuantity, toOrderView } from './calculations.ts';
import { MAX_AMOUNT_CENTS, PAYMENT_AGREEMENTS } from './catalog.ts';
import {
  confirmDelivery,
  discardPreparedDelivery,
  prepareDelivery,
  updatePreparedDelivery,
} from './delivery-operations.ts';
import { orderSchema, orderViewSchema, type Order } from './entities.ts';
import type { PrepareDeliveryInput } from './inputs.ts';
import { prepareDeliverySchema } from './inputs.ts';
import { applyItemOperation, updateOrder } from './order-operations.ts';
import {
  confirm,
  context,
  deliver,
  done,
  dye,
  item,
  newOrder,
  orderInput,
  prepare,
  preparedId,
  rejects,
  shampoo,
} from './test-support.ts';

const draft = (orderItemId: string, quantity: number): PrepareDeliveryInput => ({
  items: [{ orderItemId, quantity }],
  paymentAgreement: null,
  shippingCostCents: null,
});

const pickup = () => newOrder({ fulfillmentMode: 'store_pickup', deliveryAddress: null });

describe('preparación', () => {
  it('no cuenta como entregado hasta confirmar', () => {
    const prepared = prepare(newOrder(), { 0: 3 });
    const id = item(prepared).id;
    expect(deliveredQuantity(prepared.deliveries, id)).toBe(0);
    const delivered = done(confirm(prepared));
    expect(deliveredQuantity(delivered.deliveries, id)).toBe(3);
    expect(delivered.deliveries[0]?.deliveredAt).toBe(context.now);
  });

  it('solo admite una entrega preparada', () => {
    const prepared = prepare(newOrder(), { 0: 1 });
    rejects(
      prepareDelivery(prepared, draft(item(prepared).id, 1), context),
      'PREPARED_DELIVERY_EXISTS',
    );
    const [first] = prepared.deliveries;
    expect(
      orderSchema.safeParse({
        ...prepared,
        deliveries: [first, { ...first, id: context.newId() }],
      }).success,
    ).toBe(false);
  });

  it('maneja varios productos y rechaza excesos y productos ajenos', () => {
    const order = newOrder({ items: [shampoo, dye] });
    expect(prepare(order, { 0: 3, 1: 2 }).deliveries[0]?.items).toHaveLength(2);
    rejects(
      prepareDelivery(order, draft(item(order, 1).id, 3), context),
      'INSUFFICIENT_QUANTITY',
    );
    rejects(prepareDelivery(order, draft(item(newOrder()).id, 1), context), 'ITEM_NOT_FOUND');
    const line = { orderItemId: item(order).id, quantity: 1 };
    expect(
      prepareDeliverySchema.safeParse({ ...draft(line.orderItemId, 1), items: [line, line] })
        .success,
    ).toBe(false);
  });

  it('no incluye unidades rechazadas, pendientes ni encargadas', () => {
    const order = newOrder();
    const itemId = item(order).id;
    rejects(prepareDelivery(order, draft(itemId, 4), context), 'INSUFFICIENT_QUANTITY');
    const rejected = done(
      applyItemOperation(
        order,
        { type: 'reject', itemId, from: 'available', quantity: 3 },
        context,
      ),
    );
    rejects(prepareDelivery(rejected, draft(itemId, 1), context), 'INSUFFICIENT_QUANTITY');
  });

  it('se puede modificar y descartar', () => {
    const prepared = prepare(newOrder(), { 0: 1 });
    const deliveryId = preparedId(prepared);
    const updated = done(
      updatePreparedDelivery(
        prepared,
        { deliveryId, ...draft(item(prepared).id, 2), deliveryAddress: null },
        context,
      ),
    );
    expect(updated.deliveries[0]?.items[0]?.quantity).toBe(2);
    expect(done(discardPreparedDelivery(updated, { deliveryId }, context)).deliveries).toEqual([]);
  });

  it('no permite modificar, descartar ni reconfirmar una entrega completada', () => {
    const delivered = deliver(newOrder(), { 0: 1 });
    const deliveryId = delivered.deliveries[0]?.id ?? '';
    rejects(
      updatePreparedDelivery(
        delivered,
        { deliveryId, ...draft(item(delivered).id, 2), deliveryAddress: null },
        context,
      ),
      'DELIVERY_NOT_FOUND',
    );
    rejects(discardPreparedDelivery(delivered, { deliveryId }, context), 'DELIVERY_NOT_FOUND');
    rejects(confirmDelivery(delivered, { deliveryId }, context), 'DELIVERY_NOT_FOUND');
  });
});

describe('entrega completa y parcial', () => {
  const complete = (items: object[] = [shampoo]) =>
    newOrder({ deliveryPreference: 'complete', items });

  it('no confirma una entrega completa con unidades sin resolver', () => {
    rejects(confirm(prepare(complete(), { 0: 3 })), 'ORDER_NOT_COMPLETE');
  });

  it('exige todas las unidades confirmadas restantes', () => {
    const order = complete([dye, { ...dye, name: 'Crema ficticia' }]);
    rejects(confirm(prepare(order, { 0: 2 })), 'DELIVERY_NOT_COMPLETE');
    rejects(confirm(prepare(order, { 0: 2, 1: 1 })), 'DELIVERY_NOT_COMPLETE');
    expect(deliver(order, { 0: 2, 1: 2 }).status).toBe('delivered');
  });

  it('exige precio conocido, y cero es un precio conocido', () => {
    const unpriced = complete([{ ...dye, unitPriceCents: null }]);
    rejects(confirm(prepare(unpriced, { 0: 2 })), 'UNKNOWN_PRICE');
    expect(deliver(complete([{ ...dye, unitPriceCents: 0 }]), { 0: 2 }).status).toBe('delivered');
  });

  it('permite una parcial con unidades pendientes si las entregadas tienen precio', () => {
    const order = newOrder({ items: [shampoo, { ...dye, unitPriceCents: null }] });
    expect(deliver(order, { 0: 3 }).status).toBe('partially_delivered');
    rejects(confirm(prepare(order, { 1: 1 })), 'UNKNOWN_PRICE');
  });

  it('revalida al confirmar lo que se preparó con otras reglas', () => {
    const prepared = prepare(newOrder(), { 0: 1 });
    const { customerName, customerPhone, fulfillmentMode, deliveryAddress, notes } = prepared;
    const changed = done(
      updateOrder(
        prepared,
        {
          customerName,
          customerPhone,
          fulfillmentMode,
          deliveryPreference: 'complete',
          deliveryAddress,
          notes,
        },
        context,
      ),
    );
    rejects(confirm(changed), 'ORDER_NOT_COMPLETE');
  });
});

describe('envío y acuerdo de pago', () => {
  it('permite dejarlos pendientes al preparar, pero exige acuerdo al confirmar', () => {
    rejects(confirm(prepare(newOrder(), { 0: 1 }, null)), 'PAYMENT_AGREEMENT_REQUIRED');
  });

  it.each(PAYMENT_AGREEMENTS)('confirma con el acuerdo %s y costo conocido', (agreement) => {
    const delivered = deliver(newOrder(), { 0: 1 }, agreement, 8_000);
    expect(delivered.deliveries[0]).toMatchObject({
      paymentAgreement: agreement,
      shippingCostCents: 8_000,
    });
  });

  it('exige el costo cuando lo cobra el negocio', () => {
    rejects(
      confirm(prepare(newOrder(), { 0: 1 }, 'business_collects_all')),
      'SHIPPING_COST_REQUIRED',
    );
    deliver(newOrder(), { 0: 1 }, 'business_collects_all', 0);
  });

  it.each(['courier_collects_shipping', 'courier_advances_products'] as const)(
    'admite costo desconocido con %s',
    (agreement) => {
      expect(deliver(newOrder(), { 0: 1 }, agreement).deliveries[0]?.shippingCostCents).toBeNull();
    },
  );

  it('no aplica costo ni acuerdo a la recogida en tienda', () => {
    expect(deliver(pickup(), { 0: 1 }, null).status).toBe('partially_delivered');
    const order = pickup();
    const base = draft(item(order).id, 1);
    rejects(
      prepareDelivery(order, { ...base, shippingCostCents: 0 }, context),
      'SHIPPING_NOT_APPLICABLE',
    );
    rejects(
      prepareDelivery(order, { ...base, paymentAgreement: 'business_collects_all' }, context),
      'SHIPPING_NOT_APPLICABLE',
    );
  });

  it('conserva el costo y el contenido de cada entrega completada', () => {
    const first = deliver(newOrder(), { 0: 1 }, 'business_collects_all', 5_000);
    const second = deliver(first, { 0: 2 }, 'courier_collects_shipping', 9_000);
    expect(second.deliveries.map((delivery) => delivery.shippingCostCents)).toEqual([5_000, 9_000]);
    expect(second.deliveries[0]).toEqual(first.deliveries[0]);
    expect(first.deliveries).toHaveLength(1);
  });

  it('suma los envíos por encima del límite individual, sin contar los desconocidos', () => {
    let order = deliver(newOrder(), { 0: 1 }, 'business_collects_all', MAX_AMOUNT_CENTS);
    order = deliver(order, { 0: 1 }, 'business_collects_all', MAX_AMOUNT_CENTS);
    order = deliver(order, { 0: 1 }, 'courier_collects_shipping');
    expect(orderViewSchema.parse(toOrderView(order)).totals).toMatchObject({
      knownShippingCostCents: 2 * MAX_AMOUNT_CENTS,
      unknownShippingCount: 1,
      historicalOnly: false,
    });
  });
});

describe('dirección por entrega', () => {
  const original = orderInput.deliveryAddress;
  const other = 'Camino Ficticio 9, campo de prueba';

  const moveTo = (order: Order, deliveryAddress: string) => {
    const { customerName, customerPhone, fulfillmentMode, deliveryPreference, notes } = order;
    return updateOrder(
      order,
      {
        customerName,
        customerPhone,
        fulfillmentMode,
        deliveryPreference,
        deliveryAddress,
        notes,
      },
      context,
    );
  };

  const correct = (order: Order, deliveryAddress: string | null) =>
    updatePreparedDelivery(
      order,
      {
        deliveryId: preparedId(order),
        ...draft(item(order).id, 1),
        paymentAgreement: 'courier_collects_shipping',
        deliveryAddress,
      },
      context,
    );

  it('copia la del pedido y la conserva en lo ya entregado', () => {
    const first = deliver(newOrder(), { 0: 1 });
    const second = deliver(done(moveTo(first, other)), { 0: 1 });
    expect(second.deliveries.map((delivery) => delivery.deliveryAddress)).toEqual([
      original,
      other,
    ]);
    expect(second.deliveries[0]).toEqual(first.deliveries[0]);
  });

  it('no cambia la del pedido mientras una preparación apunte a otra', () => {
    const prepared = prepare(newOrder(), { 0: 1 });
    rejects(moveTo(prepared, other), 'PREPARED_DELIVERY_CONFLICT');
    done(moveTo(prepared, original));

    const corrected = done(correct(prepared, other));
    expect(done(moveTo(corrected, other)).deliveries[0]?.deliveryAddress).toBe(other);

    const discarded = done(
      discardPreparedDelivery(prepared, { deliveryId: preparedId(prepared) }, context),
    );
    done(moveTo(discarded, other));
  });

  it('exige dirección para confirmar un reparto', () => {
    const blank = done(correct(prepare(newOrder(), { 0: 1 }), ' '));
    rejects(confirm(blank), 'DELIVERY_ADDRESS_REQUIRED');
    const completed = deliver(newOrder(), { 0: 1 });
    expect(
      orderSchema.safeParse({
        ...completed,
        deliveries: [{ ...completed.deliveries[0], deliveryAddress: null }],
      }).success,
    ).toBe(false);
  });

  it('queda en null en la recogida aunque el pedido tenga dirección', () => {
    const order = newOrder({ fulfillmentMode: 'store_pickup' });
    const prepared = prepare(order, { 0: 1 }, null);
    expect(prepared.deliveries[0]?.deliveryAddress).toBeNull();
    rejects(
      updatePreparedDelivery(
        prepared,
        {
          deliveryId: preparedId(prepared),
          ...draft(item(prepared).id, 1),
          deliveryAddress: other,
        },
        context,
      ),
      'SHIPPING_NOT_APPLICABLE',
    );
  });

  it('no la admite como entrada al preparar', () => {
    const input = draft(item(newOrder()).id, 1);
    expect(prepareDeliverySchema.safeParse({ ...input, deliveryAddress: other }).success).toBe(
      false,
    );
  });
});
