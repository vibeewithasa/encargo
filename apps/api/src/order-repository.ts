/**
 * Persistencia del agregado Pedido. Las reglas son del dominio de `@encargo/shared`: aquí solo se
 * bloquea el pedido, se le entrega a la operación y se escribe lo que cambió.
 */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  createOrder,
  orderSchema,
  type CreateOrderInput,
  type Delivery,
  type DomainContext,
  type DomainResult,
  type Order,
} from '@encargo/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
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

async function load(tx: Transaction, orderId: string, lock = false): Promise<Order | null> {
  const query = tx.select().from(orders).where(eq(orders.id, orderId));
  // El bloqueo va en la primera lectura: lo demás se lee ya sin escritores concurrentes.
  const [row] = await (lock ? query.for('update') : query);
  if (!row) return null;

  const items = await tx
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId))
    .orderBy(orderItems.seq);
  const deliveryRows = await tx
    .select()
    .from(deliveries)
    .where(eq(deliveries.orderId, orderId))
    .orderBy(deliveries.seq);
  const lines = await tx.select().from(deliveryItems).where(eq(deliveryItems.orderId, orderId));

  return orderSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items,
    deliveries: deliveryRows.map((delivery) => ({
      ...delivery,
      deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
      // Las líneas salen en el orden de los productos del pedido.
      items: items.flatMap((item) =>
        lines
          .filter((line) => line.deliveryId === delivery.id && line.orderItemId === item.id)
          .map(({ orderItemId, quantity }) => ({ orderItemId, quantity })),
      ),
    })),
  });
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
      // Una sola instantánea: el agregado no mezcla el antes y el después de otra escritura.
      return db.transaction((tx) => load(tx, orderId), {
        isolationLevel: 'repeatable read',
        accessMode: 'read only',
      });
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
