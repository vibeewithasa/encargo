import type { OrderListQuery } from '@encargo/shared';
import { Link } from 'react-router';
import { listSearch } from './search-params.ts';

/**
 * Enlaces reales, para abrir o compartir una página. El que no aplica sigue en el mismo sitio y con
 * el foco, anunciado como deshabilitado.
 */
function PageLink({
  query,
  page,
  disabled,
  children,
}: {
  query: OrderListQuery;
  page: number;
  disabled: boolean;
  children: string;
}) {
  return (
    <Link
      to={{ search: listSearch(disabled ? query : { ...query, page }) }}
      aria-disabled={disabled}
      onClick={(event) => {
        if (disabled) event.preventDefault();
      }}
      className="button"
    >
      {children}
    </Link>
  );
}

export function Pagination({
  query,
  totalPages,
  busy,
}: {
  query: OrderListQuery;
  totalPages: number;
  busy: boolean;
}) {
  return (
    <nav aria-label="Paginación" className="flex items-center justify-between gap-3">
      <PageLink query={query} page={query.page - 1} disabled={busy || query.page <= 1}>
        Anterior
      </PageLink>
      <span className="text-muted text-sm">
        Página {query.page} de {totalPages}
      </span>
      <PageLink query={query} page={query.page + 1} disabled={busy || query.page >= totalPages}>
        Siguiente
      </PageLink>
    </nav>
  );
}
