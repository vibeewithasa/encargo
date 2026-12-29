import type { OrderListQuery } from '@encargo/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Icon } from '../ui/Icon.tsx';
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
  children: ReactNode;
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

export function Pagination({ query, totalPages }: { query: OrderListQuery; totalPages: number }) {
  return (
    <nav aria-label="Paginación" className="mt-3 flex items-center justify-between gap-3">
      <PageLink query={query} page={query.page - 1} disabled={query.page <= 1}>
        <Icon name="chevronLeft" />
        Anterior
      </PageLink>
      <span className="text-muted text-sm tabular-nums">
        Página {query.page} de {totalPages}
      </span>
      <PageLink query={query} page={query.page + 1} disabled={query.page >= totalPages}>
        Siguiente
        <Icon name="chevronRight" />
      </PageLink>
    </nav>
  );
}
