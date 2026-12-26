import { describe, expect, it } from 'vitest';
import { healthResponseSchema } from './index.ts';

describe('healthResponseSchema', () => {
  it('acepta los dos estados válidos', () => {
    expect(healthResponseSchema.safeParse({ status: 'ok', database: 'up' }).success).toBe(true);
    expect(healthResponseSchema.safeParse({ status: 'degraded', database: 'down' }).success).toBe(
      true,
    );
  });

  it('rechaza un estado contradictorio', () => {
    expect(healthResponseSchema.safeParse({ status: 'ok', database: 'down' }).success).toBe(false);
  });
});
