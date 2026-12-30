/** Lo que lleva una entrega: productos, su importe y, en el reparto, sus condiciones propias. */
import {
  calculateTotals,
  PAYMENT_AGREEMENT_LABELS,
  type Delivery,
  type OrderView,
} from '@encargo/shared';
import { formatMoney } from '../format.ts';

/** El mismo cálculo que el subtotal del pedido, sobre las unidades de esta entrega. */
function productsAmount(order: OrderView, delivery: Delivery) {
  const { knownSubtotalCents, unpricedQuantity } = calculateTotals(
    delivery.items.flatMap(({ orderItemId, quantity }) =>
      order.items
        .filter((item) => item.id === orderItemId)
        .map((item) => ({
          ...item,
          requestedQuantity: quantity,
          pendingQuantity: 0,
          rejectedQuantity: 0,
        })),
    ),
  );
  const units = delivery.items.reduce((sum, line) => sum + line.quantity, 0);
  if (unpricedQuantity === units) return 'Precio por definir';
  const known = formatMoney(knownSubtotalCents);
  return unpricedQuantity === 0 ? known : `${known} + ${unpricedQuantity} sin precio`;
}

export function DeliveryContent({ order, delivery }: { order: OrderView; delivery: Delivery }) {
  const names = new Map(order.items.map((item) => [item.id, item.name]));
  const { shippingCostCents: cost, paymentAgreement, deliveryAddress } = delivery;
  const data: [string, string][] = [['Productos', productsAmount(order, delivery)]];
  if (order.fulfillmentMode === 'local_delivery') {
    data.push(
      ['Envío', cost === null ? 'Sin importe' : formatMoney(cost)],
      [
        'Acuerdo de pago',
        paymentAgreement ? PAYMENT_AGREEMENT_LABELS[paymentAgreement] : 'Por definir',
      ],
      ['Dirección', deliveryAddress ?? 'Por definir'],
    );
  }

  return (
    <div className="space-y-2">
      <ul>
        {delivery.items.map((line) => (
          <li key={line.orderItemId} className="wrap-anywhere">
            {names.get(line.orderItemId)}{' '}
            <span className="text-muted tabular-nums">× {line.quantity}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
        {data.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="wrap-anywhere tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
