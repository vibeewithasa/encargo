import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

export function createDatabase(connectionString: string) {
  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 2000,
    // El servidor cancela antes de que el cliente se rinda: nada se ejecuta a espaldas del llamador.
    statement_timeout: 1500,
    query_timeout: 2000,
  });
  // Sin este manejador, perder una conexión inactiva tumba el proceso.
  pool.on('error', (error) => {
    console.error('Error en el pool de PostgreSQL:', error.message);
  });
  const db = drizzle({ client: pool });

  return {
    db,
    async ping() {
      await db.execute(sql`select 1`);
    },
    close: () => pool.end(),
  };
}

/** Aplica las migraciones pendientes. Usa su propia conexión, sin límite de duración. */
export async function migrateDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000 });
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
    });
  } finally {
    await pool.end();
  }
}
