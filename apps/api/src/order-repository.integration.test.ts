/**
 * Persistencia contra PostgreSQL real. Cada ejecución crea su propia base `encargo_test_*` en el
 * servidor de `DATABASE_URL`, la migra desde cero y la borra al terminar. Datos ficticios.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  addItem,
  applyItemOperation,
  changeOrderStatus,
  confirmDelivery,
  createOrderSchema,
  discardPreparedDelivery,
  MAX_AMOUNT_CENTS,
  MAX_ITEMS,
  MAX_QUANTITY,
  orderSchema,
  orderViewSchema,
  prepareDelivery,
  prepareDeliverySchema,
  removeItem,
  toOrderView,
  updateItem,
  updateOrder,
  updatePreparedDelivery,
  type ItemOperationInput,
  type Order,
  type PrepareDeliveryInput,
} from '@encargo/shared';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createDatabase, migrateDatabase } from './database.ts';
import { createOrderRepository, type OrderOperation } from './order-repository.ts';

const envFile = new URL('../../../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

const developmentUrl = new URL(z.url().parse(process.env.DATABASE_URL));
if (!['127.0.0.1', 'localhost'].includes(developmentUrl.hostname)) {
  throw new Error('Las pruebas de integración solo se ejecutan contra el PostgreSQL local.');
}
const databaseName = `encargo_test_${randomUUID().slice(0, 8)}`;
const urlFor = (name: string) => Object.assign(new URL(developmentUrl), { pathname: name }).href;

const admin = new Pool({ connectionString: urlFor('postgres'), connectionTimeoutMillis: 2000 });
/** SQL directo, para preparar bloqueos y comprobar las restricciones sin pasar por el dominio. */
const raw = new Pool({ connectionString: urlFor(databaseName), connectionTimeoutMillis: 2000 });
const database = createDatabase(urlFor(databaseName));
const repository = createOrderRepository(database.db);

let created = false;
let tablesBeforeMigrating: string[] = [];

async function publicTables() {
  const { rows } = await raw.query<{ tablename: string }>(
    "select tablename from pg_tables where schemaname = 'public' order by 1",
  );
  return rows.map((row) => row.tablename);
}

beforeAll(async () => {
  await admin.query(`create database ${databaseName}`);
  created = true;

  const { rows } = await raw.query<{ name: string }>('select current_database() as name');
  expect(rows[0]?.name).toBe(databaseName);
  expect(databaseName).not.toBe(developmentUrl.pathname.slice(1));
  console.log(`Base de pruebas: ${databaseName}`);

  tablesBeforeMigrating = await publicTables();
  await migrateDatabase(urlFor(databaseName));
});

afterAll(async () => {
  await database.close();
  await raw.end();
  // Solo se borra la base que creó esta ejecución.
  if (created) await admin.query(`drop database ${databaseName} with (force)`);
  await admin.end();
});

const product = (name: string, requested: number, available: number, price: number | null) => ({
  name,
  requestedQuantity: requested,
  availableQuantity: available,
  unitPriceCents: price,
  expectedArrivalDate: null,
});

const newOrder = (overrides: Record<string, unknown> = {}) =>
  repository.create(
    createOrderSchema.parse({
      customerName: 'Clienta de Prueba',
      customerPhone: '+52 667 000 0000',
      fulfillmentMode: 'local_delivery',
      deliveryPreference: 'partial',
      deliveryAddress: 'Calle Ficticia 123',
      notes: null,
      items: [product('Champú ficticio', 5, 3, 10_000), product('Tinte ficticio', 2, 2, 5_000)],
      ...overrides,
    }),
  );

/** Lee el pedido y comprueba que sigue cumpliendo los contratos compartidos. */
async function reload(order: Order): Promise<Order> {
  const found = orderSchema.parse(await repository.findById(order.id));
  orderViewSchema.parse(toOrderView(found));
  return found;
}

async function apply(order: Order, operation: OrderOperation): Promise<Order> {
  const result = await repository.update(order.id, operation);
  if (!result?.ok) throw new Error(`Rechazado: ${result?.error.code ?? 'no existe'}`);
  return result.order;
}

const itemAt = (order: Order, index: number) => order.items[index]!;
const preparedId = (order: Order) =>
  order.deliveries.find((delivery) => delivery.deliveredAt === null)!.id;

/** Las cantidades van por posición del producto; cero lo deja fuera de la entrega. */
function deliveryInput(
  order: Order,
  quantities: number[],
  terms: Partial<PrepareDeliveryInput> = {},
): PrepareDeliveryInput {
  return prepareDeliverySchema.parse({
    items: quantities.flatMap((quantity, index) =>
      quantity > 0 ? [{ orderItemId: itemAt(order, index).id, quantity }] : [],
    ),
    paymentAgreement: 'courier_collects_shipping',
    shippingCostCents: null,
    ...terms,
  });
}

const prepare =
  (quantities: number[], terms?: Partial<PrepareDeliveryInput>): OrderOperation =>
  (order, context) =>
    prepareDelivery(order, deliveryInput(order, quantities, terms), context);

const confirm: OrderOperation = (order, context) =>
  confirmDelivery(order, { deliveryId: preparedId(order) }, context);

const acceptWait =
  (index: number, quantity: number): OrderOperation =>
  (order, context) =>
    applyItemOperation(
      order,
      { type: 'accept_wait', itemId: itemAt(order, index).id, quantity },
      context,
    );

/** Versión física de una fila: cambia si la fila se reescribe. */
async function rowVersion(table: 'order_items' | 'deliveries', id: string) {
  const { rows } = await raw.query<{ version: string }>(
    `select xmin::text as version from ${table} where id = $1`,
    [id],
  );
  return rows[0]?.version;
}

describe('migraciones', () => {
  it('crean las cuatro tablas desde una base vacía y se pueden repetir', async () => {
    expect(tablesBeforeMigrating).toEqual([]);
    await migrateDatabase(urlFor(databaseName));

    expect(await publicTables()).toEqual(['deliveries', 'delivery_items', 'order_items', 'orders']);
    const { rows } = await raw.query('select id from drizzle.__drizzle_migrations');
    expect(rows).toHaveLength(1);
  });
});

describe('creación y lectura', () => {
  it('recupera el agregado con sus productos en el orden capturado', async () => {
    const saved = await newOrder({
      items: [
        product('Champú ficticio', 5, 3, 10_000),
        { ...product('Peine ficticio', 1, 0, null), expectedArrivalDate: '2026-02-28' },
        product('Muestra ficticia', 2, 2, 0),
      ],
    });

    const found = await reload(saved);
    expect(found).toEqual(saved);
    expect(found.customerPhone).toBe('6670000000');
    expect(found.items.map((item) => item.name)).toEqual([
      'Champú ficticio',
      'Peine ficticio',
      'Muestra ficticia',
    ]);
    expect(itemAt(found, 1).expectedArrivalDate).toBe('2026-02-28');
  });

  it('distingue el precio pendiente del precio cero', async () => {
    const saved = await newOrder({
      items: [product('Sin precio', 1, 1, null), product('Regalo', 1, 1, 0)],
    });
    const prices = async () => (await reload(saved)).items.map((item) => item.unitPriceCents);
    expect(await prices()).toEqual([null, 0]);

    await apply(saved, (order, context) => {
      const { id, name, requestedQuantity, expectedArrivalDate } = itemAt(order, 0);
      return updateItem(
        order,
        { itemId: id, name, requestedQuantity, expectedArrivalDate, unitPriceCents: 2_500 },
        context,
      );
    });
    expect(await prices()).toEqual([2_500, 0]);
  });

  it('admite los límites del dominio', async () => {
    const saved = await newOrder({
      items: Array.from({ length: MAX_ITEMS }, (_, index) =>
        product(`Producto ${String(index)}`, MAX_QUANTITY, MAX_QUANTITY, MAX_AMOUNT_CENTS),
      ),
    });
    expect(await reload(saved)).toEqual(saved);
  });

  it('devuelve null para un pedido que no existe', async () => {
    await expect(repository.findById(randomUUID())).resolves.toBeNull();
    await expect(repository.update(randomUUID(), confirm)).resolves.toBeNull();
  });
});

describe('modificaciones', () => {
  it('persiste los cambios de cantidades sin reescribir las demás líneas', async () => {
    const saved = await newOrder({
      items: [product('Champú ficticio', 9, 3, 10_000), product('Tinte ficticio', 2, 2, 5_000)],
    });
    const untouched = itemAt(saved, 1).id;
    const version = await rowVersion('order_items', untouched);
    const itemId = itemAt(saved, 0).id;
    const operate = (operation: ItemOperationInput) =>
      apply(saved, (order, context) => applyItemOperation(order, operation, context));

    await operate({ type: 'accept_wait', itemId, quantity: 4 });
    await operate({ type: 'register_arrival', itemId, quantity: 1 });
    await operate({ type: 'reject', itemId, quantity: 1, from: 'pending' });
    const last = await operate({
      type: 'correct_availability',
      itemId,
      availableQuantity: 5,
      counterpart: 'ordered',
    });

    expect(await reload(saved)).toEqual(last);
    expect(itemAt(last, 0)).toMatchObject({
      requestedQuantity: 9,
      pendingQuantity: 1,
      orderedQuantity: 2,
      rejectedQuantity: 1,
    });
    expect(await rowVersion('order_items', untouched)).toBe(version);
  });

  it('agrega y quita productos', async () => {
    const saved = await newOrder();
    await apply(saved, (order, context) =>
      addItem(order, product('Peine ficticio', 1, 1, 100), context),
    );
    const last = await apply(saved, (order, context) =>
      removeItem(order, { itemId: itemAt(order, 0).id }, context),
    );

    expect(await reload(saved)).toEqual(last);
    expect(last.items.map((item) => item.name)).toEqual(['Tinte ficticio', 'Peine ficticio']);
  });

  it('prepara, corrige, descarta y confirma una entrega', async () => {
    const saved = await newOrder();
    const prepared = await apply(saved, prepare([3, 2]));
    expect(prepared.status).toBe('preparing');
    expect(await reload(saved)).toEqual(prepared);

    const corrected = await apply(saved, (order, context) =>
      updatePreparedDelivery(
        order,
        {
          ...deliveryInput(order, [1, 0]),
          deliveryId: preparedId(order),
          deliveryAddress: 'Avenida Inventada 45',
        },
        context,
      ),
    );
    expect(await reload(saved)).toEqual(corrected);

    const discarded = await apply(saved, (order, context) =>
      discardPreparedDelivery(order, { deliveryId: preparedId(order) }, context),
    );
    expect(discarded.deliveries).toEqual([]);
    expect(await reload(saved)).toEqual(discarded);

    await apply(saved, prepare([3, 2]));
    const confirmed = await apply(saved, confirm);
    expect(confirmed.deliveries[0]?.deliveredAt).not.toBeNull();
    expect(await reload(saved)).toEqual(confirmed);
  });

  it('conserva cada entrega parcial con su costo, acuerdo y dirección', async () => {
    const saved = await newOrder();
    await apply(
      saved,
      prepare([2, 0], { paymentAgreement: 'business_collects_all', shippingCostCents: 8_000 }),
    );
    const first = (await apply(saved, confirm)).deliveries[0]!;
    const version = await rowVersion('deliveries', first.id);

    await apply(saved, (order, context) => {
      const { customerName, customerPhone, fulfillmentMode, deliveryPreference, notes } = order;
      return updateOrder(
        order,
        {
          customerName,
          customerPhone,
          fulfillmentMode,
          deliveryPreference,
          notes,
          deliveryAddress: 'Avenida Inventada 45',
        },
        context,
      );
    });
    await apply(saved, prepare([1, 2], { paymentAgreement: 'courier_advances_products' }));
    await apply(saved, confirm);

    const found = await reload(saved);
    expect(found.status).toBe('partially_delivered');
    expect(found.deliveries).toHaveLength(2);
    expect(found.deliveries[0]).toEqual(first);
    expect(found.deliveries[1]).toMatchObject({
      deliveryAddress: 'Avenida Inventada 45',
      paymentAgreement: 'courier_advances_products',
      shippingCostCents: null,
    });
    expect(await rowVersion('deliveries', first.id)).toBe(version);
  });

  it('se niega a reescribir o borrar una entrega completada', async () => {
    const saved = await newOrder();
    await apply(saved, prepare([1, 0]));
    const delivered = await apply(saved, confirm);

    const tampering: OrderOperation[] = [
      (order) => ({
        ok: true,
        order: {
          ...order,
          deliveries: order.deliveries.map((delivery) => ({
            ...delivery,
            shippingCostCents: 1,
          })),
        },
      }),
      // Sin la entrega, el pedido sigue siendo válido: solo la persistencia protege el historial.
      (order) => ({ ok: true, order: { ...order, status: 'pending', deliveries: [] } }),
    ];
    for (const operation of tampering) {
      await expect(repository.update(saved.id, operation)).rejects.toThrow('completada');
    }
    expect(await reload(saved)).toEqual(delivered);
  });

  it('cancela sin alterar las cantidades', async () => {
    const saved = await newOrder();
    const cancelled = await apply(saved, (order, context) =>
      changeOrderStatus(order, { status: 'cancelled' }, context),
    );

    const found = await reload(saved);
    expect(found).toEqual(cancelled);
    expect(found.status).toBe('cancelled');
    expect(found.items).toEqual(saved.items);
  });
});

describe('atomicidad', () => {
  it('no escribe nada cuando el dominio rechaza la operación', async () => {
    const saved = await newOrder();

    await expect(repository.update(saved.id, prepare([4, 0]))).resolves.toMatchObject({
      ok: false,
      error: { code: 'INSUFFICIENT_QUANTITY' },
    });
    expect(await reload(saved)).toEqual(saved);
  });

  it('revierte todo si la escritura falla a medias', async () => {
    const other = await apply(await newOrder(), prepare([1, 0]));
    const saved = await newOrder();

    // Cambia un producto y prepara una entrega con un identificador que ya usa otro pedido: la
    // fila del pedido y la del producto se escriben antes de que falle la inserción.
    const collide: OrderOperation = (order, context) => {
      const waited = acceptWait(0, 1)(order, context);
      return waited.ok
        ? prepare([1, 0])(waited.order, { ...context, newId: () => preparedId(other) })
        : waited;
    };

    await expect(repository.update(saved.id, collide)).rejects.toMatchObject({
      cause: { code: '23505', constraint: 'deliveries_pkey' },
    });
    expect(await reload(saved)).toEqual(saved);
    expect(await reload(other)).toEqual(other);
  });
});

describe('concurrencia', () => {
  /**
   * Retiene el bloqueo del pedido hasta que todas las operaciones estén esperando, para que se
   * solapen de verdad y no por casualidad.
   */
  async function race(order: Order, operations: OrderOperation[]) {
    const blocker = await raw.connect();
    try {
      await blocker.query('begin');
      await blocker.query('select 1 from orders where id = $1 for update', [order.id]);
      const results = Promise.all(
        operations.map((operation) => repository.update(order.id, operation)),
      );
      await vi.waitFor(
        async () => {
          const { rows } = await raw.query<{ waiting: number }>(
            `select count(*)::int as waiting from pg_stat_activity
             where datname = current_database() and wait_event_type = 'Lock'`,
          );
          expect(rows[0]?.waiting).toBe(operations.length);
        },
        { interval: 20, timeout: 1000 },
      );
      await blocker.query('commit');
      return await results;
    } finally {
      // Se descarta la conexión: si algo falló, así se suelta el bloqueo.
      blocker.release(true);
    }
  }

  it('no crea dos entregas preparadas', async () => {
    const saved = await newOrder();
    const results = await race(saved, [prepare([1, 0]), prepare([0, 1])]);

    expect(results.map((result) => (result?.ok ? 'ok' : result?.error.code)).sort()).toEqual([
      'PREPARED_DELIVERY_EXISTS',
      'ok',
    ]);
    expect((await reload(saved)).deliveries).toHaveLength(1);
  });

  it('no pierde cambios simultáneos de cantidades', async () => {
    const saved = await newOrder();
    const results = await race(saved, [acceptWait(0, 1), acceptWait(0, 1)]);

    expect(results.every((result) => result?.ok)).toBe(true);
    expect(itemAt(await reload(saved), 0)).toMatchObject({
      pendingQuantity: 0,
      orderedQuantity: 2,
    });
  });
});

describe('restricciones de PostgreSQL', () => {
  it('rechaza referencias cruzadas, duplicados y valores fuera de rango', async () => {
    const order = await apply(await newOrder(), prepare([1, 0]));
    const other = await newOrder();
    const delivery = preparedId(order);
    const item = itemAt(order, 0).id;
    const line = 'insert into delivery_items values ($1, $2, $3, 1)';
    const setItem = (change: string) => `update order_items set ${change} where id = $1`;
    const setOrder = (change: string) => `update orders set ${change} where id = $1`;

    const cases: [constraint: string, text: string, values: string[]][] = [
      [
        'order_items_order_id_orders_id_fk',
        setItem('order_id = gen_random_uuid()'),
        [itemAt(other, 0).id],
      ],
      [
        'deliveries_order_id_orders_id_fk',
        'insert into deliveries (id, order_id) values (gen_random_uuid(), $1)',
        [randomUUID()],
      ],
      ['delivery_items_order_item_fk', line, [delivery, itemAt(other, 0).id, order.id]],
      ['delivery_items_delivery_fk', line, [delivery, itemAt(other, 0).id, other.id]],
      ['delivery_items_pkey', line, [delivery, item, order.id]],
      [
        'deliveries_one_prepared_per_order',
        'insert into deliveries (id, order_id) values (gen_random_uuid(), $1)',
        [order.id],
      ],
      ['order_items_requested_quantity_check', setItem('requested_quantity = 0'), [item]],
      ['order_items_requested_quantity_check', setItem('requested_quantity = 10001'), [item]],
      ['order_items_tracked_quantities_check', setItem('pending_quantity = -1'), [item]],
      ['order_items_tracked_quantities_check', setItem('rejected_quantity = 6'), [item]],
      ['order_items_unit_price_check', setItem('unit_price_cents = -1'), [item]],
      ['order_items_unit_price_check', setItem('unit_price_cents = 100000001'), [item]],
      [
        'delivery_items_quantity_check',
        'update delivery_items set quantity = 0 where delivery_id = $1',
        [delivery],
      ],
      [
        'deliveries_shipping_cost_check',
        'update deliveries set shipping_cost_cents = -1 where id = $1',
        [delivery],
      ],
      [
        'deliveries_payment_agreement_check',
        "update deliveries set payment_agreement = 'otro' where id = $1",
        [delivery],
      ],
      ['orders_status_check', setOrder("status = 'otro'"), [order.id]],
      ['orders_customer_phone_check', setOrder("customer_phone = '123'"), [order.id]],
      ['orders_delivery_address_check', setOrder('delivery_address = null'), [order.id]],
    ];

    for (const [constraint, text, values] of cases) {
      await expect(raw.query(text, values), text).rejects.toMatchObject({ constraint });
    }
  });
});
