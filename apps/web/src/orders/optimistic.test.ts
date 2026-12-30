/**
 * La actualización optimista de «Marcar como listo» sobre las cachés reales de TanStack Query, con un
 * servidor de mentira que responde cuando la prueba quiere. La pantalla la comprueba Playwright.
 */
import {
  addItem,
  changeOrderStatus,
  createOrder,
  orderViewSchema,
  prepareDelivery,
  toOrderView,
  type DomainContext,
  type Order,
  type OrderListQuery,
  type OrderPage,
  type OrderView,
} from '@encargo/shared';
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkOrder, orderQueryOptions, readyMutationOptions } from './api.ts';
import {
  canMarkReady,
  canReleaseReady,
  orderLock,
  projectReady,
  releaseReady,
  writeKey,
} from './optimistic.ts';
import { ordersQueryOptions } from './query.ts';
import { readMark, writeMark } from './ready-mark.ts';

let ids = 0;
let tick = 0;
/** Cada cambio del dominio lleva una fecha posterior, como en el servidor. */
const context = (): DomainContext => ({
  now: new Date(Date.UTC(2026, 0, 1, 0, 0, (tick += 1))).toISOString(),
  newId: () => `00000000-0000-4000-8000-${String((ids += 1)).padStart(12, '0')}`,
});

const done = (result: ReturnType<typeof changeOrderStatus>): Order => {
  if (!result.ok) throw new Error(result.error.code);
  return result.order;
};

const product = {
  name: 'Champú ficticio',
  requestedQuantity: 1,
  availableQuantity: 1,
  unitPriceCents: 10_000,
  expectedArrivalDate: null,
};

function newOrder(): Order {
  return createOrder(
    {
      customerName: 'Cliente ficticio',
      customerPhone: '+526671234567',
      fulfillmentMode: 'store_pickup',
      deliveryPreference: 'partial',
      deliveryAddress: null,
      notes: null,
      items: [product],
    },
    context(),
  );
}

function preparing(): Order {
  const order = newOrder();
  const items = [{ orderItemId: order.items[0]!.id, quantity: 1 }];
  return done(
    prepareDelivery(order, { items, paymentAgreement: null, shippingCostCents: null }, context()),
  );
}

/** Como lo devuelve la API, ya pasado por el contrato. */
const view = (order: Order): OrderView => orderViewSchema.parse(toOrderView(order));
const ready = (order: Order) => done(changeOrderStatus(order, { status: 'ready' }, context()));

const pageOf = (...orders: OrderView[]): OrderPage => ({
  items: orders,
  page: 1,
  pageSize: 10,
  total: orders.length,
  totalPages: orders.length ? 1 : 0,
});

/** Cada petición queda en espera hasta que la prueba la responde o la corta. */
function server() {
  const requests: {
    method: string;
    url: string;
    respond: (body: unknown, status?: number) => void;
    fail: () => void;
  }[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const { promise, resolve, reject } = Promise.withResolvers<Response>();
    requests.push({
      url,
      method: init?.method ?? 'GET',
      respond: (body, status = 200) => resolve(Response.json(body, { status })),
      fail: () => reject(new TypeError('sin conexión')),
    });
    return promise;
  });
  /** La siguiente petición de ese tipo que aún no se había entregado. */
  let taken = new Set<number>();
  const next = async (method: string, url: RegExp) => {
    // El reintento de una lectura espera un segundo.
    const index = await vi.waitFor(() => {
      const found = requests.findIndex(
        (request, position) =>
          !taken.has(position) && request.method === method && url.test(request.url),
      );
      expect(found).toBeGreaterThanOrEqual(0);
      return found;
    }, 3_000);
    taken = taken.add(index);
    return requests[index]!;
  };
  return { requests, next };
}

const PATCH = /\/status$/;
const DETAIL = /\/api\/orders\/[\w-]+$/;
const LIST = /\/api\/orders(\?|$)/;

const rejection = {
  error: { code: 'INVALID_STATUS_CHANGE', message: 'El pedido no puede pasar a ese estado.' },
};

/** El sessionStorage de la pestaña: sobrevive a un cliente nuevo, como a una recarga. */
let stored = new Map<string, string>();
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
});

const clients: QueryClient[] = [];
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
});

/** Un pedido en preparación, con su detalle y sus listados ya en caché. */
function setup(queries: OrderListQuery[] = []) {
  const client = new QueryClient();
  clients.push(client);
  const order = preparing();
  const { id } = order;
  const before = view(order);
  client.setQueryData(orderQueryOptions(id).queryKey, before);
  for (const query of queries) {
    client.setQueryData(ordersQueryOptions(query).queryKey, pageOf(before));
  }
  const mutation = new MutationObserver(client, readyMutationOptions(client, id));
  return {
    client,
    order,
    before,
    id,
    api: server(),
    /** Devuelve el error en vez de lanzarlo. */
    markReady: () => mutation.mutate().catch((error: unknown) => error),
    detail: () => client.getQueryData(orderQueryOptions(id).queryKey),
    list: (query: OrderListQuery) => client.getQueryData(ordersQueryOptions(query).queryKey),
  };
}

const ALL: OrderListQuery = { page: 1 };
const PREPARING: OrderListQuery = { status: 'preparing', page: 1 };
const READY: OrderListQuery = { status: 'ready', page: 1 };

describe('proyección de «Listo»', () => {
  it('solo cambia el estado, y solo si el dominio lo admite', () => {
    const order = view(preparing());
    expect(projectReady(order)).toEqual({ ...order, status: 'ready' });

    const pending = view(newOrder());
    expect(projectReady(pending)).toBe(pending);
    // Desde «En reparto» el dominio también admite «Listo», pero ese paso no es optimista.
    const onRoute: OrderView = { ...order, status: 'out_for_delivery' };
    expect(projectReady(onRoute)).toBe(onRoute);
  });
});

describe('marcar como listo', () => {
  it('lo enseña antes de la respuesta y solo donde no contradice un filtro', async () => {
    const t = setup([ALL, PREPARING]);
    void t.markReady();
    const patch = await t.api.next('PATCH', PATCH);

    expect(t.detail()).toEqual({ ...t.before, status: 'ready' });
    expect(t.list(ALL)?.items[0]?.status).toBe('ready');
    expect(t.list(PREPARING)).toEqual(pageOf(t.before));
    // No se inventa la entrada que no existía.
    expect(t.list(READY)).toBeUndefined();

    patch.respond(view(ready(t.order)));
  });

  it('al confirmar se queda con la respuesta del servidor, aunque difiera', async () => {
    const t = setup([ALL]);
    const result = t.markReady();
    // El servidor añadió otra línea y dejó el pedido en preparación.
    const added = addItem(t.order, product, context());
    const answer = view(done(added));
    (await t.api.next('PATCH', PATCH)).respond(answer);
    await result;

    expect(t.detail()).toEqual(answer);
    expect(t.list(ALL)?.items).toEqual([answer]);
  });

  it('ante un rechazo restaura, relee y libera el pedido', async () => {
    const t = setup([ALL, PREPARING]);
    const result = t.markReady();
    (await t.api.next('PATCH', PATCH)).respond(rejection, 409);
    const reread = await t.api.next('GET', DETAIL);

    expect(t.detail()).toEqual(t.before);
    expect(t.list(ALL)).toEqual(pageOf(t.before));
    // Hasta releer, la mutación sigue pendiente.
    expect(orderLock(t.client, t.id)).toBe('saving');

    reread.respond(t.before);
    expect(await result).toMatchObject({ status: 409, message: rejection.error.message });
    expect(orderLock(t.client, t.id)).toBeUndefined();
    expect(canMarkReady(t.client, t.id)).toBe(true);
  });

  it('si la respuesta se pierde, manda lo que diga la relectura', async () => {
    const t = setup([ALL]);
    const result = t.markReady();
    (await t.api.next('PATCH', PATCH)).fail();
    const reread = await t.api.next('GET', DETAIL);
    // Restaurado de forma provisional: el servidor sí lo había guardado.
    expect(t.detail()?.status).toBe('preparing');
    const saved = view(ready(t.order));
    reread.respond(saved);
    await result;

    expect(t.detail()).toEqual(saved);
    expect(orderLock(t.client, t.id)).toBeUndefined();
  });

  /** Envía, pierde la respuesta y relee lo que se le diga. */
  async function lose(t: ReturnType<typeof setup>, reread: OrderView) {
    const result = t.markReady();
    (await t.api.next('PATCH', PATCH)).fail();
    (await t.api.next('GET', DETAIL)).respond(reread);
    await result;
  }

  const read = async (t: ReturnType<typeof setup>, client: QueryClient, answer: OrderView) => {
    const fetched = client.fetchQuery({ ...orderQueryOptions(t.id), staleTime: 0 });
    (await t.api.next('GET', DETAIL)).respond(answer);
    return fetched;
  };

  it('ver todavía el estado anterior no demuestra nada; ver «Listo» sí', async () => {
    const t = setup();
    // La respuesta se pierde antes de que el servidor termine de guardar.
    await lose(t, t.before);
    expect(t.detail()).toEqual(t.before);
    expect(orderLock(t.client, t.id)).toBe('unverified');

    await read(t, t.client, t.before);
    expect(orderLock(t.client, t.id)).toBe('unverified');

    await read(t, t.client, view(ready(t.order)));
    expect(orderLock(t.client, t.id)).toBeUndefined();
    expect(readMark(t.id)).toBeNull();
  });

  it('leer «En reparto» demuestra que se llegó a «Listo»', async () => {
    const t = setup();
    await lose(t, t.before);

    // El servidor de mentira responde con un pedido ya enviado a reparto.
    const later = view(ready(t.order));
    await read(t, t.client, { ...later, status: 'out_for_delivery' });
    expect(orderLock(t.client, t.id)).toBeUndefined();
  });

  it('sin respuesta ni relectura la duda se queda', async () => {
    const t = setup();
    const result = t.markReady();
    (await t.api.next('PATCH', PATCH)).fail();
    (await t.api.next('GET', DETAIL)).fail();
    (await t.api.next('GET', DETAIL)).fail();
    await result;

    expect(t.detail()).toEqual(t.before);
    expect(orderLock(t.client, t.id)).toBe('unverified');
  });

  it('tras recargar con el envío pendiente sigue en duda hasta tener pruebas', async () => {
    const t = setup();
    void t.markReady();
    await t.api.next('PATCH', PATCH);
    expect([...stored]).toEqual([[`encargo:ready:${t.id}`, t.before.updatedAt]]);

    // La recarga: otro cliente, sin caché ni mutaciones, y el mismo sessionStorage.
    const reloaded = new QueryClient();
    clients.push(reloaded);
    expect(orderLock(reloaded, t.id)).toBe('unverified');
    await read(t, reloaded, t.before);
    expect(orderLock(reloaded, t.id)).toBe('unverified');

    await read(t, reloaded, view(ready(t.order)));
    expect(orderLock(reloaded, t.id)).toBeUndefined();
  });

  it('se puede repetir «Listo», y su confirmación resuelve la duda', async () => {
    const t = setup();
    // La petición nunca llegó al servidor.
    await lose(t, t.before);
    expect(canMarkReady(t.client, t.id)).toBe(true);

    const result = t.markReady();
    const patch = await t.api.next('PATCH', PATCH);
    expect(t.detail()?.status).toBe('ready');
    patch.respond(view(ready(t.order)));
    await result;
    expect(orderLock(t.client, t.id)).toBeUndefined();
  });

  it('el rechazo de una repetición no resuelve el envío anterior', async () => {
    const t = setup();
    await lose(t, t.before);

    const result = t.markReady();
    (await t.api.next('PATCH', PATCH)).respond(rejection, 409);
    (await t.api.next('GET', DETAIL)).respond(t.before);
    await result;
    expect(orderLock(t.client, t.id)).toBe('unverified');
  });

  it('una respuesta tardía no pisa una versión más nueva, ni si falla la relectura', async () => {
    const t = setup([ALL, PREPARING]);
    const observer = new QueryObserver(t.client, {
      ...orderQueryOptions(t.id),
      refetchOnMount: false,
    });
    const unsubscribe = observer.subscribe(() => {});
    const result = t.markReady();
    const patch = await t.api.next('PATCH', PATCH);

    // El servidor guardó «Listo», su respuesta se retrasa y otra operación lo devuelve a preparación.
    const saved = ready(t.order);
    const back = view(done(changeOrderStatus(saved, { status: 'preparing' }, context())));
    const list = t.client.fetchQuery(ordersQueryOptions(ALL));
    (await t.api.next('GET', LIST)).respond(pageOf(back));
    await list;
    patch.respond(view(saved));
    (await t.api.next('GET', DETAIL)).fail();
    (await t.api.next('GET', DETAIL)).fail();
    await result;
    await vi.waitFor(() => expect(observer.getCurrentResult().isError).toBe(true));

    expect(t.detail()).toEqual(back);
    expect(t.list(ALL)).toEqual(pageOf(back));
    expect(t.list(PREPARING)).toEqual(pageOf(t.before));
    expect(orderLock(t.client, t.id)).toBeUndefined();
    unsubscribe();
  });

  it('una lectura anterior que llega tarde no pisa la proyección', async () => {
    const t = setup();
    const observer = new QueryObserver(t.client, {
      ...orderQueryOptions(t.id),
      refetchOnMount: false,
    });
    const unsubscribe = observer.subscribe(() => {});
    void observer.refetch();
    const early = await t.api.next('GET', DETAIL);

    void t.markReady();
    const patch = await t.api.next('PATCH', PATCH);
    early.respond(t.before);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(t.detail()?.status).toBe('ready');
    patch.respond(view(ready(t.order)));
    unsubscribe();
  });

  it('las lecturas hechas mientras guarda mantienen la proyección sin darla por confirmada', async () => {
    const t = setup([PREPARING]);
    const result = t.markReady();
    const patch = await t.api.next('PATCH', PATCH);

    // Otra persona añadió un producto; el PATCH todavía no ha llegado al servidor.
    const newer = view(done(addItem(t.order, product, context())));
    const detail = t.client.fetchQuery({ ...orderQueryOptions(t.id), staleTime: 0 });
    (await t.api.next('GET', DETAIL)).respond(newer);
    const all = t.client.fetchQuery(ordersQueryOptions(ALL));
    (await t.api.next('GET', LIST)).respond(pageOf(newer));
    const filtered = t.client.fetchQuery({ ...ordersQueryOptions(PREPARING), staleTime: 0 });
    (await t.api.next('GET', LIST)).respond(pageOf(newer));

    expect(await detail).toEqual({ ...newer, status: 'ready' });
    expect((await all).items[0]?.status).toBe('ready');
    expect((await filtered).items[0]?.status).toBe('preparing');

    patch.respond(rejection, 409);
    (await t.api.next('GET', DETAIL)).respond(newer);
    await result;
    // La restauración conserva el producto ajeno: no vuelve a la copia de antes de pulsar.
    expect(t.detail()).toEqual(newer);
    expect(t.list(ALL)?.items).toEqual([newer]);
  });

  it('sin nada en caché no inventa datos', async () => {
    const client = new QueryClient();
    clients.push(client);
    const api = server();
    const order = preparing();
    const mutation = new MutationObserver(client, readyMutationOptions(client, order.id));
    const result = mutation.mutate().catch((error: unknown) => error);
    const patch = await api.next('PATCH', PATCH);
    expect(client.getQueryCache().getAll()).toEqual([]);

    patch.respond(rejection, 409);
    (await api.next('GET', DETAIL)).respond(view(order));
    await result;
    expect(client.getQueryData(orderQueryOptions(order.id).queryKey)).toEqual(view(order));
  });

  it('no se puede pedir dos veces ni detrás de otra escritura', async () => {
    const t = setup();
    expect(canMarkReady(t.client, t.id)).toBe(true);
    void t.markReady();
    expect(canMarkReady(t.client, t.id)).toBe(false);
    (await t.api.next('PATCH', PATCH)).respond(view(ready(t.order)));

    const other = setup();
    const write = new MutationObserver(other.client, {
      mutationKey: writeKey(other.id),
      mutationFn: () => new Promise<void>(() => {}),
    });
    void write.mutate();
    expect(canMarkReady(other.client, other.id)).toBe(false);
  });
});

describe('continuar sin confirmar', () => {
  /** Un envío sin respuesta cuya relectura sigue mostrando «En preparación». */
  async function uncertain() {
    const t = setup();
    const result = t.markReady();
    (await t.api.next('PATCH', PATCH)).fail();
    (await t.api.next('GET', DETAIL)).respond(t.before);
    await result;
    return t;
  }

  /** «Comprobar estado», con la respuesta que se le dé o sin conexión. */
  async function check(t: ReturnType<typeof setup>, answer?: OrderView) {
    const checked = checkOrder(t.client, t.id);
    const request = await t.api.next('GET', DETAIL);
    if (answer) request.respond(answer);
    else request.fail();
    return checked;
  }

  async function checkedAt(t: ReturnType<typeof setup>) {
    const read = await check(t, t.before);
    if (!read) throw new Error('No se pudo leer.');
    return read.askedAt;
  }

  it('no está disponible con el envío en curso', async () => {
    const t = setup();
    void t.markReady();
    await t.api.next('PATCH', PATCH);

    const askedAt = await checkedAt(t);
    expect(releaseReady(t.client, t.id, askedAt)).toBe(false);
    expect(readMark(t.id)).not.toBeNull();
  });

  it('exige una comprobación correcta, pedida después del envío', async () => {
    const t = await uncertain();
    // La relectura automática del fallo no cuenta: nadie la pidió después.
    expect(canReleaseReady(t.client, t.id, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(await check(t)).toBeNull();

    const askedAt = await checkedAt(t);
    expect(canReleaseReady(t.client, t.id, askedAt)).toBe(true);
    expect(canReleaseReady(t.client, t.id, 0)).toBe(false);
  });

  it('una lectura fallida posterior la retira', async () => {
    const t = await uncertain();
    const askedAt = await checkedAt(t);

    const later = t.client.fetchQuery({ ...orderQueryOptions(t.id), staleTime: 0 });
    const failed = expect(later).rejects.toThrow();
    (await t.api.next('GET', DETAIL)).fail();
    (await t.api.next('GET', DETAIL)).fail();
    await failed;
    expect(releaseReady(t.client, t.id, askedAt)).toBe(false);
    expect(orderLock(t.client, t.id)).toBe('unverified');
  });

  it('tras repetir el envío hay que comprobar otra vez', async () => {
    const t = await uncertain();
    const askedAt = await checkedAt(t);
    await new Promise((resolve) => setTimeout(resolve, 5));

    const again = t.markReady();
    expect(releaseReady(t.client, t.id, askedAt)).toBe(false);
    (await t.api.next('PATCH', PATCH)).respond(rejection, 409);
    (await t.api.next('GET', DETAIL)).respond(t.before);
    await again;
    expect(releaseReady(t.client, t.id, askedAt)).toBe(false);
  });

  it('quita solo la marca de ese pedido y no envía nada', async () => {
    const t = await uncertain();
    writeMark('otro-pedido', t.before.updatedAt);
    const askedAt = await checkedAt(t);
    const sent = t.api.requests.length;

    expect(releaseReady(t.client, t.id, askedAt)).toBe(true);
    expect(readMark(t.id)).toBeNull();
    expect(readMark('otro-pedido')).toBe(t.before.updatedAt);
    expect(orderLock(t.client, t.id)).toBeUndefined();
    expect(t.detail()).toEqual(t.before);
    expect(t.api.requests).toHaveLength(sent);
    expect(releaseReady(t.client, t.id, askedAt)).toBe(false);
  });
});
