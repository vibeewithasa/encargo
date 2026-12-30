/**
 * De dónde se vino en el listado, para volver ahí. Viaja en el estado del historial, así que
 * aguanta una recarga; al entrar directo no hay nada y se vuelve a `/pedidos`.
 */
import { listSearch, readListQuery } from './search-params.ts';

export interface OrderPageState {
  from: string;
  created: boolean;
}

export function readOrderPageState(state: unknown): OrderPageState {
  const { from, created } = (state ?? {}) as { from?: unknown; created?: unknown };
  return { from: typeof from === 'string' ? from : '', created: created === true };
}

/** El destino es siempre el listado, con solo los parámetros que este entiende. */
export const backToList = (from: string) => ({
  pathname: '/pedidos',
  search: listSearch(readListQuery(new URLSearchParams(from))),
});
