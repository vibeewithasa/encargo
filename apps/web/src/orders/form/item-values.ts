/**
 * Lo que se escribe al gestionar los productos de un pedido ya registrado y su conversión a las
 * acciones del contrato. Como en `values.ts`, aquí no se valida nada: decide el esquema compartido.
 */
import {
  createItemSchema,
  itemOperationSchema,
  updateItemSchema,
  type ItemOperationInput,
  type UpdateItemInput,
} from '@encargo/shared';
import type { Path } from 'react-hook-form';
import { z } from 'zod';
import type { ItemView } from '../products/limits.ts';
import {
  resolverFor,
  toCents,
  toItemInput,
  toNumber,
  type ItemValues,
  type NoMissingPaths,
} from './values.ts';

/** Un producto nuevo se escribe igual que en el alta, así que reutiliza sus campos y sus rutas. */
export interface NewItemValues {
  items: [ItemValues];
}

export type EditItemValues = Omit<ItemValues, 'availability' | 'availableQuantity'>;

export interface OperationValues {
  quantity: string;
  from: 'pending' | 'ordered' | 'available';
  availableQuantity: string;
  counterpart: 'pending' | 'ordered';
}

export type OperationType = ItemOperationInput['type'];

const newItemSchema = z.object({ items: z.tuple([createItemSchema]) });

export const toEditValues = (item: ItemView): EditItemValues => ({
  name: item.name,
  requestedQuantity: String(item.requestedQuantity),
  unitPriceCents: item.unitPriceCents === null ? '' : (item.unitPriceCents / 100).toFixed(2),
  priceUnknown: item.unitPriceCents === null,
  expectedArrivalDate: item.expectedArrivalDate ?? '',
});

export const toUpdateItemInput = (itemId: string, values: EditItemValues): UpdateItemInput => ({
  itemId,
  name: values.name,
  requestedQuantity: toNumber(values.requestedQuantity),
  unitPriceCents: values.priceUnknown ? null : toCents(values.unitPriceCents),
  expectedArrivalDate: values.expectedArrivalDate || null,
});

export function toOperationInput(
  type: OperationType,
  itemId: string,
  values: OperationValues,
): ItemOperationInput {
  switch (type) {
    case 'accept_wait':
    case 'register_arrival':
      return { type, itemId, quantity: toNumber(values.quantity) };
    case 'reject':
      return { type, itemId, quantity: toNumber(values.quantity), from: values.from };
    case 'correct_availability':
      return {
        type,
        itemId,
        availableQuantity: toNumber(values.availableQuantity),
        counterpart: values.counterpart,
      };
  }
}

type KeysOfUnion<Union> = Union extends unknown ? keyof Union : never;

/**
 * Solo tipos, como `UnmatchedPaths`: cada dato que puede fallar en una acción es un campo de su
 * formulario. `type` e `itemId` no se escriben: los pone la pantalla.
 */
export type UnmatchedItemPaths = [
  NoMissingPaths<Exclude<Path<z.input<typeof newItemSchema>>, Path<NewItemValues>>>,
  NoMissingPaths<
    Exclude<Path<z.input<typeof updateItemSchema>>, Path<EditItemValues> | 'itemId'>
  >,
  NoMissingPaths<
    Exclude<
      KeysOfUnion<z.input<typeof itemOperationSchema>>,
      keyof OperationValues | 'type' | 'itemId'
    >
  >,
];

export const addItemResolver = resolverFor(newItemSchema, (values: NewItemValues) => ({
  items: [toItemInput(values.items[0])] as [ReturnType<typeof toItemInput>],
}));

export const editItemResolver = (itemId: string) =>
  resolverFor(updateItemSchema, (values: EditItemValues) => toUpdateItemInput(itemId, values));

export const operationResolver = (type: OperationType, itemId: string) =>
  resolverFor(itemOperationSchema, (values: OperationValues) =>
    toOperationInput(type, itemId, values),
  );
