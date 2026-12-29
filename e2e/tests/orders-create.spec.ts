/** Alta de pedidos contra la API y el PostgreSQL reales. Solo se intercepta donde se provoca. */
import { expect, test, type Page } from '@playwright/test';
import { marker, params, phone, rows } from './support.ts';

const run = marker();

const submit = (page: Page) => page.getByRole('button', { name: /^Registr/ });
const summary = (page: Page) => page.getByRole('complementary', { name: 'Resumen del pedido' });

function product(page: Page, number: number) {
  const row = page.getByRole('group', { name: `Producto ${number}`, exact: true });
  return {
    row,
    name: row.getByLabel('Nombre del producto'),
    quantity: row.getByLabel('Cantidad', { exact: true }),
    price: row.getByLabel('Precio unitario'),
    priceUnknown: row.getByRole('checkbox', { name: 'Precio pendiente de confirmar' }),
    availability: (name: string) => row.getByRole('radio', { name }),
    available: row.getByLabel('Unidades disponibles ahora'),
    date: row.getByLabel('Fecha estimada de llegada'),
  };
}

async function fillCustomer(page: Page, name: string, telephone = phone()) {
  await page.getByLabel('Nombre del cliente').fill(name);
  await page.getByLabel('Teléfono').fill(telephone);
}

const addProduct = (page: Page) => page.getByRole('button', { name: 'Agregar producto' }).click();

test('registra varios productos, los persiste y se encuentran desde el listado', async ({
  page,
  request,
}) => {
  const customer = `Clara Alta ${run}`;
  const telephone = phone();
  await page.goto(`/pedidos?q=${run}`);
  await page.getByRole('link', { name: 'Nuevo pedido' }).click();
  await expect(page).toHaveURL('/pedidos/nuevo');
  await expect(page.getByRole('heading', { level: 1, name: 'Nuevo pedido' })).toBeFocused();

  await fillCustomer(page, customer, `+52 ${telephone}`);
  const first = product(page, 1);
  await first.name.fill('Champú ficticio');
  await first.quantity.fill('3');
  await first.price.fill('125.50');
  await first.availability('Solo una parte').check();
  await first.available.fill('2');
  await first.date.fill('2026-03-01');

  await addProduct(page);
  await expect(product(page, 2).name).toBeFocused();
  await product(page, 2).name.fill('Sobrante ficticio');
  await addProduct(page);
  await product(page, 3).name.fill('Cepillo ficticio');
  await product(page, 3).quantity.fill('4');
  await product(page, 3).price.fill('90');
  await product(page, 3).availability('Nada por ahora').check();

  // Quitar el de en medio no mezcla los datos de los demás.
  await page.getByRole('button', { name: 'Quitar producto 2' }).click();
  await expect(page.getByRole('button', { name: 'Agregar producto' })).toBeFocused();
  await expect(product(page, 2).name).toHaveValue('Cepillo ficticio');
  await expect(product(page, 2).availability('Nada por ahora')).toBeChecked();
  await expect(first.availability('Solo una parte')).toBeChecked();

  await addProduct(page);
  await product(page, 3).name.fill('Tinte ficticio');
  await product(page, 3).quantity.fill('2');
  await product(page, 3).priceUnknown.check();
  await expect(product(page, 3).price).toBeDisabled();

  for (const [label, value] of [
    ['Subtotal confirmado', '$251.00'],
    ['Unidades confirmadas', '4'],
    ['Unidades sin precio', '2'],
    ['Unidades por confirmar', '5'],
  ] as const) {
    await expect(summary(page).locator('dt', { hasText: label }).locator('+ dd')).toHaveText(value);
  }

  await submit(page).click();
  await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]{36}\/editar$/);
  await expect(page.getByText('Pedido registrado.')).toBeVisible();
  await page.reload();

  await expect(page.getByRole('heading', { level: 1, name: customer })).toBeVisible();
  const products = page.getByRole('list', { name: 'Productos del pedido' });
  await expect(products.getByRole('listitem')).toHaveCount(3);
  await expect(products.getByRole('listitem').first()).toContainText('Disponibles: 2');
  await expect(products.getByRole('listitem').first()).toContainText('Por confirmar: 1');
  await expect(products.getByRole('listitem').first()).toContainText('1 mar 2026');
  await expect(products.getByRole('listitem').last()).toContainText('Precio por definir');

  const id = new URL(page.url()).pathname.split('/')[2]!;
  const stored: unknown = await (await request.get(`/api/orders/${id}`)).json();
  expect(stored).toMatchObject({
    customerPhone: telephone,
    status: 'pending',
    deliveryAddress: null,
    items: [
      { unitPriceCents: 12_550, pendingQuantity: 1, expectedArrivalDate: '2026-03-01' },
      { unitPriceCents: 9000, pendingQuantity: 4, availableQuantity: 0 },
      { unitPriceCents: null, availableQuantity: 2 },
    ],
  });

  // Vuelve a la búsqueda de la que se salió y desde ahí se abre otra vez.
  await page.getByRole('link', { name: 'Volver a pedidos' }).click();
  expect(params(page)).toEqual({ q: run });
  await expect(rows(page).filter({ hasText: customer })).toContainText('$251.00');
  await rows(page).getByRole('link', { name: customer }).click();
  await expect(page).toHaveURL(`/pedidos/${id}/editar`);
});

test('un dato inválido da el mismo mensaje en el formulario y en la API', async ({
  page,
  request,
}) => {
  let posts = 0;
  page.on('request', (sent) => {
    if (sent.method() === 'POST') posts += 1;
  });
  await page.goto('/pedidos/nuevo');
  await page.getByLabel('Teléfono').fill('12345');
  await page.getByRole('radio', { name: 'Reparto local' }).check();
  await product(page, 1).quantity.fill('0');
  await product(page, 1).price.fill('-1');
  await addProduct(page);
  await product(page, 2).name.fill('Cepillo ficticio');
  await product(page, 2).quantity.fill('2');
  await product(page, 2).price.fill('90');
  await product(page, 2).availability('Solo una parte').check();
  await product(page, 2).available.fill('5');
  await submit(page).click();

  await expect(page.getByText('Revisa los campos marcados.')).toBeVisible();
  await expect(page.getByLabel('Nombre del cliente')).toBeFocused();
  expect(posts).toBe(0);

  // Lo mismo, enviado sin pasar por el formulario.
  const response = await request.post('/api/orders', {
    data: {
      customerName: '',
      customerPhone: '12345',
      fulfillmentMode: 'local_delivery',
      deliveryPreference: 'complete',
      deliveryAddress: '',
      notes: '',
      items: [
        {
          name: '',
          requestedQuantity: 0,
          availableQuantity: 0,
          unitPriceCents: -100,
          expectedArrivalDate: null,
        },
        {
          name: 'Cepillo ficticio',
          requestedQuantity: 2,
          availableQuantity: 5,
          unitPriceCents: 9000,
          expectedArrivalDate: null,
        },
      ],
    },
  });
  expect(response.status()).toBe(400);
  const { error } = (await response.json()) as {
    error: { fields: { path: string; message: string }[] };
  };

  const controls = {
    customerName: page.getByLabel('Nombre del cliente'),
    customerPhone: page.getByLabel('Teléfono'),
    deliveryAddress: page.getByLabel('Dirección de entrega'),
    'items.0.name': product(page, 1).name,
    'items.0.requestedQuantity': product(page, 1).quantity,
    'items.0.unitPriceCents': product(page, 1).price,
    'items.1.availableQuantity': product(page, 2).available,
  };
  expect(error.fields.map((field) => field.path).sort()).toEqual(Object.keys(controls).sort());
  for (const { path, message } of error.fields) {
    const control = controls[path as keyof typeof controls];
    await expect(control).toHaveAttribute('aria-invalid', 'true');
    await expect(control).toHaveAccessibleDescription(
      new RegExp(message.replace(/[.()+]/g, '\\$&')),
    );
    await expect(page.getByText(message).first()).toBeVisible();
  }

  // En recogida no se pide dirección.
  await page.getByRole('radio', { name: 'Recogida en tienda' }).check();
  await expect(page.getByLabel('Dirección de entrega')).toBeHidden();
});

test('el aviso de revisión desaparece cuando ya no queda nada por corregir', async ({ page }) => {
  await page.goto('/pedidos/nuevo');
  await fillCustomer(page, `Aviso Alta ${run}`);
  await product(page, 1).name.fill('Champú ficticio');
  await product(page, 1).price.fill('10');
  await page.getByRole('radio', { name: 'Reparto local' }).check();
  await submit(page).click();
  await expect(page.getByText('Revisa los campos marcados.')).toBeVisible();

  // En recogida la dirección deja de exigirse, aunque su campo ya no esté.
  await page.getByRole('radio', { name: 'Recogida en tienda' }).check();
  await expect(page.getByText('Revisa los campos marcados.')).toBeHidden();
});

test('ante un fallo conserva lo escrito, y mientras envía no envía otra vez', async ({
  page,
  request,
}) => {
  const customer = `Fallo Alta ${run}`;
  const gate = Promise.withResolvers<void>();
  let posts = 0;
  await page.route(
    (url) => url.pathname === '/api/orders',
    async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      posts += 1;
      await gate.promise;
      await route.fulfill({
        status: 500,
        json: { error: { code: 'INTERNAL_ERROR', message: 'Fallo provocado por la prueba.' } },
      });
    },
  );
  await page.goto('/pedidos/nuevo');
  await fillCustomer(page, customer);
  await product(page, 1).name.fill('Champú ficticio');
  await product(page, 1).price.fill('10');

  await submit(page).click();
  await expect(submit(page)).toHaveText('Registrando…');
  await expect(submit(page)).toHaveAttribute('aria-disabled', 'true');
  // `force`: Playwright trata `aria-disabled` como no pulsable, pero una persona sí puede pulsar.
  await submit(page).click({ force: true });
  await page.getByLabel('Nombre del cliente').press('Enter');
  gate.resolve();

  await expect(page.getByRole('alert')).toContainText('Fallo provocado por la prueba.');
  expect(posts).toBe(1);
  await expect(page.getByLabel('Nombre del cliente')).toHaveValue(customer);
  await expect(product(page, 1).price).toHaveValue('10');

  await page.unrouteAll();
  await submit(page).click();
  await expect(page.getByText('Pedido registrado.')).toBeVisible();
  const found: unknown = await (await request.get(`/api/orders?q=${customer}`)).json();
  expect(found).toMatchObject({ total: 1 });
});

test('se registra un pedido usando solo el teclado', async ({ page }) => {
  await page.goto('/pedidos');
  const press = async (key: string, focused: ReturnType<Page['getByRole']>) => {
    await page.keyboard.press(key);
    await expect(focused).toBeFocused();
  };

  await press('Tab', page.getByRole('link', { name: 'Saltar al contenido' }));
  await press('Tab', page.getByRole('link', { name: 'Encargo' }));
  await press('Tab', page.getByRole('radio', { name: 'Claro' }));
  await press('Tab', page.getByRole('link', { name: 'Nuevo pedido' }));
  await press('Enter', page.getByRole('heading', { level: 1, name: 'Nuevo pedido' }));

  const first = product(page, 1);
  await press('Tab', page.getByLabel('Nombre del cliente'));
  await page.keyboard.type(`Teclado Alta ${run}`);
  await press('Tab', page.getByLabel('Teléfono'));
  await page.keyboard.type(phone());
  await press('Tab', first.name);
  await page.keyboard.type('Champú ficticio');
  await press('Tab', first.quantity);
  await page.keyboard.type('2');
  await press('Tab', first.price);
  await page.keyboard.type('50');
  await press('Tab', first.priceUnknown);
  await press('Tab', first.availability('Todo disponible'));
  await press('ArrowRight', first.availability('Solo una parte'));
  await press('Tab', first.available);
  await page.keyboard.type('1');
  await press('Tab', first.date);
  // La fecha nativa tiene varias paradas: se sale de ella tabulando.
  const add = page.getByRole('button', { name: 'Agregar producto' });
  for (let stop = 0; stop < 5 && !(await add.evaluate((node) => node === document.activeElement)); stop += 1) {
    await page.keyboard.press('Tab');
  }
  await expect(add).toBeFocused();
  await press('Tab', page.getByRole('radio', { name: 'Recogida en tienda' }));
  await press('ArrowRight', page.getByRole('radio', { name: 'Reparto local' }));
  await press('Tab', page.getByRole('radio', { name: 'Entrega completa' }));
  await press('Tab', page.getByLabel('Dirección de entrega'));
  await page.keyboard.type('Calle Ficticia 123');
  await press('Tab', page.getByLabel('Notas del pedido'));
  await press('Tab', submit(page));
  await page.keyboard.press('Enter');

  await expect(page.getByText('Pedido registrado.')).toBeVisible();
  await expect(page.getByLabel('Dirección de entrega')).toHaveValue('Calle Ficticia 123');
});

for (const width of [360, 768, 1024]) {
  test(`el alta no desborda a ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/pedidos/nuevo');
    await page.getByRole('radio', { name: 'Reparto local' }).check();
    await product(page, 1).name.fill('W'.repeat(120));
    await product(page, 1).availability('Solo una parte').check();
    await submit(page).click();
    await expect(page.getByText('Revisa los campos marcados.')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
  });
}
