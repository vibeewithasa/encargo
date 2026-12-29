import { z } from 'zod';

/** Contrato de GET /api/health. La unión impide estados contradictorios. */
export const healthResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), database: z.literal('up') }),
  z.object({ status: z.literal('degraded'), database: z.literal('down') }),
]);

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export * from './orders/api.ts';
export * from './orders/calculations.ts';
export * from './orders/catalog.ts';
export type { DomainContext } from './orders/commit.ts';
export * from './orders/delivery-operations.ts';
export * from './orders/entities.ts';
export * from './orders/errors.ts';
export { phoneSearchDigits } from './orders/fields.ts';
export * from './orders/inputs.ts';
export * from './orders/order-operations.ts';
