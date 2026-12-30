/** Lectura y escritura de un pedido. */
import {
  apiErrorSchema,
  orderViewSchema,
  type ApiError,
  type CreateOrderInput,
  type OrderActionInput,
  type OrderListQuery,
  type OrderPage,
  type OrderView,
  type StatusChangeInput,
  type UpdateOrderInput,
} from '@encargo/shared';
import {
  mutationOptions,
  queryOptions,
  useIsMutating,
  useMutation,
  useMutationState,
  useQueryClient,
  type MutationState,
  type QueryClient,
  type QueryFilters,
  type UseMutationResult,
} from '@tanstack/react-query';
import { useRef, useSyncExternalStore } from 'react';
import {
  canMarkReady,
  newest,
  orderKey,
  orderLock,
  projectReady,
  readyKey,
  received,
  settle,
  writeKey,
  type ReadyChange,
} from './optimistic.ts';
import { readMark, subscribeMarks, writeMark } from './ready-mark.ts';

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

/** La API rechazó la petición: se sabe que no guardó nada. En otro caso, no se sabe. */
export const isRejection = (error: unknown) =>
  error instanceof ApiRequestError &&
  error.code !== undefined &&
  error.status >= 400 &&
  error.status < 500;

const orderUrl = (id: string) => `/api/orders/${encodeURIComponent(id)}`;

export const orderQueryOptions = (id: string) =>
  queryOptions({
    queryKey: orderKey(id),
    queryFn: async ({ signal, client }) => {
      const order = await requestOrder(orderUrl(id), { signal });
      return received(client, order, true);
    },
    retry: (failures, error) => !isMissing(error) && failures < 1,
    // Sin conexión debe fallar y ofrecer reintento, no quedarse cargando en pausa.
    networkMode: 'always',
  });

const send = (method: 'POST' | 'PUT' | 'PATCH', url: string, input: unknown) =>
  requestOrder(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });

/** Nunca reintenta solo: repetir un POST crearía otro pedido. */
function useSaveOrder<Input>(method: 'POST' | 'PUT' | 'PATCH', url: string, readAgain?: string) {
  const client = useQueryClient();
  const mutation = useMutation({
    networkMode: 'always',
    // Los cambios de un mismo pedido van de uno en uno: una respuesta vieja no pisa a una nueva.
    ...(readAgain && { mutationKey: writeKey(readAgain), scope: { id: `order:${readAgain}` } }),
    mutationFn: (input: Input) => send(method, url, input),
    onSuccess: async (order) => {
      const { queryKey } = orderQueryOptions(order.id);
      // Una lectura anterior al guardado que llegue tarde no debe pisarlo.
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, order);
      void client.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (error) => {
      // Si el pedido cambió por debajo (cerrado, con entregas) o no hubo respuesta, se vuelve a leer.
      if (readAgain && error instanceof ApiRequestError && [0, 404, 409].includes(error.status)) {
        void client.invalidateQueries({ queryKey: orderQueryOptions(readAgain).queryKey });
      }
    },
  });
  /** Hay que preguntarlo antes de enviar: mientras se guarda el estado no entra otra escritura. */
  const blocked = () => readAgain !== undefined && orderLock(client, readAgain) !== undefined;
  return { ...mutation, blocked };
}

export const useCreateOrder = () => useSaveOrder<CreateOrderInput>('POST', '/api/orders');

export const useUpdateOrder = (id: string) =>
  useSaveOrder<UpdateOrderInput>('PUT', `/api/orders/${encodeURIComponent(id)}`, id);

/** Una operación sobre productos o entregas. Se guarda por su cuenta y nunca se repite sola. */
export const useOrderAction = (id: string) =>
  useSaveOrder<OrderActionInput>('POST', `/api/orders/${encodeURIComponent(id)}/actions`, id);

const statusUrl = (id: string) => `/api/orders/${encodeURIComponent(id)}/status`;

export const useStatusChange = (id: string) =>
  useSaveOrder<StatusChangeInput>('PATCH', statusUrl(id), id);

/** Listados que pueden enseñar el pedido con otro estado sin contradecir su filtro. */
const unfilteredLists: QueryFilters = {
  queryKey: ['orders'],
  predicate: (query) => !(query.queryKey[1] as OrderListQuery).status,
};

/** Cambia el pedido donde ya esté en caché; no crea entradas, filas ni totales. */
function patchCached(client: QueryClient, id: string, patch: (order: OrderView) => OrderView) {
  client.setQueryData<OrderView>(orderKey(id), (order) => order && patch(order));
  client.setQueriesData<OrderPage>(
    unfilteredLists,
    (page) =>
      page && { ...page, items: page.items.map((row) => (row.id === id ? patch(row) : row)) },
  );
}

/** Las lecturas en curso son anteriores a lo que se va a escribir: que no lo pisen al llegar. */
const stopReading = (client: QueryClient, id: string) =>
  Promise.all([
    client.cancelQueries({ queryKey: orderKey(id) }),
    client.cancelQueries({ queryKey: ['orders'] }),
  ]);

/**
 * «Comprobar estado»: una petición propia, hecha ahora, sin reaprovechar una lectura en curso ni dar
 * por buena la caché. Devuelve cuándo se pidió, o `null` si no se pudo leer.
 */
export async function checkOrder(client: QueryClient, id: string) {
  await client.cancelQueries({ queryKey: orderKey(id) });
  const askedAt = Date.now();
  try {
    const read = await requestOrder(orderUrl(id));
    const order = client.setQueryData<OrderView>(orderKey(id), (cached) =>
      newest(cached, received(client, read, true)),
    );
    return order ? { order, askedAt } : null;
  } catch {
    return null;
  }
}

/** «Marcar como listo»: se ve antes de que responda la API y se deshace si falla. */
export const readyMutationOptions = (client: QueryClient, id: string) =>
  mutationOptions({
    mutationKey: readyKey(id),
    scope: { id: `order:${id}` },
    networkMode: 'always',
    mutationFn: () => send('PATCH', statusUrl(id), { status: 'ready' } satisfies StatusChangeInput),
    onMutate: async (): Promise<ReadyChange> => {
      const retry = readMark(id) !== null;
      await stopReading(client, id);
      const rows = client
        .getQueriesData<OrderPage>({ queryKey: ['orders'] })
        .flatMap(([, page]) => page?.items.filter((row) => row.id === id) ?? []);
      let confirmed = client.getQueryData<OrderView>(orderKey(id));
      for (const row of rows) confirmed = newest(row, confirmed ?? row);
      const projecting = confirmed !== undefined && projectReady(confirmed) !== confirmed;
      if (projecting) patchCached(client, id, projectReady);
      // Antes de enviar: si la pestaña se recarga, la duda tiene que seguir ahí.
      if (!retry) writeMark(id, confirmed?.updatedAt ?? '');
      return { confirmed, projecting, retry };
    },
    onSuccess: async (order, _input, change) => {
      change.projecting = false;
      await stopReading(client, id);
      // La respuesta puede llegar después de una versión más nueva ya leída: no la pisa.
      const latest = newest(change.confirmed, order);
      patchCached(client, id, (cached) => newest(cached, latest));
      if (change.retry) settle(latest);
      else writeMark(id, null);
    },
    onError: async (error, _input, change) => {
      if (!change) return;
      change.failed = true;
      change.projecting = false;
      await stopReading(client, id);
      const { confirmed } = change;
      if (confirmed) patchCached(client, id, (cached) => newest(cached, confirmed));
      // Un rechazo dice que este envío terminó; no dice nada de uno anterior sin respuesta.
      if (!change.retry && isRejection(error)) writeMark(id, null);
    },
    onSettled: async (_order, error) => {
      void client.invalidateQueries({ queryKey: ['orders'] });
      if (!error) {
        void client.invalidateQueries({ queryKey: orderKey(id) });
        return;
      }
      // Lo restaurado es provisional hasta releer: la mutación sigue pendiente mientras tanto. Si la
      // lectura falla, la marca decide qué queda en pausa.
      await client.prefetchQuery({ ...orderQueryOptions(id), staleTime: 0 });
    },
  });

/**
 * El último «Marcar como listo» del pedido. Vive en la caché de mutaciones, así que se sigue viendo
 * al volver al detalle.
 */
export function useMarkReady(id: string) {
  const client = useQueryClient();
  const { mutate } = useMutation(readyMutationOptions(client, id));
  const last = useMutationState({
    filters: { mutationKey: readyKey(id) },
    // La clave solo la usa `readyMutationOptions`, así que su estado es de ese tipo.
    select: (mutation) => mutation.state as MutationState<OrderView, Error, void, ReadyChange>,
  }).at(-1);
  return {
    last,
    markReady() {
      if (canMarkReady(client, id)) mutate();
    },
    /** Retira el aviso de un cambio ya terminado. */
    dismiss() {
      const cache = client.getMutationCache();
      for (const mutation of cache.findAll({ mutationKey: readyKey(id) })) {
        if (mutation.state.status !== 'pending') cache.remove(mutation);
      }
    },
  };
}

/** Estado de escritura de un pedido, para pintar: `writing` es cualquiera en curso. */
export function useOrderWrites(id: string) {
  const client = useQueryClient();
  // La marca puede quitarse por una lectura que no cambie nada más en pantalla.
  useSyncExternalStore(subscribeMarks, () => readMark(id));
  const writing = useIsMutating({ mutationKey: writeKey(id) }) > 0;
  return { writing, lock: orderLock(client, id) };
}

/** Un envío cada vez: repetir una acción la aplicaría dos veces. */
export function useSubmitOnce<Input>(
  mutation: UseMutationResult<OrderView, Error, Input> & { blocked: () => boolean },
) {
  const sending = useRef(false);
  const unanswered = mutation.error instanceof ApiRequestError && mutation.error.status === 0;
  const doubt = unanswered
    ? ' Antes de repetirlo, revisa el pedido: puede que sí se haya guardado.'
    : '';
  return {
    busy: mutation.isPending,
    failure: mutation.error ? `${mutation.error.message}${doubt}` : undefined,
    reset: mutation.reset,
    send(input: Input, onSuccess: (saved: OrderView) => void) {
      if (sending.current || mutation.blocked()) return;
      sending.current = true;
      mutation.mutate(input, {
        onSuccess,
        onSettled: () => {
          sending.current = false;
        },
      });
    },
  };
}
