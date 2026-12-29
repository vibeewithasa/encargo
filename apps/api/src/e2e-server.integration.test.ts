/**
 * Ciclo de vida de la base temporal de e2e. Cada caso mira solo la base que anuncia su propio
 * proceso; ninguno intenta borrar bases existentes.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { testDatabase } from './test-database.ts';

const script = fileURLToPath(new URL('./e2e-server.ts', import.meta.url));

// Solo se usa la dirección del servidor: no crea ninguna base.
const reference = testDatabase();
const admin = new Pool({
  connectionString: Object.assign(new URL(reference.url), { pathname: 'postgres' }).href,
});

afterAll(async () => {
  await reference.drop();
  await admin.end();
});

const exists = async (name: string) =>
  (await admin.query('select 1 from pg_database where datname = $1', [name])).rowCount === 1;

async function listen(port = 0) {
  const server = createServer().listen(port, '127.0.0.1');
  await once(server, 'listening');
  return { server, port: (server.address() as AddressInfo).port };
}

async function freePort() {
  const { server, port } = await listen();
  server.close();
  await once(server, 'close');
  return port;
}

function start(env: Record<string, string>) {
  const child = spawn(process.execPath, [script], { env: { ...process.env, ...env } });
  let output = '';
  child.stdout.on('data', (chunk) => (output += String(chunk)));
  child.stderr.on('data', (chunk) => (output += String(chunk)));
  return {
    child,
    exited: new Promise<number | null>((resolve) => child.once('close', resolve)),
    output: () => output,
    database: () => /encargo_test_e2e_[0-9a-f]{8}/.exec(output)?.[0],
  };
}

describe('API de e2e', () => {
  it('sirve sobre una base propia y solo la borra al cerrarse su entrada', async () => {
    const port = await freePort();
    const api = start({ API_PORT: String(port) });
    await vi.waitFor(() => expect(api.output()).toContain('API de pruebas lista'), 15_000);

    const name = api.database()!;
    expect(await exists(name)).toBe(true);
    const response = await fetch(`http://127.0.0.1:${port}/api/orders`);
    expect(await response.json()).toMatchObject({ total: 0 });

    api.child.stdin.end();
    const code = await api.exited;
    expect(code).toBe(0);
    expect(await exists(name)).toBe(false);
    expect(await exists(reference.developmentName)).toBe(true);
  });

  it('borra su base si no puede escuchar porque el puerto está ocupado', async () => {
    const busy = await listen();
    const api = start({ API_PORT: String(busy.port) });
    const code = await api.exited;
    busy.server.close();

    expect(code).toBe(1);
    expect(api.output()).toContain('EADDRINUSE');
    expect(await exists(api.database()!)).toBe(false);
  });

  it('falla sin crear nada ni escribir credenciales si no alcanza PostgreSQL', async () => {
    const api = start({
      DATABASE_URL: 'postgres://nadie:centinela-secreta@127.0.0.1:1/nada',
    });
    const code = await api.exited;

    expect(code).toBe(1);
    expect(api.output()).toContain('La API de pruebas falló');
    expect(api.output()).not.toContain('centinela-secreta');
    expect(api.database()).toBeUndefined();
  });
});
