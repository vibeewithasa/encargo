/**
 * Respuestas desordenadas con un transporte que ignora la cancelación: la respuesta vieja llega de
 * verdad, después de la nueva. La cancelación real en el navegador la comprueba Playwright.
 */
import type { OrderPage } from '@encargo/shared';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ordersQueryOptions } from './query.ts';

// El total distingue una respuesta de otra sin necesidad de pedidos.
const page = (total: number): OrderPage => ({
  items: [],
  page: 1,
  pageSize: 10,
  total,
  totalPages: 1,
});

afterEach(() => vi.unstubAllGlobals());

describe('consulta del listado', () => {
  it('no deja que una respuesta antigua sustituya a la más reciente', async () => {
    const requests: { url: string; signal: AbortSignal; respond: (body: OrderPage) => void }[] = [];
    // Este fetch no escucha `signal`: simula un transporte que no respeta la cancelación.
    vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
      const { promise, resolve } = Promise.withResolvers<Response>();
      requests.push({ url, signal, respond: (body) => resolve(Response.json(body)) });
      return promise;
    });

    const client = new QueryClient();
    const older = ordersQueryOptions({ q: 'an', page: 1 });
    const newer = ordersQueryOptions({ q: 'ana', page: 1 });
    const observer = new QueryObserver(client, older);
    const unsubscribe = observer.subscribe(() => {});
    observer.setOptions(newer);

    await vi.waitFor(() => expect(requests).toHaveLength(2));
    const [first, second] = requests;
    expect([first?.url, second?.url]).toEqual(['/api/orders?q=an', '/api/orders?q=ana']);
    expect(first?.signal.aborted).toBe(true);

    second?.respond(page(2));
    await vi.waitFor(() => expect(observer.getCurrentResult().data?.total).toBe(2));

    first?.respond(page(99));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(observer.getCurrentResult().data?.total).toBe(2);
    expect(client.getQueryData(newer.queryKey)?.total).toBe(2);
    expect(client.getQueryData(older.queryKey)).toBeUndefined();

    unsubscribe();
    client.clear();
  });

  it('solo hereda la página anterior cuando los filtros son los mismos', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const client = new QueryClient();
    const first = ordersQueryOptions({ page: 1 });
    client.setQueryData(first.queryKey, page(12));
    const observer = new QueryObserver(client, first);
    const unsubscribe = observer.subscribe(() => {});

    observer.setOptions(ordersQueryOptions({ page: 2 }));
    expect(observer.getCurrentResult()).toMatchObject({
      isPlaceholderData: true,
      data: { total: 12 },
    });

    observer.setOptions(ordersQueryOptions({ status: 'ready', page: 1 }));
    expect(observer.getCurrentResult().data).toBeUndefined();

    unsubscribe();
    client.clear();
  });
});
