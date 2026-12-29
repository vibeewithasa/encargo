/**
 * Aislamiento de las pruebas de integración: cada archivo crea su propia base `encargo_test_*` en
 * el servidor de `DATABASE_URL` y solo borra esa.
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Pool } from 'pg';
import { z } from 'zod';

/** Cada llamada genera su propio nombre: nadie puede pedir que se borre una base concreta. */
export function testDatabase(label?: 'e2e') {
  const envFile = new URL('../../../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const developmentUrl = new URL(z.url().parse(process.env.DATABASE_URL));
  if (!['127.0.0.1', 'localhost'].includes(developmentUrl.hostname)) {
    throw new Error('Las pruebas de integración solo se ejecutan contra el PostgreSQL local.');
  }
  const scope = label ? `${label}_` : '';
  const name = `encargo_test_${scope}${randomUUID().slice(0, 8)}`;
  const urlFor = (database: string) =>
    Object.assign(new URL(developmentUrl), { pathname: database }).href;
  const admin = new Pool({ connectionString: urlFor('postgres'), connectionTimeoutMillis: 2000 });
  let created = false;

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
      if (created) await admin.query(`drop database ${name} with (force)`);
      await admin.end();
    },
  };
}
