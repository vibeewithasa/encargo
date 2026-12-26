import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { healthResponseSchema } from '@encargo/shared';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';

async function getHealth(pingDatabase: () => Promise<void>) {
  const server = createApp({ pingDatabase }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  try {
    const response = await fetch(`http://127.0.0.1:${String(port)}/api/health`);
    return { status: response.status, body: healthResponseSchema.parse(await response.json()) };
  } finally {
    server.close();
  }
}

describe('GET /api/health', () => {
  it('responde 200 cuando la base de datos contesta', async () => {
    await expect(getHealth(() => Promise.resolve())).resolves.toEqual({
      status: 200,
      body: { status: 'ok', database: 'up' },
    });
  });

  it('responde 503 cuando la base de datos falla', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(getHealth(() => Promise.reject(new Error('sin conexión')))).resolves.toEqual({
      status: 503,
      body: { status: 'degraded', database: 'down' },
    });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
