import { expect, test } from '@playwright/test';

test('la web llega a la API y a la base de datos', async ({ page }) => {
  await page.goto('/estado');

  await expect(page.getByRole('status')).toHaveText('API conectada. Base de datos disponible.');
});

test('la web avisa cuando no puede contactar con la API', async ({ page }) => {
  await page.route('**/api/health', (route) => route.abort());
  await page.goto('/estado');

  await expect(page.getByRole('status')).toHaveText('No se pudo contactar con la API.');
});
