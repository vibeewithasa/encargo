import { afterEach, describe, expect, it, vi } from 'vitest';
import { isMissing, requestOrder } from './api.ts';

const answer = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(body), { status })));

afterEach(() => vi.unstubAllGlobals());

const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => expect.unreachable(),
    (error: unknown) => error,
  );

describe('fallos al leer o guardar un pedido', () => {
  it('conserva el mensaje y el código que da la API', async () => {
    answer(404, { error: { code: 'ORDER_NOT_FOUND', message: 'El pedido no existe.' } });
    const error = await failure(requestOrder('/api/orders/x'));
    expect(error).toMatchObject({ status: 404, message: 'El pedido no existe.' });
    expect(isMissing(error)).toBe(true);
  });

  it.each([
    ['un error sin cuerpo de la API', 502, 'Bad gateway'],
    ['una respuesta fuera de contrato', 200, { id: 'x' }],
  ])('redacta %s sin detalles técnicos', async (_name, status, body) => {
    answer(status, body);
    await expect(requestOrder('/api/orders/x')).rejects.toThrow(
      'El servidor no pudo completar la solicitud.',
    );
  });

  it('explica que no hubo conexión', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('failed')));
    await expect(requestOrder('/api/orders/x')).rejects.toMatchObject({ status: 0 });
  });
});
