/**
 * Aislamiento de las pruebas de integración: cada archivo crea su propia base `encargo_test_*` en
 * el servidor de `DATABASE_URL` y solo borra esa.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Pool } from 'pg';
import { z } from 'zod';

/** `owned` permite borrar desde otro proceso una base que ya creó este mismo recorrido de pruebas. */
export function testDatabase(name = `encargo_test_${randomUUID().slice(0, 8)}`, owned = false) {
  // Solo nombres de prueba: el nombre se interpola en el SQL y decide qué se borra.
  if (!/^encargo_test_[0-9a-z_]+$/.test(name)) {
    throw new Error('Nombre de base de pruebas no válido.');
  }
  const envFile = new URL('../../../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const developmentUrl = new URL(z.url().parse(process.env.DATABASE_URL));
  if (!['127.0.0.1', 'localhost'].includes(developmentUrl.hostname)) {
    throw new Error('Las pruebas de integración solo se ejecutan contra el PostgreSQL local.');
  }
  const urlFor = (database: string) =>
    Object.assign(new URL(developmentUrl), { pathname: database }).href;
  const admin = new Pool({ connectionString: urlFor('postgres'), connectionTimeoutMillis: 2000 });
  let created = owned;

  return {
    name,
    developmentName: developmentUrl.pathname.slice(1),
    url: urlFor(name),
    async create() {
      await admin.query(`create database ${name}`);
      created = true;
      console.log(`Base de pruebas: ${name}`);
    },
    async drop() {
      if (created) await admin.query(`drop database if exists ${name} with (force)`);
      await admin.end();
    },
  };
}
