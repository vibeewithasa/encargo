/**
 * API para Playwright sobre una base propia `encargo_test_e2e_*`: `serve` la crea, la migra y
 * arranca; `drop` la elimina al terminar. La base de desarrollo no se toca.
 */
import { migrateDatabase } from './database.ts';
import { testDatabase } from './test-database.ts';

const [mode, name] = process.argv.slice(2);
if (!name?.startsWith('encargo_test_e2e_')) throw new Error('Falta la base de pruebas e2e.');

if (mode === 'drop') {
  await testDatabase(name, true).drop();
} else {
  const testing = testDatabase(name);
  await testing.create();
  await migrateDatabase(testing.url);
  process.env.DATABASE_URL = testing.url;
  await import('./main.ts');
}
