import { z } from 'zod';
import { createApp } from './app.ts';
import { createDatabase } from './database.ts';
import { createOrderRepository } from './order-repository.ts';

const env = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  })
  .parse(process.env);

const database = createDatabase(env.DATABASE_URL);
const app = createApp({
  pingDatabase: () => database.ping(),
  orders: createOrderRepository(database.db),
});

// Solo interfaz local: nada queda expuesto a la red.
app.listen(env.API_PORT, '127.0.0.1', (error) => {
  if (error) throw error;
  console.log(`API en http://127.0.0.1:${String(env.API_PORT)}`);
});
