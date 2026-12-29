/** Contratos propios de la API de pedidos: acciones, listado y errores. */
import { z } from 'zod';
import {
  FULFILLMENT_MODES,
  MAX_NAME_LENGTH,
  MAX_PAGE,
  ORDER_STATUSES,
  PAGE_SIZE,
} from './catalog.ts';
import { orderViewSchema } from './entities.ts';
import { DOMAIN_ERRORS, type DomainErrorCode } from './errors.ts';
import { idSchema, nulError, objectError, withoutNul } from './fields.ts';
import {
  createItemSchema,
  deliveryReferenceSchema,
  itemOperationSchema,
  prepareDeliverySchema,
  removeItemSchema,
  updateDeliverySchema,
  updateItemSchema,
} from './inputs.ts';

const action = <Type extends string, Input extends z.ZodType>(type: Type, input: Input) =>
  z.strictObject({ type: z.literal(type), input }, objectError);

/** Cuerpo de POST /api/orders/:id/actions. Cada acción reutiliza el esquema de su operación. */
export const orderActionSchema = z.discriminatedUnion(
  'type',
  [
    action('add_item', createItemSchema),
    action('update_item', updateItemSchema),
    action('remove_item', removeItemSchema),
    action('apply_item_operation', itemOperationSchema),
    action('prepare_delivery', prepareDeliverySchema),
    action('update_prepared_delivery', updateDeliverySchema),
    action('discard_prepared_delivery', deliveryReferenceSchema),
    action('confirm_delivery', deliveryReferenceSchema),
  ],
  { error: 'La acción no es válida.' },
);

/** Parámetros de las rutas `/api/orders/:id`. */
export const orderParamsSchema = z.object({ id: idSchema });

const pageError ={ error: `La página debe ser un número entero entre 1 y ${MAX_PAGE}.` };

/** Parámetros de GET /api/orders. Llegan como texto en la URL. */
export const orderListQuerySchema = z.strictObject(
  {
    q: z
      .string({ error: 'La búsqueda debe ser un solo texto.' })
      .trim()
      .max(MAX_NAME_LENGTH, { error: `Usa como máximo ${MAX_NAME_LENGTH} caracteres.` })
      .refine(withoutNul, nulError)
      .transform((value) => (value === '' ? undefined : value))
      .optional(),
    status: z.enum(ORDER_STATUSES, { error: 'Ese estado no existe.' }).optional(),
    fulfillmentMode: z
      .enum(FULFILLMENT_MODES, { error: 'Elige recogida en tienda o reparto local.' })
      .optional(),
    page: z.coerce
      .number(pageError)
      .int(pageError)
      .min(1, pageError)
      .max(MAX_PAGE, pageError)
      .default(1),
  },
  objectError,
);

export const orderPageSchema = z.object({
  items: z.array(orderViewSchema),
  page: z.int().min(1),
  pageSize: z.literal(PAGE_SIZE),
  total: z.int().min(0),
  totalPages: z.int().min(0),
});

/** Códigos que no vienen de una regla del dominio. */
export const REQUEST_ERROR_CODES = [
  'VALIDATION_ERROR',
  'INVALID_JSON',
  'INVALID_REQUEST',
  'ORDER_NOT_FOUND',
  'ROUTE_NOT_FOUND',
  'INTERNAL_ERROR',
] as const;

const domainErrorCodes = Object.keys(DOMAIN_ERRORS) as DomainErrorCode[];

/** Cuerpo de cualquier respuesta de error de la API de pedidos. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum([...REQUEST_ERROR_CODES, ...domainErrorCodes]),
    message: z.string(),
    // Solo en errores de validación; `path` vacío se refiere a la entrada completa.
    fields: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export type OrderActionInput = z.infer<typeof orderActionSchema>;
export type OrderListQuery = z.infer<typeof orderListQuerySchema>;
export type OrderPage = z.infer<typeof orderPageSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
