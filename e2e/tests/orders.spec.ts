/** Listado contra la API y el PostgreSQL reales, sin respuestas simuladas. */
import { expect, test } from '@playwright/test';
import {
  act,
  createOrder,
  item,
  marker,
  modeFilter,
  params,
  phone,
  rows,
  search,
  statusFilter,
} from './support.ts';

const run = marker();
const brunoPhone = phone();
const ana = `Ana Prueba ${run}`;
const bruno = `Bruno Prueba ${run}`;
const paged = `Paginado ${run}`;

test.beforeAll(async ({ playwright }, testInfo) => {
  const api = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL! });

  for (let number = 1; number <= 12; number += 1) {
    await createOrder(api, `${paged} ${String(number).padStart(2, '0')}`);
  }

  await createOrder(api, bruno, {
    customerPhone: brunoPhone,
    items: [item(`Secadora ${run}`, 0, 90_000)],
  });

  // Entrega parcial confirmada, con un producto sin precio y envío aparte.
  const order = await createOrder(api, ana, {
    fulfillmentMode: 'local_delivery',
    items: [item('Champú ficticio', 3, 12_550), item('Tinte ficticio', 2, null)],
  });
  const prepared = await act(api, order.id, 'prepare_delivery', {
    items: [{ orderItemId: order.items[0]!.id, quantity: 1 }],
    paymentAgreement: 'courier_collects_shipping',
    shippingCostCents: 8000,
  });
  await act(api, order.id, 'confirm_delivery', { deliveryId: prepared.deliveries[0]!.id });

  await api.dispose();
});

test('muestra los pedidos de la API con importes conocidos e incompletos', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL('/pedidos');
  await expect(page.getByRole('heading', { level: 1, name: 'Pedidos' })).toBeVisible();
  // El más reciente encabeza la lista.
  await expect(rows(page).first()).toContainText(ana);

  const first = rows(page).filter({ hasText: ana });
  for (const text of [
    'Champú ficticio × 3',
    'Tinte ficticio × 2',
    'Reparto local',
    'Parcialmente entregado',
    '$376.50',
    'Incompleto: 2 unidades sin precio',
    'Envío $80.00',
  ]) {
    await expect(first).toContainText(text);
  }
  await expect(first).toContainText(/\d{3} \d{3} \d{4}/);
  await expect(first.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);

  const second = rows(page).filter({ hasText: bruno });
  await expect(second).toContainText('Pendiente');
  await expect(second).toContainText('Recogida en tienda');
  await expect(second).toContainText('Sin unidades confirmadas');
  await expect(second).not.toContainText('$0.00');
});

test('busca por cliente, teléfono y producto con una sola entrada de historial', async ({
  page,
}) => {
  const searches: string[] = [];
  page.on('request', (request) => {
    const q = new URL(request.url()).searchParams.get('q');
    if (request.url().includes('/api/orders') && q !== null) searches.push(q);
  });
  await page.goto('/pedidos');
  await expect(rows(page)).toHaveCount(10);
  const before = await page.evaluate(() => history.length);

  await search(page).pressSequentially(bruno, { delay: 30 });
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(bruno);
  expect(params(page)).toEqual({ q: bruno });
  expect(await page.evaluate(() => history.length)).toBe(before + 1);
  expect(searches).toEqual([bruno]);

  // Afinar reemplaza la entrada en lugar de acumularlas.
  await search(page).fill(`+52 ${brunoPhone}`);
  await expect.poll(() => params(page).q).toBe(`+52 ${brunoPhone}`);
  await expect(rows(page)).toContainText(bruno);
  expect(await page.evaluate(() => history.length)).toBe(before + 1);

  await search(page).fill(`secadora ${run}`);
  await expect.poll(() => params(page).q).toBe(`secadora ${run}`);
  await expect(rows(page)).toContainText(`Secadora ${run}`);

  await page.goBack();
  await expect(page).toHaveURL('/pedidos');
  await expect(search(page)).toHaveValue('');
  await expect(rows(page)).toHaveCount(10);
});

test('filtra por estado y modalidad y permite limpiar', async ({ page }) => {
  await page.goto(`/pedidos?q=${run}`);

  await statusFilter(page).selectOption({ label: 'Parcialmente entregado' });
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(ana);
  expect(params(page)).toEqual({ q: run, status: 'partially_delivered' });

  await modeFilter(page).selectOption({ label: 'Recogida en tienda' });
  await expect(page.getByRole('heading', { name: 'Sin coincidencias' })).toBeVisible();
  expect(params(page)).toMatchObject({ fulfillmentMode: 'store_pickup' });

  await page.getByRole('link', { name: 'Limpiar filtros' }).click();
  await expect(page).toHaveURL('/pedidos');
  await expect(search(page)).toHaveValue('');
  await expect(statusFilter(page)).toHaveValue('');
  await expect(modeFilter(page)).toHaveValue('');
  await expect(rows(page)).toHaveCount(10);
});

test('pagina de 10 en 10 y vuelve a la primera al filtrar o buscar', async ({ page }) => {
  await page.goto(`/pedidos?q=${encodeURIComponent(paged)}`);
  await expect(rows(page)).toHaveCount(10);
  await expect(page.getByText('Mostrando 1–10 de 12 pedidos')).toBeVisible();
  const previous = page.getByRole('link', { name: 'Anterior' });
  const next = page.getByRole('link', { name: 'Siguiente' });
  await expect(previous).toHaveAttribute('aria-disabled', 'true');

  await next.click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByText('Página 2 de 2')).toBeVisible();
  expect(params(page)).toEqual({ q: paged, page: '2' });
  await expect(next).toHaveAttribute('aria-disabled', 'true');

  await modeFilter(page).selectOption({ label: 'Recogida en tienda' });
  await expect(rows(page)).toHaveCount(10);
  expect(params(page)).toEqual({ q: paged, fulfillmentMode: 'store_pickup' });

  await next.click();
  await expect(rows(page)).toHaveCount(2);
  await search(page).fill(`${paged} 0`);
  await expect(rows(page)).toHaveCount(9);
  expect(params(page)).toEqual({ q: `${paged} 0`, fulfillmentMode: 'store_pickup' });
});

test('restaura la URL al recargar y sigue atrás y adelante', async ({ page }) => {
  await page.goto(`/pedidos?q=${encodeURIComponent(paged)}&page=2`);
  await page.reload();
  await expect(search(page)).toHaveValue(paged);
  await expect(rows(page)).toHaveCount(2);

  await page.getByRole('link', { name: 'Anterior' }).click();
  await expect(rows(page)).toHaveCount(10);
  await statusFilter(page).selectOption('cancelled');
  await expect(page.getByRole('heading', { name: 'Sin coincidencias' })).toBeVisible();

  await page.goBack();
  await expect(statusFilter(page)).toHaveValue('');
  await expect(rows(page)).toHaveCount(10);
  await page.goBack();
  await expect(rows(page)).toHaveCount(2);
  expect(params(page)).toEqual({ q: paged, page: '2' });
  await page.goForward();
  await page.goForward();
  await expect(statusFilter(page)).toHaveValue('cancelled');
  await expect(search(page)).toHaveValue(paged);
});

test('ignora parámetros inválidos sin crear historial', async ({ page }) => {
  await page.goto('/estado');
  const before = await page.evaluate(() => history.length);
  await page.goto(`/pedidos?status=perdido&page=abc&otro=1&q=${encodeURIComponent(paged)}`);

  await expect(rows(page)).toHaveCount(10);
  expect(params(page)).toEqual({ q: paged });
  expect(await page.evaluate(() => history.length)).toBe(before + 1);
});

test('explica una página fuera de rango y lleva a la última', async ({ page }) => {
  await page.goto(`/pedidos?q=${encodeURIComponent(paged)}&page=9`);
  await expect(page.getByRole('heading', { name: 'La página 9 no existe' })).toBeVisible();
  await expect(page.getByText('Hay 12 pedidos en 2 páginas.')).toBeVisible();

  await page.getByRole('link', { name: 'Ir a la última página' }).click();
  await expect(rows(page)).toHaveCount(2);
});

test('se recorre y se opera con el teclado', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`/pedidos?q=${encodeURIComponent(paged)}`);
  await expect(rows(page)).toHaveCount(10);

  const order = [
    page.getByRole('link', { name: 'Saltar al contenido' }),
    page.getByRole('link', { name: 'Encargo' }),
    page.getByRole('radio', { name: 'Claro' }),
    page.getByRole('link', { name: 'Limpiar filtros' }),
    page.getByRole('link', { name: 'Nuevo pedido' }),
    search(page),
    statusFilter(page),
    modeFilter(page),
    // Cada fila lleva a su pedido.
    ...Array.from({ length: 10 }, (_, index) => rows(page).nth(index).getByRole('link')),
    page.getByRole('link', { name: 'Anterior' }),
    page.getByRole('link', { name: 'Siguiente' }),
    page.getByRole('link', { name: 'Estado del sistema' }),
  ];
  for (const element of order) {
    await page.keyboard.press('Tab');
    await expect(element).toBeFocused();
  }

  const next = page.getByRole('link', { name: 'Siguiente' });
  await next.press('Enter');
  await expect(rows(page)).toHaveCount(2);
  // El foco no se pierde al quedar deshabilitado.
  await expect(next).toBeFocused();

  await page.getByRole('radio', { name: 'Claro' }).press('ArrowRight');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await statusFilter(page).press('ArrowDown');
  await expect(statusFilter(page)).toHaveValue('pending');

  await search(page).fill(bruno);
  await search(page).press('Enter');
  await expect(rows(page)).toHaveCount(1);

  await page.getByRole('link', { name: 'Saltar al contenido' }).press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

for (const { name, width, table } of [
  { name: 'móvil', width: 360, table: false },
  { name: 'tableta', width: 768, table: false },
  { name: 'escritorio', width: 1024, table: true },
]) {
  test(`no desborda en ${name}, ni con un nombre sin espacios`, async ({ page, request }) => {
    const long = `${run}${'W'.repeat(100)}`;
    await createOrder(request, long, { items: [item('P'.repeat(120))] });
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/pedidos?q=${long}`);

    const cards = page.getByRole('list', { name: 'Pedidos' });
    await expect(table ? page.getByRole('table') : cards).toBeVisible();
    await expect(table ? cards : page.getByRole('table')).toBeHidden();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}
