/**
 * Entradas de formulario y API. Solo validan la forma de los datos; lo que depende del estado
 * del pedido lo deciden las operaciones de dominio.
 * Son estrictas para que nadie cuele cantidades de seguimiento como si fueran campos editables.
 */
import { z } from 'zod';
import { MAX_ITEMS, REQUESTABLE_STATUSES } from './catalog.ts';
import {
  amountSchema,
  customerNameSchema,
  dateSchema,
  deliveryLinesSchema,
  deliveryPreferenceSchema,
  fulfillmentModeSchema,
  idSchema,
  objectError,
  optionalTextSchema,
  paymentAgreementSchema,
  phoneSchema,
  positiveQuantitySchema,
  productNameSchema,
  quantitySchema,
} from './fields.ts';

const itemFields = {
  name: productNameSchema,
  requestedQuantity: positiveQuantitySchema,
  unitPriceCents: amountSchema,
  expectedArrivalDate: dateSchema.nullable(),
};

export const createItemSchema = z
  .strictObject({ ...itemFields, availableQuantity: quantitySchema }, objectError)
  .refine((item) => item.availableQuantity <= item.requestedQuantity, {
    error: 'La cantidad disponible no puede superar la solicitada.',
    path: ['availableQuantity'],
  });

const orderFields = {
  customerName: customerNameSchema,
  customerPhone: phoneSchema,
  fulfillmentMode: fulfillmentModeSchema,
  deliveryPreference: deliveryPreferenceSchema,
  deliveryAddress: optionalTextSchema,
  notes: optionalTextSchema,
};

export const hasRequiredAddress = (order: {
  fulfillmentMode: string;
  deliveryAddress: string | null;
}) => order.fulfillmentMode !== 'local_delivery' || Boolean(order.deliveryAddress);

const addressError = {
  error: 'La dirección es obligatoria para el reparto local.',
  path: ['deliveryAddress'],
};

export const createOrderSchema = z
  .strictObject(
    {
      ...orderFields,
      items: z
        .array(createItemSchema, { error: 'Agrega los productos del pedido.' })
        .min(1, { error: 'El pedido necesita al menos un producto.' })
        .max(MAX_ITEMS, { error: `El pedido admite hasta ${MAX_ITEMS} productos.` }),
    },
    objectError,
  )
  .refine(hasRequiredAddress, addressError);

export const updateOrderSchema = z
  .strictObject(orderFields, objectError)
  .refine(hasRequiredAddress, addressError);

export const updateItemSchema = z.strictObject({ itemId: idSchema, ...itemFields }, objectError);
export const removeItemSchema = z.strictObject({ itemId: idSchema }, objectError);

const operationTarget = { itemId: idSchema };
export const itemOperationSchema = z.discriminatedUnion(
  'type',
  [
    z.strictObject(
      {
        type: z.literal('accept_wait'),
        ...operationTarget,
        quantity: positiveQuantitySchema,
      },
      objectError,
    ),
    z.strictObject(
      {
        type: z.literal('reject'),
        ...operationTarget,
        quantity: positiveQuantitySchema,
        from: z.enum(['pending', 'ordered', 'available'], {
          error: 'Indica de qué cantidades se rechaza.',
        }),
      },
      objectError,
    ),
    z.strictObject(
      {
        type: z.literal('register_arrival'),
        ...operationTarget,
        quantity: positiveQuantitySchema,
      },
      objectError,
    ),
    z.strictObject(
      {
        type: z.literal('correct_availability'),
        ...operationTarget,
        availableQuantity: quantitySchema,
        // De dónde salen (o a dónde vuelven) las unidades que cambian.
        counterpart: z.enum(['pending', 'ordered'], {
          error: 'Indica si la corrección afecta a pendientes o a encargadas.',
        }),
      },
      objectError,
    ),
  ],
  { error: 'Operación de cantidades no válida.' },
);

const deliveryFields = {
  items: deliveryLinesSchema,
  shippingCostCents: amountSchema,
  paymentAgreement: paymentAgreementSchema,
};

export const prepareDeliverySchema = z.strictObject(deliveryFields, objectError);
/** Al preparar, la dirección se copia del pedido; aquí se corrige la de la preparación. */
export const updateDeliverySchema = z.strictObject(
  { deliveryId: idSchema, ...deliveryFields, deliveryAddress: optionalTextSchema },
  objectError,
);
/** Para confirmar o descartar la entrega preparada. */
export const deliveryReferenceSchema = z.strictObject({ deliveryId: idSchema }, objectError);

export const statusChangeSchema = z.strictObject(
  { status: z.enum(REQUESTABLE_STATUSES, { error: 'Ese estado no se puede asignar a mano.' }) },
  objectError,
);

export type CreateItemInput = z.infer<typeof createItemSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type RemoveItemInput = z.infer<typeof removeItemSchema>;
export type ItemOperationInput = z.infer<typeof itemOperationSchema>;
export type PrepareDeliveryInput = z.infer<typeof prepareDeliverySchema>;
export type UpdateDeliveryInput = z.infer<typeof updateDeliverySchema>;
export type DeliveryReferenceInput = z.infer<typeof deliveryReferenceSchema>;
export type StatusChangeInput = z.infer<typeof statusChangeSchema>;
