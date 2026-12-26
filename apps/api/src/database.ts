import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 2000, query_timeout: 2000 });
  // Sin este manejador, perder una conexión inactiva tumba el proceso.
  pool.on('error', (error) => {
    console.error('Error en el pool de PostgreSQL:', error.message);
  });
  const db = drizzle({ client: pool });

  return {
    async ping() {
      await db.execute(sql`select 1`);
    },
  };
}
