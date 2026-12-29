/** Lectura y escritura de un pedido. */
import {
  apiErrorSchema,
  orderViewSchema,
  type ApiError,
  type CreateOrderInput,
  type OrderView,
  type UpdateOrderInput,
} from '@encargo/shared';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';

const OFFLINE = 'No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.';
const UNREADABLE = 'El servidor no pudo completar la solicitud. Inténtalo de nuevo.';

/** Fallo ya redactado para mostrarse. `status` es 0 si no hubo respuesta. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: ApiError['error']['code'] | undefined;

  constructor(status: number, message: string, code?: ApiError['error']['code']) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function requestOrder(url: string, init?: RequestInit): Promise<OrderView> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    // Una cancelación de TanStack Query no es un fallo que contar.
    if (init?.signal?.aborted) throw error;
    throw new ApiRequestError(0, OFFLINE);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const failure = apiErrorSchema.safeParse(body).data?.error;
    throw new ApiRequestError(response.status, failure?.message ?? UNREADABLE, failure?.code);
  }
  const order = orderViewSchema.safeParse(body);
  if (!order.success) throw new ApiRequestError(response.status, UNREADABLE);
  return order.data;
}

export const isMissing = (error: unknown) =>
  error instanceof ApiRequestError && error.code === 'ORDER_NOT_FOUND';

export const orderQueryOptions = (id: string) =>
  queryOptions({
    queryKey: ['order', id] as const,
    queryFn: ({ signal }) => requestOrder(`/api/orders/${encodeURIComponent(id)}`, { signal }),
    retry: (failures, error) => !isMissing(error) && failures < 1,
    // Sin conexión debe fallar y ofrecer reintento, no quedarse cargando en pausa.
    networkMode: 'always',
  });

/** Nunca reintenta solo: repetir un POST crearía otro pedido. */
function useSaveOrder<Input>(method: 'POST' | 'PUT', url: string, readAgain?: string) {
  const client = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: (input: Input) =>
      requestOrder(url, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(input),
      }),
    onSuccess: async (order) => {
      const { queryKey } = orderQueryOptions(order.id);
      // Una lectura anterior al guardado que llegue tarde no debe pisarlo.
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, order);
      void client.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (error) => {
      // Si el pedido cambió por debajo (cerrado, con entregas), se vuelve a leer.
      if (readAgain && error instanceof ApiRequestError && [404, 409].includes(error.status)) {
        void client.invalidateQueries({ queryKey: orderQueryOptions(readAgain).queryKey });
      }
    },
  });
}

export const useCreateOrder = () => useSaveOrder<CreateOrderInput>('POST', '/api/orders');

export const useUpdateOrder = (id: string) =>
  useSaveOrder<UpdateOrderInput>('PUT', `/api/orders/${encodeURIComponent(id)}`, id);
