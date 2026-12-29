/** Pedido tal como se guardará y tal como se expone, con las invariantes que siempre cumple. */
import { z } from 'zod';
import { availableQuantity, preparedDelivery } from './calculations.ts';
import { MAX_ITEMS, ORDER_STATUSES } from './catalog.ts';
import {
  amountSchema,
  customerNameSchema,
  dateSchema,
  deliveryLinesSchema,
  deliveryPreferenceSchema,
  fulfillmentModeSchema,
  idSchema,
  optionalTextSchema,
  paymentAgreementSchema,
  phoneSchema,
  positiveQuantitySchema,
  productNameSchema,
  quantitySchema,
  timestampSchema,
} from './fields.ts';
import { hasRequiredAddress } from './inputs.ts';
import { deriveStatus, lineError, shippingError } from './rules.ts';

const itemShape = z.object({
  id: idSchema,
  orderId: idSchema,
  name: productNameSchema,
  requestedQuantity: positiveQuantitySchema,
  pendingQuantity: quantitySchema,
  orderedQuantity: quantitySchema,
  rejectedQuantity: quantitySchema,
  unitPriceCents: amountSchema,
  expectedArrivalDate: dateSchema.nullable(),
});

export const orderItemSchema = itemShape.refine(
  (item) =>
    item.pendingQuantity + item.orderedQuantity + item.rejectedQuantity <= item.requestedQuantity,
  { error: 'Las cantidades del producto superan lo solicitado.' },
);

export const deliverySchema = z.object({
  id: idSchema,
  orderId: idSchema,
  deliveredAt: timestampSchema.nullable(),
  // Copia del destino de esta entrega; null en la recogida en tienda.
  deliveryAddress: optionalTextSchema,
  shippingCostCents: amountSchema,
  paymentAgreement: paymentAgreementSchema,
  items: deliveryLinesSchema,
});

const orderShape = z.object({
  id: idSchema,
  customerName: customerNameSchema,
  customerPhone: phoneSchema,
  fulfillmentMode: fulfillmentModeSchema,
  deliveryPreference: deliveryPreferenceSchema,
  deliveryAddress: optionalTextSchema,
  notes: optionalTextSchema,
  status: z.enum(ORDER_STATUSES),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  items: z.array(orderItemSchema).min(1).max(MAX_ITEMS),
  deliveries: z.array(deliverySchema),
});

export const orderSchema = orderShape.superRefine((order, context) => {
  const fail = (message: string) => context.addIssue({ code: 'custom', message });
  const prepared = preparedDelivery(order);

  if (order.items.some((item) => item.orderId !== order.id)) fail('Hay productos de otro pedido.');
  if (order.deliveries.some((delivery) => delivery.orderId !== order.id)) {
    fail('Hay entregas de otro pedido.');
  }
  if (new Set(order.items.map((item) => item.id)).size !== order.items.length) {
    fail('Hay productos repetidos.');
  }
  if (order.deliveries.filter((delivery) => delivery.deliveredAt === null).length > 1) {
    fail('Solo puede haber una entrega preparada.');
  }
  if (order.items.some((item) => availableQuantity(item, order.deliveries) < 0)) {
    fail('Se entregó más de lo disponible.');
  }
  for (const delivery of order.deliveries) {
    if (delivery.items.some((line) => !order.items.some((item) => item.id === line.orderItemId))) {
      fail('Una entrega referencia un producto ajeno al pedido.');
    }
    const shipping = shippingError(order.fulfillmentMode, delivery, delivery.deliveredAt !== null);
    if (shipping) fail('Los datos de envío de una entrega no son coherentes.');
  }
  if (prepared && lineError(order, prepared.items)) fail('La entrega preparada no es posible.');
  if (prepared && order.status === 'cancelled') {
    fail('Un pedido cancelado no puede tener una entrega preparada.');
  }
  if (!hasRequiredAddress(order)) fail('Falta la dirección de reparto.');
  if (deriveStatus(order) !== order.status) fail('El estado no concuerda con las cantidades.');
});

const itemViewSchema = itemShape.extend({
  deliveredQuantity: quantitySchema,
  availableQuantity: quantitySchema,
  confirmedQuantity: quantitySchema,
});

/**
 * Los totales son sumas: no llevan el tope de un importe individual. `z.int()` exige que sigan
 * siendo enteros seguros.
 */
export const orderTotalsSchema = z.object({
  knownSubtotalCents: z.int().min(0),
  unpricedQuantity: z.int().min(0),
  hasUnknownPrices: z.boolean(),
});

export const shippingTotalsSchema = z.object({
  knownShippingCostCents: z.int().min(0),
  unknownShippingCount: z.int().min(0),
});

/** Representación de salida: añade las cantidades y totales calculados. */
export const orderViewSchema = orderShape.extend({
  items: z.array(itemViewSchema),
  totals: z.object({
    ...orderTotalsSchema.shape,
    ...shippingTotalsSchema.shape,
    // Pedido cancelado: los importes son registro, no algo por entregar ni pagar.
    historicalOnly: z.boolean(),
  }),
});

export type OrderItem = z.infer<typeof itemShape>;
export type Delivery = z.infer<typeof deliverySchema>;
export type DeliveryLine = Delivery['items'][number];
export type Order = z.infer<typeof orderShape>;
export type OrderTotals = z.infer<typeof orderTotalsSchema>;
export type ShippingTotals = z.infer<typeof shippingTotalsSchema>;
export type OrderView = z.infer<typeof orderViewSchema>;
