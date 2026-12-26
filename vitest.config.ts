import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Los *.spec.ts de e2e/ pertenecen a Playwright.
    include: ['{apps,packages}/*/src/**/*.test.ts'],
  },
});
