import { itemOperationSchema, orderActionSchema, updateItemSchema } from '@encargo/shared';
import { describe, expect, it } from 'vitest';
import type { ItemView } from '../products/limits.ts';
import {
  toEditValues,
  toOperationInput,
  toUpdateItemInput,
  type OperationValues,
} from './item-values.ts';

const ID = '00000000-0000-4000-8000-000000000001';

const line: ItemView = {
  id: ID,
  orderId: ID,
  name: 'Champú ficticio',
  requestedQuantity: 3,
  pendingQuantity: 1,
  orderedQuantity: 0,
  rejectedQuantity: 0,
  deliveredQuantity: 0,
  availableQuantity: 2,
  confirmedQuantity: 2,
  unitPriceCents: 18_905,
  expectedArrivalDate: null,
};

const written: OperationValues = {
  quantity: '2',
  from: 'ordered',
  availableQuantity: '0',
  counterpart: 'pending',
};

describe('edición de un producto registrado', () => {
  it('lo guardado vuelve al formulario y se envía igual', () => {
    const values = toEditValues(line);
    expect(values).toMatchObject({ unitPriceCents: '189.05', priceUnknown: false });
    expect(updateItemSchema.parse(toUpdateItemInput(ID, values))).toEqual({
      itemId: ID,
      name: line.name,
      requestedQuantity: 3,
      unitPriceCents: 18_905,
      expectedArrivalDate: null,
    });
  });

  it('un precio pendiente sigue siendo desconocido y uno vacío sin marcar es un error', () => {
    const unknown = toEditValues({ ...line, unitPriceCents: null });
    expect(toUpdateItemInput(ID, unknown).unitPriceCents).toBeNull();

    const emptied = toUpdateItemInput(ID, { ...unknown, priceUnknown: false });
    expect(updateItemSchema.safeParse(emptied).error?.issues[0]?.message).toBe(
      'Escribe un importe válido, sin fracciones de centavo.',
    );
  });
});

describe('operaciones sobre cantidades', () => {
  it.each([
    ['accept_wait', { quantity: 2 }],
    ['register_arrival', { quantity: 2 }],
    ['reject', { quantity: 2, from: 'ordered' }],
    ['correct_availability', { availableQuantity: 0, counterpart: 'pending' }],
  ] as const)('%s envía solo lo que su contrato admite', (type, fields) => {
    const input = toOperationInput(type, ID, written);
    expect(input).toEqual({ type, itemId: ID, ...fields });
    expect(orderActionSchema.safeParse({ type: 'apply_item_operation', input }).success).toBe(true);
  });

  it.each(['', 'dos', '0', '1.5'])('la cantidad «%s» la rechaza el esquema compartido', (text) => {
    const input = toOperationInput('accept_wait', ID, { ...written, quantity: text });
    expect(itemOperationSchema.safeParse(input).success).toBe(false);
  });
});
