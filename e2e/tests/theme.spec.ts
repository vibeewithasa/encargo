import { expect, test, type Page } from '@playwright/test';

const html = (page: Page) => page.locator('html');
const option = (page: Page, name: string) => page.getByRole('radio', { name });
const choose = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Tema' }).getByText(name).click();

test('sigue al sistema mientras no se elige y ofrece solo dos opciones', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/pedidos');
  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await expect(option(page, 'Oscuro')).toBeChecked();
  await expect(page.getByRole('radio')).toHaveCount(2);

  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  await expect(option(page, 'Claro')).toBeChecked();
});

test('recuerda la elección por encima del sistema', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/pedidos');
  await choose(page, 'Claro');
  await expect(html(page)).toHaveAttribute('data-theme', 'light');

  await page.reload();
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
  await expect(option(page, 'Claro')).toBeChecked();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html(page)).toHaveAttribute('data-theme', 'light');
});

test('aplica el tema guardado antes de que arranque la aplicación', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('encargo:theme', 'dark'));
  // Sin el módulo de la aplicación solo queda lo que hace index.html.
  await page.route('**/src/main.tsx', (route) => route.abort());
  await page.goto('/pedidos');

  await expect(html(page)).toHaveAttribute('data-theme', 'dark');
  await expect(html(page)).toHaveCSS('background-color', 'rgb(16, 17, 22)');
  await expect(page.locator('#root')).toBeEmpty();
});

test('anula las transiciones con movimiento reducido', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/no-existe');
  await expect(page.getByRole('link', { name: 'Ir a pedidos' })).toHaveCSS(
    'transition-duration',
    '1e-05s',
  );
});
