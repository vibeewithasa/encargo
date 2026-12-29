/** Datos ficticios creados a través de la API real. */
import { randomBytes, randomInt } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** Marca única para aislar los datos de una prueba; empieza en letra para no parecer un teléfono. */
export const marker = () => `zz${randomBytes(3).toString('hex')}`;
export const phone = () => `8${randomInt(100_000_000, 1_000_000_000)}`;

export const item = (name: string, available = 1, price: number | null = 10_000) => ({
  name,
  requestedQuantity: Math.max(available, 1),
  availableQuantity: available,
  unitPriceCents: price,
  expectedArrivalDate: null,
});

interface Created {
  id: string;
  items: { id: string }[];
  deliveries: { id: string; deliveredAt: string | null }[];
}

export async function createOrder(
  api: APIRequestContext,
  customerName: string,
  overrides: Record<string, unknown> = {},
): Promise<Created> {
  const local = overrides.fulfillmentMode === 'local_delivery';
  const response = await api.post('/api/orders', {
    data: {
      customerName,
      customerPhone: phone(),
      fulfillmentMode: 'store_pickup',
      deliveryPreference: 'partial',
      deliveryAddress: local ? 'Calle Ficticia 123' : null,
      notes: null,
      items: [item('Champú ficticio')],
      ...overrides,
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()) as Created;
}

export async function act(api: APIRequestContext, orderId: string, type: string, input: unknown) {
  const response = await api.post(`/api/orders/${orderId}/actions`, { data: { type, input } });
  expect(response.status()).toBe(200);
  return (await response.json()) as Created;
}

/** Filas de la tabla de escritorio, sin el encabezado. */
export const rows = (page: Page) => page.getByRole('table').locator('tbody').getByRole('row');

export const search = (page: Page) => page.getByRole('searchbox', { name: 'Buscar' });
export const statusFilter = (page: Page) => page.getByRole('combobox', { name: 'Estado' });
export const modeFilter = (page: Page) => page.getByRole('combobox', { name: 'Modalidad' });

export const params = (page: Page) =>
  Object.fromEntries(new URL(page.url()).searchParams.entries());
