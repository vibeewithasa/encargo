import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Los *.spec.ts de e2e/ pertenecen a Playwright.
    include: ['{apps,packages}/*/src/**/*.test.ts'],
    // Necesitan PostgreSQL: se ejecutan con `test:integration`.
    exclude: [...configDefaults.exclude, '**/*.integration.test.ts'],
  },
});
