/**
 * Persistencia del agregado Pedido. Las reglas son del dominio de `@encargo/shared`: aquí solo se
 * bloquea el pedido, se le entrega a la operación y se escribe lo que cambió.
 */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  createOrder,
  orderSchema,
  PAGE_SIZE,
  phoneSearchDigits,
  type CreateOrderInput,
  type Delivery,
  type DomainContext,
  type DomainResult,
  type Order,
  type OrderListQuery,
} from '@encargo/shared';
import { and, count, desc, eq, exists, ilike, inArray, isNull, like, or } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { deliveries, deliveryItems, orderItems, orders } from './schema.ts';

type Transaction = Parameters<Parameters<NodePgDatabase['transaction']>[0]>[0];

/** Una operación del dominio con sus entradas ya validadas. */
export type OrderOperation = (order: Order, context: DomainContext) => DomainResult;

const newContext = (): DomainContext => ({ now: new Date().toISOString(), newId: randomUUID });

// Drizzle ignora las propiedades que no son columnas, como `items` y `deliveries`.
const orderRow = (order: Order) => ({
  ...order,
  createdAt: new Date(order.createdAt),
  updatedAt: new Date(order.updatedAt),
});

const deliveryRow = (delivery: Delivery) => ({
  ...delivery,
  deliveredAt: delivery.deliveredAt === null ? null : new Date(delivery.deliveredAt),
});

/** Completa los pedidos con sus productos y entregas, sin una consulta por pedido. */
async function hydrate(tx: Transaction, rows: (typeof orders.$inferSelect)[]): Promise<Order[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);

  const items = await tx
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, ids))
    .orderBy(orderItems.seq);
  const deliveryRows = await tx
    .select()
    .from(deliveries)
    .where(inArray(deliveries.orderId, ids))
    .orderBy(deliveries.seq);
  const lines = await tx.select().from(deliveryItems).where(inArray(deliveryItems.orderId, ids));

  return rows.map((row) => {
    const ownItems = items.filter((item) => item.orderId === row.id);
    return orderSchema.parse({
      ...row,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      items: ownItems,
      deliveries: deliveryRows
        .filter((delivery) => delivery.orderId === row.id)
        .map((delivery) => ({
          ...delivery,
          deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
          // Las líneas salen en el orden de los productos del pedido.
          items: ownItems.flatMap((item) =>
            lines
              .filter((line) => line.deliveryId === delivery.id && line.orderItemId === item.id)
              .map(({ orderItemId, quantity }) => ({ orderItemId, quantity })),
          ),
        })),
    });
  });
}

async function load(tx: Transaction, orderId: string, lock = false): Promise<Order | null> {
  const query = tx.select().from(orders).where(eq(orders.id, orderId));
  // El bloqueo va en la primera lectura: lo demás se lee ya sin escritores concurrentes.
  const rows = await (lock ? query.for('update') : query);
  const [order] = await hydrate(tx, rows);
  return order ?? null;
}

/** Nombre de cliente o de producto, o parte de un teléfono. */
function matching(tx: Transaction, search: string) {
  // Los comodines de LIKE que escriba el usuario se buscan como texto.
  const pattern = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const digits = phoneSearchDigits(search);
  return or(
    ilike(orders.customerName, pattern),
    digits === null ? undefined : like(orders.customerPhone, `%${digits}%`),
    // `exists` y no un join: varios productos coincidentes no repiten el pedido.
    exists(
      tx
        .select({ id: orderItems.id })
        .from(orderItems)
        .where(and(eq(orderItems.orderId, orders.id), ilike(orderItems.name, pattern))),
    ),
  );
}

async function insertLines(tx: Transaction, { id, orderId, items }: Delivery) {
  await tx
    .insert(deliveryItems)
    .values(items.map((line) => ({ ...line, deliveryId: id, orderId })));
}

/** Escribe solo las diferencias entre el pedido leído y el que devolvió la operación. */
async function save(tx: Transaction, before: Order, after: Order) {
  const previousItems = new Map(before.items.map((item) => [item.id, item]));
  const previousDeliveries = new Map(before.deliveries.map((delivery) => [delivery.id, delivery]));
  const nextItems = new Set(after.items.map((item) => item.id));
  const nextDeliveries = new Map(after.deliveries.map((delivery) => [delivery.id, delivery]));

  await tx.update(orders).set(orderRow(after)).where(eq(orders.id, before.id));

  // Primero salen las líneas que sobran, para que no sujeten productos ni entregas a borrar.
  for (const previous of before.deliveries) {
    const next = nextDeliveries.get(previous.id);
    if (isDeepStrictEqual(previous, next)) continue;
    // Las entregas completadas son historial: ni se reescriben ni se borran.
    if (previous.deliveredAt !== null) {
      throw new Error('Una entrega completada no se puede modificar.');
    }
    if (next && isDeepStrictEqual(previous.items, next.items)) continue;
    await tx.delete(deliveryItems).where(eq(deliveryItems.deliveryId, previous.id));
    if (!next) {
      await tx
        .delete(deliveries)
        .where(and(eq(deliveries.id, previous.id), isNull(deliveries.deliveredAt)));
    }
  }

  const removedItems = before.items.filter((item) => !nextItems.has(item.id)).map(({ id }) => id);
  if (removedItems.length > 0) {
    await tx.delete(orderItems).where(inArray(orderItems.id, removedItems));
  }
  for (const item of after.items) {
    const previous = previousItems.get(item.id);
    if (!previous) await tx.insert(orderItems).values(item);
    else if (!isDeepStrictEqual(previous, item)) {
      await tx.update(orderItems).set(item).where(eq(orderItems.id, item.id));
    }
  }

  for (const delivery of after.deliveries) {
    const previous = previousDeliveries.get(delivery.id);
    if (!previous) {
      await tx.insert(deliveries).values(deliveryRow(delivery));
      await insertLines(tx, delivery);
    } else if (!isDeepStrictEqual(previous, delivery)) {
      await tx.update(deliveries).set(deliveryRow(delivery)).where(eq(deliveries.id, delivery.id));
      if (!isDeepStrictEqual(previous.items, delivery.items)) await insertLines(tx, delivery);
    }
  }
}

/** Una sola instantánea: la lectura no mezcla el antes y el después de otra escritura. */
const snapshot = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

export type OrderRepository = ReturnType<typeof createOrderRepository>;

export function createOrderRepository(db: NodePgDatabase) {
  return {
    create(input: CreateOrderInput): Promise<Order> {
      return db.transaction(async (tx) => {
        const order = orderSchema.parse(createOrder(input, newContext()));
        await tx.insert(orders).values(orderRow(order));
        await tx.insert(orderItems).values(order.items);
        return order;
      });
    },

    findById(orderId: string): Promise<Order | null> {
      return db.transaction((tx) => load(tx, orderId), snapshot);
    },

    /** Una página del historial, de lo más reciente a lo más antiguo, y el total que coincide. */
    list({
      q,
      status,
      fulfillmentMode,
      page,
    }: OrderListQuery): Promise<{ orders: Order[]; total: number }> {
      return db.transaction(async (tx) => {
        const filters = and(
          status && eq(orders.status, status),
          fulfillmentMode && eq(orders.fulfillmentMode, fulfillmentMode),
          q === undefined ? undefined : matching(tx, q),
        );
        const [counted] = await tx.select({ total: count() }).from(orders).where(filters);
        const rows = await tx
          .select()
          .from(orders)
          .where(filters)
          .orderBy(desc(orders.createdAt), desc(orders.id))
          .limit(PAGE_SIZE)
          .offset((page - 1) * PAGE_SIZE);

        return { orders: await hydrate(tx, rows), total: counted?.total ?? 0 };
      }, snapshot);
    },

    /**
     * Aplica una operación del dominio de forma atómica. Devuelve `null` si el pedido no existe y
     * el rechazo del dominio, sin escribir nada, si la operación no es válida.
     */
    update(orderId: string, operation: OrderOperation): Promise<DomainResult | null> {
      return db.transaction(async (tx): Promise<DomainResult | null> => {
        const before = await load(tx, orderId, true);
        if (!before) return null;
        // Copia: el original es la referencia de lo que hay guardado.
        const result = operation(structuredClone(before), newContext());
        if (!result.ok) return result;
        const after = orderSchema.parse(result.order);
        await save(tx, before, after);
        return { ok: true, order: after };
      });
    },
  };
}
