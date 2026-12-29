/**
 * API para Playwright sobre una base temporal propia. El proceso que la crea es el único que puede
 * borrarla: no recibe nombres de fuera. Se detiene, y borra su base, cuando se cierra su entrada
 * estándar, lo que también ocurre si quien lo lanzó muere.
 */
import { once } from 'node:events';
import type { Server } from 'node:http';
import { createApp } from './app.ts';
import { createDatabase, migrateDatabase } from './database.ts';
import { describeError } from './http-errors.ts';
import { createOrderRepository } from './order-repository.ts';
import { testDatabase } from './test-database.ts';

// Desde el principio: una parada pedida durante el arranque no puede saltarse la limpieza.
const stopped = new Promise<void>((resolve) => {
  process.stdin.once('end', resolve).once('close', resolve).resume();
  process.once('SIGINT', () => resolve());
  process.once('SIGTERM', () => resolve());
});

let testing: ReturnType<typeof testDatabase> | undefined;
let database: ReturnType<typeof createDatabase> | undefined;
let server: Server | undefined;

// De un error solo se escriben clase y código: su mensaje podría llevar la cadena de conexión.
try {
  testing = testDatabase('e2e');
  const port = Number(process.env.API_PORT ?? 3001);
  // Falla si el nombre ya existiera, y entonces `drop` no toca nada.
  await testing.create();
  await migrateDatabase(testing.url);

  const connection = createDatabase(testing.url);
  database = connection;
  const app = createApp({
    pingDatabase: () => connection.ping(),
    orders: createOrderRepository(connection.db),
  });
  server = app.listen(port, '127.0.0.1');
  await once(server, 'listening');
  console.log(`API de pruebas lista en http://127.0.0.1:${port}`);
  await stopped;
} catch (error) {
  console.error(`La API de pruebas falló: ${describeError(error)}`);
  process.exitCode = 1;
} finally {
  server?.close();
  server?.closeAllConnections();
  try {
    await database?.close();
    await testing?.drop();
  } catch (error) {
    console.error(`No se pudo borrar ${testing?.name}: ${describeError(error)}`);
    process.exitCode = 1;
  }
  process.stdin.destroy();
}
