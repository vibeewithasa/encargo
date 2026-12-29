/**
 * Recorrido HTTP -> dominio -> PostgreSQL real, en una base propia que se borra al terminar.
 * Datos ficticios.
 */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  apiErrorSchema,
  DOMAIN_ERRORS,
  orderPageSchema,
  orderViewSchema,
  type DomainErrorCode,
  type OrderView,
} from '@encargo/shared';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { createDatabase, migrateDatabase } from './database.ts';
import { createOrderRepository } from './order-repository.ts';
import { testDatabase } from './test-database.ts';

const testing = testDatabase();
const raw = new Pool({ connectionString: testing.url, connectionTimeoutMillis: 2000 });
const database = createDatabase(testing.url);
let server: Server;
let baseUrl = '';

beforeAll(async () => {
  await testing.create();
  await migrateDatabase(testing.url);
  const app = createApp({
    pingDatabase: () => database.ping(),
    orders: createOrderRepository(database.db),
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/api/orders`;
});

afterAll(async () => {
  server.close();
  await database.close();
  await raw.end();
  await testing.drop();
});

async function send(method: string, path: string, body?: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  });
  return { status: response.status, body: await response.json() };
}

/** Exige el estado esperado y una vista que cumpla el contrato compartido. */
async function view(method: string, path: string, body?: unknown, status = 200) {
  const response = await send(method, path, body);
  expect(response).toMatchObject({ status });
  return orderViewSchema.parse(response.body);
}

async function rejection(method: string, path: string, body?: unknown) {
  const response = await send(method, path, body);
  return { status: response.status, ...apiErrorSchema.parse(response.body).error };
}

const domainRejection = (code: DomainErrorCode) => ({
  status: 409,
  code,
  message: DOMAIN_ERRORS[code],
});

async function page(query: string) {
  const response = await send('GET', query === '' ? '' : `?${query}`);
  expect(response).toMatchObject({ status: 200 });
  return orderPageSchema.parse(response.body);
}

const product = (name: string, requested: number, available: number, price: number | null) => ({
  name,
  requestedQuantity: requested,
  availableQuantity: available,
  unitPriceCents: price,
  expectedArrivalDate: null,
});

const general = {
  customerName: 'Clienta de Prueba',
  customerPhone: '+52 667 000 0000',
  fulfillmentMode: 'local_delivery',
  deliveryPreference: 'partial',
  deliveryAddress: 'Calle Ficticia 123',
  notes: null,
};

const create = (overrides: Record<string, unknown> = {}) =>
  view(
    'POST',
    '',
    {
      ...general,
      items: [product('Champú ficticio', 5, 3, 10_000), product('Tinte ficticio', 2, 2, 5_000)],
      ...overrides,
    },
    201,
  );

const act = (order: OrderView, type: string, input: unknown) =>
  view('POST', `/${order.id}/actions`, { type, input });
const reject = (order: OrderView, type: string, input: unknown) =>
  rejection('POST', `/${order.id}/actions`, { type, input });
const operate = (order: OrderView, operation: Record<string, unknown>) =>
  act(order, 'apply_item_operation', operation);
const setStatus = (order: OrderView, status: string) =>
  view('PATCH', `/${order.id}/status`, { status });

const itemAt = (order: OrderView, index: number) => order.items[index]!;
const preparedId = (order: OrderView) =>
  order.deliveries.find((delivery) => delivery.deliveredAt === null)!.id;

/** Las cantidades van por posición del producto; cero lo deja fuera de la entrega. */
const delivery = (order: OrderView, quantities: number[]) => ({
  items: quantities.flatMap((quantity, index) =>
    quantity > 0 ? [{ orderItemId: itemAt(order, index).id, quantity }] : [],
  ),
  shippingCostCents: null,
  paymentAgreement: 'courier_collects_shipping',
});

describe('creación, consulta y edición', () => {
  it('crea un pedido con cantidades y totales calculados y lo recupera igual', async () => {
    const created = await create();

    expect(created).toMatchObject({ status: 'pending', customerPhone: '6670000000' });
    expect(itemAt(created, 0)).toMatchObject({
      pendingQuantity: 2,
      availableQuantity: 3,
      confirmedQuantity: 3,
      deliveredQuantity: 0,
    });
    expect(created.totals).toMatchObject({ knownSubtotalCents: 40_000, historicalOnly: false });
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(created);
  });

  it('responde 404 a un pedido inexistente en todas las rutas', async () => {
    const path = `/${randomUUID()}`;
    const missing = { status: 404, code: 'ORDER_NOT_FOUND', message: 'El pedido no existe.' };

    await expect(rejection('GET', path)).resolves.toEqual(missing);
    await expect(rejection('PUT', path, general)).resolves.toEqual(missing);
    await expect(rejection('PATCH', `${path}/status`, { status: 'ready' })).resolves.toEqual(
      missing,
    );
    await expect(
      rejection('POST', `${path}/actions`, {
        type: 'remove_item',
        input: { itemId: randomUUID() },
      }),
    ).resolves.toEqual(missing);
  });

  it('edita los datos generales sin tocar productos ni cantidades', async () => {
    const created = await create();

    const edited = await view('PUT', `/${created.id}`, {
      ...general,
      customerName: 'Clienta Editada',
      notes: 'Tocar el timbre',
    });

    expect(edited).toMatchObject({ customerName: 'Clienta Editada', notes: 'Tocar el timbre' });
    expect(edited.items).toEqual(created.items);
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(edited);
  });

  it('no admite una edición masiva de productos ni de estado', async () => {
    const created = await create();

    for (const extra of [{ items: [] }, { deliveries: [] }, { status: 'delivered' }]) {
      await expect(
        rejection('PUT', `/${created.id}`, { ...general, ...extra }),
      ).resolves.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    }
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(created);
  });
});

describe('productos y cantidades', () => {
  it('agrega, edita y quita productos', async () => {
    const created = await create();

    const added = await act(created, 'add_item', product('Peine ficticio', 1, 1, 100));
    expect(added.items).toHaveLength(3);

    const { id, name, expectedArrivalDate } = itemAt(added, 2);
    const updated = await act(added, 'update_item', {
      itemId: id,
      name,
      requestedQuantity: 4,
      unitPriceCents: 250,
      expectedArrivalDate,
    });
    expect(itemAt(updated, 2)).toMatchObject({
      requestedQuantity: 4,
      pendingQuantity: 3,
      unitPriceCents: 250,
    });

    const removed = await act(updated, 'remove_item', { itemId: id });
    expect(removed.items.map((item) => item.name)).toEqual(['Champú ficticio', 'Tinte ficticio']);
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(removed);
  });

  it('confirma la espera, rechaza, registra llegadas y corrige disponibilidad', async () => {
    const created = await create({ items: [product('Champú ficticio', 9, 3, 10_000)] });
    const itemId = itemAt(created, 0).id;

    const waiting = await operate(created, { type: 'accept_wait', itemId, quantity: 4 });
    expect(itemAt(waiting, 0)).toMatchObject({ pendingQuantity: 2, orderedQuantity: 4 });

    await operate(created, { type: 'register_arrival', itemId, quantity: 1 });
    await operate(created, { type: 'reject', itemId, quantity: 1, from: 'pending' });
    const corrected = await operate(created, {
      type: 'correct_availability',
      itemId,
      availableQuantity: 5,
      counterpart: 'ordered',
    });
    expect(itemAt(corrected, 0)).toMatchObject({
      pendingQuantity: 1,
      orderedQuantity: 2,
      rejectedQuantity: 1,
      availableQuantity: 5,
    });

    await expect(
      reject(created, 'apply_item_operation', { type: 'accept_wait', itemId, quantity: 50 }),
    ).resolves.toEqual(domainRejection('INSUFFICIENT_QUANTITY'));
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(corrected);
  });
});

describe('entregas', () => {
  it('prepara, modifica, descarta y confirma una entrega parcial', async () => {
    const created = await create();

    const prepared = await act(created, 'prepare_delivery', delivery(created, [3, 2]));
    expect(prepared.status).toBe('preparing');

    const modified = await act(created, 'update_prepared_delivery', {
      ...delivery(created, [1, 0]),
      deliveryId: preparedId(prepared),
      deliveryAddress: 'Avenida Inventada 45',
    });
    expect(modified.deliveries[0]).toMatchObject({
      deliveryAddress: 'Avenida Inventada 45',
      items: [{ quantity: 1 }],
    });

    const discarded = await act(created, 'discard_prepared_delivery', {
      deliveryId: preparedId(modified),
    });
    expect(discarded.deliveries).toEqual([]);

    const again = await act(created, 'prepare_delivery', delivery(created, [2, 0]));
    const confirmed = await act(created, 'confirm_delivery', { deliveryId: preparedId(again) });
    expect(confirmed.status).toBe('partially_delivered');
    expect(itemAt(confirmed, 0)).toMatchObject({ deliveredQuantity: 2, availableQuantity: 1 });
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(confirmed);
  });

  it('entrega todo, cierra el pedido y no permite tocar la entrega completada', async () => {
    const created = await create({
      deliveryPreference: 'complete',
      items: [product('Champú ficticio', 3, 3, 10_000)],
    });
    const prepared = await act(created, 'prepare_delivery', delivery(created, [3]));
    const deliveryId = preparedId(prepared);
    const delivered = await act(created, 'confirm_delivery', { deliveryId });
    expect(delivered.status).toBe('delivered');

    const closed = domainRejection('ORDER_CLOSED');
    await expect(rejection('PUT', `/${created.id}`, general)).resolves.toEqual(closed);
    await expect(
      rejection('PATCH', `/${created.id}/status`, { status: 'cancelled' }),
    ).resolves.toEqual(closed);
    await expect(reject(created, 'discard_prepared_delivery', { deliveryId })).resolves.toEqual(
      closed,
    );
    await expect(reject(created, 'add_item', product('Otro', 1, 1, 1))).resolves.toEqual(closed);
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(delivered);
  });

  it('protege una entrega completada de un pedido todavía abierto', async () => {
    const created = await create();
    const prepared = await act(created, 'prepare_delivery', delivery(created, [1, 0]));
    const deliveryId = preparedId(prepared);
    const delivered = await act(created, 'confirm_delivery', { deliveryId });

    const notPrepared = domainRejection('DELIVERY_NOT_FOUND');
    await expect(reject(created, 'discard_prepared_delivery', { deliveryId })).resolves.toEqual(
      notPrepared,
    );
    await expect(
      reject(created, 'update_prepared_delivery', {
        ...delivery(created, [1, 0]),
        deliveryId,
        deliveryAddress: 'Avenida Inventada 45',
      }),
    ).resolves.toEqual(notPrepared);
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(delivered);
  });
});

describe('estados', () => {
  it('avanza por los estados asignables y rechaza los saltos y los derivados', async () => {
    const created = await create();
    await expect(
      rejection('PATCH', `/${created.id}/status`, { status: 'ready' }),
    ).resolves.toEqual(domainRejection('INVALID_STATUS_CHANGE'));

    await act(created, 'prepare_delivery', delivery(created, [3, 2]));
    await expect(setStatus(created, 'ready')).resolves.toMatchObject({ status: 'ready' });
    await expect(setStatus(created, 'out_for_delivery')).resolves.toMatchObject({
      status: 'out_for_delivery',
    });

    for (const status of ['delivered', 'partially_delivered']) {
      await expect(
        rejection('PATCH', `/${created.id}/status`, { status }),
      ).resolves.toMatchObject({
        status: 400,
        fields: [{ path: 'status', message: 'Ese estado no se puede asignar a mano.' }],
      });
    }
  });

  it('cancela conservando productos y cantidades como historial', async () => {
    const created = await create();

    const cancelled = await setStatus(created, 'cancelled');

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.items).toEqual(created.items);
    expect(cancelled.totals.historicalOnly).toBe(true);
    await expect(view('GET', `/${created.id}`)).resolves.toEqual(cancelled);
    await expect(
      reject(created, 'apply_item_operation', {
        type: 'accept_wait',
        itemId: itemAt(created, 0).id,
        quantity: 1,
      }),
    ).resolves.toEqual(domainRejection('ORDER_CLOSED'));
  });
});

describe('listado, búsqueda y filtros', () => {
  let ana: OrderView;
  let bruno: OrderView;
  let carla: OrderView;

  const ids = async (query: string) => (await page(query)).items.map((order) => order.id);
  const search = (q: string) => ids(new URLSearchParams({ q }).toString());

  beforeAll(async () => {
    // La base es de este archivo: se vacía para contar resultados exactos.
    await raw.query('truncate orders, order_items, deliveries, delivery_items');
    ana = await create({
      customerName: 'Ana NÚÑEZ de Prueba',
      customerPhone: '667 111 2233',
      items: [product('Shampoo Rosa', 2, 2, 100), product('Acondicionador rosa', 1, 1, 100)],
    });
    bruno = await create({
      customerName: 'Bruno Ficticio',
      customerPhone: '667 444 5566',
      fulfillmentMode: 'store_pickup',
      deliveryAddress: null,
      items: [product('Tinte 100% azul_real', 1, 1, 100)],
    });
    carla = await create({
      customerName: 'Carla Inventada',
      customerPhone: '81 7777 8899',
      fulfillmentMode: 'store_pickup',
      deliveryAddress: null,
      items: [product('Cera C:\\mate', 1, 0, null)],
    });
    carla = await setStatus(carla, 'cancelled');
  });

  it('devuelve todo el historial, del más reciente al más antiguo', async () => {
    const result = await page('');

    expect(result).toMatchObject({ page: 1, pageSize: 10, total: 3, totalPages: 1 });
    expect(result.items).toEqual([carla, bruno, ana]);
  });

  it('busca por cliente sin distinguir mayúsculas', async () => {
    await expect(search('núñez')).resolves.toEqual([ana.id]);
    await expect(search('  BRUNO fic ')).resolves.toEqual([bruno.id]);
  });

  it.each([
    '6671112233',
    '+52 667 111 2233',
    '+52 1 (667) 111-2233',
    '+5216671112233',
    '667.111',
    '+52 667 111',
    '2233',
  ])('encuentra al mismo cliente por el teléfono %s', async (phone) => {
    await expect(search(phone)).resolves.toEqual([ana.id]);
  });

  it('busca por producto sin repetir pedidos con varias coincidencias', async () => {
    const result = await page('q=ROSA');

    expect(result.total).toBe(1);
    expect(result.items).toEqual([ana]);
  });

  it('trata los comodines y el SQL como texto', async () => {
    await expect(search('%')).resolves.toEqual([bruno.id]);
    await expect(search('_')).resolves.toEqual([bruno.id]);
    await expect(search('\\')).resolves.toEqual([carla.id]);
    await expect(search("' or 1=1 --")).resolves.toEqual([]);
  });

  it('devuelve una colección vacía sin coincidencias', async () => {
    await expect(page('q=inexistente')).resolves.toEqual({
      items: [],
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 0,
    });
  });

  it('aplica los filtros solos, combinados y junto a la búsqueda', async () => {
    await expect(ids('status=cancelled')).resolves.toEqual([carla.id]);
    await expect(ids('status=pending')).resolves.toEqual([bruno.id, ana.id]);
    await expect(ids('fulfillmentMode=store_pickup')).resolves.toEqual([carla.id, bruno.id]);
    await expect(ids('fulfillmentMode=store_pickup&status=pending')).resolves.toEqual([bruno.id]);
    await expect(ids('q=ficti&fulfillmentMode=store_pickup')).resolves.toEqual([bruno.id]);
    await expect(ids('q=ficti&fulfillmentMode=local_delivery')).resolves.toEqual([]);
    await expect(ids('q=cera&status=cancelled&fulfillmentMode=store_pickup')).resolves.toEqual([
      carla.id,
    ]);
    await expect(ids('q=&page=1')).resolves.toHaveLength(3);
  });
});

describe('paginación', () => {
  let expected: string[] = [];

  beforeAll(async () => {
    await raw.query('truncate orders, order_items, deliveries, delivery_items');
    const created: string[] = [];
    for (let index = 0; index < 23; index += 1) created.push((await create()).id);
    // Todos empatan en la fecha: el orden depende solo del segundo criterio.
    await raw.query("update orders set created_at = '2026-01-15T18:00:00Z'");
    expected = created.sort().reverse();
  });

  it('reparte los pedidos en páginas de 10 con un orden estable', async () => {
    const pages = [await page('page=1'), await page('page=2'), await page('page=3')];

    expect(pages.map((current) => current.items.length)).toEqual([10, 10, 3]);
    for (const current of pages) expect(current).toMatchObject({ total: 23, totalPages: 3 });
    expect(pages.flatMap((current) => current.items.map((order) => order.id))).toEqual(expected);
    await expect(page('page=2')).resolves.toEqual(pages[1]);
  });

  it('devuelve vacía una página posterior a la última, con los mismos totales', async () => {
    await expect(page('page=4')).resolves.toEqual({
      items: [],
      page: 4,
      pageSize: 10,
      total: 23,
      totalPages: 3,
    });
  });
});
