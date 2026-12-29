import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

/**
 * Arranca la API con su base temporal y devuelve cómo pararla. Se habla con ella por su entrada
 * estándar, sin intérprete de órdenes: así puede limpiar antes de salir, también en Windows.
 */
export default async function startApi() {
  const script = fileURLToPath(new URL('../apps/api/src/e2e-server.ts', import.meta.url));
  const api = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = once(api, 'exit');
  const ready = Promise.withResolvers<void>();

  // Se espera a la línea de este proceso, no a que alguien responda en el puerto: podría ser la API
  // de desarrollo.
  createInterface({ input: api.stdout }).on('line', (line) => {
    console.log(line);
    if (line.startsWith('API de pruebas lista')) ready.resolve();
  });
  void exited.then(() => ready.reject(new Error('La API de pruebas no arrancó.')));
  const timeout = setTimeout(
    () => ready.reject(new Error('La API de pruebas tardó demasiado en arrancar.')),
    60_000,
  );

  try {
    await ready.promise;
  } catch (error) {
    api.stdin.end();
    await exited;
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  return async () => {
    api.stdin.end();
    await exited;
    if (api.exitCode !== 0) throw new Error('La API de pruebas no terminó limpiamente.');
  };
}
