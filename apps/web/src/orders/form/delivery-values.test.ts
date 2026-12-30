import { prepareDeliverySchema, updateDeliverySchema, type OrderView } from '@encargo/shared';
import { describe, expect, it } from 'vitest';
import {
  prepareResolver,
  toDeliveryInput,
  toDeliveryValues,
  toUpdateDeliveryInput,
  type DeliveryValues,
} from './delivery-values.ts';

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const written = (changes: Partial<DeliveryValues> = {}): DeliveryValues => ({
  items: [
    { orderItemId: id(1), quantity: '0' },
    { orderItemId: id(2), quantity: '2' },
    { orderItemId: id(3), quantity: ' ' },
  ],
  paymentAgreement: 'business_collects_all',
  shippingCostCents: '80.50',
  deliveryAddress: 'Calle Ficticia 123',
  ...changes,
});

const resolve = (values: DeliveryValues) =>
  prepareResolver(true)(values, undefined, { fields: {}, shouldUseNativeValidation: false });

describe('de lo escrito al contrato', () => {
  it('solo envía los productos elegidos y el costo en centavos', () => {
    expect(prepareDeliverySchema.parse(toDeliveryInput(written(), true))).toEqual({
      items: [{ orderItemId: id(2), quantity: 2 }],
      paymentAgreement: 'business_collects_all',
      shippingCostCents: 8_050,
    });
  });

  it('un costo vacío es desconocido y cero es cero', () => {
    const cost = (shippingCostCents: string) =>
      toDeliveryInput(written({ shippingCostCents }), true).shippingCostCents;
    expect(cost('')).toBeNull();
    expect(cost('0')).toBe(0);
    expect(toDeliveryInput(written({ paymentAgreement: '' }), true).paymentAgreement).toBeNull();
  });

  it('en recogida no envía condiciones de reparto', () => {
    expect(updateDeliverySchema.parse(toUpdateDeliveryInput(id(9), written(), false))).toMatchObject(
      { paymentAgreement: null, shippingCostCents: null, deliveryAddress: null },
    );
  });

  it('propone todo lo disponible y, al corregir, lo que ya estaba preparado', () => {
    const order = {
      items: [
        { id: id(1), availableQuantity: 3 },
        { id: id(2), availableQuantity: 0 },
        { id: id(3), availableQuantity: 1 },
      ],
    } as OrderView;
    expect(toDeliveryValues(order).items).toEqual([
      { orderItemId: id(1), quantity: '3' },
      { orderItemId: id(3), quantity: '1' },
    ]);
    const prepared = {
      id: id(9),
      orderId: id(8),
      deliveredAt: null,
      deliveryAddress: null,
      shippingCostCents: 0,
      paymentAgreement: null,
      items: [{ orderItemId: id(3), quantity: 1 }],
    };
    expect(toDeliveryValues(order, prepared)).toMatchObject({
      items: [
        { orderItemId: id(1), quantity: '0' },
        { orderItemId: id(3), quantity: '1' },
      ],
      shippingCostCents: '0.00',
      paymentAgreement: '',
    });
  });
});

describe('errores del esquema compartido', () => {
  it('cada uno vuelve a la fila de la que salió, aunque haya filas sin elegir', async () => {
    const { errors } = await resolve(
      written({
        items: [
          { orderItemId: id(1), quantity: '' },
          { orderItemId: id(2), quantity: '1.5' },
        ],
      }),
    );
    expect(errors.items?.[0]).toBeUndefined();
    expect(errors.items?.[1]?.quantity?.message).toBeTruthy();
  });

  it('sin ningún producto da el mensaje del contrato', async () => {
    const { errors } = await resolve(written({ items: [{ orderItemId: id(1), quantity: '0' }] }));
    expect(errors.items?.message).toBe('La entrega necesita al menos un producto.');
  });

  it('un costo imposible da el mismo mensaje que la API', async () => {
    const { errors } = await resolve(written({ shippingCostCents: '1.234' }));
    expect(errors.shippingCostCents?.message).toBe(
      'Escribe un importe válido, sin fracciones de centavo.',
    );
  });
});
