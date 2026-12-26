import { z } from 'zod';

/** Contrato de GET /api/health. La unión impide estados contradictorios. */
export const healthResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), database: z.literal('up') }),
  z.object({ status: z.literal('degraded'), database: z.literal('down') }),
]);

export type HealthResponse = z.infer<typeof healthResponseSchema>;
