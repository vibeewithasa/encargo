/** Productos de un pedido registrado, contra la API real. Solo se intercepta donde se provoca. */
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { act, createOrder, item, marker } from './support.ts';

const run = marker();

const detail = (id: string) => `/pedidos/${id}/editar`;
const products = (page: Page) => page.getByRole('list', { name: 'Productos del pedido' });
const line = (page: Page, name: string) =>
  products(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name, exact: true }) });
const dialog = (page: Page) => page.getByRole('dialog');
const add = (page: Page) => page.getByRole('button', { name: 'Agregar producto', exact: true });
const button = (page: Page, label: string, product: string) =>
  page.getByRole('button', { name: `${label}: ${product}`, exact: true });
const subtotal = (page: Page) =>
  page.locator('dt', { hasText: 'Subtotal confirmado' }).locator('+ dd');
const notes = (page: Page) => page.getByLabel('Notas del pedido');

/** Abre una acción, desplegando antes «Más acciones» si es secundaria. */
async function open(page: Page, label: string, product: string) {
  const target = button(page, label, product);
  if (!(await target.isVisible())) await line(page, product).getByText('Más acciones').click();
  await target.click();
  await expect(dialog(page)).toBeVisible();
}

/** La cantidad y el envío del diálogo abierto. */
async function submit(page: Page, label: string, quantity: string, send: string | RegExp) {
  await dialog(page).getByLabel(label, { exact: true }).fill(quantity);
  await dialog(page).getByRole('button', { name: send }).click();
  await expect(dialog(page)).toBeHidden();
}

interface Stored {
  status: string;
  items: Record<string, unknown>[];
  deliveries: unknown[];
  totals: { knownSubtotalCents: number };
}

const read = async (api: APIRequestContext, id: string) =>
  (await (await api.get(`/api/orders/${id}`)).json()) as Stored;

const line5 = { ...item('Champú ficticio', 2), requestedQuantity: 5 };

async function deliver(api: APIRequestContext, id: string, orderItemId: string, quantity: number) {
  const prepared = await act(api, id, 'prepare_delivery', {
    items: [{ orderItemId, quantity }],
    paymentAgreement: null,
    shippingCostCents: null,
  });
  await act(api, id, 'confirm_delivery', { deliveryId: prepared.deliveries.at(-1)!.id });
}

test('agrega un producto con parte por llegar y persiste', async ({ page, request }) => {
  const order = await createOrder(request, `Agrega ${run}`);
  await page.goto(detail(order.id));
  await add(page).click();
  const form = dialog(page);
  await expect(form.getByLabel('Nombre del producto')).toBeFocused();
  await form.getByLabel('Nombre del producto').fill('Tinte ficticio');
  await form.getByLabel('Cantidad', { exact: true }).fill('4');
  await form.getByRole('checkbox', { name: 'Precio pendiente de confirmar' }).check();
  await form.getByRole('radio', { name: 'Solo una parte' }).check();
  await form.getByLabel('Unidades disponibles ahora').fill('1');
  await form.getByLabel('Fecha estimada de llegada').fill('2020-01-15');
  await form.getByRole('button', { name: 'Agregar al pedido' }).click();

  await expect(form).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Producto agregado.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Tinte ficticio' })).toBeFocused();
  const added = line(page, 'Tinte ficticio');
  for (const text of [
    'Solicitadas: 4',
    'Disponibles: 1',
    'Por confirmar: 3',
    'Precio por definir',
    'Fecha vencida',
  ]) {
    await expect(added).toContainText(text);
  }
  await expect(subtotal(page)).toHaveText('$100.00');

  await page.reload();
  await expect(line(page, 'Tinte ficticio')).toContainText('15 ene 2020');
  expect((await read(request, order.id)).items[1]).toMatchObject({
    name: 'Tinte ficticio',
    requestedQuantity: 4,
    pendingQuantity: 3,
    unitPriceCents: null,
    expectedArrivalDate: '2020-01-15',
  });
});

test('un producto inválido da el mismo mensaje en el diálogo y en la API', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Invalido ${run}`);
  let posts = 0;
  page.on('request', (sent) => {
    if (sent.method() === 'POST') posts += 1;
  });
  await page.goto(detail(order.id));
  await add(page).click();
  const form = dialog(page);
  await form.getByLabel('Cantidad', { exact: true }).fill('0');
  await form.getByRole('button', { name: 'Agregar al pedido' }).click();
  await expect(form.getByText('Revisa los campos marcados.')).toBeVisible();
  expect(posts).toBe(0);

  const response = await request.post(`/api/orders/${order.id}/actions`, {
    data: {
      type: 'add_item',
      input: {
        name: '',
        requestedQuantity: 0,
        availableQuantity: 0,
        unitPriceCents: 0.5,
        expectedArrivalDate: null,
      },
    },
  });
  expect(response.status()).toBe(400);
  const { error } = (await response.json()) as {
    error: { fields: { path: string; message: string }[] };
  };
  const controls: Record<string, string> = {
    'input.name': 'Nombre del producto',
    'input.requestedQuantity': 'Cantidad',
    'input.unitPriceCents': 'Precio unitario (MXN)',
  };
  expect(error.fields.map((field) => field.path).sort()).toEqual(Object.keys(controls).sort());
  for (const { path, message } of error.fields) {
    await expect(form.getByLabel(controls[path]!, { exact: true })).toHaveAccessibleDescription(
      message,
    );
  }
});

test('confirma un precio pendiente y edita los campos permitidos', async ({ page, request }) => {
  const order = await createOrder(request, `Precio ${run}`, {
    items: [item('Champú ficticio', 2, null)],
  });
  await page.goto(detail(order.id));
  await expect(subtotal(page)).toHaveText('Precio por definir');

  await open(page, 'Confirmar precio', 'Champú ficticio');
  const price = dialog(page).getByLabel('Precio unitario');
  await expect(price).toBeFocused();
  await dialog(page).getByRole('button', { name: 'Guardar producto' }).click();
  await expect(price).toHaveAccessibleDescription(
    'Escribe un importe válido, sin fracciones de centavo.',
  );
  await submit(page, 'Precio unitario (MXN)', '150.50', 'Guardar producto');
  await expect(subtotal(page)).toHaveText('$301.00');

  await open(page, 'Editar', 'Champú ficticio');
  await dialog(page).getByLabel('Nombre del producto').fill('Champú grande ficticio');
  await dialog(page).getByLabel('Cantidad solicitada').fill('3');
  await dialog(page).getByLabel('Fecha estimada de llegada').fill('2027-06-01');
  await dialog(page).getByRole('button', { name: 'Guardar producto' }).click();
  await expect(dialog(page)).toBeHidden();

  const edited = line(page, 'Champú grande ficticio');
  await expect(edited).toContainText('Solicitadas: 3');
  await expect(edited).toContainText('Por confirmar: 1');
  await expect(subtotal(page)).toHaveText('$301.00');
  await page.reload();
  expect((await read(request, order.id)).items[0]).toMatchObject({
    name: 'Champú grande ficticio',
    unitPriceCents: 15_050,
    pendingQuantity: 1,
    expectedArrivalDate: '2027-06-01',
  });
});

test('acepta la espera, registra la llegada, rechaza y corrige', async ({ page, request }) => {
  const order = await createOrder(request, `Cantidades ${run}`, { items: [line5] });
  await page.goto(detail(order.id));
  const shampoo = line(page, 'Champú ficticio');
  const shows = async (quantities: string[], amount: string) => {
    for (const text of quantities) await expect(shampoo).toContainText(text);
    await expect(subtotal(page)).toHaveText(amount);
  };
  await shows(['Disponibles: 2', 'Por confirmar: 3'], '$200.00');
  await expect(button(page, 'Registrar llegada', 'Champú ficticio')).toHaveCount(0);

  await open(page, 'Aceptar espera', 'Champú ficticio');
  await expect(dialog(page).getByLabel('Unidades que acepta esperar')).toHaveValue('3');
  await expect(dialog(page)).toContainText('Hasta 3.');
  await submit(page, 'Unidades que acepta esperar', '2', 'Registrar espera');
  await shows(['Por confirmar: 1', 'Encargadas: 2'], '$400.00');

  await open(page, 'Registrar llegada', 'Champú ficticio');
  await submit(page, 'Unidades que llegaron', '1', 'Registrar llegada');
  await shows(['Disponibles: 3', 'Encargadas: 1'], '$400.00');

  // De cada una de las tres situaciones.
  for (const source of ['Por confirmar (1)', 'Encargadas (1)', 'Disponibles (3)']) {
    await open(page, 'Rechazar unidades', 'Champú ficticio');
    await dialog(page).getByRole('radio', { name: source }).check();
    await submit(page, 'Unidades a rechazar', '1', 'Rechazar 1 unidad');
  }
  await shows(['Disponibles: 2', 'Rechazadas: 3'], '$200.00');
  await expect(shampoo).not.toContainText('Por confirmar');
  await expect(shampoo).not.toContainText('Encargadas');

  await open(page, 'Corregir disponibilidad', 'Champú ficticio');
  await dialog(page).getByRole('radio', { name: 'Encargadas (0)' }).check();
  await expect(dialog(page)).toContainText('Entre 0 y 2.');
  await submit(page, 'Disponibles ahora', '1', 'Corregir disponibilidad');
  await shows(['Disponibles: 1', 'Encargadas: 1', 'Rechazadas: 3'], '$200.00');

  await page.reload();
  await shows(['Solicitadas: 5', 'Disponibles: 1', 'Encargadas: 1'], '$200.00');
  expect((await read(request, order.id)).items[0]).toMatchObject({
    requestedQuantity: 5,
    pendingQuantity: 0,
    orderedQuantity: 1,
    rejectedQuantity: 3,
    availableQuantity: 1,
  });
});

test('quitar pide confirmación, y la última línea no se puede quitar', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Quita ${run}`, {
    items: [item('Champú ficticio'), item('Tinte ficticio')],
  });
  await page.goto(detail(order.id));
  await open(page, 'Quitar producto', 'Tinte ficticio');
  await expect(dialog(page).getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(button(page, 'Quitar producto', 'Tinte ficticio')).toBeFocused();
  await expect(products(page).getByRole('listitem')).toHaveCount(2);

  await button(page, 'Quitar producto', 'Tinte ficticio').click();
  await dialog(page).getByRole('button', { name: 'Quitar producto' }).click();
  await expect(products(page).getByRole('listitem')).toHaveCount(1);
  await expect(add(page)).toBeFocused();
  await expect(subtotal(page)).toHaveText('$100.00');

  await line(page, 'Champú ficticio').getByText('Más acciones').click();
  await expect(button(page, 'Editar', 'Champú ficticio')).toBeVisible();
  await expect(button(page, 'Quitar producto', 'Champú ficticio')).toHaveCount(0);
  expect((await read(request, order.id)).items).toHaveLength(1);
});

test('tras una entrega conserva el historial y bloquea nombre y precio', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Historial ${run}`, {
    items: [item('Champú ficticio', 3), item('Tinte ficticio')],
  });
  await deliver(request, order.id, order.items[0]!.id, 1);
  const before = (await read(request, order.id)).deliveries;
  await page.goto(detail(order.id));

  await open(page, 'Editar', 'Champú ficticio');
  await expect(dialog(page).getByLabel('Nombre del producto')).toBeDisabled();
  await expect(dialog(page).getByLabel('Precio unitario')).toBeDisabled();
  await expect(dialog(page).getByRole('checkbox')).toBeDisabled();
  await expect(dialog(page)).toContainText('Solo puede aumentar');
  await submit(page, 'Cantidad solicitada', '4', 'Guardar producto');
  await expect(button(page, 'Quitar producto', 'Champú ficticio')).toHaveCount(0);

  await open(page, 'Rechazar unidades', 'Champú ficticio');
  await dialog(page).getByRole('radio', { name: 'Disponibles (2)' }).check();
  await submit(page, 'Unidades a rechazar', '2', 'Rechazar 2 unidades');

  const shampoo = line(page, 'Champú ficticio');
  for (const text of ['Entregadas: 1', 'Rechazadas: 2', 'Por confirmar: 1']) {
    await expect(shampoo).toContainText(text);
  }
  await expect(page.getByRole('list', { name: 'Entregas del pedido' })).toContainText(
    'Champú ficticio × 1',
  );
  const after = await read(request, order.id);
  expect(after.deliveries).toEqual(before);
  expect(after.items[0]).toMatchObject({ name: 'Champú ficticio', unitPriceCents: 10_000 });
});

test('con una entrega preparada no retira sus unidades', async ({ page, request }) => {
  const order = await createOrder(request, `Preparada ${run}`, {
    items: [item('Champú ficticio', 3), item('Tinte ficticio')],
  });
  await act(request, order.id, 'prepare_delivery', {
    items: [{ orderItemId: order.items[0]!.id, quantity: 2 }],
    paymentAgreement: null,
    shippingCostCents: null,
  });
  await page.goto(detail(order.id));
  const shampoo = line(page, 'Champú ficticio');
  await expect(shampoo).toContainText('En la entrega preparada: 2');

  await open(page, 'Rechazar unidades', 'Champú ficticio');
  await expect(dialog(page)).toContainText('Disponibles (1)');
  await expect(dialog(page)).toContainText('Hasta 1. 2 en la entrega preparada');
  await dialog(page).getByLabel('Unidades a rechazar').fill('2');
  await dialog(page).getByRole('button', { name: 'Rechazar' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText(
    'Corrige o descarta la entrega preparada antes de continuar.',
  );
  await expect(dialog(page).getByLabel('Unidades a rechazar')).toHaveValue('2');
  await dialog(page).getByRole('button', { name: 'Cancelar' }).click();
  await expect(button(page, 'Quitar producto', 'Champú ficticio')).toHaveCount(0);
});

test('un pedido entregado o cancelado no ofrece ninguna acción', async ({ page, request }) => {
  const cancelled = await createOrder(request, `Cancelada ${run}`);
  await request.patch(`/api/orders/${cancelled.id}/status`, { data: { status: 'cancelled' } });
  const delivered = await createOrder(request, `Entregada ${run}`);
  await deliver(request, delivered.id, delivered.items[0]!.id, 1);

  for (const id of [cancelled.id, delivered.id]) {
    await page.goto(detail(id));
    await expect(page.getByText('solo se puede consultar')).toBeVisible();
    await expect(products(page)).toContainText('Solicitadas: 1');
    await expect(add(page)).toHaveCount(0);
    await expect(page.getByText('Más acciones')).toHaveCount(0);
    await expect(products(page).getByRole('button')).toHaveCount(0);
  }
});

test('no descarta lo escrito en los datos generales, y avisa antes de cerrar el pedido', async ({
  page,
  request,
}) => {
  const order = await createOrder(request, `Sin guardar ${run}`, {
    items: [{ ...item('Champú ficticio', 1), requestedQuantity: 2 }],
  });
  await page.goto(detail(order.id));
  await notes(page).fill('Nota todavía sin guardar.');

  await open(page, 'Rechazar unidades', 'Champú ficticio');
  await expect(dialog(page)).not.toContainText('pasará a');
  await submit(page, 'Unidades a rechazar', '1', 'Rechazar 1 unidad');
  await expect(notes(page)).toHaveValue('Nota todavía sin guardar.');

  await open(page, 'Rechazar unidades', 'Champú ficticio');
  await expect(dialog(page)).toContainText('el pedido pasará a Cancelado');
  await expect(dialog(page)).toContainText('Los cambios sin guardar');
  await submit(page, 'Unidades a rechazar', '1', 'Rechazar 1 unidad');

  await expect(page.getByRole('alert')).toContainText('los cambios sin guardar');
  await expect(page.getByText('El pedido está cancelado')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(add(page)).toHaveCount(0);
  await expect(page.getByText('Más acciones')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Champú ficticio' })).toBeFocused();
  await expect(page.getByText('Registro histórico: no se cobra.')).toBeVisible();
  expect((await read(request, order.id)).status).toBe('cancelled');
});

test('ante un fallo conserva lo escrito y no envía dos veces', async ({ page, request }) => {
  const order = await createOrder(request, `Fallo ${run}`);
  const gate = Promise.withResolvers<void>();
  let posts = 0;
  await page.route('**/actions', async (route) => {
    posts += 1;
    await gate.promise;
    await route.fulfill({
      status: 500,
      json: { error: { code: 'INTERNAL_ERROR', message: 'Fallo provocado por la prueba.' } },
    });
  });
  await page.goto(detail(order.id));
  await add(page).click();
  const form = dialog(page);
  await form.getByLabel('Nombre del producto').fill('Tinte ficticio');
  await form.getByLabel('Precio unitario').fill('10');

  const send = form.getByRole('button', { name: /^Agrega/ });
  await send.click();
  await expect(send).toHaveText('Agregando…');
  // `force`: Playwright trata `aria-disabled` como no pulsable, pero una persona sí puede pulsar.
  await send.click({ force: true });
  await form.getByLabel('Nombre del producto').press('Enter');
  // Mientras guarda, Escape no lo cierra.
  await page.keyboard.press('Escape');
  await expect(form).toBeVisible();
  gate.resolve();

  await expect(form.getByRole('alert')).toContainText('Fallo provocado por la prueba.');
  expect(posts).toBe(1);
  await expect(form.getByLabel('Nombre del producto')).toHaveValue('Tinte ficticio');
  await expect(form.getByLabel('Precio unitario')).toHaveValue('10');

  await page.unrouteAll();
  await send.click();
  await expect(form).toBeHidden();
  expect((await read(request, order.id)).items).toHaveLength(2);
});

test('dos cambios del mismo pedido se envían de uno en uno', async ({ page, request }) => {
  const order = await createOrder(request, `En orden ${run}`);
  const gate = Promise.withResolvers<void>();
  const sent: string[] = [];
  await page.route(`**/api/orders/${order.id}`, async (route) => {
    if (route.request().method() !== 'PUT') return route.continue();
    sent.push('datos');
    await gate.promise;
    await route.continue();
  });
  page.on('request', (outgoing) => {
    if (outgoing.url().endsWith('/actions')) sent.push('producto');
  });
  await page.goto(detail(order.id));
  await notes(page).fill('Primero los datos.');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();

  await add(page).click();
  await dialog(page).getByLabel('Nombre del producto').fill('Tinte ficticio');
  await dialog(page).getByLabel('Precio unitario').fill('10');
  await dialog(page).getByRole('button', { name: 'Agregar al pedido' }).click();
  await expect(dialog(page).getByRole('button', { name: 'Agregando…' })).toBeVisible();
  expect(sent).toEqual(['datos']);

  gate.resolve();
  await expect(dialog(page)).toBeHidden();
  await expect(line(page, 'Tinte ficticio')).toBeVisible();
  await expect(notes(page)).toHaveValue('Primero los datos.');
  expect(sent).toEqual(['datos', 'producto']);
  expect(await read(request, order.id)).toMatchObject({
    notes: 'Primero los datos.',
    items: [{}, { name: 'Tinte ficticio' }],
  });
});

test('se gestiona un producto usando solo el teclado', async ({ page, request }) => {
  const order = await createOrder(request, `Teclado productos ${run}`, { items: [line5] });
  await page.goto(detail(order.id));
  // Con el nombre ya puesto: durante la carga todavía no hay nada a lo que tabular.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Teclado productos ${run}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  const press = async (key: string, focused: ReturnType<Page['getByRole']>) => {
    await page.keyboard.press(key);
    await expect(focused).toBeFocused();
  };
  const accept = button(page, 'Aceptar espera', 'Champú ficticio');
  const quantity = dialog(page).getByLabel('Unidades que acepta esperar');

  await press('Tab', add(page));
  await press('Tab', accept);
  await press('Enter', quantity);
  // El foco no sale del diálogo.
  await press('Tab', dialog(page).getByRole('button', { name: 'Registrar espera' }));
  await press('Tab', dialog(page).getByRole('button', { name: 'Cancelar' }));
  await press('Escape', accept);

  await press('Enter', quantity);
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Champú ficticio' })).toBeFocused();
  await expect(line(page, 'Champú ficticio')).toContainText('Encargadas: 1');

  // La acción secundaria también se alcanza tabulando y desplegando con Intro.
  const more = line(page, 'Champú ficticio').locator('summary');
  await press('Tab', accept);
  await press('Tab', button(page, 'Registrar llegada', 'Champú ficticio'));
  await press('Tab', more);
  await page.keyboard.press('Enter');
  await press('Tab', button(page, 'Editar', 'Champú ficticio'));
});

for (const width of [360, 768, 1024]) {
  test(`las acciones y su diálogo no desbordan a ${width} px`, async ({ page, request }) => {
    const long = 'P'.repeat(120);
    const order = await createOrder(request, `Ancho ${run}`, {
      items: [{ ...item(long, 1, 100_000_000), requestedQuantity: 3 }],
    });
    await page.setViewportSize({ width, height: 700 });
    await page.goto(detail(order.id));
    await line(page, long).getByText('Más acciones').click();
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    expect(await overflow()).toBe(0);

    await button(page, 'Rechazar unidades', long).click();
    await expect(dialog(page)).toBeVisible();
    const box = await dialog(page).evaluate((element) => ({
      inside: element.getBoundingClientRect().right <= window.innerWidth,
      overflow: element.scrollWidth - element.clientWidth,
    }));
    expect(box).toEqual({ inside: true, overflow: 0 });
  });
}
