import { describe, expect, it } from 'vitest';
import { listSearch, readListQuery } from './search-params.ts';

const read = (search: string) => readListQuery(new URLSearchParams(search));
const canonical = (search: string) => listSearch(read(search));

describe('parámetros del listado en la URL', () => {
  it('lee los cuatro parámetros del contrato', () => {
    expect(read('q=+ana+&status=ready&fulfillmentMode=local_delivery&page=3')).toEqual({
      q: 'ana',
      status: 'ready',
      fulfillmentMode: 'local_delivery',
      page: 3,
    });
  });

  it('ignora cada valor inválido sin perder los válidos', () => {
    expect(canonical('status=perdido&fulfillmentMode=store_pickup&page=abc&utm=1')).toBe(
      'fulfillmentMode=store_pickup',
    );
  });

  it.each(['0', '-1', '2.5', '1000001', ''])('usa la primera página si page="%s"', (page) => {
    expect(read(`page=${page}`).page).toBe(1);
  });

  it('descarta una búsqueda vacía o demasiado larga', () => {
    expect(canonical('q=+++')).toBe('');
    expect(canonical(`q=${'a'.repeat(121)}`)).toBe('');
  });

  it('escribe en un orden fijo y sin la primera página', () => {
    expect(canonical('page=1&status=pending&q=a b')).toBe('q=a+b&status=pending');
  });
});
