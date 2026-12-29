import { defineConfig } from 'drizzle-kit';

// Solo se usa para generar SQL a partir del esquema; aplicarlo lo hace src/migrate.ts.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema.ts',
  out: './drizzle',
});
