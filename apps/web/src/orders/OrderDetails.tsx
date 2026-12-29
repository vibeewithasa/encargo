/** Lo que hay en un pedido registrado: productos, importes y entregas. Las entregas solo se leen. */
import {
  DELIVERY_PREFERENCE_LABELS,
  FULFILLMENT_MODE_LABELS,
  PAYMENT_AGREEMENT_LABELS,
  type OrderView,
} from '@encargo/shared';
import { Section } from './form/GeneralFields.tsx';
import { formatDay, formatMoney, formatTime, summarizeShipping } from './format.ts';
import { ProductList } from './products/ProductList.tsx';
import { Summary } from './Summary.tsx';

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

export function OrderDetails({
  order,
  closed,
  unsaved,
}: {
  order: OrderView;
  closed: boolean;
  unsaved: boolean;
}) {
  const shipping = summarizeShipping(order);
  return (
    <div className="panel divide-line divide-y">
      <ProductList order={order} closed={closed} unsaved={unsaved} />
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
