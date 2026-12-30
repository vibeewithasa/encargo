/**
 * Lo que se escribe al preparar o corregir una entrega y su conversión a la acción del contrato.
 * Como en `values.ts`, aquí no se valida nada: decide el esquema compartido.
 */
import {
  prepareDeliverySchema,
  updateDeliverySchema,
  type Delivery,
  type OrderView,
  type PaymentAgreement,
  type PrepareDeliveryInput,
  type UpdateDeliveryInput,
} from '@encargo/shared';
import type { FieldError, FieldErrors, Path, Resolver } from 'react-hook-form';
import type { z } from 'zod';
import { resolverFor, toCents, toNumber, type NoMissingPaths } from './values.ts';

export interface DeliveryValues {
  /** Una fila por producto con unidades disponibles; vacío o 0 lo deja fuera. */
  items: { orderItemId: string; quantity: string }[];
  /** Vacío: pendiente de definir. */
  paymentAgreement: PaymentAgreement | '';
  /** En pesos. Vacío: pendiente de definir, que no es lo mismo que 0. */
  shippingCostCents: string;
  deliveryAddress: string;
}

export function toDeliveryValues(order: OrderView, prepared?: Delivery): DeliveryValues {
  const cost = prepared?.shippingCostCents ?? null;
  return {
    items: order.items
      .filter((item) => item.availableQuantity > 0)
      .map((item) => {
        const line = prepared?.items.find(({ orderItemId }) => orderItemId === item.id);
        const quantity = prepared ? (line?.quantity ?? 0) : item.availableQuantity;
        return { orderItemId: item.id, quantity: String(quantity) };
      }),
    paymentAgreement: prepared?.paymentAgreement ?? '',
    shippingCostCents: cost === null ? '' : (cost / 100).toFixed(2),
    deliveryAddress: prepared?.deliveryAddress ?? '',
  };
}

const isIncluded = ({ quantity }: DeliveryValues['items'][number]) =>
  !['', '0'].includes(quantity.trim());

/** En recogida no se envían condiciones de reparto, se haya escrito lo que se haya escrito. */
export function toDeliveryInput(values: DeliveryValues, local: boolean): PrepareDeliveryInput {
  const cost = values.shippingCostCents.trim();
  return {
    items: values.items.filter(isIncluded).map(({ orderItemId, quantity }) => ({
      orderItemId,
      quantity: toNumber(quantity),
    })),
    paymentAgreement: local ? values.paymentAgreement || null : null,
    shippingCostCents: local && cost ? toCents(cost) : null,
  };
}

export const toUpdateDeliveryInput = (
  deliveryId: string,
  values: DeliveryValues,
  local: boolean,
): UpdateDeliveryInput => ({
  deliveryId,
  ...toDeliveryInput(values, local),
  deliveryAddress: local ? values.deliveryAddress : null,
});

/** Solo tipos, como `UnmatchedPaths`: `deliveryId` no se escribe, lo pone la pantalla. */
export type UnmatchedDeliveryPaths = [
  NoMissingPaths<Exclude<Path<z.input<typeof prepareDeliverySchema>>, Path<DeliveryValues>>>,
  NoMissingPaths<
    Exclude<Path<z.input<typeof updateDeliverySchema>>, Path<DeliveryValues> | 'deliveryId'>
  >,
];

type LineError = FieldErrors<DeliveryValues['items'][number]> & Partial<FieldError>;

/** El contrato solo recibe las líneas elegidas: cada error vuelve a la fila de la que salió. */
function byRow<Output>(
  resolve: Resolver<DeliveryValues, unknown, Output>,
): Resolver<DeliveryValues, unknown, Output> {
  return async (values, context, options) => {
    const result = await resolve(values, context, options);
    const sent: unknown = result.errors.items;
    if (!Array.isArray(sent)) return result;

    const rows = values.items.flatMap((line, row) => (isIncluded(line) ? [row] : []));
    const items: LineError[] = [];
    (sent as (LineError | undefined)[]).forEach((error, index) => {
      const row = rows[index];
      if (error && row !== undefined) items[row] = error;
    });
    return { values: {}, errors: { ...result.errors, items } };
  };
}

export const prepareResolver = (local: boolean) =>
  byRow(
    resolverFor(prepareDeliverySchema, (values: DeliveryValues) => toDeliveryInput(values, local)),
  );

export const updateDeliveryResolver = (deliveryId: string, local: boolean) =>
  byRow(
    resolverFor(updateDeliverySchema, (values: DeliveryValues) =>
      toUpdateDeliveryInput(deliveryId, values, local),
    ),
  );
