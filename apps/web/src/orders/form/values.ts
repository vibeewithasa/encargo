/**
 * Lo que se escribe en los formularios y su conversión a las entradas del contrato. Aquí no se valida
 * nada: un texto que no sirve se convierte en un valor que el esquema compartido rechaza, y el
 * mensaje sale de ahí. Los nombres de campo son los del contrato, para que cada error caiga solo en
 * su campo.
 */
import { zodResolver } from '@hookform/resolvers/zod';
import {
  calculateTotals,
  createItemSchema,
  createOrderSchema,
  updateOrderSchema,
  type CreateItemInput,
  type CreateOrderInput,
  type DeliveryPreference,
  type FulfillmentMode,
  type OrderView,
  type UpdateOrderInput,
} from '@encargo/shared';
import type { FieldValues, Path, Resolver, ResolverResult } from 'react-hook-form';
import type { z } from 'zod';
import { formatPhone } from '../format.ts';

export const AVAILABILITY_LABELS = {
  all: 'Todo disponible',
  partial: 'Solo una parte',
  none: 'Nada por ahora',
} as const;
export type Availability = keyof typeof AVAILABILITY_LABELS;

export interface ItemValues {
  name: string;
  requestedQuantity: string;
  availability: Availability;
  availableQuantity: string;
  /** En pesos, tal como se escribe; se envía en centavos. */
  unitPriceCents: string;
  priceUnknown: boolean;
  expectedArrivalDate: string;
}

export interface GeneralValues {
  customerName: string;
  customerPhone: string;
  fulfillmentMode: FulfillmentMode;
  deliveryPreference: DeliveryPreference;
  deliveryAddress: string;
  notes: string;
}

export interface OrderValues extends GeneralValues {
  items: ItemValues[];
}

export const emptyItem = (): ItemValues => ({
  name: '',
  requestedQuantity: '1',
  availability: 'all',
  availableQuantity: '',
  unitPriceCents: '',
  priceUnknown: false,
  expectedArrivalDate: '',
});

export const emptyOrder = (): OrderValues => ({
  customerName: '',
  customerPhone: '',
  fulfillmentMode: 'store_pickup',
  deliveryPreference: 'complete',
  deliveryAddress: '',
  notes: '',
  items: [emptyItem()],
});

/** `NaN` para lo que no es un número: el esquema lo rechaza con su propio mensaje. */
export const toNumber = (text: string) => (/^\s*-?\d+(\.\d+)?\s*$/.test(text) ? Number(text) : NaN);

/** Con más de dos decimales queda un número no entero, que el esquema también rechaza. */
export function toCents(pesos: string) {
  const cents = toNumber(pesos) * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6 ? Math.round(cents) : cents;
}

export function toItemInput(item: ItemValues): CreateItemInput {
  const requestedQuantity = toNumber(item.requestedQuantity);
  const all = Number.isInteger(requestedQuantity) && requestedQuantity > 0 ? requestedQuantity : 0;
  const availableQuantity = {
    all,
    partial: toNumber(item.availableQuantity),
    none: 0,
  }[item.availability];

  return {
    name: item.name,
    requestedQuantity,
    availableQuantity,
    unitPriceCents: item.priceUnknown ? null : toCents(item.unitPriceCents),
    // La fecha solo se pide, y solo se envía, cuando falta algo por llegar.
    expectedArrivalDate: item.availability === 'all' ? null : item.expectedArrivalDate || null,
  };
}

/**
 * La dirección escrita solo vale para el reparto. `hiddenAddress` es la que ya tuviera guardada un
 * pedido de recogida: no se enseña, así que tampoco se borra.
 */
function toGeneralInput(values: GeneralValues, hiddenAddress: string | null): UpdateOrderInput {
  return {
    customerName: values.customerName,
    customerPhone: values.customerPhone,
    fulfillmentMode: values.fulfillmentMode,
    deliveryPreference: values.deliveryPreference,
    deliveryAddress:
      values.fulfillmentMode === 'local_delivery' ? values.deliveryAddress : hiddenAddress,
    notes: values.notes,
  };
}

export const toCreateInput = (values: OrderValues): CreateOrderInput => ({
  ...toGeneralInput(values, null),
  items: values.items.map(toItemInput),
});

export const toUpdateInput = (values: GeneralValues, order: OrderView): UpdateOrderInput =>
  toGeneralInput(
    values,
    order.fulfillmentMode === 'store_pickup' ? order.deliveryAddress : null,
  );

export const toGeneralValues = (order: OrderView): GeneralValues => ({
  customerName: order.customerName,
  customerPhone: formatPhone(order.customerPhone),
  fulfillmentMode: order.fulfillmentMode,
  deliveryPreference: order.deliveryPreference,
  deliveryAddress: order.deliveryAddress ?? '',
  notes: order.notes ?? '',
});

/**
 * Solo tipos. La aserción de `resolverFor` da por hecho que cada ruta del contrato, también las de
 * cada producto (`items.N.name`), es un campo del formulario. Si alguna deja de serlo, esto no
 * compila y el error la nombra.
 */
export type NoMissingPaths<Missing extends never> = Missing;
export type UnmatchedPaths = [
  NoMissingPaths<Exclude<Path<z.input<typeof createOrderSchema>>, Path<OrderValues>>>,
  NoMissingPaths<Exclude<Path<z.input<typeof updateOrderSchema>>, Path<GeneralValues>>>,
];

/** El formulario se valida con el mismo esquema que la API, sobre lo mismo que se le enviará. */
export function resolverFor<Values extends FieldValues, Input extends FieldValues, Output>(
  schema: z.ZodType<Output, Input>,
  toInput: (values: Values) => Input,
): Resolver<Values, unknown, Output> {
  const validate = zodResolver(schema);
  return async (values, context, { fields, shouldUseNativeValidation }) => {
    const result = await validate(toInput(values), context, { fields, shouldUseNativeValidation });
    // Los errores salen tipados sobre la entrada del contrato; `UnmatchedPaths` comprueba sus rutas.
    return result as ResolverResult<Values, Output>;
  };
}

export const createResolver = resolverFor(createOrderSchema, toCreateInput);

export const updateResolver = (order: OrderView) =>
  resolverFor(updateOrderSchema, (values: GeneralValues) => toUpdateInput(values, order));

const { shape } = createItemSchema;

/**
 * Totales de lo que se está escribiendo, con el mismo cálculo que hará la API. Una línea cuyas
 * cantidades aún no valen no suma, y un precio que aún no vale cuenta como desconocido, no como cero.
 */
export function previewOrder(items: readonly ItemValues[]) {
  const counted = items.flatMap((values) => {
    const input = toItemInput(values);
    const requested = shape.requestedQuantity.safeParse(input.requestedQuantity);
    const available = shape.availableQuantity.safeParse(input.availableQuantity);
    if (!requested.success || !available.success || available.data > requested.data) return [];

    return [
      {
        id: '',
        orderId: '',
        name: values.name,
        requestedQuantity: requested.data,
        pendingQuantity: requested.data - available.data,
        orderedQuantity: 0,
        rejectedQuantity: 0,
        unitPriceCents: shape.unitPriceCents.safeParse(input.unitPriceCents).data ?? null,
        expectedArrivalDate: null,
      },
    ];
  });

  return {
    items: counted.map((item) => ({
      ...item,
      confirmedQuantity: item.requestedQuantity - item.pendingQuantity,
    })),
    totals: { ...calculateTotals(counted), historicalOnly: false },
    incomplete: items.length - counted.length,
  };
}
