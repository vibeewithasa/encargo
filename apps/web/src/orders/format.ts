/** Presentación de los datos del pedido. Los importes no se recalculan: vienen de la API. */
import type { OrderView } from '@encargo/shared';

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const day = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium' });
const time = new Intl.DateTimeFormat('es-MX', { timeStyle: 'short' });

export const formatMoney = (cents: number) => money.format(cents / 100);
export const formatDay = (timestamp: string) => day.format(new Date(timestamp));
export const formatTime = (timestamp: string) => time.format(new Date(timestamp));
export const formatPhone = (phone: string) =>
  `${phone.slice(0, 3)} ${phone.slice(3, 6)} ${phone.slice(6)}`;

const units = (quantity: number) => `${quantity} ${quantity === 1 ? 'unidad' : 'unidades'}`;

/** Subtotal de productos. `amount` es `null` cuando no hay ningún importe que mostrar. */
export function summarizeProducts({ items, totals }: OrderView) {
  const confirmed = items.reduce((sum, item) => sum + item.confirmedQuantity, 0);
  const pending = items.reduce((sum, item) => sum + item.pendingQuantity, 0);
  const priced = confirmed - totals.unpricedQuantity;
  const notes: string[] = [];

  let missing = '';
  if (confirmed === 0) missing = 'Sin unidades confirmadas';
  else if (priced === 0) missing = 'Precio por definir';
  else if (totals.hasUnknownPrices) {
    notes.push(`Incompleto: ${units(totals.unpricedQuantity)} sin precio`);
  }

  if (totals.historicalOnly) notes.push('Registro histórico: no se cobra');
  else if (pending > 0) notes.push(`${units(pending)} por confirmar, sin sumar`);

  return { amount: missing ? null : formatMoney(totals.knownSubtotalCents), missing, notes };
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
