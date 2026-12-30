/** Los pedidos salen del dominio real; datos ficticios. */
import {
  confirmDelivery,
  createOrder,
  createOrderSchema,
  prepareDelivery,
  toOrderView,
  type DomainContext,
  type DomainResult,
  type Order,
} from '@encargo/shared';
import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatPhone,
  isOverdue,
  localDate,
  previewItems,
  summarizeProducts,
  summarizeShipping,
} from './format.ts';

it('una fecha sin hora es ese día en cualquier zona horaria', () => {
  expect(formatDate('2026-03-01')).toBe('1 mar 2026');
});

let sequence = 0;
const context: DomainContext = {
  now: '2026-01-15T18:00:00.000Z',
  newId: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
};

const item = (name: string, requested: number, available: number, price: number | null) => ({
  name,
  requestedQuantity: requested,
  availableQuantity: available,
  unitPriceCents: price,
  expectedArrivalDate: null,
});

const order = (...items: ReturnType<typeof item>[]): Order =>
  createOrder(
    createOrderSchema.parse({
      customerName: 'Clienta de Prueba',
      customerPhone: '6670000000',
      fulfillmentMode: 'local_delivery',
      deliveryPreference: 'partial',
      deliveryAddress: 'Calle Ficticia 123',
      notes: null,
      items,
    }),
    context,
  );

const done = (result: DomainResult): Order => {
  if (!result.ok) throw new Error(result.error.code);
  return result.order;
};

function deliverOne(source: Order, shippingCostCents: number | null): Order {
  const prepared = done(
    prepareDelivery(
      source,
      {
        items: [{ orderItemId: source.items[0]!.id, quantity: 1 }],
        paymentAgreement: 'courier_collects_shipping',
        shippingCostCents,
      },
      context,
    ),
  );
  const deliveryId = prepared.deliveries.at(-1)!.id;
  return done(confirmDelivery(prepared, { deliveryId }, context));
}

const products = (source: Order) => summarizeProducts(toOrderView(source));
const shipping = (source: Order) => summarizeShipping(toOrderView(source));
// Intl separa el símbolo con espacios que varían según la versión de ICU.
const plain = (text: string | null) => text?.replace(/\s/g, ' ');

describe('importe de productos', () => {
  it('muestra el subtotal cuando todo tiene precio', () => {
    const summary = products(order(item('Champú', 2, 2, 12_550)));
    expect(plain(summary.amount)).toBe('$251.00');
    expect(summary).toMatchObject({ warning: '', note: '' });
  });

  it('marca como incompleto un subtotal con unidades sin precio', () => {
    const summary = products(order(item('Champú', 1, 1, 10_000), item('Tinte', 2, 2, null)));
    expect(plain(summary.amount)).toBe('$100.00');
    expect(summary.warning).toBe('Incompleto: 2 unidades sin precio');
  });

  it('nunca presenta un precio desconocido como cero', () => {
    expect(products(order(item('Tinte', 2, 2, null)))).toMatchObject({
      amount: null,
      missing: 'Precio por definir',
    });
  });

  it('no muestra cero mientras no haya unidades confirmadas', () => {
    expect(products(order(item('Champú', 3, 0, 10_000)))).toEqual({
      amount: null,
      missing: 'Sin unidades confirmadas',
      warning: '',
      note: '3 unidades por confirmar, sin sumar',
    });
  });

  it('respeta un precio conocido de cero', () => {
    expect(plain(products(order(item('Muestra', 1, 1, 0))).amount)).toBe('$0.00');
  });
});

describe('envío', () => {
  const base = () => order(item('Champú', 3, 3, 10_000));

  it('no aparece sin entregas completadas', () => {
    expect(shipping(base())).toBeNull();
  });

  it('va aparte del subtotal de productos', () => {
    const delivered = deliverOne(base(), 8000);
    expect(plain(shipping(delivered))).toBe('Envío $80.00');
    expect(plain(products(delivered).amount)).toBe('$300.00');
  });

  it('distingue el costo desconocido del conocido', () => {
    const unknown = deliverOne(base(), null);
    expect(shipping(unknown)).toBe('Envío sin importe registrado');
    expect(plain(shipping(deliverOne(unknown, 5000)))).toBe('Envío $50.00 + 1 sin importe');
  });
});

describe('datos de la fila', () => {
  it('pone primero los productos que coinciden con la búsqueda', () => {
    const view = toOrderView(
      order(item('Champú', 1, 1, null), item('Peine', 1, 1, null), item('Tinte Rojo', 1, 1, null)),
    );
    const { shown, hidden } = previewItems(view, 'ROJO');
    expect(shown.map((line) => line.name)).toEqual(['Tinte Rojo', 'Champú']);
    expect(hidden).toBe(1);
  });

  it('agrupa el teléfono', () => {
    expect(formatPhone('6670000000')).toBe('667 000 0000');
  });
});

describe('fecha estimada vencida', () => {
  const line = { expectedArrivalDate: null, pendingQuantity: 1, orderedQuantity: 0 };
  const dated = { ...line, expectedArrivalDate: '2026-03-10' };

  it('solo avisa si la fecha pasó y algo sigue sin llegar', () => {
    expect(isOverdue(dated, '2026-03-11')).toBe(true);
    expect(isOverdue(dated, '2026-03-10')).toBe(false);
    expect(isOverdue({ ...dated, pendingQuantity: 0 }, '2026-03-11')).toBe(false);
    expect(isOverdue({ ...dated, pendingQuantity: 0, orderedQuantity: 1 }, '2026-03-11')).toBe(
      true,
    );
    expect(isOverdue(line, '2026-03-11')).toBe(false);
  });

  it('compara con el día local, sin pasar por UTC', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
