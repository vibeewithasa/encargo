/** Detalle y edición general contra la API real. Solo se intercepta donde se provoca un fallo. */
import { randomUUID } from 'node:crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { act, createOrder, item, marker, params, rows } from './support.ts';

const run = marker();

const name = (page: Page) => page.getByLabel('Nombre del cliente');
const save = (page: Page) => page.getByRole('button', { name: /^Guarda/ });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });
const detail = (id: string) => `/pedidos/${id}/editar`;
const ONE_ORDER = (url: URL) => /^\/api\/orders\/[^/]+$/.test(url.pathname);
const SERVER_ERROR = {
  status: 500,
  json: { error: { code: 'INTERNAL_ERROR', message: 'Fallo provocado por la prueba.' } },
};

const read = async (api: APIRequestContext, id: string): Promise<unknown> =>
  (await api.get(`/api/orders/${id}`)).json();

/** El acuerdo de pago es obligatorio en el reparto local y no se admite en la recogida. */
async function deliver(
  api: APIRequestContext,
  id: string,
  orderItemId: string,
  paymentAgreement: 'courier_collects_shipping' | null = null,
) {
  const prepared = await act(api, id, 'prepare_delivery', {
    items: [{ orderItemId, quantity: 1 }],
    paymentAgreement,
    shippingCostCents: null,
  });
  await act(api, id, 'confirm_delivery', { deliveryId: prepared.deliveries.at(-1)!.id });
}

test('edita los datos generales y persisten tras recargar y en el listado', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Dora Edita ${run}`);
  await page.goto(`/pedidos?q=${run}&status=pending`);
  await rows(page).getByRole('link', { name: `Dora Edita ${run}` }).click();
  await expect(page).toHaveURL(detail(order.id));
  await expect(heading(page)).toBeFocused();

  await name(page).fill(`Dora Editada ${run}`);
  await page.getByLabel('Teléfono').fill('+52 (669) 123-4567');
  await page.getByRole('radio', { name: 'Reparto local' }).check();
  await save(page).click();
  await expect(page.getByLabel('Dirección de entrega')).toHaveAccessibleDescription(
    'La dirección es obligatoria para el reparto local.',
  );
  await page.getByLabel('Dirección de entrega').fill('Calle Ficticia 45');
  await page.getByLabel('Notas del pedido').fill('Tocar el timbre.');
  await save(page).click();

  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await expect(heading(page)).toHaveText(`Dora Editada ${run}`);
  await expect(page.getByLabel('Teléfono')).toHaveValue('669 123 4567');

  // El aviso de guardado no sobrevive a un cambio nuevo.
  await page.getByLabel('Notas del pedido').fill('Otra nota.');
  await expect(page.getByText('Cambios guardados.')).toBeHidden();

  await page.reload();
  await expect(name(page)).toHaveValue(`Dora Editada ${run}`);
  await expect(page.getByRole('radio', { name: 'Reparto local' })).toBeChecked();
  await expect(page.getByLabel('Notas del pedido')).toHaveValue('Tocar el timbre.');
  expect(await read(request, order.id)).toMatchObject({
    customerPhone: '6691234567',
    deliveryAddress: 'Calle Ficticia 45',
    notes: 'Tocar el timbre.',
    items: [{ id: order.items[0]!.id }],
  });

  await page.getByRole('link', { name: 'Volver a pedidos' }).click();
  expect(params(page)).toEqual({ q: run, status: 'pending' });
  await expect(rows(page).filter({ hasText: `Dora Editada ${run}` })).toContainText('Reparto local');
});

test('vuelve a la misma página del listado, con el botón propio y con atrás', async ({
  page,
  request,
}) => {
  const paged = `Vuelta ${run}`;
  for (let number = 1; number <= 11; number += 1) await createOrder(request, `${paged} ${number}`);
  await page.goto(`/pedidos?q=${encodeURIComponent(paged)}&page=2`);

  await rows(page).getByRole('link').click();
  await page.getByRole('link', { name: 'Volver a pedidos' }).click();
  expect(params(page)).toEqual({ q: paged, page: '2' });

  await rows(page).getByRole('link').click();
  await expect(heading(page)).toHaveText(`${paged} 1`);
  await page.goBack();
  expect(params(page)).toEqual({ q: paged, page: '2' });
  await expect(rows(page)).toHaveCount(1);
});

test('se edita usando solo el teclado y entrando directo vuelve a /pedidos', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Teclado Edita ${run}`);
  await page.goto(detail(order.id));
  await expect(heading(page)).toHaveText(`Teclado Edita ${run}`);
  await expect(heading(page)).toBeFocused();

  // Primero la columna de productos y entregas, después el formulario.
  for (const control of [
    page.getByRole('button', { name: 'Agregar producto' }),
    page.locator('summary'),
    page.getByRole('button', { name: 'Preparar entrega' }),
    page.getByRole('button', { name: 'Cancelar pedido' }),
    name(page),
  ]) {
    await page.keyboard.press('Tab');
    await expect(control).toBeFocused();
  }
  await page.keyboard.press('End');
  await page.keyboard.type(' bis');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await expect(name(page)).toBeFocused();
  await expect(heading(page)).toHaveText(`Teclado Edita ${run} bis`);

  const back = page.getByRole('link', { name: 'Volver a pedidos' });
  await back.press('Enter');
  await expect(page).toHaveURL('/pedidos');
});

test('un pedido entregado o cancelado es de solo lectura', async ({ page, request }) => {
  const cancelled = await createOrder(request, `Cancelada ${run}`);
  await request.patch(`/api/orders/${cancelled.id}/status`, { data: { status: 'cancelled' } });
  const delivered = await createOrder(request, `Entregada ${run}`);
  await deliver(request, delivered.id, delivered.items[0]!.id);

  for (const [id, state] of [
    [cancelled.id, 'cancelado'],
    [delivered.id, 'entregado'],
  ] as const) {
    await page.goto(detail(id));
    await expect(page.getByText(`El pedido está ${state}: solo se puede consultar.`)).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Guardar/ })).toHaveCount(0);
    await expect(page.getByRole('list', { name: 'Productos del pedido' })).toBeVisible();
  }
  await expect(page.getByRole('list', { name: 'Entregas del pedido' })).toContainText(
    'Entregada el',
  );
});

test('tras la primera entrega no cambia la modalidad ni la preferencia', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Parcial ${run}`, {
    items: [item('Champú ficticio', 3)],
  });
  await deliver(request, order.id, order.items[0]!.id);
  await page.goto(detail(order.id));

  for (const option of ['Recogida en tienda', 'Reparto local', 'Entrega completa']) {
    await expect(page.getByRole('radio', { name: option })).toBeDisabled();
  }
  await expect(page.getByText('Ya hay entregas')).toBeVisible();
  await page.getByLabel('Notas del pedido').fill('Segunda visita.');
  await save(page).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  expect(await read(request, order.id)).toMatchObject({
    fulfillmentMode: 'store_pickup',
    deliveryPreference: 'partial',
    notes: 'Segunda visita.',
  });
});

test('si llega una entrega mientras se editaba, se puede guardar el resto', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Entrega en medio ${run}`, {
    items: [item('Champú ficticio', 3)],
  });
  await page.goto(detail(order.id));
  await page.getByRole('radio', { name: 'Entrega completa' }).check();
  await page.getByLabel('Notas del pedido').fill('Sigue pendiente.');
  await deliver(request, order.id, order.items[0]!.id);
  await save(page).click();

  await expect(page.getByRole('alert')).toContainText(
    'La modalidad y la preferencia no cambian después de la primera entrega.',
  );
  await expect(page.getByRole('radio', { name: 'Entrega parcial' })).toBeChecked();
  await expect(page.getByLabel('Notas del pedido')).toHaveValue('Sigue pendiente.');
  await save(page).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
});

test('ante un fallo al guardar conserva lo escrito', async ({ page, request }) => {
  const order = await createOrder(request, `Fallo Edita ${run}`);
  await page.route(ONE_ORDER, (route) =>
    route.request().method() === 'PUT' ? route.fulfill(SERVER_ERROR) : route.continue(),
  );
  await page.goto(detail(order.id));
  await name(page).fill(`Sin guardar ${run}`);
  await save(page).click();

  await expect(page.getByRole('alert')).toContainText('Fallo provocado por la prueba.');
  await expect(name(page)).toHaveValue(`Sin guardar ${run}`);
  await expect(heading(page)).toHaveText(`Fallo Edita ${run}`);

  await page.unrouteAll();
  await save(page).click();
  await expect(page.getByText('Cambios guardados.')).toBeVisible();
  await expect(page.getByRole('alert')).toBeHidden();
});

test('si el pedido se cerró mientras se editaba, lo explica y deja de editarse', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Carrera ${run}`);
  await page.goto(detail(order.id));
  await name(page).fill(`Tarde ${run}`);
  await request.patch(`/api/orders/${order.id}/status`, { data: { status: 'cancelled' } });
  await save(page).click();

  await expect(page.getByRole('alert')).toContainText(
    'El pedido está entregado o cancelado y ya no admite cambios.',
  );
  await expect(page.getByRole('textbox')).toHaveCount(0);
});

test('distingue un pedido que no existe', async ({ page }) => {
  let reads = 0;
  page.on('request', (sent) => {
    if (ONE_ORDER(new URL(sent.url()))) reads += 1;
  });
  await page.goto(detail(randomUUID()));
  await expect(page.getByRole('heading', { name: 'Pedido no encontrado' })).toBeVisible();
  // Lo que no es un identificador no llega a pedirse a la API.
  const before = reads;

  await page.goto('/pedidos/no-es-un-id/editar');
  await expect(page.getByRole('heading', { name: 'Pedido no encontrado' })).toBeVisible();
  expect(reads).toBe(before);
});

test('muestra la carga, el error y permite reintentar', async ({ page, request }) => {
  const order = await createOrder(request, `Carga ${run}`);
  const gate = Promise.withResolvers<void>();
  let broken = true;
  await page.route(ONE_ORDER, async (route) => {
    await gate.promise;
    await (broken ? route.fulfill(SERVER_ERROR) : route.continue());
  });
  await page.goto(detail(order.id));

  await expect(page.getByText('Cargando pedido…')).toBeAttached();
  await expect(page.locator('[data-skeleton]')).toBeVisible();
  gate.resolve();
  await expect(page.getByRole('alert')).toContainText('No pudimos cargar el pedido');
  broken = false;
  await page.getByRole('button', { name: 'Reintentar' }).press('Enter');
  await expect(heading(page)).toHaveText(`Carga ${run}`);
  await expect(page.getByRole('alert')).toBeHidden();
});

for (const width of [360, 768, 1024]) {
  test(`el detalle no desborda a ${width} px`, async ({ page, request }) => {
    const long = `${run}${'W'.repeat(100)}`;
    const order = await createOrder(request, long, {
      fulfillmentMode: 'local_delivery',
      deliveryAddress: 'D'.repeat(200),
      items: [item('P'.repeat(120), 2)],
    });
    await deliver(request, order.id, order.items[0]!.id, 'courier_collects_shipping');
    await page.setViewportSize({ width, height: 800 });
    await page.goto(detail(order.id));
    await expect(heading(page)).toHaveText(long);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}
