/** Lo que hay en un pedido registrado: productos, importes y entregas. */
import {
  DELIVERY_PREFERENCE_LABELS,
  FULFILLMENT_MODE_LABELS,
  type OrderView,
} from '@encargo/shared';
import { DeliveriesSection } from './deliveries/DeliveriesSection.tsx';
import { Section } from './form/GeneralFields.tsx';
import { summarizeShipping } from './format.ts';
import { ProductList } from './products/ProductList.tsx';
import { Summary } from './Summary.tsx';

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
      <DeliveriesSection order={order} closed={closed} unsaved={unsaved} />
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
