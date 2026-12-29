import { defineConfig } from 'vitest/config';

// Pruebas contra un PostgreSQL real; necesitan el contenedor de compose.yaml levantado.
export default defineConfig({
  test: {
    include: ['apps/*/src/**/*.integration.test.ts'],
  },
});
