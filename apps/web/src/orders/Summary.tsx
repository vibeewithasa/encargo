/** Resumen económico: lo confirmado, lo que no tiene precio y lo que falta por confirmar. */
import { summarizeProducts, type ProductAmounts } from './format.ts';

export function Summary({ order }: { order: ProductAmounts }) {
  const { amount, missing } = summarizeProducts(order);
  const sum = (key: 'confirmedQuantity' | 'pendingQuantity') =>
    order.items.reduce((total, item) => total + item[key], 0);
  const { historicalOnly, unpricedQuantity } = order.totals;

  return (
    <div className="text-sm">
      <dl className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="font-semibold">Subtotal confirmado</dt>
          <dd
            className={
              amount === null
                ? 'text-muted text-right'
                : `tabular-nums ${historicalOnly ? 'text-muted' : 'text-lg font-bold'}`
            }
          >
            {amount ?? missing}
          </dd>
        </div>
        {[
          { label: 'Unidades confirmadas', value: sum('confirmedQuantity'), tone: '' },
          { label: 'Unidades sin precio', value: unpricedQuantity, tone: 'text-tone-pending' },
          { label: 'Unidades por confirmar', value: sum('pendingQuantity'), tone: '' },
        ].map(({ label, value, tone }) => (
          <div key={label} className="flex justify-between gap-3">
            <dt className="text-muted">{label}</dt>
            <dd className={`tabular-nums ${value > 0 ? tone : ''}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted mt-3 text-xs">
        {historicalOnly
          ? 'Registro histórico: no se cobra.'
          : 'El subtotal no incluye lo que falta por confirmar, lo que no tiene precio ni el envío.'}
      </p>
    </div>
  );
}
