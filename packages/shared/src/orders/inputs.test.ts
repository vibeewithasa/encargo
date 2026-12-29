import { describe, expect, it } from 'vitest';
import { orderListQuerySchema } from './api.ts';
import { MAX_AMOUNT_CENTS, MAX_ITEMS, MAX_QUANTITY } from './catalog.ts';
import { phoneSearchDigits } from './fields.ts';
import * as inputs from './inputs.ts';
import { orderInput, shampoo } from './test-support.ts';

const { createOrderSchema, itemOperationSchema, statusChangeSchema, updateItemSchema } = inputs;

const parse = (overrides: Record<string, unknown> = {}) =>
  createOrderSchema.safeParse({ ...orderInput, ...overrides });

const errorPaths = (result: ReturnType<typeof parse>) =>
  result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));

describe('createOrderSchema', () => {
  it.each([
    '6670000000',
    '667 000 0000',
    '(667) 000-0000',
    '+52 667.000.0000',
    '+526670000000',
    '+52 1 667 000 0000',
    '+52 1 (667) 000-0000',
    '+5216670000000',
  ])(
    'normaliza el teléfono %s',
    (customerPhone) => {
      expect(parse({ customerPhone }).data?.customerPhone).toBe('6670000000');
    },
  );

  it.each([
    '',
    '667000000',
    '66700000000',
    '+1 667 000 0000',
    '667000000a',
    '+52 667 000 000',
    '+52 1 667 000 000',
    '+52 1 667 000 00000',
    '+52 2 667 000 0000',
    '521 667 000 0000',
    '1667000000',
  ])(
    'rechaza el teléfono "%s"',
    (customerPhone) => {
      expect(errorPaths(parse({ customerPhone }))).toEqual(['customerPhone']);
    },
  );

  it('informa a la vez los obligatorios, con mensajes en español', () => {
    const result = parse({ customerName: '  ', customerPhone: '1', deliveryAddress: ' ' });
    expect(errorPaths(result)).toEqual(['customerName', 'customerPhone', 'deliveryAddress']);
    expect(result.error?.issues[0]?.message).toBe('El nombre del cliente es obligatorio.');
  });

  it('solo exige dirección para el reparto local', () => {
    expect(errorPaths(parse({ deliveryAddress: null }))).toEqual(['deliveryAddress']);
    expect(parse({ fulfillmentMode: 'store_pickup', deliveryAddress: null }).success).toBe(true);
  });

  it('normaliza las notas vacías a null', () => {
    expect(parse({ notes: '   ' }).data?.notes).toBeNull();
  });

  it('exige al menos un producto', () => {
    expect(errorPaths(parse({ items: [] }))).toEqual(['items']);
  });

  it.each([
    ['requestedQuantity', 0],
    ['requestedQuantity', -1],
    ['requestedQuantity', 1.5],
    ['requestedQuantity', Number.NaN],
    ['availableQuantity', -1],
    ['availableQuantity', 6],
    ['unitPriceCents', -1],
    ['unitPriceCents', 99.5],
  ])('rechaza %s = %s', (field, value) => {
    expect(errorPaths(parse({ items: [{ ...shampoo, [field]: value }] }))).toContain(
      `items.0.${field}`,
    );
  });

  it('aplica los límites individuales y admite justo el máximo', () => {
    const line = {
      ...shampoo,
      requestedQuantity: MAX_QUANTITY,
      availableQuantity: MAX_QUANTITY,
      unitPriceCents: MAX_AMOUNT_CENTS,
    };
    const lines = (count: number) => Array.from({ length: count }, () => line);
    expect(parse({ items: lines(MAX_ITEMS) }).success).toBe(true);
    expect(errorPaths(parse({ items: lines(MAX_ITEMS + 1) }))).toEqual(['items']);
    expect(
      errorPaths(parse({ items: [{ ...line, requestedQuantity: MAX_QUANTITY + 1 }] })),
    ).toEqual(['items.0.requestedQuantity']);
    expect(
      errorPaths(parse({ items: [{ ...line, unitPriceCents: MAX_AMOUNT_CENTS + 1 }] })),
    ).toEqual(['items.0.unitPriceCents']);
    const delivery = {
      items: [{ orderItemId: '00000000-0000-4000-8000-000000000001', quantity: 1 }],
      paymentAgreement: null,
    };
    const shipping = (shippingCostCents: number) =>
      inputs.prepareDeliverySchema.safeParse({ ...delivery, shippingCostCents }).success;
    expect(shipping(MAX_AMOUNT_CENTS)).toBe(true);
    expect(shipping(MAX_AMOUNT_CENTS + 1)).toBe(false);
  });

  it('distingue precio desconocido de precio cero', () => {
    const price = (unitPriceCents: number | null) =>
      parse({ items: [{ ...shampoo, unitPriceCents }] }).data?.items[0]?.unitPriceCents;
    expect(price(null)).toBeNull();
    expect(price(0)).toBe(0);
  });

  it('no admite cantidades de seguimiento enviadas por el cliente', () => {
    expect(parse({ items: [{ ...shampoo, rejectedQuantity: 1 }] }).success).toBe(false);
    expect(
      updateItemSchema.safeParse({
        itemId: '00000000-0000-4000-8000-000000000001',
        name: 'Champú ficticio',
        requestedQuantity: 1,
        unitPriceCents: null,
        expectedArrivalDate: null,
        pendingQuantity: 0,
      }).success,
    ).toBe(false);
  });
});

describe('esquemas de operaciones', () => {
  it('exige una cantidad positiva en las operaciones', () => {
    const operation = { type: 'accept_wait', itemId: '00000000-0000-4000-8000-000000000001' };
    expect(itemOperationSchema.safeParse({ ...operation, quantity: 1 }).success).toBe(true);
    expect(itemOperationSchema.safeParse({ ...operation, quantity: 0 }).success).toBe(false);
  });

  it.each(['pending', 'to_order', 'partially_delivered', 'delivered'])(
    'no permite asignar a mano el estado %s',
    (status) => {
      expect(statusChangeSchema.safeParse({ status }).success).toBe(false);
    },
  );
});

describe('mensajes de validación', () => {
  const schemas = Object.entries(inputs).filter(([name]) => name.endsWith('Schema'));

  it.each(schemas)('%s responde en español ante datos mal formados', (_name, schema) => {
    if (!('safeParse' in schema)) throw new Error('No es un esquema');
    for (const value of [null, {}, { extra: true }]) {
      const messages = schema.safeParse(value).error?.issues.map((issue) => issue.message) ?? [];
      expect(messages.length).toBeGreaterThan(0);
      for (const message of messages) expect(message).not.toMatch(/invalid|unrecognized|expected/i);
    }
  });
});

describe('carácter NUL', () => {
  const message = 'El texto contiene un carácter no permitido (NUL).';

  it.each([
    ['customerName', { customerName: 'Ana\0' }],
    ['deliveryAddress', { deliveryAddress: 'Calle\0 1' }],
    ['notes', { notes: '\0' }],
    ['items.0.name', { items: [{ ...shampoo, name: 'Champú\0' }] }],
  ])('se rechaza en %s con un mensaje claro', (path, overrides) => {
    const result = parse(overrides);
    expect(errorPaths(result)).toEqual([path]);
    expect(result.error?.issues[0]?.message).toBe(message);
  });

  it('se rechaza en el teléfono y en la búsqueda', () => {
    expect(errorPaths(parse({ customerPhone: '667000\x00000' }))).toEqual(['customerPhone']);
    expect(orderListQuerySchema.safeParse({ q: 'a\0' }).error?.issues[0]?.message).toBe(message);
  });
});

describe('phoneSearchDigits', () => {
  it.each([
    ['+52 667 000 0000', '6670000000'],
    ['+52 1 (667) 000-0000', '6670000000'],
    ['+52 667 000', '667000'],
    ['000.0000', '0000000'],
  ])('reduce "%s" a %s', (search, digits) => {
    expect(phoneSearchDigits(search)).toBe(digits);
  });

  it.each(['', '+52', '66', 'Tinte 100', '+1 667'])('ignora "%s"', (search) => {
    expect(phoneSearchDigits(search)).toBeNull();
  });
});
