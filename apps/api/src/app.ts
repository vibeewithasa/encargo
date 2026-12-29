import type { ApiError, HealthResponse } from '@encargo/shared';
import express from 'express';
import { describeError, errorHandler } from './http-errors.ts';
import type { OrderRepository } from './order-repository.ts';
import { orderRoutes } from './order-routes.ts';

interface Dependencies {
  pingDatabase: () => Promise<void>;
  orders: OrderRepository;
}

export function createApp({ pingDatabase, orders }: Dependencies) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', async (_request, response) => {
    const databaseUp = await pingDatabase().then(
      () => true,
      (error: unknown) => {
        console.error(`La base de datos no responde: ${describeError(error)}`);
        return false;
      },
    );
    const body: HealthResponse = databaseUp
      ? { status: 'ok', database: 'up' }
      : { status: 'degraded', database: 'down' };

    response.status(databaseUp ? 200 : 503).json(body);
  });

  app.use('/api/orders', orderRoutes(orders));

  app.use((_request, response) => {
    const body: ApiError = { error: { code: 'ROUTE_NOT_FOUND', message: 'La ruta no existe.' } };
    response.status(404).json(body);
  });
  app.use(errorHandler);

  return app;
}
