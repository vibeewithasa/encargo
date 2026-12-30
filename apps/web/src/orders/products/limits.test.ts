/**
 * Las cifras que enseña la pantalla tienen que ser justo las que acepta el dominio: ni una unidad
 * más ni una menos. Todo con datos ficticios construidos con las propias operaciones.
 */
import {
  applyItemOperation,
  confirmDelivery,
  createOrder,
  createOrderSchema,
  prepareDelivery,
  removeItem,
  toOrderView,
  type DomainContext,
  type DomainResult,
  type ItemOperationInput,
  type Order,
} from '@encargo/shared';
import { describe, expect, it } from 'vitest';
import { itemLimits, statusAfter } from './limits.ts';

let sequence = 0;
const context: DomainContext = {
  now: '2026-01-15T18:00:00.000Z',
  newId: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
};

const done = (result: DomainResult): Order => {
  if (!result.ok) throw new Error(result.error.code);
  return result.order;
};

const product = (name: string, requested: number, available: number) => ({
  name,
  requestedQuantity: requested,
  availableQuantity: available,
  unitPriceCents: 1_000,
  expectedArrivalDate: null,
});

const fresh = () =>
  createOrder(
    createOrderSchema.parse({
      customerName: 'Clienta de Prueba',
      customerPhone: '6670000000',
      fulfillmentMode: 'store_pickup',
      deliveryPreference: 'partial',
      deliveryAddress: null,
      notes: null,
      items: [product('Champú ficticio', 8, 5), product('Tinte ficticio', 1, 1)],
    }),
    context,
  );

const first = (order: Order) => order.items[0]!;

const operate = (order: Order, operation: Record<string, unknown>) =>
  applyItemOperation(
    order,
    { ...operation, itemId: first(order).id } as ItemOperationInput,
    context,
  );

const prepare = (order: Order, quantity: number) =>
  done(
    prepareDelivery(
      order,
      {
        items: [{ orderItemId: first(order).id, quantity }],
        paymentAgreement: null,
        shippingCostCents: null,
      },
      context,
    ),
  );

const deliver = (order: Order, quantity: number) => {
  const prepared = prepare(order, quantity);
  return done(
    confirmDelivery(prepared, { deliveryId: prepared.deliveries.at(-1)!.id }, context),
  );
};

/** Dos encargadas y una rechazada: 8 = 5 disponibles + 2 encargadas + 1 rechazada. */
const tracked = () => {
  const waiting = done(operate(fresh(), { type: 'accept_wait', quantity: 2 }));
  return done(operate(waiting, { type: 'reject', from: 'pending', quantity: 1 }));
};

const SCENARIOS: [string, () => Order][] = [
  ['recién registrado', fresh],
  ['con encargadas y rechazadas', tracked],
  ['con entrega preparada', () => prepare(fresh(), 3)],
  ['con todo lo disponible preparado', () => prepare(fresh(), 5)],
  ['con una entrega hecha', () => deliver(fresh(), 2)],
  ['con una entrega hecha y otra preparada', () => prepare(deliver(tracked(), 2), 1)],
];

describe.each(SCENARIOS)('límites de un pedido %s', (_name, build) => {
  const order = build();
  const view = toOrderView(order);
  const limits = itemLimits(view, view.items[0]!);

  it.each(['pending', 'ordered', 'available'] as const)(
    'se rechazan de %s hasta las que dice y ni una más',
    (from) => {
      const most = limits.rejectable[from];
      if (most > 0) expect(operate(order, { type: 'reject', from, quantity: most }).ok).toBe(true);
      expect(operate(order, { type: 'reject', from, quantity: most + 1 }).ok).toBe(false);
    },
  );

  it.each(['pending', 'ordered'] as const)(
    'la disponibilidad se corrige contra %s justo en ese intervalo',
    (counterpart) => {
      const { min } = limits.availability;
      const max = limits.availability.max[counterpart];
      const correct = (availableQuantity: number) =>
        operate(order, { type: 'correct_availability', availableQuantity, counterpart }).ok;

      expect([correct(min), correct(max)]).toEqual([true, true]);
      expect([correct(min - 1), correct(max + 1)]).toEqual([false, false]);
    },
  );

  it('ofrece quitar la línea solo si el dominio lo permite', () => {
    expect(limits.canRemove).toBe(removeItem(order, { itemId: first(order).id }, context).ok);
  });
});

describe('avisos antes de actuar', () => {
  it('distingue el seguimiento, la entrega y la última línea', () => {
    const of = (order: Order) => {
      const view = toOrderView(order);
      const { hasHistory, delivered, canRemove } = itemLimits(view, view.items[0]!);
      return { hasHistory, delivered, canRemove };
    };
    expect(of(fresh())).toEqual({ hasHistory: false, delivered: false, canRemove: true });
    expect(of(tracked())).toEqual({ hasHistory: true, delivered: false, canRemove: false });
    expect(of(deliver(fresh(), 1))).toEqual({
      hasHistory: true,
      delivered: true,
      canRemove: false,
    });
    const two = fresh();
    const single = done(removeItem(two, { itemId: two.items[1]!.id }, context));
    // La última línea no se quita, pero tampoco tiene historial.
    expect(of(single)).toEqual({ hasHistory: false, delivered: false, canRemove: false });
  });

  it('sabe que rechazar lo último cierra el pedido', () => {
    const order = fresh();
    const only = { ...order, items: [first(order)] };
    const reject = (from: 'pending' | 'available', quantity: number) => ({
      type: 'reject' as const,
      itemId: first(only).id,
      quantity,
      from,
    });
    const withoutPending = done(applyItemOperation(only, reject('pending', 3), context));

    expect(statusAfter(toOrderView(only), reject('pending', 3))).toBe('pending');
    expect(statusAfter(toOrderView(withoutPending), reject('available', 5))).toBe('cancelled');
  });
});
