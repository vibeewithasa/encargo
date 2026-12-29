/**
 * Huecos con la forma de la tabla y de las tarjetas. Son solo visuales: quien usa lector de pantalla
 * oye «Cargando pedidos…» una vez, desde la página.
 */
import { CARD, CARD_FOOTER, CARD_GRID, CELL, TableFrame } from './layout.tsx';

/** Dos líneas, como el nombre y el teléfono; anchos distintos para que no parezca una rejilla. */
function Lines({ first, second, end }: { first: string; second?: string; end?: boolean }) {
  const align = end ? 'ml-auto' : '';
  return (
    <span className="block space-y-1.5 py-0.5">
      <span className={`skeleton h-3.5 ${first} ${align}`} />
      {second && <span className={`skeleton h-3 ${second} ${align}`} />}
    </span>
  );
}

export function OrderSkeleton({ rows }: { rows: number }) {
  const list = Array.from({ length: rows }, (_, index) => index);
  return (
    <div aria-hidden="true" data-skeleton className="motion-delayed">
      <TableFrame>
        {list.map((row) => (
          <tr key={row} data-skeleton-row className="align-top">
            <td className={CELL}>
              <Lines first="w-4/5" second="w-3/5" />
            </td>
            <td className={CELL}>
              <Lines first="w-4/5" second="w-1/2" />
            </td>
            <td className={CELL}>
              <Lines first="w-3/4" second="w-1/2" />
            </td>
            <td className={CELL}>
              <Lines first="w-4/5" />
            </td>
            <td className={CELL}>
              <span className="skeleton h-6 w-20 rounded-lg" />
            </td>
            <td className={CELL}>
              <Lines first="w-2/3" end />
            </td>
          </tr>
        ))}
      </TableFrame>
      <div className={CARD_GRID}>
        {list.map((card) => (
          <div key={card} data-skeleton-card className={CARD}>
            <div className="flex items-start justify-between gap-3">
              <span className="flex-1">
                <Lines first="w-3/4" second="w-1/2" />
              </span>
              <span className="skeleton h-6 w-20 rounded-lg" />
            </div>
            <Lines first="w-2/3" second="w-1/2" />
            <div className={CARD_FOOTER}>
              <span className="flex-1">
                <Lines first="w-2/3" second="w-4/5" />
              </span>
              <span className="w-24">
                <Lines first="w-4/5" second="w-full" end />
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
