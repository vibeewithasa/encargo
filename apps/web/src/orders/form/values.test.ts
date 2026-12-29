import {
  createOrder,
  createOrderSchema,
  toOrderView,
  updateOrderSchema,
  type OrderView,
} from '@encargo/shared';
import { describe, expect, it } from 'vitest';
import { backToList, readOrderPageState } from '../navigation.ts';
import {
  emptyItem,
  emptyOrder,
  previewOrder,
  toCreateInput,
  toGeneralValues,
  toItemInput,
  toUpdateInput,
  type ItemValues,
  type OrderValues,
} from './values.ts';

const item = (changes: Partial<ItemValues> = {}): ItemValues => ({
  ...emptyItem(),
  name: 'Champú ficticio',
  requestedQuantity: '3',
  unitPriceCents: '125.50',
  ...changes,
});

const order = (changes: Partial<OrderValues> = {}): OrderValues => ({
  ...emptyOrder(),
  customerName: 'Ana Prueba',
  customerPhone: '+52 669 123 4567',
  items: [item()],
  ...changes,
});

const messages = (values: OrderValues) =>
  createOrderSchema
    .safeParse(toCreateInput(values))
    .error?.issues.map(({ path, message }) => [path.join('.'), message]);

const saved = (values: OrderValues): OrderView => {
  let next = 0;
  return toOrderView(
    createOrder(createOrderSchema.parse(toCreateInput(values)), {
      now: '2026-01-15T18:00:00.000Z',
      newId: () => `00000000-0000-4000-8000-${String((next += 1)).padStart(12, '0')}`,
    }),
  );
};

describe('lo escrito se convierte en la entrada del contrato', () => {
  it.each([
    ['125.50', 12_550],
    ['0', 0],
    [' 19.9 ', 1990],
    ['1000000', 100_000_000],
  ])('el precio «%s» son %i centavos', (written, cents) => {
    expect(toItemInput(item({ unitPriceCents: written })).unitPriceCents).toBe(cents);
  });

  it('un precio por confirmar es desconocido, se haya escrito algo o no', () => {
    const input = toItemInput(item({ priceUnknown: true, unitPriceCents: '10' }));
    expect(input.unitPriceCents).toBeNull();
  });

  it.each([
    ['all', '', 3],
    ['partial', '2', 2],
    ['none', '2', 0],
  ] as const)('disponibilidad %s', (availability, written, available) => {
    const input = toItemInput(item({ availability, availableQuantity: written }));
    expect(input.availableQuantity).toBe(available);
  });

  it('solo envía la fecha estimada cuando falta algo por llegar', () => {
    const date = { expectedArrivalDate: '2026-02-01' };
    expect(toItemInput(item(date)).expectedArrivalDate).toBeNull();
    expect(toItemInput(item({ ...date, availability: 'none' })).expectedArrivalDate).toBe(
      '2026-02-01',
    );
  });

  it('solo envía la dirección en el reparto local', () => {
    const written = { deliveryAddress: 'Calle Ficticia 1' };
    expect(toCreateInput(order(written)).deliveryAddress).toBeNull();
    expect(
      toCreateInput(order({ ...written, fulfillmentMode: 'local_delivery' })).deliveryAddress,
    ).toBe('Calle Ficticia 1');
  });
});

describe('los mensajes son los del esquema compartido', () => {
  it.each<[string, Partial<ItemValues>, string, string]>([
    [
      'un precio vacío sin marcar como pendiente',
      { unitPriceCents: '' },
      'items.0.unitPriceCents',
      'Escribe un importe válido, sin fracciones de centavo.',
    ],
    [
      'un precio con tres decimales',
      { unitPriceCents: '1.999' },
      'items.0.unitPriceCents',
      'Escribe un importe válido, sin fracciones de centavo.',
    ],
    [
      'un precio negativo',
      { unitPriceCents: '-1' },
      'items.0.unitPriceCents',
      'El importe no puede ser negativo.',
    ],
    [
      'una cantidad vacía',
      { requestedQuantity: '' },
      'items.0.requestedQuantity',
      'La cantidad debe ser un número entero.',
    ],
    [
      'una cantidad cero',
      { requestedQuantity: '0' },
      'items.0.requestedQuantity',
      'La cantidad debe ser al menos 1.',
    ],
    [
      'más disponibles que solicitadas',
      { availability: 'partial', availableQuantity: '4' },
      'items.0.availableQuantity',
      'La cantidad disponible no puede superar la solicitada.',
    ],
    [
      'una cantidad negativa',
      { requestedQuantity: '-2' },
      'items.0.requestedQuantity',
      'La cantidad debe ser al menos 1.',
    ],
  ])('%s', (_name, changes, path, message) => {
    expect(messages(order({ items: [item(changes)] }))).toContainEqual([path, message]);
  });
});

describe('edición de datos generales', () => {
  it('lo guardado vuelve al formulario y se envía igual', () => {
    const view = saved(order({ fulfillmentMode: 'local_delivery', deliveryAddress: 'Calle 1' }));
    const values = toGeneralValues(view);
    expect(values).toMatchObject({ customerPhone: '669 123 4567', notes: '' });
    expect(updateOrderSchema.parse(toUpdateInput(values, view))).toMatchObject({
      customerPhone: '6691234567',
      deliveryAddress: 'Calle 1',
      notes: null,
    });
  });

  it('no borra la dirección guardada de un pedido de recogida, que no se muestra', () => {
    const view = { ...saved(order()), deliveryAddress: 'Calle guardada' };
    expect(toUpdateInput(toGeneralValues(view), view).deliveryAddress).toBe('Calle guardada');
  });

  it('al pasar de reparto a recogida no conserva la dirección', () => {
    const view = saved(order({ fulfillmentMode: 'local_delivery', deliveryAddress: 'Calle 1' }));
    const values = { ...toGeneralValues(view), fulfillmentMode: 'store_pickup' as const };
    expect(toUpdateInput(values, view).deliveryAddress).toBeNull();
  });
});

describe('resumen mientras se escribe', () => {
  it('suma lo confirmado con precio y separa lo desconocido y lo pendiente', () => {
    const preview = previewOrder([
      item({ availability: 'partial', availableQuantity: '2' }),
      item({ priceUnknown: true }),
      item({ unitPriceCents: '' }),
    ]);
    expect(preview.totals).toMatchObject({ knownSubtotalCents: 25_100, unpricedQuantity: 6 });
    expect(preview.items.reduce((sum, line) => sum + line.pendingQuantity, 0)).toBe(1);
    expect(preview.incomplete).toBe(0);
  });

  it('deja fuera las líneas cuyas cantidades aún no valen', () => {
    const preview = previewOrder([
      item({ requestedQuantity: '' }),
      item({ availability: 'partial', availableQuantity: '9' }),
    ]);
    expect(preview).toMatchObject({ items: [], incomplete: 2 });
  });
});

describe('volver al listado', () => {
  it('conserva sus filtros y su página', () => {
    expect(backToList('?q=ana&page=2')).toEqual({ pathname: '/pedidos', search: 'q=ana&page=2' });
  });

  it('nunca sale del listado, venga lo que venga en el historial', () => {
    expect(backToList('https://ejemplo.invalid/?otro=1')).toEqual({
      pathname: '/pedidos',
      search: '',
    });
    expect(readOrderPageState(null)).toEqual({ from: '', created: false });
    expect(readOrderPageState({ from: 5, created: 'sí' })).toEqual({ from: '', created: false });
  });
});
