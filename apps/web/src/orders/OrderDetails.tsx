/** Lo que hay en un pedido registrado. Solo se lee: sus acciones llegan en fases siguientes. */
import {
  DELIVERY_PREFERENCE_LABELS,
  FULFILLMENT_MODE_LABELS,
  PAYMENT_AGREEMENT_LABELS,
  type OrderView,
} from '@encargo/shared';
import { Section } from './form/GeneralFields.tsx';
import { formatDate, formatDay, formatMoney, formatTime, summarizeShipping } from './format.ts';
import { Summary } from './Summary.tsx';

const QUANTITIES = [
  { key: 'availableQuantity', label: 'Disponibles' },
  { key: 'pendingQuantity', label: 'Por confirmar' },
  { key: 'orderedQuantity', label: 'Encargadas' },
  { key: 'deliveredQuantity', label: 'Entregadas' },
  { key: 'rejectedQuantity', label: 'Rechazadas' },
] as const;

function Products({ order }: { order: OrderView }) {
  return (
    <Section title="Productos">
      <ul aria-label="Productos del pedido" className="divide-line divide-y">
        {order.items.map((item) => (
          <li key={item.id} className="space-y-1.5 py-3 text-sm first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-semibold wrap-anywhere">
                {item.name}{' '}
                <span className="text-muted font-normal whitespace-nowrap tabular-nums">
                  × {item.requestedQuantity}
                </span>
              </span>
              <span
                className={`shrink-0 tabular-nums ${item.unitPriceCents === null ? 'text-tone-pending' : ''}`}
              >
                {item.unitPriceCents === null
                  ? 'Precio por definir'
                  : `${formatMoney(item.unitPriceCents)} c/u`}
              </span>
            </div>
            <p className="text-muted flex flex-wrap gap-x-3 tabular-nums">
              {QUANTITIES.filter(({ key }) => item[key] > 0).map(({ key, label }) => (
                <span key={key}>
                  {label}: {item[key]}
                </span>
              ))}
              {item.expectedArrivalDate && (
                <span>Llegada estimada: {formatDate(item.expectedArrivalDate)}</span>
              )}
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Deliveries({ order }: { order: OrderView }) {
  const names = new Map(order.items.map((item) => [item.id, item.name]));
  const local = order.fulfillmentMode === 'local_delivery';
  return (
    <Section title="Entregas">
      <ul aria-label="Entregas del pedido" className="divide-line divide-y">
        {order.deliveries.map((delivery) => (
          <li key={delivery.id} className="space-y-1 py-3 text-sm first:pt-0 last:pb-0">
            <p className="font-semibold">
              {delivery.deliveredAt === null
                ? 'En preparación'
                : `Entregada el ${formatDay(delivery.deliveredAt)}, ${formatTime(delivery.deliveredAt)}`}
            </p>
            <ul>
              {delivery.items.map((line) => (
                <li key={line.orderItemId} className="wrap-anywhere">
                  {names.get(line.orderItemId)}{' '}
                  <span className="text-muted tabular-nums">× {line.quantity}</span>
                </li>
              ))}
            </ul>
            {local && (
              <div className="text-muted">
                {delivery.deliveryAddress && (
                  <p className="wrap-anywhere">{delivery.deliveryAddress}</p>
                )}
                <p>
                  {delivery.shippingCostCents === null
                    ? 'Envío sin importe'
                    : `Envío ${formatMoney(delivery.shippingCostCents)}`}
                </p>
                {delivery.paymentAgreement && (
                  <p>{PAYMENT_AGREEMENT_LABELS[delivery.paymentAgreement]}</p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function OrderDetails({ order }: { order: OrderView }) {
  const shipping = summarizeShipping(order);
  return (
    <div className="panel divide-line divide-y">
      <Products order={order} />
      <Section title="Resumen">
        <Summary order={order} />
        {shipping && <p className="text-muted text-sm">{shipping}, aparte del subtotal.</p>}
      </Section>
      {order.deliveries.length > 0 && <Deliveries order={order} />}
    </div>
  );
}

/** Datos generales de un pedido cerrado: se consultan, no se editan. */
export function GeneralData({ order }: { order: OrderView }) {
  const data = [
    ['Modalidad', FULFILLMENT_MODE_LABELS[order.fulfillmentMode]],
    ['Preferencia', DELIVERY_PREFERENCE_LABELS[order.deliveryPreference]],
    ['Dirección de entrega', order.deliveryAddress],
    ['Notas', order.notes],
  ] as const;
  return (
    <div className="panel">
      <Section title="Datos del pedido">
        <p className="text-muted text-sm">
          El pedido está {order.status === 'cancelled' ? 'cancelado' : 'entregado'}: solo se puede
          consultar.
        </p>
        <dl className="space-y-3 text-sm">
          {data.map(([label, value]) =>
            value ? (
              <div key={label}>
                <dt className="text-muted text-xs font-semibold">{label}</dt>
                <dd className="wrap-anywhere whitespace-pre-line">{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
      </Section>
    </div>
  );
}
