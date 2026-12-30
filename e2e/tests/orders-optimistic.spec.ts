/**
 * Actualización optimista de «Marcar como listo», contra la API y PostgreSQL reales. Los fallos se
 * provocan solo desde aquí, reteniendo o alterando la petición en el navegador: la aplicación no
 * tiene ningún modo de fallo.
 */
import { expect, test, type APIRequestContext, type Page, type Route } from '@playwright/test';
import { act, createOrder, marker, params, rows, search, statusFilter } from './support.ts';

const run = marker();

const detail = (id: string) => `/pedidos/${id}/editar`;
const markReady = (page: Page) => page.getByRole('button', { name: 'Marcar como listo' });
const preparedHeading = (page: Page) => page.getByRole('heading', { name: 'Entrega preparada' });
const notes = (page: Page) => page.getByLabel('Notas del pedido');
/** La línea de estado de la cabecera. */
const status = (page: Page, label: string) =>
  page.getByRole('heading', { level: 1 }).locator('+ p').getByText(label, { exact: true });
const says = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

const read = async (api: APIRequestContext, id: string) =>
  (await (await api.get(`/api/orders/${id}`)).json()) as Record<string, unknown>;

/** Un pedido con una entrega preparada: en preparación. */
async function preparing(
  api: APIRequestContext,
  customerName: string,
  overrides: Record<string, unknown> = {},
) {
  const order = await createOrder(api, customerName, overrides);
  const local = overrides.fulfillmentMode === 'local_delivery';
  await act(api, order.id, 'prepare_delivery', {
    items: [{ orderItemId: order.items[0]!.id, quantity: 1 }],
    paymentAgreement: local ? 'courier_collects_shipping' : null,
    shippingCostCents: null,
  });
  return order;
}

/** Retiene el PATCH de estado: `route` llega cuando el navegador lo pide, sin haber salido aún. */
async function holdStatus(page: Page, id: string) {
  const held = Promise.withResolvers<Route>();
  await page.route(`**/api/orders/${id}/status`, (route) => held.resolve(route));
  return { route: held.promise };
}

/** Las peticiones de escritura que salen del navegador. */
function writes(page: Page) {
  const sent: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET') sent.push(request.method());
  });
  return sent;
}

const uncertain = (page: Page) =>
  page.getByRole('alert').filter({ hasText: 'No se pudo confirmar el estado.' });
const check = (page: Page) => page.getByRole('button', { name: 'Comprobar estado' });
const release = (page: Page) => page.getByRole('button', { name: 'Continuar sin confirmar' });
const releaseDialog = (page: Page) =>
  page.getByRole('dialog', { name: '¿Continuar gestionando el pedido?' });
const editDelivery = (page: Page) => page.getByRole('button', { name: 'Editar entrega' });
/** La marca de envío sin confirmar de la pestaña. */
const pendingMark = (page: Page, id: string) =>
  page.evaluate((key) => sessionStorage.getItem(key), `encargo:ready:${id}`);

/** Las demás escrituras del pedido están en pausa, también con el teclado. */
async function expectPaused(page: Page) {
  for (const name of ['Confirmar entrega', 'Editar entrega', 'Agregar producto', 'Guardar cambios']) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    await button.focus();
    await page.keyboard.press('Enter');
  }
  // El envío implícito del formulario pasa por el mismo manejador.
  await page.getByLabel('Nombre del cliente').press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Podrás guardar cuando se confirme')).toBeVisible();
}

/** Se ve «Listo» y el guardado sigue en curso, sin éxito anunciado. */
async function expectOptimistic(page: Page) {
  await expect(status(page, 'Listo')).toBeVisible();
  await expect(says(page, 'Guardando estado…')).toBeVisible();
  await expect(page.getByText('Pedido marcado como listo.')).toHaveCount(0);
  await expect(markReady(page)).toHaveCount(0);
  await expect(release(page)).toHaveCount(0);
  await expect(preparedHeading(page)).toBeFocused();
}

test('éxito: se ve «Listo» antes de que la petición llegue al servidor y luego se confirma', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Optimista ${run}`);
  const before = await read(request, order.id);
  await page.goto(detail(order.id));
  await notes(page).fill('Sin guardar.');
  const sent = writes(page);
  const held = await holdStatus(page, order.id);

  await markReady(page).scrollIntoViewIfNeeded();
  const spot = await markReady(page).boundingBox();
  if (!spot) throw new Error('El botón no está a la vista.');
  await markReady(page).click();
  const route = await held.route;
  await expectOptimistic(page);
  // Un segundo clic en el mismo sitio cae en lo que haya ahora: no debe enviar ni abrir nada.
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  expect(route.request().postDataJSON()).toEqual({ status: 'ready' });
  expect(await read(request, order.id)).toEqual(before);

  // Mientras tanto ninguna otra escritura del pedido sale.
  await expectPaused(page);
  await notes(page).press('End');
  await notes(page).pressSequentially(' Y sigo escribiendo.');
  expect(sent).toEqual(['PATCH']);

  await route.continue();
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Editar entrega' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  await expect(notes(page)).toHaveValue('Sin guardar. Y sigo escribiendo.');

  // Cambian el estado y su fecha; cantidades, precios, preparación e historial quedan igual.
  const saved = await read(request, order.id);
  expect(saved).toEqual({ ...before, status: 'ready', updatedAt: saved.updatedAt });
  await page.reload();
  await expect(status(page, 'Listo')).toBeVisible();
  expect(sent).toEqual(['PATCH']);
});

test('rechazo real de la API: deshace, avisa y se recupera con el teclado', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Rechazo ${run}`, { fulfillmentMode: 'local_delivery' });
  const before = await read(request, order.id);
  await page.goto(detail(order.id));
  await notes(page).fill('Sin guardar.');
  const held = await holdStatus(page, order.id);

  await markReady(page).click();
  const route = await held.route;
  await expectOptimistic(page);

  // Solo en esta prueba se cambia el cuerpo que envió la aplicación: de «ready» a
  // «out_for_delivery», un salto que el dominio no admite desde «En preparación». La API real lo
  // rechaza.
  const answered = page.waitForResponse((response) => response.url().endsWith('/status'));
  await route.continue({ postData: JSON.stringify({ status: 'out_for_delivery' }) });
  const response = await answered;
  expect(response.status()).toBe(409);
  expect(await response.json()).toEqual({
    error: { code: 'INVALID_STATUS_CHANGE', message: 'El pedido no puede pasar a ese estado.' },
  });

  await expect(page.getByRole('alert')).toContainText(
    'No se pudo cambiar el estado. El pedido no puede pasar a ese estado.',
  );
  await expect(status(page, 'En preparación')).toBeVisible();
  await expect(preparedHeading(page)).toBeFocused();
  await expect(notes(page)).toHaveValue('Sin guardar.');
  expect(await read(request, order.id)).toEqual(before);

  await page.unroute(`**/api/orders/${order.id}/status`);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Confirmar entrega' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(markReady(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect((await read(request, order.id)).status).toBe('ready');
});

test('respuesta 500 simulada por Playwright: deshace, avisa y permite repetir', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Simulado ${run}`);
  await page.goto(detail(order.id));
  const held = await holdStatus(page, order.id);

  await markReady(page).click();
  const route = await held.route;
  await expectOptimistic(page);
  // No es una caída de PostgreSQL: la petición no llega a la API.
  await route.fulfill({
    status: 500,
    json: { error: { code: 'INTERNAL_ERROR', message: 'Fallo provocado.' } },
  });

  // Un 500 no dice si se guardó: aunque se relea «En preparación», queda en duda.
  await expect(uncertain(page)).toContainText('No sabemos si el servidor guardó «Listo»');
  await expect(status(page, 'En preparación')).toBeVisible();
  expect((await read(request, order.id)).status).toBe('preparing');

  await page.unroute(`**/api/orders/${order.id}/status`);
  await markReady(page).click();
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('respuesta perdida: el servidor sí guardó y se muestra lo que dice al releer', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Perdida ${run}`);
  await page.goto(detail(order.id));
  await page.route(`**/api/orders/${order.id}/status`, async (route) => {
    await route.fetch();
    await route.abort();
  });

  await markReady(page).click();
  await expect(says(page, 'el servidor muestra el pedido como Listo')).toBeVisible();
  await expect(status(page, 'Listo')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect((await read(request, order.id)).status).toBe('ready');
  expect(await pendingMark(page, order.id)).toBeNull();
});

test('respuesta perdida antes de guardar: leer el estado anterior no libera el pedido', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Adelantada ${run}`);
  await page.goto(detail(order.id));
  await notes(page).fill('Sin guardar.');
  const sent = writes(page);
  await page.route(`**/api/orders/${order.id}/status`, (route) => route.abort());

  await markReady(page).click();
  await expect(uncertain(page)).toContainText('la petición podría seguir en camino');
  await expect(status(page, 'En preparación')).toBeVisible();
  await expectPaused(page);
  await check(page).click();
  await expect(uncertain(page)).toContainText('El servidor muestra «En preparación»');
  await expectPaused(page);
  expect(sent).toEqual(['PATCH']);

  // El servidor recibe ahora la petición: la misma, enviada desde la prueba.
  await request.patch(`/api/orders/${order.id}/status`, { data: { status: 'ready' } });
  await check(page).focus();
  await page.keyboard.press('Enter');
  await expect(says(page, 'Estado comprobado: el pedido está en Listo.')).toBeVisible();
  await expect(preparedHeading(page)).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(notes(page)).toHaveValue('Sin guardar.');
  await expect(page.getByRole('button', { name: 'Editar entrega' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  expect(await pendingMark(page, order.id)).toBeNull();
});

test('recarga con el envío pendiente: la pausa sigue y se recupera repitiendo', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Recarga ${run}`);
  await page.goto(detail(order.id));
  // Se retiene y nunca sale: la recarga lo descarta, así que no llega al servidor.
  const held = await holdStatus(page, order.id);
  await markReady(page).click();
  await held.route;
  await expectOptimistic(page);

  await page.reload();
  await expect(uncertain(page)).toBeVisible();
  await expect(status(page, 'En preparación')).toBeVisible();
  expect(await pendingMark(page, order.id)).not.toBeNull();
  const sent = writes(page);
  await expectPaused(page);
  expect(sent).toEqual([]);

  await page.unroute(`**/api/orders/${order.id}/status`);
  await markReady(page).focus();
  await page.keyboard.press('Enter');
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(sent).toEqual(['PATCH']);
  expect(await pendingMark(page, order.id)).toBeNull();
});

test('una respuesta tardía no pisa lo que se leyó después', async ({ page, request }) => {
  const name = `Tardía ${marker()}`;
  const order = await preparing(request, name);
  const row = rows(page).filter({ hasText: name });
  await page.goto(detail(order.id));
  const held = Promise.withResolvers<() => Promise<void>>();
  await page.route(`**/api/orders/${order.id}/status`, async (route) => {
    const response = await route.fetch();
    held.resolve(() => route.fulfill({ response }));
  });
  await markReady(page).click();
  const deliver = await held.promise;

  // Ya se guardó «Listo»; antes de que llegue la respuesta, otra operación lo devuelve.
  await request.patch(`/api/orders/${order.id}/status`, { data: { status: 'preparing' } });
  await page.getByRole('link', { name: 'Volver a pedidos' }).click();
  await expect(page.getByRole('region', { name: 'Resultados' })).toHaveAttribute(
    'aria-busy',
    'false',
  );
  // Las relecturas del detalle fallan: lo que se vea sale de la caché.
  await page.route(`**/api/orders/${order.id}`, (route) => route.abort());
  await deliver();
  await expect(row).toContainText('En preparación');
  await row.getByRole('link', { name }).click();

  await expect(status(page, 'En preparación')).toBeVisible();
  await expect(says(page, 'El pedido cambió después: ahora está en En preparación.')).toBeVisible();
});

test('desde «En reparto», «Marcar como listo» espera la respuesta como cualquier cambio', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Vuelta ${run}`, { fulfillmentMode: 'local_delivery' });
  for (const next of ['ready', 'out_for_delivery']) {
    await request.patch(`/api/orders/${order.id}/status`, { data: { status: next } });
  }
  await page.goto(detail(order.id));
  const held = await holdStatus(page, order.id);
  await markReady(page).click();
  const route = await held.route;

  await expect(markReady(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(status(page, 'En reparto')).toBeVisible();
  await expect(page.getByText('Guardando estado…')).toHaveCount(0);
  expect(await pendingMark(page, order.id)).toBeNull();

  await route.continue();
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
  await expect(status(page, 'Listo')).toBeVisible();
});

test('sin respuesta ni relectura no deja repetir hasta comprobar el estado', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Incierto ${run}`);
  await page.goto(detail(order.id));
  await expect(preparedHeading(page)).toBeVisible();
  const url = `**/api/orders/${order.id}`;
  await page.route(`${url}/status`, (route) => route.abort());
  await page.route(url, (route) => route.abort());

  await markReady(page).click();
  await expect(uncertain(page)).toBeVisible();
  await expect(status(page, 'En preparación')).toBeVisible();
  await check(page).click();
  await expect(uncertain(page)).toContainText('No se pudo leer el pedido.');

  await page.unroute(url);
  await page.unroute(`${url}/status`);
  await check(page).click();
  // La lectura llega, pero muestra el estado anterior: la duda sigue.
  await expect(uncertain(page)).toContainText('El servidor muestra «En preparación»');
  await expectPaused(page);
  await markReady(page).click();
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('continuar sin confirmar: tras comprobar y con confirmación, sin enviar nada', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Continuar ${run}`);
  await page.goto(detail(order.id));
  await notes(page).fill('Sin guardar.');
  await page.evaluate(() => sessionStorage.setItem('encargo:ready:otro-pedido', ''));
  const sent = writes(page);
  const url = `**/api/orders/${order.id}`;
  await page.route(`${url}/status`, (route) => route.abort());
  await markReady(page).click();
  await expect(uncertain(page)).toBeVisible();
  await expect(release(page)).toHaveCount(0);

  // Sin conexión, comprobar no ofrece nada.
  await page.route(url, (route) => route.abort());
  await check(page).click();
  await expect(uncertain(page)).toContainText('No se pudo leer el pedido.');
  await expect(release(page)).toHaveCount(0);

  await page.unroute(url);
  await check(page).click();
  await expect(uncertain(page)).toContainText('El servidor muestra «En preparación»');

  // Cancelar, con Escape o con su botón, conserva la pausa y devuelve el foco.
  await release(page).focus();
  await page.keyboard.press('Enter');
  const cancel = releaseDialog(page).getByRole('button', { name: 'Cancelar' });
  await expect(cancel).toBeFocused();
  await expect(releaseDialog(page)).toContainText('todavía la esté procesando');
  await page.keyboard.press('Escape');
  await expect(releaseDialog(page)).toHaveCount(0);
  await expect(release(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await cancel.click();
  await expect(release(page)).toBeFocused();
  await expectPaused(page);
  expect(await pendingMark(page, order.id)).not.toBeNull();

  await page.keyboard.press('Escape');
  await release(page).click();
  await releaseDialog(page).getByRole('button', { name: 'Continuar' }).focus();
  await page.keyboard.press('Enter');
  await expect(releaseDialog(page)).toHaveCount(0);
  await expect(says(page, 'Puedes seguir gestionando el pedido.')).toBeVisible();
  await expect(preparedHeading(page)).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(editDelivery(page)).toHaveAttribute('aria-disabled', 'false');
  await expect(status(page, 'En preparación')).toBeVisible();
  await expect(notes(page)).toHaveValue('Sin guardar.');
  expect(await pendingMark(page, order.id)).toBeNull();
  expect(await pendingMark(page, 'otro-pedido')).toBe('');
  // Solo salió el envío original.
  expect(sent).toEqual(['PATCH']);

  await page.unroute(`${url}/status`);
  await markReady(page).click();
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
});

test('sin poder repetir «Listo», continuar devuelve el pedido a sus acciones', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Atascado ${run}`);
  await page.goto(detail(order.id));
  await page.route(`**/api/orders/${order.id}/status`, (route) => route.abort());
  await markReady(page).click();
  await expect(uncertain(page)).toBeVisible();

  // Desde fuera se descarta la preparación: ya no hay «Marcar como listo» que repetir.
  const stored = (await read(request, order.id)) as { deliveries: { id: string }[] };
  await act(request, order.id, 'discard_prepared_delivery', {
    deliveryId: stored.deliveries[0]!.id,
  });
  await check(page).click();
  await expect(uncertain(page)).toContainText('Ahora no se puede repetir.');
  await expect(markReady(page)).toHaveCount(0);
  const prepare = page.getByRole('button', { name: 'Preparar entrega' });
  await expect(prepare).toHaveAttribute('aria-disabled', 'true');

  // La pausa y la recuperación siguen ahí tras recargar, pero piden comprobar de nuevo.
  await page.reload();
  await expect(uncertain(page)).toBeVisible();
  await expect(release(page)).toHaveCount(0);
  await check(page).click();
  await release(page).click();
  await releaseDialog(page).getByRole('button', { name: 'Continuar' }).click();

  await expect(page.getByRole('heading', { name: 'Entregas', exact: true })).toBeFocused();
  await expect(prepare).toHaveAttribute('aria-disabled', 'false');
  await prepare.click();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('lo que otra persona cambió mientras se guardaba no se pisa al deshacer', async ({
  page,
  request,
}) => {
  const order = await preparing(request, `Ajeno ${run}`);
  await page.goto(detail(order.id));
  const held = await holdStatus(page, order.id);
  await markReady(page).click();
  const route = await held.route;
  await expectOptimistic(page);

  // Desde fuera se descarta la preparación: cuando llegue el PATCH ya no será válido.
  const stored = (await read(request, order.id)) as { deliveries: { id: string }[] };
  await act(request, order.id, 'discard_prepared_delivery', {
    deliveryId: stored.deliveries[0]!.id,
  });
  // La petición sale tal como la escribió la aplicación: el rechazo es del dominio real.
  const answered = page.waitForResponse((response) => response.url().endsWith('/status'));
  await route.continue();
  expect((await answered).status()).toBe(409);

  await expect(page.getByRole('alert')).toContainText('No se pudo cambiar el estado.');
  await expect(status(page, 'Pendiente')).toBeVisible();
  await expect(preparedHeading(page)).toHaveCount(0);
  // El aviso no dependía de la preparación, y el foco no se pierde con ella.
  await expect(page.getByRole('heading', { name: 'Entregas', exact: true })).toBeFocused();
});

test('el listado no contradice sus filtros mientras guarda y se reconcilia al terminar', async ({
  page,
  request,
}) => {
  const name = `Listado ${marker()}`;
  const order = await preparing(request, name);
  const note = says(page, 'Guardando el estado de un pedido');
  const row = rows(page).filter({ hasText: name });

  // Las dos vistas quedan en caché antes de entrar al detalle.
  await page.goto(`/pedidos?q=${encodeURIComponent(name)}`);
  await statusFilter(page).selectOption({ label: 'En preparación' });
  await expect(row).toContainText('En preparación');
  await statusFilter(page).selectOption({ index: 0 });
  await row.getByRole('link', { name }).click();

  const held = await holdStatus(page, order.id);
  await markReady(page).click();
  const route = await held.route;
  await page.getByRole('link', { name: 'Volver a pedidos' }).click();

  // Sin filtro de estado, la fila ya dice «Listo», también después de volver a leer.
  await expect(row).toContainText('Listo');
  await expect(note).toBeVisible();
  await expect(page.getByRole('region', { name: 'Resultados' })).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await expect(row).toContainText('Listo');

  // Con filtro, se enseña lo último confirmado y se avisa: ni filas ni totales supuestos.
  await statusFilter(page).selectOption({ label: 'En preparación' });
  await expect(note).toContainText('La lista se actualizará al terminar.');
  await expect(row).toContainText('En preparación');
  await expect(row).not.toContainText('Listo');
  await statusFilter(page).selectOption({ label: 'Listo' });
  await expect(page.getByRole('heading', { name: 'Sin coincidencias' })).toBeVisible();
  await page.goBack();
  expect(params(page)).toEqual({ q: name, status: 'preparing' });
  await expect(search(page)).toHaveValue(name);

  // Al volver al detalle el guardado sigue a la vista.
  await row.getByRole('link', { name }).click();
  await expect(status(page, 'Listo')).toBeVisible();
  await expect(says(page, 'Guardando estado…')).toBeVisible();

  await route.continue();
  await expect(says(page, 'Pedido marcado como listo.')).toBeVisible();
  await page.getByRole('link', { name: 'Volver a pedidos' }).click();
  await expect(page.getByRole('heading', { name: 'Sin coincidencias' })).toBeVisible();
  await expect(note).toHaveCount(0);
  await statusFilter(page).selectOption({ label: 'Listo' });
  await expect(row).toContainText('Listo');
});

test('en una página filtrada no inventa filas ni totales y al terminar manda el servidor', async ({
  page,
  request,
}) => {
  const name = `Paginado ${marker()}`;
  const first = await preparing(request, `${name} 00`);
  for (let index = 1; index <= 10; index += 1) {
    await preparing(request, `${name} ${String(index).padStart(2, '0')}`);
  }
  const query = { q: name, status: 'preparing', page: '2' };
  await page.goto(`/pedidos?${new URLSearchParams(query)}`);
  await expect(page.getByText('Mostrando 11–11 de 11 pedidos')).toBeVisible();
  await rows(page).getByRole('link', { name: `${name} 00` }).click();

  const held = await holdStatus(page, first.id);
  await markReady(page).click();
  const route = await held.route;
  await page.getByRole('link', { name: 'Volver a pedidos' }).click();
  expect(params(page)).toEqual(query);
  await expect(page.getByText('Mostrando 11–11 de 11 pedidos')).toBeVisible();
  await expect(rows(page)).toContainText(['En preparación']);

  await route.continue();
  await expect(page.getByRole('heading', { name: 'La página 2 no existe' })).toBeVisible();
  await expect(page.getByText('Hay 10 pedidos en 1 página')).toBeVisible();
});
