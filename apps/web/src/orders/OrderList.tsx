/** El mismo pedido como fila (escritorio) o como tarjeta (móvil y tableta). */
import {
  FULFILLMENT_MODE_LABELS,
  ORDER_STATUS_LABELS,
  type OrderStatus,
  type OrderView,
} from '@encargo/shared';
import { Icon } from '../ui/Icon.tsx';
import {
  formatDay,
  formatPhone,
  formatTime,
  previewItems,
  summarizeProducts,
  summarizeShipping,
} from './format.ts';
import { CARD, CARD_FOOTER, CARD_GRID, CELL, TableFrame } from './layout.tsx';

interface Props {
  orders: OrderView[];
  search: string | undefined;
}

const STATUS_TONES: Record<OrderStatus, string> = {
  pending: 'text-tone-pending',
  to_order: 'text-tone-order',
  preparing: 'text-tone-info',
  ready: 'text-tone-success',
  out_for_delivery: 'text-tone-accent',
  partially_delivered: 'text-tone-accent',
  delivered: 'text-tone-neutral',
  cancelled: 'text-tone-danger',
};

function Status({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg bg-[color-mix(in_srgb,currentColor_11%,transparent)] px-2 py-1 text-xs leading-tight font-semibold ${STATUS_TONES[status]}`}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      {ORDER_STATUS_LABELS[status]}
    </span>
  );
}

function Customer({ order }: { order: OrderView }) {
  return (
    <>
      <span className="block font-semibold wrap-anywhere">{order.customerName}</span>
      <span className="text-muted block text-[0.8125rem] font-normal whitespace-nowrap tabular-nums">
        {formatPhone(order.customerPhone)}
      </span>
    </>
  );
}

function OrderDate({ order }: { order: OrderView }) {
  return (
    <time dateTime={order.createdAt} className="block whitespace-nowrap tabular-nums">
      {formatDay(order.createdAt)}
      <span className="text-muted block text-[0.8125rem]">{formatTime(order.createdAt)}</span>
    </time>
  );
}

function Fulfillment({ order }: { order: OrderView }) {
  return (
    <span className="flex items-center gap-1.5">
      <Icon
        name={order.fulfillmentMode === 'store_pickup' ? 'store' : 'truck'}
        className="text-muted size-4"
      />
      {FULFILLMENT_MODE_LABELS[order.fulfillmentMode]}
    </span>
  );
}

function Products({ order, search }: { order: OrderView; search: string | undefined }) {
  const { shown, hidden } = previewItems(order, search);
  return (
    <ul className="space-y-0.5">
      {shown.map((item) => (
        <li key={item.id} className="wrap-anywhere">
          {item.name}{' '}
          <span className="text-muted whitespace-nowrap tabular-nums">
            × {item.requestedQuantity}
          </span>
        </li>
      ))}
      {hidden > 0 && (
        <li className="text-muted text-[0.8125rem]">
          + {hidden} {hidden === 1 ? 'producto más' : 'productos más'}
        </li>
      )}
    </ul>
  );
}

function Amounts({ order }: { order: OrderView }) {
  const { amount, missing, warning, note } = summarizeProducts(order);
  const shipping = summarizeShipping(order);
  return (
    <>
      {amount === null ? (
        <span
          className={`block font-medium ${order.totals.hasUnknownPrices ? 'text-tone-pending' : 'text-muted'}`}
        >
          {missing}
        </span>
      ) : (
        // Lo histórico no se cobra: se ve, pero sin el peso de un importe vigente.
        <span
          className={`block tabular-nums ${order.totals.historicalOnly ? 'text-muted' : 'text-[0.9375rem] font-bold'}`}
        >
          {amount}
        </span>
      )}
      {warning && <span className="text-tone-pending block text-xs">{warning}</span>}
      {note && <span className="text-muted block text-xs">{note}</span>}
      {shipping && <span className="text-muted mt-1 block text-xs">{shipping}</span>}
    </>
  );
}

function OrderTable({ orders, search }: Props) {
  return (
    <TableFrame>
      {orders.map((order) => (
        <tr key={order.id} className="align-top">
          <th scope="row" className={`${CELL} text-left`}>
            <Customer order={order} />
          </th>
          <td className={CELL}>
            <OrderDate order={order} />
          </td>
          <td className={CELL}>
            <Products order={order} search={search} />
          </td>
          <td className={CELL}>
            <Fulfillment order={order} />
          </td>
          <td className={CELL}>
            <Status status={order.status} />
          </td>
          <td className={`${CELL} text-right`}>
            <Amounts order={order} />
          </td>
        </tr>
      ))}
    </TableFrame>
  );
}

function OrderCards({ orders, search }: Props) {
  return (
    <ul aria-label="Pedidos" className={CARD_GRID}>
      {orders.map((order) => (
        <li key={order.id} className={CARD}>
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 text-base">
              <Customer order={order} />
            </h2>
            <Status status={order.status} />
          </div>
          <Products order={order} search={search} />
          <div className={CARD_FOOTER}>
            <div className="flex flex-col gap-1">
              <Fulfillment order={order} />
              <time
                dateTime={order.createdAt}
                className="text-muted text-[0.8125rem] whitespace-nowrap tabular-nums"
              >
                {formatDay(order.createdAt)}, {formatTime(order.createdAt)}
              </time>
            </div>
            <div className="text-right">
              <span className="text-muted block text-xs">Subtotal</span>
              <Amounts order={order} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function OrderList(props: Props) {
  return (
    <div className="motion-fade">
      <OrderTable {...props} />
      <OrderCards {...props} />
    </div>
  );
}
