/** HTTP sin PostgreSQL: el repositorio es un doble, así los fallos son deterministas. */
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { apiErrorSchema, createOrderSchema, healthResponseSchema } from '@encargo/shared';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import type { OrderRepository } from './order-repository.ts';

const unexpected = () => Promise.reject(new Error('No se esperaba usar el repositorio.'));
const untouched: OrderRepository = {
  create: unexpected,
  findById: unexpected,
  list: unexpected,
  update: unexpected,
};

interface Options {
  method?: string;
  /** Se envía tal cual, para poder mandar JSON mal formado. */
  body?: string;
  pingDatabase?: () => Promise<void>;
  orders?: OrderRepository;
}

async function request(path: string, options: Options = {}) {
  const { method = 'GET', body, pingDatabase = () => Promise.resolve() } = options;
  const app = createApp({ pingDatabase, orders: options.orders ?? untouched });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}${path}`, {
      method,
      ...(body === undefined ? {} : { body, headers: { 'content-type': 'application/json' } }),
    });
    return { status: response.status, body: await response.json() };
  } finally {
    server.close();
  }
}

const errorOf = async (path: string, options?: Options) => {
  const { status, body } = await request(path, options);
  return { status, ...apiErrorSchema.parse(body).error };
};

const silenceLog = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
afterEach(() => {
  vi.restoreAllMocks();
});

const validOrder = {
  customerName: 'Clienta de Prueba',
  customerPhone: '667 000 0000',
  fulfillmentMode: 'store_pickup',
  deliveryPreference: 'partial',
  deliveryAddress: null,
  notes: null,
  items: [
    {
      name: 'Champú ficticio',
      requestedQuantity: 2,
      availableQuantity: 1,
      unitPriceCents: 10_000,
      expectedArrivalDate: null,
    },
  ],
};
const someId = '00000000-0000-4000-8000-000000000001';

describe('GET /api/health', () => {
  it('responde 200 cuando la base de datos contesta', async () => {
    const { status, body } = await request('/api/health');
    expect(status).toBe(200);
    expect(healthResponseSchema.parse(body)).toEqual({ status: 'ok', database: 'up' });
  });

  it('responde 503 cuando la base de datos falla, sin volcar el error', async () => {
    const log = silenceLog();

    const { status, body } = await request('/api/health', {
      pingDatabase: () => Promise.reject(new Error('postgres://encargo:secreto@127.0.0.1')),
    });
    expect(status).toBe(503);
    expect(healthResponseSchema.parse(body)).toEqual({ status: 'degraded', database: 'down' });
    expect(log).toHaveBeenCalledExactlyOnceWith('La base de datos no responde: Error');
  });
});

describe('entradas inválidas', () => {
  it('informa con los mismos mensajes que el esquema compartido', async () => {
    const invalid = {
      ...validOrder,
      customerName: ' ',
      customerPhone: '123',
      items: [{ ...validOrder.items[0], requestedQuantity: 1, availableQuantity: 2 }],
    };
    const direct = createOrderSchema.safeParse(invalid).error!.issues;

    const error = await errorOf('/api/orders', { method: 'POST', body: JSON.stringify(invalid) });

    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(error.message).toBe(direct[0]!.message);
    expect(error.fields).toEqual(
      direct.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
    expect(error.fields?.map((field) => field.path)).toEqual([
      'customerName',
      'customerPhone',
      'items.0.availableQuantity',
    ]);
  });

  it('rechaza el carácter NUL antes de llegar al repositorio', async () => {
    const message = 'El texto contiene un carácter no permitido (NUL).';
    const body = JSON.stringify({ ...validOrder, customerName: 'Clienta\0' });

    await expect(errorOf('/api/orders', { method: 'POST', body })).resolves.toMatchObject({
      status: 400,
      fields: [{ path: 'customerName', message }],
    });
    await expect(errorOf('/api/orders?q=a%00b')).resolves.toMatchObject({
      status: 400,
      fields: [{ path: 'q', message }],
    });
  });

  it.each([
    ['page=0', 'page'],
    ['page=1.5', 'page'],
    ['page=abc', 'page'],
    ['page=1000001', 'page'],
    ['status=desconocido', 'status'],
    ['fulfillmentMode=otro', 'fulfillmentMode'],
    ['q=a&q=b', 'q'],
    ['orden=asc', ''],
  ])('rechaza el listado con %s', async (query, path) => {
    const error = await errorOf(`/api/orders?${query}`);
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(error.fields?.map((field) => field.path)).toEqual([path]);
  });

  it.each([
    ['GET', '/api/orders/no-es-uuid'],
    ['PUT', '/api/orders/123'],
    ['PATCH', '/api/orders/123/status'],
    ['POST', '/api/orders/123/actions'],
  ])('rechaza el identificador en %s %s', async (method, path) => {
    await expect(errorOf(path, { method })).resolves.toMatchObject({
      status: 400,
      message: 'El identificador no es válido.',
      fields: [{ path: 'id' }],
    });
  });

  it.each([
    [{ type: 'delete_order', input: {} }, 'type'],
    [{ type: 'remove_item' }, 'input'],
    [{ type: 'remove_item', input: { itemId: 'x' } }, 'input.itemId'],
    [{ type: 'apply_item_operation', input: { type: 'otra' } }, 'input.type'],
    [{ type: 'confirm_delivery', input: { deliveryId: someId }, extra: 1 }, ''],
  ])('rechaza la acción %j', async (action, path) => {
    const error = await errorOf(`/api/orders/${someId}/actions`, {
      method: 'POST',
      body: JSON.stringify(action),
    });
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    expect(error.fields?.map((field) => field.path)).toEqual([path]);
  });

  it('responde 400 a un JSON mal formado sin detalles internos', async () => {
    const response = await request('/api/orders', { method: 'POST', body: '{"customerName":' });
    expect(response).toEqual({
      status: 400,
      body: { error: { code: 'INVALID_JSON', message: 'El cuerpo no es un JSON válido.' } },
    });
  });

  it('trata un cuerpo ausente como datos inválidos', async () => {
    await expect(errorOf('/api/orders', { method: 'POST' })).resolves.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('limita el tamaño del cuerpo', async () => {
    const body = JSON.stringify({ notes: 'a'.repeat(200_000) });
    await expect(errorOf('/api/orders', { method: 'POST', body })).resolves.toMatchObject({
      status: 413,
      code: 'INVALID_REQUEST',
    });
  });

  it.each([
    ['GET', '/api/otra'],
    ['DELETE', `/api/orders/${someId}`],
  ])('responde 404 a %s %s', async (method, path) => {
    await expect(errorOf(path, { method })).resolves.toMatchObject({
      status: 404,
      code: 'ROUTE_NOT_FOUND',
    });
  });
});

describe('fallos internos', () => {
  const secrets = ['insert into', '6670000000', 'secreto', 'Clienta', 'at '];
  const failure = new DrizzleQueryError(
    'insert into "orders" values ($1, $2)',
    ['Clienta de Prueba', '6670000000'],
    Object.assign(new Error('postgres://encargo:secreto@127.0.0.1/encargo'), { code: '23505' }),
  );

  it('no expone ni registra consultas, datos, credenciales ni pilas', async () => {
    const log = silenceLog();
    const response = await request('/api/orders?q=Clienta', {
      orders: { ...untouched, list: () => Promise.reject(failure) },
    });

    expect(response).toEqual({
      status: 500,
      body: {
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Ocurrió un error inesperado. Intenta de nuevo.',
        },
      },
    });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'Error interno en GET /api/orders: DrizzleQueryError <- Error 23505',
    );
    const exposed = JSON.stringify([response.body, log.mock.calls]);
    for (const secret of secrets) expect(exposed).not.toContain(secret);
  });
});
