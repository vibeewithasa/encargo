/**
 * Una búsqueda anterior responde después de una posterior. Los datos son reales; solo se retiene
 * la primera respuesta. Se prueba con la cancelación del navegador y sin ella.
 */
import { expect, test, type Page } from '@playwright/test';
import { createOrder, marker, params, rows, search } from './support.ts';

const run = marker();
const slow = `Lenta ${run}`;
const fast = `Rapida ${run}`;

test.beforeAll(async ({ playwright }, testInfo) => {
  const api = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL! });
  await createOrder(api, slow);
  await createOrder(api, fast);
  await api.dispose();
});

const isSlow = (url: URL) => url.pathname === '/api/orders' && url.searchParams.get('q') === slow;

/** Retiene la búsqueda lenta, hace la rápida y devuelve cómo soltar la primera. */
async function overtake(page: Page) {
  const requested = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  await page.route(isSlow, async (route) => {
    requested.resolve();
    await gate.promise;
    await route.continue();
  });
  await page.goto('/pedidos');

  await search(page).fill(slow);
  await requested.promise;
  await search(page).fill(fast);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(fast);
  return () => gate.resolve();
}

async function expectFastResults(page: Page) {
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText(fast);
  await expect(search(page)).toHaveValue(fast);
  expect(params(page)).toEqual({ q: fast });
}

test('cancela en el navegador la búsqueda que quedó atrás', async ({ page }) => {
  const cancelled: string[] = [];
  page.on('requestfailed', (request) => {
    if (isSlow(new URL(request.url()))) cancelled.push(request.failure()?.errorText ?? '');
  });

  const release = await overtake(page);
  await expect.poll(() => cancelled).toEqual(['net::ERR_ABORTED']);
  release();
  await expectFastResults(page);
});

test('descarta la respuesta vieja aunque llegue porque nadie la canceló', async ({ page }) => {
  // Sin `signal` el navegador no puede abortar: la respuesta atrasada llega de verdad a la web.
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    const received: string[] = [];
    Object.assign(window, { received });
    window.fetch = async (input, init) => {
      const response = await original(input, { ...init, signal: null });
      received.push(new URL(response.url).searchParams.get('q') ?? '');
      return response;
    };
  });
  const release = await overtake(page);
  const received = () => page.evaluate(() => (window as unknown as { received: string[] }).received);
  expect(await received()).not.toContain(slow);

  release();
  await expect.poll(received).toContain(slow);
  expect((await received()).indexOf(slow)).toBeGreaterThan((await received()).indexOf(fast));
  // Margen para que la web procese el cuerpo ya recibido.
  await page.waitForTimeout(250);
  await expectFastResults(page);
});
