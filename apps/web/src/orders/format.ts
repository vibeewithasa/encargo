/** Presentación de los datos del pedido. Los importes no se recalculan: vienen de la API. */
import type { OrderView } from '@encargo/shared';

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const day = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' });
const time = new Intl.DateTimeFormat('es-MX', { timeStyle: 'short' });
const calendarDay = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeZone: 'UTC' });

export const formatMoney = (cents: number) => money.format(cents / 100);
export const formatDay = (timestamp: string) => day.format(new Date(timestamp));
export const formatTime = (timestamp: string) => time.format(new Date(timestamp));
export const formatPhone = (phone: string) =>
  `${phone.slice(0, 3)} ${phone.slice(3, 6)} ${phone.slice(6)}`;

const units = (quantity: number) => `${quantity} ${quantity === 1 ? 'unidad' : 'unidades'}`;

/** Una fecha sin hora (`AAAA-MM-DD`) es un día del calendario: no se mueve con la zona horaria. */
export const formatDate = (date: string) => calendarDay.format(new Date(date));

/** El día de hoy en la zona de quien mira, como `AAAA-MM-DD`. */
export function localDate(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * Aviso de pantalla, no una regla del pedido: la fecha estimada ya pasó y todavía hay unidades sin
 * llegar (por confirmar o encargadas).
 */
export const isOverdue = (
  item: Pick<
    OrderView['items'][number],
    'expectedArrivalDate' | 'pendingQuantity' | 'orderedQuantity'
  >,
  today: string,
) =>
  item.expectedArrivalDate !== null &&
  item.expectedArrivalDate < today &&
  item.pendingQuantity + item.orderedQuantity > 0;

/** Lo que hace falta para resumir importes: sirve igual un pedido guardado que uno sin guardar. */
export interface ProductAmounts {
  items: readonly Pick<OrderView['items'][number], 'confirmedQuantity' | 'pendingQuantity'>[];
  totals: Pick<
    OrderView['totals'],
    'knownSubtotalCents' | 'unpricedQuantity' | 'hasUnknownPrices' | 'historicalOnly'
  >;
}

/**
 * Subtotal de productos. `amount` es `null` cuando no hay ningún importe que mostrar, y `warning`
 * avisa de que el que se muestra está incompleto.
 */
export function summarizeProducts({ items, totals }: ProductAmounts) {
  const confirmed = items.reduce((sum, item) => sum + item.confirmedQuantity, 0);
  const pending = items.reduce((sum, item) => sum + item.pendingQuantity, 0);
  const priced = confirmed - totals.unpricedQuantity;

  let missing = '';
  let warning = '';
  if (confirmed === 0) missing = 'Sin unidades confirmadas';
  else if (priced === 0) missing = 'Precio por definir';
  else if (totals.hasUnknownPrices) {
    warning = `Incompleto: ${units(totals.unpricedQuantity)} sin precio`;
  }

  let note = '';
  if (totals.historicalOnly) note = 'Registro histórico: no se cobra';
  else if (pending > 0) note = `${units(pending)} por confirmar, sin sumar`;

  const amount = missing ? null : formatMoney(totals.knownSubtotalCents);
  return { amount, missing, warning, note };
}

/** Envío de las entregas completadas, siempre aparte del subtotal. `null` si aún no hay ninguna. */
export function summarizeShipping({ fulfillmentMode, deliveries, totals }: OrderView) {
  if (fulfillmentMode !== 'local_delivery') return null;
  const completed = deliveries.filter((delivery) => delivery.deliveredAt !== null).length;
  if (completed === 0) return null;

  const { knownShippingCostCents, unknownShippingCount } = totals;
  if (unknownShippingCount === completed) return 'Envío sin importe registrado';
  const known = `Envío ${formatMoney(knownShippingCostCents)}`;
  return unknownShippingCount === 0 ? known : `${known} + ${unknownShippingCount} sin importe`;
}

/** Los productos que explican una búsqueda van primero; como mucho se muestran `limit`. */
export function previewItems({ items }: OrderView, search: string | undefined, limit = 2) {
  const needle = search?.toLocaleLowerCase('es-MX');
  const matches = (name: string) =>
    needle !== undefined && name.toLocaleLowerCase('es-MX').includes(needle);
  const sorted = items.toSorted((a, b) => Number(matches(b.name)) - Number(matches(a.name)));
  return { shown: sorted.slice(0, limit), hidden: Math.max(items.length - limit, 0) };
}
