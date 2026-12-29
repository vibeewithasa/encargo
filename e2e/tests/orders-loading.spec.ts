/**
 * Qué se ve mientras llegan los datos y cuando una actualización falla. Los pedidos son reales; las
 * respuestas se retienen o se rompen a propósito.
 */
import { expect, test, type Page } from '@playwright/test';
import { createOrder, marker, modeFilter, rows, statusFilter } from './support.ts';

const run = marker();
const paged = `Carga ${run}`;

test.beforeAll(async ({ playwright }, testInfo) => {
  const api = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL! });
  for (let number = 1; number <= 12; number += 1) {
    await createOrder(api, `${paged} ${String(number).padStart(2, '0')}`);
  }
  await api.dispose();
});

const LIST = (url: URL) => url.pathname === '/api/orders';
const skeletonRows = (page: Page) => page.locator('[data-skeleton-row]:visible');
const skeletonCards = (page: Page) => page.locator('[data-skeleton-card]:visible');
const listed = (search = '') => `/pedidos?q=${encodeURIComponent(paged)}${search}`;

/** Retiene las consultas que cumplan `matches` hasta que se llame a lo devuelto. */
async function hold(page: Page, matches: (url: URL) => boolean = LIST) {
  const gate = Promise.withResolvers<void>();
  await page.route(
    (url) => LIST(url) && matches(url),
    async (route) => {
      await gate.promise;
      await route.continue();
    },
  );
  return () => gate.resolve();
}

/**
 * Filtra y espera a que esa consulta responda. Contar filas no basta: antes de filtrar puede haber
 * las mismas, y volver atrás demasiado pronto no volvería a consultar nada.
 */
async function pickupOnly(page: Page) {
  const answered = page.waitForResponse((response) => response.url().includes('store_pickup'));
  await modeFilter(page).selectOption('store_pickup');
  await answered;
  await expect(page.getByRole('region', { name: 'Resultados' })).toHaveAttribute(
    'aria-busy',
    'false',
  );
}

test('muestra filas con la forma de la tabla mientras no hay datos de la consulta', async ({
  page,
}) => {
  const release = await hold(page);
  await page.goto(listed());

  await expect(skeletonRows(page)).toHaveCount(6);
  await expect(skeletonCards(page)).toHaveCount(0);
  // Para el lector de pantalla no hay tabla: solo un aviso, una vez.
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByText('Cargando pedidos…')).toHaveCount(1);
  // Se mide con la página ya presentada; a media entrada aún se está moviendo.
  await page
    .locator('[data-page]')
    .evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
  const header = await page.locator('thead:visible').boundingBox();

  release();
  await expect(rows(page)).toHaveCount(10);
  await expect(page.locator('[data-skeleton]')).toHaveCount(0);
  // El encabezado no se mueve ni cambia de tamaño al llegar los datos.
  await expect.poll(() => page.locator('thead:visible').boundingBox()).toEqual(header);
});

test('no enseña los pedidos anteriores como resultado de otro filtro', async ({ page }) => {
  await page.goto(listed());
  await expect(rows(page)).toHaveCount(10);

  const release = await hold(page, (url) => url.searchParams.has('status'));
  await statusFilter(page).selectOption('pending');
  await expect(skeletonRows(page)).toHaveCount(6);
  await expect(page.getByText(`${paged} 12`)).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Paginación' })).toBeHidden();

  release();
  await expect(rows(page)).toHaveCount(10);
});

test('al paginar reserva las filas que van a llegar y conserva el foco', async ({ page }) => {
  await page.goto(listed());
  await expect(rows(page)).toHaveCount(10);
  const release = await hold(page, (url) => url.searchParams.get('page') === '2');

  const next = page.getByRole('link', { name: 'Siguiente' });
  await next.press('Enter');
  await expect(skeletonRows(page)).toHaveCount(2);
  await expect(page.getByText('Página 2 de 2')).toBeVisible();
  await expect(next).toBeFocused();

  release();
  await expect(rows(page)).toHaveCount(2);
  await expect(next).toBeFocused();
});

test('en móvil los huecos son tarjetas', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const release = await hold(page);
  await page.goto(listed());

  await expect(skeletonCards(page)).toHaveCount(6);
  await expect(skeletonRows(page)).toHaveCount(0);
  release();
  await expect(page.getByRole('list', { name: 'Pedidos' })).toBeVisible();
});

test('actualiza en segundo plano sin quitar los datos de la consulta', async ({ page }) => {
  await page.goto(listed());
  await expect(rows(page)).toHaveCount(10);
  await pickupOnly(page);

  const release = await hold(page);
  await page.goBack();
  // La consulta ya estaba en caché: se muestra al momento y se refresca detrás.
  await expect(rows(page)).toHaveCount(10);
  await expect(page.getByText('Actualizando…')).toBeVisible();
  await expect(page.locator('[data-skeleton]')).toHaveCount(0);

  release();
  await expect(page.getByText('Actualizando…')).toBeHidden();
});

test('si la actualización falla, conserva los datos, avisa y se recupera', async ({
  page,
  request,
}) => {
  const name = `Aviso ${run}`;
  await createOrder(request, `${name} uno`);
  await page.goto(`/pedidos?q=${encodeURIComponent(name)}`);
  await expect(rows(page)).toHaveCount(1);
  await pickupOnly(page);

  let broken = true;
  let attempts = 0;
  await page.route(LIST, async (route) => {
    attempts += 1;
    if (broken) await route.fulfill({ status: 500 });
    else await route.continue();
  });
  await page.goBack();

  const notice = page.getByRole('alert');
  await expect(notice).toContainText('No se pudo actualizar');
  await expect(notice).toContainText('Se muestran los últimos datos cargados.');
  await expect(rows(page)).toContainText(`${name} uno`);
  await expect(page.locator('[data-skeleton]')).toHaveCount(0);

  // Reintentar con el servidor aún roto deja todo como estaba.
  const retry = notice.getByRole('button', { name: 'Reintentar' });
  const before = attempts;
  await retry.click();
  // Son dos intentos (el pedido y su reintento automático): se espera a que fallen ambos.
  await expect.poll(() => attempts).toBe(before + 2);
  await expect(retry).toHaveAttribute('aria-disabled', 'false');
  await expect(rows(page)).toHaveCount(1);

  await createOrder(request, `${name} dos`);
  broken = false;
  await retry.press('Enter');
  await expect(notice).toBeHidden();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByRole('region', { name: 'Resultados' })).toBeFocused();
});
