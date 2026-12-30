/**
 * El recorrido completo de una distribuidora de belleza, contra la API y PostgreSQL reales: del
 * listado al alta, la gestión, las entregas y lo que queda guardado. Todo con el teclado.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { marker, params, phone, rows, search } from './support.ts';

const run = marker();
const customer = `Salón Ficticio Lumina ${run}`;
const shampoo = 'Shampoo profesional ficticio 1 L';
const tint = 'Tinte ficticio rubio cenizo';
const keratin = 'Tratamiento de keratina ficticio';

/** Avanza o retrocede con Tab hasta el control: sin ratón ni foco puesto desde la prueba. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  const key = await target.evaluate((node) => {
    const current = document.activeElement ?? document.body;
    const before = current.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING;
    return current !== document.body && before ? 'Shift+Tab' : 'Tab';
  });
  for (let stop = 0; stop < 60; stop += 1) {
    await page.keyboard.press(key);
    if (await target.evaluate((node) => node === document.activeElement)) return;
  }
  await expect(target).toBeFocused();
}

async function activate(page: Page, target: Locator) {
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

/** Sustituye lo que hubiera en el campo. */
async function write(page: Page, target: Locator, text: string) {
  await tabTo(page, target);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
}

async function choose(page: Page, checked: Locator, arrows: number, wanted: Locator) {
  await tabTo(page, checked);
  for (let step = 0; step < arrows; step += 1) await page.keyboard.press('ArrowDown');
  await expect(wanted).toBeChecked();
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.getByRole('dialog');
const radio = (scope: Page | Locator, name: string) => scope.getByRole('radio', { name });
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const status = (page: Page, label: string) =>
  title(page).locator('+ p').getByText(label, { exact: true });
const history = (page: Page) =>
  page.getByRole('list', { name: 'Entregas del pedido' }).locator('> li');

function product(page: Page, number: number) {
  const row = page.getByRole('group', { name: `Producto ${number}`, exact: true });
  return {
    row,
    name: row.getByLabel('Nombre del producto'),
    quantity: row.getByLabel('Cantidad', { exact: true }),
    price: row.getByLabel('Precio unitario'),
    priceUnknown: row.getByRole('checkbox', { name: 'Precio pendiente de confirmar' }),
    available: row.getByLabel('Unidades disponibles ahora'),
  };
}

/** Abre un diálogo de producto, deja que actúe `fill` y lo envía con Intro. */
async function productAction(
  page: Page,
  action: string,
  name: string,
  done: string,
  fill: () => Promise<void> = async () => {},
) {
  await activate(page, button(page, `${action}: ${name}`));
  await expect(dialog(page)).toBeVisible();
  await fill();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByText(done)).toBeVisible();
}

/** El foco empieza en «Cancelar»; confirmar queda una parada antes. */
async function confirmDelivery(page: Page) {
  await activate(page, button(page, 'Confirmar entrega'));
  await expect(dialog(page).getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog(page).getByRole('button', { name: 'Confirmar entrega' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
}

test('del listado a la entrega completa, con lo guardado tras recargar', async ({
  page,
  request,
}) => {
  await test.step('alta desde el listado', async () => {
    await page.goto('/pedidos');
    await activate(page, page.getByRole('link', { name: 'Nuevo pedido' }));
    await expect(title(page)).toBeFocused();

    await write(page, page.getByLabel('Nombre del cliente'), customer);
    await write(page, page.getByLabel('Teléfono'), phone());

    await write(page, product(page, 1).name, shampoo);
    await write(page, product(page, 1).quantity, '4');
    await write(page, product(page, 1).price, '185');

    await activate(page, button(page, 'Agregar producto'));
    await expect(product(page, 2).name).toBeFocused();
    await page.keyboard.type(tint);
    await write(page, product(page, 2).quantity, '6');
    await write(page, product(page, 2).price, '92.50');
    await tabTo(page, radio(product(page, 2).row, 'Todo disponible'));
    await page.keyboard.press('ArrowRight');
    await write(page, product(page, 2).available, '2');

    await activate(page, button(page, 'Agregar producto'));
    await expect(product(page, 3).name).toBeFocused();
    await page.keyboard.type(keratin);
    await write(page, product(page, 3).quantity, '2');
    await tabTo(page, product(page, 3).priceUnknown);
    await page.keyboard.press('Space');
    await expect(product(page, 3).price).toBeDisabled();
    await tabTo(page, radio(product(page, 3).row, 'Todo disponible'));
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(radio(product(page, 3).row, 'Nada por ahora')).toBeChecked();

    await tabTo(page, radio(page, 'Recogida en tienda'));
    await page.keyboard.press('ArrowRight');
    await tabTo(page, radio(page, 'Entrega completa'));
    await page.keyboard.press('ArrowRight');
    await expect(radio(page, 'Entrega parcial')).toBeChecked();
    await write(page, page.getByLabel('Dirección de entrega'), 'Calle Ficticia 123');
    await activate(page, page.getByRole('button', { name: /^Registr/ }));

    await expect(page.getByText('Pedido registrado.')).toBeVisible();
    await expect(title(page)).toHaveText(customer);
  });
  const id = new URL(page.url()).pathname.split('/')[2]!;

  await test.step('búsqueda y datos generales', async () => {
    await expect(title(page)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('link', { name: 'Volver a pedidos' })).toBeFocused();
    await page.keyboard.press('Enter');
    await write(page, search(page), run);
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(1);
    expect(params(page)).toEqual({ q: run });
    await activate(page, rows(page).getByRole('link', { name: customer }));
    await expect(page).toHaveURL(`/pedidos/${id}/editar`);

    await write(page, page.getByLabel('Notas del pedido'), 'Llamar antes de entregar.');
    await activate(page, button(page, 'Guardar cambios'));
    await expect(page.getByText('Cambios guardados.')).toBeVisible();
  });

  await test.step('espera aceptada y precio confirmado', async () => {
    await productAction(page, 'Aceptar espera', tint, 'Espera registrada.');
    await productAction(page, 'Aceptar espera', keratin, 'Espera registrada.');
    await productAction(page, 'Confirmar precio', keratin, 'Producto actualizado.', async () => {
      await expect(dialog(page).getByLabel('Precio unitario')).toBeFocused();
      await page.keyboard.type('320');
    });
  });

  await test.step('primera entrega: en preparación, listo y parcial por reparto', async () => {
    await activate(page, button(page, 'Preparar entrega'));
    await expect(dialog(page).getByLabel(`Unidades de ${shampoo}`)).toHaveValue('4');
    await expect(dialog(page).getByLabel(`Unidades de ${tint}`)).toHaveValue('2');
    await write(page, dialog(page).getByLabel('Costo de envío (MXN)'), '80');
    await choose(
      page,
      radio(dialog(page), 'Por definir'),
      1,
      radio(dialog(page), 'El cliente paga productos y envío al negocio'),
    );
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeHidden();
    await expect(status(page, 'En preparación')).toBeVisible();

    await activate(page, button(page, 'Marcar como listo'));
    await expect(status(page, 'Listo')).toBeVisible();
    await expect(page.getByText('Pedido marcado como listo.')).toBeVisible();
    await activate(page, button(page, 'Iniciar reparto'));
    await expect(status(page, 'En reparto')).toBeVisible();
    await confirmDelivery(page);
    await expect(status(page, 'Parcialmente entregado')).toBeVisible();
    await expect(history(page)).toHaveCount(1);
  });

  await test.step('llegada de lo que faltaba y última entrega', async () => {
    await productAction(page, 'Registrar llegada', tint, 'Llegada registrada.');
    await productAction(page, 'Registrar llegada', keratin, 'Llegada registrada.');

    await activate(page, button(page, 'Preparar entrega'));
    await expect(dialog(page).getByLabel(`Unidades de ${tint}`)).toHaveValue('4');
    await expect(dialog(page).getByLabel(`Unidades de ${keratin}`)).toHaveValue('2');
    await write(page, dialog(page).getByLabel('Costo de envío (MXN)'), '65.50');
    await choose(
      page,
      radio(dialog(page), 'Por definir'),
      2,
      radio(dialog(page), 'El cliente paga productos al negocio y envío al repartidor'),
    );
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toBeHidden();
    await confirmDelivery(page);
  });

  await test.step('entregado, con historial, también tras recargar', async () => {
    await expect(status(page, 'Entregado')).toBeVisible();
    await page.reload();
    await expect(status(page, 'Entregado')).toBeVisible();
    await expect(history(page)).toHaveCount(2);
    for (const text of ['$925.00', '$80.00', 'productos y envío al negocio']) {
      await expect(history(page).nth(0)).toContainText(text);
    }
    for (const text of ['$1,010.00', '$65.50', 'envío al repartidor']) {
      await expect(history(page).nth(1)).toContainText(text);
    }
    await expect(page.getByText('El pedido está entregado: solo se puede consultar.')).toBeVisible();

    const stored: unknown = await (await request.get(`/api/orders/${id}`)).json();
    expect(stored).toMatchObject({
      status: 'delivered',
      notes: 'Llamar antes de entregar.',
      items: [
        { name: shampoo, deliveredQuantity: 4 },
        { name: tint, deliveredQuantity: 6 },
        { name: keratin, deliveredQuantity: 2, unitPriceCents: 32_000 },
      ],
      deliveries: [
        { shippingCostCents: 8_000, paymentAgreement: 'business_collects_all' },
        { shippingCostCents: 6_550, paymentAgreement: 'courier_collects_shipping' },
      ],
    });

    await activate(page, page.getByRole('link', { name: 'Volver a pedidos' }));
    await expect(rows(page).filter({ hasText: customer })).toContainText('Entregado');
  });
});
