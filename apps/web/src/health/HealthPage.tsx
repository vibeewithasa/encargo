import { healthResponseSchema, type HealthResponse } from '@encargo/shared';
import { useQuery } from '@tanstack/react-query';

async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch('/api/health');
  // El 503 trae un cuerpo válido ("degraded"); cualquier otra respuesta no supera el esquema.
  return healthResponseSchema.parse(await response.json());
}

export function HealthPage() {
  const health = useQuery({ queryKey: ['health'], queryFn: fetchHealth, retry: false });

  let message = 'Comprobando la API…';
  if (health.isError) message = 'No se pudo contactar con la API.';
  else if (health.data?.database === 'up') message = 'API conectada. Base de datos disponible.';
  else if (health.data) message = 'API conectada. Base de datos no disponible.';

  return (
    <>
      <h1 className="font-display text-3xl font-bold tracking-tight">Estado del sistema</h1>
      <p role="status" className="panel mt-5 p-4">
        {message}
      </p>
    </>
  );
}
