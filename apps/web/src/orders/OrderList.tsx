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

interface Props {
  orders: OrderView[];
  search: string | undefined;
}

const STATUS_TONES: Record<OrderStatus, string> = {
  pending: 'text-tone-warning',
  to_order: 'text-tone-warning',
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
      className={`inline-block rounded-md bg-[color-mix(in_srgb,currentColor_11%,transparent)] px-2.5 py-0.5 text-xs font-semibold ${STATUS_TONES[status]}`}
    >
      {ORDER_STATUS_LABELS[status]}
    </span>
  );
}

function Customer({ order }: { order: OrderView }) {
  return (
    <>
      <span className="block font-semibold wrap-anywhere">{order.customerName}</span>
      <span className="text-muted block font-normal whitespace-nowrap tabular-nums">
        {formatPhone(order.customerPhone)}
      </span>
    </>
  );
}

function OrderDate({ order }: { order: OrderView }) {
  return (
    <time dateTime={order.createdAt} className="block whitespace-nowrap">
      {formatDay(order.createdAt)}
      <span className="text-muted block">{formatTime(order.createdAt)}</span>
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
    <ul>
      {shown.map((item) => (
        <li key={item.id} className="wrap-anywhere">
          {item.name} <span className="text-muted whitespace-nowrap">× {item.requestedQuantity}</span>
        </li>
      ))}
      {hidden > 0 && (
        <li className="text-muted">
          + {hidden} {hidden === 1 ? 'producto más' : 'productos más'}
        </li>
      )}
    </ul>
  );
}

function Amounts({ order }: { order: OrderView }) {
  const { amount, missing, notes } = summarizeProducts(order);
  const shipping = summarizeShipping(order);
  return (
    <>
      {amount === null ? (
        <span className="text-muted block italic">{missing}</span>
      ) : (
        <span className="block font-semibold tabular-nums">{amount}</span>
      )}
      {notes.map((note) => (
        <span key={note} className="text-muted block text-xs">
          {note}
        </span>
      ))}
      {shipping && <span className="text-muted mt-1 block text-xs">{shipping}</span>}
    </>
  );
}

function OrderTable({ orders, search }: Props) {
  const header = 'px-4 py-3 text-left font-medium';
  return (
    <div className="panel hidden overflow-hidden lg:block">
      <table className="w-full table-fixed text-sm">
        <caption className="sr-only">Pedidos, del más reciente al más antiguo</caption>
        <thead className="bg-surface-muted text-muted">
          <tr>
            <th scope="col" className={`${header} w-[19%]`}>
              Cliente
            </th>
            <th scope="col" className={`${header} w-[12%]`}>
              Fecha
            </th>
            <th scope="col" className={header}>
              Productos
            </th>
            <th scope="col" className={`${header} w-[16%]`}>
              Entrega
            </th>
            <th scope="col" className={`${header} w-[14%]`}>
              Estado
            </th>
            <th scope="col" className={`${header} w-[17%] text-right`}>
              Productos (MXN)
            </th>
          </tr>
        </thead>
        <tbody className="divide-line divide-y">
          {orders.map((order) => (
            <tr key={order.id} className="align-top">
              <th scope="row" className="px-4 py-3 text-left">
                <Customer order={order} />
              </th>
              <td className="px-4 py-3">
                <OrderDate order={order} />
              </td>
              <td className="px-4 py-3">
                <Products order={order} search={search} />
              </td>
              <td className="px-4 py-3">
                <Fulfillment order={order} />
              </td>
              <td className="px-4 py-3">
                <Status status={order.status} />
              </td>
              <td className="px-4 py-3 text-right">
                <Amounts order={order} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OrderCards({ orders, search }: Props) {
  return (
    <ul aria-label="Pedidos" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden">
      {orders.map((order) => (
        <li key={order.id} className="panel flex flex-col gap-3 p-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 text-base">
              <Customer order={order} />
            </h2>
            <Status status={order.status} />
          </div>
          <Products order={order} search={search} />
          <div className="border-line mt-auto flex items-end justify-between gap-3 border-t pt-3">
            <div className="flex flex-col gap-1">
              <Fulfillment order={order} />
              <time dateTime={order.createdAt} className="text-muted whitespace-nowrap">
                {formatDay(order.createdAt)}, {formatTime(order.createdAt)}
              </time>
            </div>
            <div className="text-right">
              <span className="sr-only">Productos: </span>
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
    <>
      <OrderTable {...props} />
      <OrderCards {...props} />
    </>
  );
}
