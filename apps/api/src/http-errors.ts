/** Formato único de error de la API y registro sin datos sensibles. */
import type { ApiError } from '@encargo/shared';
import type { ErrorRequestHandler } from 'express';
import type { z } from 'zod';

export class HttpError extends Error {
  readonly status: number;
  readonly body: ApiError['error'];

  constructor(status: number, body: ApiError['error']) {
    super(body.message);
    this.status = status;
    this.body = body;
  }
}

/** Valida con un esquema compartido y conserva sus mensajes campo a campo. */
export function parseInput<Output>(schema: z.ZodType<Output>, value: unknown): Output {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  const fields = result.error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
  throw new HttpError(400, {
    code: 'VALIDATION_ERROR',
    message: fields[0]?.message ?? 'Los datos no son válidos.',
    fields,
  });
}

/**
 * Solo clase, código y restricción de cada causa: los mensajes y las pilas de Drizzle y PostgreSQL
 * pueden llevar consultas, parámetros con datos del cliente o la cadena de conexión.
 */
export function describeError(error: unknown): string {
  const causes: string[] = [];
  for (let current = error; current instanceof Error && causes.length < 5; current = current.cause) {
    const { code, constraint } = current as Error & { code?: unknown; constraint?: unknown };
    causes.push(
      [current.constructor.name, code, constraint]
        .filter((part) => typeof part === 'string')
        .join(' '),
    );
  }
  return causes.join(' <- ') || typeof error;
}

/** Errores que Express y su lector de JSON atribuyen a la solicitud. */
function requestError(error: unknown): HttpError | null {
  if (!(error instanceof Error)) return null;
  const { status, type } = error as Error & { status?: unknown; type?: unknown };
  if (typeof status !== 'number' || status < 400 || status > 499) return null;

  if (type === 'entity.parse.failed') {
    return new HttpError(400, { code: 'INVALID_JSON', message: 'El cuerpo no es un JSON válido.' });
  }
  return new HttpError(status, {
    code: 'INVALID_REQUEST',
    message:
      status === 413 ? 'La solicitud es demasiado grande.' : 'No se pudo leer la solicitud.',
  });
}

export const errorHandler: ErrorRequestHandler = (error: unknown, request, response, next) => {
  // Con la respuesta ya iniciada solo queda que Express cierre la conexión.
  if (response.headersSent) {
    next();
    return;
  }

  let failure = error instanceof HttpError ? error : requestError(error);
  if (!failure) {
    // La ruta sin la consulta: `q` puede llevar un nombre o un teléfono.
    console.error(`Error interno en ${request.method} ${request.path}: ${describeError(error)}`);
    failure = new HttpError(500, {
      code: 'INTERNAL_ERROR',
      message: 'Ocurrió un error inesperado. Intenta de nuevo.',
    });
  }
  const body: ApiError = { error: failure.body };
  response.status(failure.status).json(body);
};
