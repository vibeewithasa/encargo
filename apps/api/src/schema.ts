/**
 * Tablas del agregado Pedido. Aquí van las restricciones que caben en una fila o en un índice; las
 * que dependen de varias filas las aplica el dominio dentro de la transacción.
 * Las columnas `seq` solo conservan el orden de inserción al reconstruir el pedido.
 */
import {
  DELIVERY_PREFERENCES,
  FULFILLMENT_MODES,
  MAX_AMOUNT_CENTS,
  MAX_NAME_LENGTH,
  MAX_QUANTITY,
  MAX_TEXT_LENGTH,
  ORDER_STATUSES,
  PAYMENT_AGREEMENTS,
} from '@encargo/shared';
import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

// Un CHECK no admite parámetros: los valores, todos constantes del código, van literales.
const oneOf = (column: AnyPgColumn, values: readonly string[]) =>
  sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`;

const between = (column: AnyPgColumn, minimum: number, maximum: number) =>
  sql`${column} between ${sql.raw(String(minimum))} and ${sql.raw(String(maximum))}`;

const moment = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const insertionOrder = () => integer('seq').notNull().generatedAlwaysAsIdentity();

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey(),
    customerName: varchar('customer_name', { length: MAX_NAME_LENGTH }).notNull(),
    customerPhone: text('customer_phone').notNull(),
    fulfillmentMode: text('fulfillment_mode', { enum: FULFILLMENT_MODES }).notNull(),
    deliveryPreference: text('delivery_preference', { enum: DELIVERY_PREFERENCES }).notNull(),
    deliveryAddress: varchar('delivery_address', { length: MAX_TEXT_LENGTH }),
    notes: varchar('notes', { length: MAX_TEXT_LENGTH }),
    status: text('status', { enum: ORDER_STATUSES }).notNull(),
    createdAt: moment('created_at').notNull(),
    updatedAt: moment('updated_at').notNull(),
  },
  (table) => [
    check('orders_customer_name_check', sql`btrim(${table.customerName}) <> ''`),
    check('orders_customer_phone_check', sql`${table.customerPhone} ~ '^[2-9][0-9]{9}$'`),
    check('orders_fulfillment_mode_check', oneOf(table.fulfillmentMode, FULFILLMENT_MODES)),
    check(
      'orders_delivery_preference_check',
      oneOf(table.deliveryPreference, DELIVERY_PREFERENCES),
    ),
    check('orders_status_check', oneOf(table.status, ORDER_STATUSES)),
    check(
      'orders_delivery_address_check',
      sql`${table.fulfillmentMode} <> 'local_delivery' or ${table.deliveryAddress} is not null`,
    ),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    name: varchar('name', { length: MAX_NAME_LENGTH }).notNull(),
    requestedQuantity: integer('requested_quantity').notNull(),
    pendingQuantity: integer('pending_quantity').notNull(),
    orderedQuantity: integer('ordered_quantity').notNull(),
    rejectedQuantity: integer('rejected_quantity').notNull(),
    unitPriceCents: integer('unit_price_cents'),
    expectedArrivalDate: date('expected_arrival_date'),
    seq: insertionOrder(),
  },
  (table) => [
    // Destino de la clave foránea compuesta de delivery_items.
    unique('order_items_id_order_id_unique').on(table.id, table.orderId),
    index('order_items_order_id_index').on(table.orderId),
    check('order_items_name_check', sql`btrim(${table.name}) <> ''`),
    check(
      'order_items_requested_quantity_check',
      between(table.requestedQuantity, 1, MAX_QUANTITY),
    ),
    check(
      'order_items_tracked_quantities_check',
      sql`${table.pendingQuantity} >= 0 and ${table.orderedQuantity} >= 0 and ${table.rejectedQuantity} >= 0 and ${table.pendingQuantity} + ${table.orderedQuantity} + ${table.rejectedQuantity} <= ${table.requestedQuantity}`,
    ),
    check('order_items_unit_price_check', between(table.unitPriceCents, 0, MAX_AMOUNT_CENTS)),
  ],
);

export const deliveries = pgTable(
  'deliveries',
  {
    id: uuid('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    deliveryAddress: varchar('delivery_address', { length: MAX_TEXT_LENGTH }),
    shippingCostCents: integer('shipping_cost_cents'),
    paymentAgreement: text('payment_agreement', { enum: PAYMENT_AGREEMENTS }),
    deliveredAt: moment('delivered_at'),
    seq: insertionOrder(),
  },
  (table) => [
    unique('deliveries_id_order_id_unique').on(table.id, table.orderId),
    index('deliveries_order_id_index').on(table.orderId),
    uniqueIndex('deliveries_one_prepared_per_order')
      .on(table.orderId)
      .where(sql`${table.deliveredAt} is null`),
    check('deliveries_shipping_cost_check', between(table.shippingCostCents, 0, MAX_AMOUNT_CENTS)),
    check('deliveries_payment_agreement_check', oneOf(table.paymentAgreement, PAYMENT_AGREEMENTS)),
  ],
);

export const deliveryItems = pgTable(
  'delivery_items',
  {
    deliveryId: uuid('delivery_id').notNull(),
    orderItemId: uuid('order_item_id').notNull(),
    // Repetido a propósito: obliga a que la entrega y el producto sean del mismo pedido.
    orderId: uuid('order_id').notNull(),
    quantity: integer('quantity').notNull(),
  },
  (table) => [
    primaryKey({
      name: 'delivery_items_pkey',
      columns: [table.deliveryId, table.orderItemId],
    }),
    foreignKey({
      name: 'delivery_items_delivery_fk',
      columns: [table.deliveryId, table.orderId],
      foreignColumns: [deliveries.id, deliveries.orderId],
    }),
    foreignKey({
      name: 'delivery_items_order_item_fk',
      columns: [table.orderItemId, table.orderId],
      foreignColumns: [orderItems.id, orderItems.orderId],
    }),
    index('delivery_items_order_id_order_item_id_index').on(table.orderId, table.orderItemId),
    check('delivery_items_quantity_check', between(table.quantity, 1, MAX_QUANTITY)),
  ],
);
