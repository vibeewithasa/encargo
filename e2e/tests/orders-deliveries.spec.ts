/** Entregas y estados de un pedido, contra la API real. Solo se intercepta donde se provoca. */
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { act, createOrder, item, marker } from './support.ts';

const run = marker();

const detail = (id: string) => `/pedidos/${id}/editar`;
const dialog = (page: Page) => page.getByRole('dialog');
const press = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();
const send = (page: Page, name: string) =>
  dialog(page).getByRole('button', { name, exact: true }).click();
const prepared = (page: Page) => page.getByRole('heading', { name: 'Entrega preparada' });
const history = (page: Page) =>
  page.getByRole('list', { name: 'Entregas del pedido' }).locator('> li');
const blockers = (page: Page) =>
  page.getByRole('list', { name: 'Impedimentos para confirmar' }).getByRole('listitem');
const units = (page: Page, product: string) => dialog(page).getByLabel(`Unidades de ${product}`);
const notes = (page: Page) => page.getByLabel('Notas del pedido');
/** La línea de estado de la cabecera. */
const status = (page: Page, label: string) =>
  page.getByRole('heading', { level: 1 }).locator('+ p').getByText(label, { exact: true });

interface Stored {
  status: string;
  notes: string | null;
  deliveryAddress: string | null;
  items: { id: string; availableQuantity: number; deliveredQuantity: number }[];
  deliveries: {
    id: string;
    deliveredAt: string | null;
    deliveryAddress: string | null;
    shippingCostCents: number | null;
    paymentAgreement: string | null;
    items: { orderItemId: string; quantity: number }[];
  }[];
}

const read = async (api: APIRequestContext, id: string) =>
  (await (await api.get(`/api/orders/${id}`)).json()) as Stored;

const local = { fulfillmentMode: 'local_delivery' };

const draft = (orderItemId: string, quantity: number, extra: Record<string, unknown> = {}) => ({
  items: [{ orderItemId, quantity }],
  paymentAgreement: null,
  shippingCostCents: null,
  ...extra,
});

async function confirm(page: Page) {
  await press(page, 'Confirmar entrega');
  await send(page, 'Confirmar entrega');
  await expect(dialog(page)).toBeHidden();
}

async function discard(page: Page) {
  await page.getByText('Más acciones', { exact: true }).last().click();
  await press(page, 'Descartar entrega');
  await send(page, 'Descartar preparación');
  await expect(dialog(page)).toBeHidden();
}

test('recogida: prepara, marca como listo, entrega en dos partes y cierra', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Recogida ${run}`, {
    items: [item('Champú ficticio', 3), item('Tinte ficticio', 1)],
  });
  await page.goto(detail(order.id));

  await press(page, 'Preparar entrega');
  await expect(units(page, 'Champú ficticio')).toBeFocused();
  await expect(units(page, 'Champú ficticio')).toHaveValue('3');
  await expect(dialog(page).getByLabel('Costo de envío (MXN)')).toHaveCount(0);
  await expect(dialog(page).getByRole('radio')).toHaveCount(0);
  await units(page, 'Champú ficticio').fill('2');
  await units(page, 'Tinte ficticio').fill('0');
  await send(page, 'Preparar entrega');

  await expect(prepared(page)).toBeFocused();
  await expect(status(page, 'En preparación')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preparar entrega' })).toHaveCount(0);
  let saved = await read(request, order.id);
  expect(saved.items.map((line) => line.deliveredQuantity)).toEqual([0, 0]);
  expect(saved.deliveries).toHaveLength(1);

  await press(page, 'Marcar como listo');
  await expect(status(page, 'Listo')).toBeVisible();
  await expect(prepared(page)).toBeFocused();
  await expect(page.getByRole('button', { name: 'Iniciar reparto' })).toHaveCount(0);

  await press(page, 'Confirmar entrega');
  await expect(dialog(page).getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await expect(dialog(page)).toContainText('no se puede deshacer');
  await send(page, 'Confirmar entrega');
  await expect(dialog(page)).toBeHidden();

  await expect(status(page, 'Parcialmente entregado')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entregas', exact: true })).toBeFocused();
  await expect(history(page)).toHaveCount(1);
  await expect(history(page)).toContainText('Champú ficticio × 2');
  await expect(history(page)).toContainText('$200.00');
  await expect(history(page)).not.toContainText('Envío');
  await expect(page.getByRole('button', { name: 'Cancelar pedido' })).toHaveCount(0);
  await expect(page.getByText('No se puede cancelar un pedido que ya tiene entregas.')).toBeVisible();
  const first = (await read(request, order.id)).deliveries[0];

  await press(page, 'Preparar entrega');
  await expect(units(page, 'Champú ficticio')).toHaveValue('1');
  await send(page, 'Preparar entrega');
  await expect(prepared(page)).toBeVisible();
  await press(page, 'Confirmar entrega');
  await expect(dialog(page)).toContainText('el pedido pasará a Entregado');
  await send(page, 'Confirmar entrega');

  await expect(status(page, 'Entregado')).toBeVisible();
  await page.reload();
  await expect(history(page)).toHaveCount(2);
  await expect(page.getByRole('button', { name: /Preparar|Confirmar|Cancelar/ })).toHaveCount(0);
  await expect(page.getByText('El pedido está entregado: solo se puede consultar.')).toBeVisible();
  saved = await read(request, order.id);
  expect(saved.status).toBe('delivered');
  expect(saved.items.map((line) => line.deliveredQuantity)).toEqual([3, 1]);
  expect(saved.deliveries[0]).toEqual(first);
});

test('reparto: cada entrega conserva su tarifa, acuerdo y dirección', async ({ page, request }) => {
  const order = await createOrder(request, `Reparto ${run}`, {
    ...local,
    items: [item('Champú ficticio', 3)],
  });
  await page.goto(detail(order.id));

  await press(page, 'Preparar entrega');
  await expect(dialog(page)).toContainText('Calle Ficticia 123');
  await expect(dialog(page).getByRole('radio', { name: 'Por definir' })).toBeChecked();
  await units(page, 'Champú ficticio').fill('1');
  await send(page, 'Preparar entrega');

  // Sin acuerdo no se confirma, y se dice.
  await expect(blockers(page)).toContainText(['Define el acuerdo de pago']);
  await expect(page.getByRole('button', { name: 'Confirmar entrega' })).toHaveCount(0);

  await press(page, 'Editar entrega');
  await dialog(page)
    .getByRole('radio', { name: 'El cliente paga productos y envío al negocio' })
    .check();
  await send(page, 'Guardar preparación');
  await expect(blockers(page)).toContainText(['Indica el costo de envío']);

  await press(page, 'Editar entrega');
  await dialog(page).getByLabel('Costo de envío (MXN)').fill('80.50');
  await send(page, 'Guardar preparación');
  await expect(dialog(page)).toBeHidden();
  await press(page, 'Marcar como listo');
  await press(page, 'Iniciar reparto');
  await expect(status(page, 'En reparto')).toBeVisible();
  await confirm(page);

  await press(page, 'Preparar entrega');
  await units(page, 'Champú ficticio').fill('1');
  await dialog(page)
    .getByRole('radio', { name: 'El cliente paga productos al negocio y envío al repartidor' })
    .check();
  await send(page, 'Preparar entrega');
  await press(page, 'Editar entrega');
  await dialog(page).getByLabel('Dirección de esta entrega').fill('Camino Ficticio 9');
  await send(page, 'Guardar preparación');
  await confirm(page);

  await press(page, 'Preparar entrega');
  await dialog(page).getByLabel('Costo de envío (MXN)').fill('0');
  await dialog(page).getByRole('radio', { name: /El repartidor adelanta/ }).check();
  await send(page, 'Preparar entrega');
  await confirm(page);

  await expect(history(page)).toHaveCount(3);
  await expect(history(page).nth(0)).toContainText('$80.50');
  await expect(history(page).nth(1)).toContainText('Sin importe');
  await expect(history(page).nth(1)).toContainText('Camino Ficticio 9');
  await expect(history(page).nth(2)).toContainText('$0.00');
  const saved = await read(request, order.id);
  expect(
    saved.deliveries.map((delivery) => [
      delivery.shippingCostCents,
      delivery.paymentAgreement,
      delivery.deliveryAddress,
    ]),
  ).toEqual([
    [8_050, 'business_collects_all', 'Calle Ficticia 123'],
    [null, 'courier_collects_shipping', 'Camino Ficticio 9'],
    [0, 'courier_advances_products', 'Calle Ficticia 123'],
  ]);
  expect(saved.deliveryAddress).toBe('Calle Ficticia 123');
  expect(saved.status).toBe('delivered');
});

test('entrega completa: explica todo lo que falta y se resuelve sin salir', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Completa ${run}`, {
    deliveryPreference: 'complete',
    items: [{ ...item('Champú ficticio', 2, null), requestedQuantity: 3 }],
  });
  await page.goto(detail(order.id));
  await expect(page.getByText('El pedido pide entrega completa')).toBeVisible();

  await press(page, 'Preparar entrega');
  await units(page, 'Champú ficticio').fill('1');
  await send(page, 'Preparar entrega');
  await expect(blockers(page)).toContainText([
    'exige resolver las unidades pendientes',
    'debe incluir todas las unidades',
    'Falta el precio',
  ]);
  await expect(page.getByRole('button', { name: 'Marcar como listo' })).toHaveCount(0);

  await press(page, 'Confirmar precio: Champú ficticio');
  await dialog(page).getByLabel('Precio unitario').fill('100');
  await send(page, 'Guardar producto');
  await press(page, 'Aceptar espera: Champú ficticio');
  await send(page, 'Registrar espera');
  await press(page, 'Registrar llegada: Champú ficticio');
  await send(page, 'Registrar llegada');
  await expect(blockers(page)).toContainText(['debe incluir todas las unidades']);

  await press(page, 'Editar entrega');
  await expect(units(page, 'Champú ficticio')).toHaveValue('1');
  await units(page, 'Champú ficticio').fill('3');
  await send(page, 'Guardar preparación');
  await expect(blockers(page)).toHaveCount(0);
  await confirm(page);
  await expect(status(page, 'Entregado')).toBeVisible();
});

test('la preparación respeta los límites, se corrige y se descarta', async ({ page, request }) => {
  const order = await createOrder(request, `Límites ${run}`, {
    items: [item('Champú ficticio', 3)],
  });
  await page.goto(detail(order.id));
  await press(page, 'Preparar entrega');

  await units(page, 'Champú ficticio').fill('0');
  await send(page, 'Preparar entrega');
  await expect(dialog(page)).toContainText('La entrega necesita al menos un producto.');
  await units(page, 'Champú ficticio').fill('1.5');
  await send(page, 'Preparar entrega');
  await expect(units(page, 'Champú ficticio')).toHaveAttribute('aria-invalid', 'true');
  await expect(units(page, 'Champú ficticio')).toBeFocused();

  // El exceso lo decide la API, y lo escrito se conserva.
  await units(page, 'Champú ficticio').fill('4');
  await send(page, 'Preparar entrega');
  await expect(dialog(page).getByRole('alert')).toContainText('La cantidad supera las unidades');
  await expect(units(page, 'Champú ficticio')).toHaveValue('4');
  expect((await read(request, order.id)).deliveries).toEqual([]);
  await units(page, 'Champú ficticio').fill('2');
  await send(page, 'Preparar entrega');
  await expect(dialog(page)).toBeHidden();

  const line = page.getByRole('list', { name: 'Productos del pedido' }).getByRole('listitem');
  await expect(line).toContainText('En la entrega preparada: 2');
  await discard(page);
  await expect(prepared(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Entregas', exact: true })).toBeFocused();
  await expect(line).not.toContainText('En la entrega preparada');
  await expect(status(page, 'Pendiente')).toBeVisible();
  expect((await read(request, order.id)).deliveries).toEqual([]);
});

test('cancela solo cuando se puede y conserva el registro', async ({ page, request }) => {
  const order = await createOrder(request, `Cancela ${run}`);
  await act(request, order.id, 'prepare_delivery', draft(order.items[0]!.id, 1));
  await page.goto(detail(order.id));
  await expect(page.getByText('descarta antes la entrega preparada')).toBeVisible();
  await discard(page);

  await notes(page).fill('Sin guardar.');
  await press(page, 'Cancelar pedido');
  await expect(dialog(page).getByRole('button', { name: 'Volver' })).toBeFocused();
  await expect(dialog(page)).toContainText('sin guardar de los datos del pedido se perderán');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Cancelar pedido' })).toBeFocused();
  await expect(notes(page)).toHaveValue('Sin guardar.');

  await press(page, 'Cancelar pedido');
  await send(page, 'Cancelar pedido');
  await expect(status(page, 'Cancelado')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Entregas', exact: true })).toBeFocused();
  await expect(page.getByText('No se realizó ninguna entrega.')).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('se descartaron');
  await expect(page.getByRole('list', { name: 'Productos del pedido' })).toContainText(
    'Champú ficticio',
  );
  expect((await read(request, order.id)).status).toBe('cancelled');
});

test('preparar, cambiar el estado y confirmar no tocan lo escrito sin guardar', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Borrador ${run}`, {
    ...local,
    items: [item('Champú ficticio', 2)],
  });
  await page.goto(detail(order.id));
  await notes(page).fill('Sin guardar.');
  await page.getByLabel('Dirección de entrega').fill('Otra calle sin guardar');

  await press(page, 'Preparar entrega');
  await expect(dialog(page)).toContainText('usa lo que está guardado');
  await units(page, 'Champú ficticio').fill('1');
  await dialog(page).getByRole('radio', { name: /al repartidor$/ }).check();
  await send(page, 'Preparar entrega');
  await press(page, 'Marcar como listo');
  await confirm(page);

  await expect(notes(page)).toHaveValue('Sin guardar.');
  await expect(page.getByLabel('Dirección de entrega')).toHaveValue('Otra calle sin guardar');
  const saved = await read(request, order.id);
  expect(saved.notes).toBeNull();
  expect(saved.deliveries[0]?.deliveryAddress).toBe('Calle Ficticia 123');
});

test('ante un fallo conserva lo escrito y un doble envío sale una vez', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Fallo ${run}`, {
    items: [item('Champú ficticio', 2)],
  });
  await page.goto(detail(order.id));
  const posts: string[] = [];
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/api/orders/${order.id}/actions`, async (route) => {
    posts.push(route.request().method());
    if (posts.length > 1) return route.continue();
    await gate;
    return route.fulfill({
      status: 500,
      json: { error: { code: 'internal', message: 'Fallo provocado.' } },
    });
  });

  await press(page, 'Preparar entrega');
  await units(page, 'Champú ficticio').fill('1');
  const submit = dialog(page).getByRole('button', { name: /Preparar entrega|Guardando/ });
  await submit.dblclick();
  await expect(submit).toHaveText('Guardando…');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeVisible();
  release();

  await expect(dialog(page).getByRole('alert')).toContainText('No se pudo guardar');
  await expect(units(page, 'Champú ficticio')).toHaveValue('1');
  expect(posts).toHaveLength(1);
  expect((await read(request, order.id)).deliveries).toEqual([]);

  await submit.click();
  await expect(dialog(page)).toBeHidden();
  expect((await read(request, order.id)).deliveries).toHaveLength(1);
});

test('un fallo al cambiar de estado se avisa y no cambia nada', async ({ page, request }) => {
  const order = await createOrder(request, `Estado ${run}`);
  await act(request, order.id, 'prepare_delivery', draft(order.items[0]!.id, 1));
  await page.goto(detail(order.id));
  await page.route(`**/api/orders/${order.id}/status`, (route) =>
    route.fulfill({
      status: 500,
      json: { error: { code: 'internal', message: 'Fallo provocado.' } },
    }),
  );
  await press(page, 'Marcar como listo');
  await expect(page.getByRole('alert')).toContainText('No se pudo cambiar el estado.');
  await expect(status(page, 'En preparación')).toBeVisible();
  expect((await read(request, order.id)).status).toBe('preparing');
});

test('de la creación a la entrega usando solo el teclado', async ({ page, request }) => {
  const order = await createOrder(request, `Teclado Entrega ${run}`, local);
  await page.goto(detail(order.id));
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  const open = page.getByRole('button', { name: 'Preparar entrega' });
  await open.focus();
  await page.keyboard.press('Enter');
  await expect(units(page, 'Champú ficticio')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByLabel('Costo de envío (MXN)')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(prepared(page)).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Confirmar entrega' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page).getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog(page).getByRole('button', { name: 'Confirmar entrega' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(status(page, 'Entregado')).toBeVisible();
  expect((await read(request, order.id)).deliveries[0]).toMatchObject({
    paymentAgreement: 'courier_collects_shipping',
  });
});

test('un diálogo largo se desplaza en un móvil sin ocultar sus acciones', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const order = await createOrder(request, `Largo ${run}`, {
    ...local,
    items: Array.from({ length: 8 }, (_, index) =>
      item(`Producto ficticio con un nombre bastante largo ${index + 1}`, 2),
    ),
  });
  await page.goto(detail(order.id));
  await press(page, 'Preparar entrega');

  const submit = dialog(page).getByRole('button', { name: 'Preparar entrega' });
  const cancel = dialog(page).getByRole('button', { name: 'Cancelar' });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await expect(cancel).toBeInViewport({ ratio: 1 });

  // Con el teclado, ningún control queda tapado por el pie.
  const footer = dialog(page).locator('[data-sticky]');
  for (let step = 0; step < 10; step += 1) {
    await page.keyboard.press('Tab');
    const covered = await footer.evaluate((bar) => {
      const focused = document.activeElement;
      if (!focused || bar.contains(focused)) return false;
      return focused.getBoundingClientRect().bottom > bar.getBoundingClientRect().top + 1;
    });
    expect(covered).toBe(false);
  }
  const overflow = await dialog(page).evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await dialog(page).getByRole('radio', { name: /El repartidor adelanta/ }).check();
  await expect(submit).toBeInViewport({ ratio: 1 });
  await submit.click();
  await expect(dialog(page)).toBeHidden();
  expect((await read(request, order.id)).deliveries[0]?.items).toHaveLength(8);
});
