/** Armazón que comparten los pedidos y sus huecos de carga, para que ocupen lo mismo. */
import type { ReactNode } from 'react';

const COLUMNS = [
  { label: 'Cliente', width: 'w-[17%]' },
  { label: 'Fecha', width: 'w-[12%]' },
  { label: 'Productos', width: '' },
  { label: 'Entrega', width: 'w-[17%]' },
  { label: 'Estado', width: 'w-[19%]' },
  { label: 'Subtotal (MXN)', width: 'w-[15%] text-right' },
];

export const CELL = 'px-4 py-3.5';
export const CARD = 'panel flex flex-col gap-3 p-4 text-sm';
export const CARD_GRID = 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:hidden';
export const CARD_FOOTER = 'border-line mt-auto flex items-end justify-between gap-3 border-t pt-3';

export function TableFrame({ children }: { children: ReactNode }) {
  return (
    <div className="panel hidden overflow-hidden lg:block">
      <table className="w-full table-fixed text-sm">
        <caption className="sr-only">Pedidos, del más reciente al más antiguo</caption>
        <thead className="border-line text-muted border-b text-xs">
          <tr>
            {COLUMNS.map(({ label, width }) => (
              <th key={label} scope="col" className={`px-4 py-3 text-left font-semibold ${width}`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-line divide-y">{children}</tbody>
      </table>
    </div>
  );
}
