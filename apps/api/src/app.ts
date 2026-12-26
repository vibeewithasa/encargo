import type { HealthResponse } from '@encargo/shared';
import express from 'express';

interface Dependencies {
  pingDatabase: () => Promise<void>;
}

export function createApp({ pingDatabase }: Dependencies) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', async (_request, response) => {
    const databaseUp = await pingDatabase().then(
      () => true,
      (error: unknown) => {
        console.error('La base de datos no responde:', error);
        return false;
      },
    );
    const body: HealthResponse = databaseUp
      ? { status: 'ok', database: 'up' }
      : { status: 'degraded', database: 'down' };

    response.status(databaseUp ? 200 : 503).json(body);
  });

  return app;
}
