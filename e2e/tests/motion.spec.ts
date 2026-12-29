/** El movimiento acompaña y no estorba: cuándo ocurre, cuándo no y qué pasa si se reduce. */
import { expect, test, type Page } from '@playwright/test';
import { statusFilter } from './support.ts';

/** Cuántas veces se activó el fundido de tema desde que empezó el documento. */
async function countThemeFades(page: Page) {
  await page.addInitScript(() => {
    let fading = false;
    Object.assign(window, { fades: 0 });
    new MutationObserver(() => {
      const now = document.documentElement.classList.contains('theme-changing');
      if (now && !fading) (window as unknown as { fades: number }).fades += 1;
      fading = now;
      // Sobre el documento: cuando corre este guion, <html> todavía no existe.
    }).observe(document, { subtree: true, attributeFilter: ['class'] });
  });
  return () => page.evaluate(() => (window as unknown as { fades: number }).fades);
}

const choose = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Tema' }).getByText(name).click();

test('presenta la página al llegar a ella, no en cada filtro', async ({ page }) => {
  await page.goto('/pedidos');
  const content = page.locator('[data-page]');
  await expect(content).toHaveCSS('animation-name', 'enter');
  await expect(content).toHaveCSS('animation-duration', '0.2s');
  await content.evaluate((element) => element.setAttribute('data-seen', ''));

  await statusFilter(page).selectOption('cancelled');
  await expect(page).toHaveURL('/pedidos?status=cancelled');
  await expect(content).toHaveAttribute('data-seen', '');

  await page.getByRole('link', { name: 'Estado del sistema' }).click();
  await expect(content).not.toHaveAttribute('data-seen');
});

test('el primer pintado no funde el tema; cambiarlo sí', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => localStorage.setItem('encargo:theme', 'dark'));
  const fades = await countThemeFades(page);
  await page.goto('/pedidos');
  await expect(page.getByRole('radio', { name: 'Oscuro' })).toBeChecked();
  expect(await fades()).toBe(0);

  await choose(page, 'Claro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await fades()).toBe(1);
  await expect(page.locator('html')).not.toHaveClass(/theme-changing/);
});

test('con movimiento reducido no hay animaciones perceptibles y todo funciona', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
  const gate = Promise.withResolvers<void>();
  await page.route(
    (url) => url.pathname === '/api/orders',
    async (route) => {
      await gate.promise;
      await route.continue();
    },
  );
  await page.goto('/pedidos');

  const skeleton = page.locator('[data-skeleton]');
  await expect(skeleton).toHaveCSS('animation-delay', '0s');
  await expect(skeleton.locator('.skeleton').first()).toHaveCSS('animation-name', 'none');
  await expect(page.locator('[data-page]')).toHaveCSS('animation-duration', '1e-05s');
  await expect(page.locator('[data-thumb]')).toHaveCSS('transition-duration', '1e-05s');
  gate.resolve();

  await choose(page, 'Oscuro');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await statusFilter(page).selectOption('cancelled');
  await expect(page).toHaveURL('/pedidos?status=cancelled');
});
