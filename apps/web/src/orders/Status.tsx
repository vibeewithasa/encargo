import { ORDER_STATUS_LABELS, type OrderStatus } from '@encargo/shared';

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

export function Status({ status }: { status: OrderStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg bg-[color-mix(in_srgb,currentColor_11%,transparent)] px-2 py-1 text-xs leading-tight font-semibold ${STATUS_TONES[status]}`}
    >
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      {ORDER_STATUS_LABELS[status]}
    </span>
  );
}
