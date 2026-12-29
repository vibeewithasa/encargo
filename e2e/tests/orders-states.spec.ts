/** Estados que dependen del transporte: aquí la respuesta del listado se controla a propósito. */
import { expect, test } from '@playwright/test';

const LIST = (url: URL) => url.pathname === '/api/orders';
const EMPTY = { items: [], page: 1, pageSize: 10, total: 0, totalPages: 0 };

test('anuncia la carga hasta que llegan los pedidos', async ({ page }) => {
  const gate = Promise.withResolvers<void>();
  await page.route(LIST, async (route) => {
    await gate.promise;
    await route.fulfill({ json: EMPTY });
  });
  await page.goto('/pedidos');

  await expect(page.getByText('Cargando pedidos…')).toBeAttached();
  await expect(page.getByRole('region', { name: 'Resultados' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  gate.resolve();
  await expect(page.getByRole('heading', { name: 'Todavía no hay pedidos' })).toBeVisible();
  await expect(page.getByText('Cargando pedidos…')).toBeHidden();
  await expect(page.getByRole('link', { name: 'Limpiar filtros' })).toBeHidden();
});

for (const { name, fail } of [
  { name: 'un error del servidor', fail: { status: 500, body: '' } },
  { name: 'una respuesta fuera de contrato', fail: { status: 200, body: '{"items":1}' } },
]) {
  test(`permite reintentar tras ${name}`, async ({ page }) => {
    let broken = true;
    await page.route(LIST, (route) => route.fulfill(broken ? fail : { json: EMPTY }));
    await page.goto('/pedidos');

    await expect(page.getByRole('alert')).toContainText('No pudimos cargar los pedidos');
    broken = false;
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByRole('heading', { name: 'Todavía no hay pedidos' })).toBeVisible();
    await expect(page.getByRole('alert')).toBeHidden();
  });
}
