/**
 * Los productos de un pedido registrado y las acciones que cada línea admite ahora. Cada acción se
 * guarda por separado; un pedido cerrado solo se consulta.
 */
import { MAX_ITEMS, type OrderView } from '@encargo/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../ui/Icon.tsx';
import { useOrderWrites } from '../api.ts';
import { Section } from '../form/GeneralFields.tsx';
import type { OperationType } from '../form/item-values.ts';
import { formatDate, formatMoney, isOverdue, localDate } from '../format.ts';
import {
  AddItemDialog,
  EditItemDialog,
  OperationDialog,
  RemoveItemDialog,
  type DialogProps,
} from './ItemDialogs.tsx';
import { itemLimits, type ItemView } from './limits.ts';

type ItemAction = 'edit' | 'confirm_price' | 'remove' | OperationType;
/** `item` guarda cómo era la línea al abrir, por si desaparece mientras el diálogo sigue abierto. */
type Open = { action: 'add' } | { action: ItemAction; item: ItemView };

const QUANTITIES = [
  { key: 'requestedQuantity', label: 'Solicitadas' },
  { key: 'availableQuantity', label: 'Disponibles' },
  { key: 'pendingQuantity', label: 'Por confirmar' },
  { key: 'orderedQuantity', label: 'Encargadas' },
  { key: 'deliveredQuantity', label: 'Entregadas' },
  { key: 'rejectedQuantity', label: 'Rechazadas' },
] as const;

const headingId = (itemId: string) => `item-${itemId}`;
const ADD_ID = 'add-product';

function ItemActions({
  order,
  item,
  locked,
  onPick,
}: {
  order: OrderView;
  item: ItemView;
  locked: boolean;
  onPick: (action: ItemAction) => void;
}) {
  const { rejectable, availability, canRemove, delivered } = itemLimits(order, item);
  const button = (action: ItemAction, label: string, className = 'button') => (
    <button
      key={action}
      type="button"
      className={className}
      // Empieza por el texto visible y dice de qué línea es.
      aria-label={`${label}: ${item.name}`}
      aria-disabled={locked}
      onClick={() => onPick(action)}
    >
      {label}
    </button>
  );
  const correctable =
    Math.max(availability.max.pending, availability.max.ordered) > availability.min;

  return (
    <div className="flex flex-wrap items-start gap-2 pt-1">
      {item.pendingQuantity > 0 && button('accept_wait', 'Aceptar espera')}
      {item.orderedQuantity > 0 && button('register_arrival', 'Registrar llegada')}
      {item.unitPriceCents === null && !delivered && button('confirm_price', 'Confirmar precio')}
      {/* En su propia fila: al desplegarse no cambia de sitio ni empuja lo de arriba. */}
      <details className="group basis-full">
        <summary
          className="button button-quiet -ml-3.5"
          aria-label={`Más acciones: ${item.name}`}
        >
          Más acciones
          <Icon name="chevronDown" className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="motion-enter flex flex-wrap gap-2 pt-2">
          {button('edit', 'Editar')}
          {correctable && button('correct_availability', 'Corregir disponibilidad')}
          {Object.values(rejectable).some((amount) => amount > 0) &&
            button('reject', 'Rechazar unidades')}
          {canRemove && button('remove', 'Quitar producto', 'button button-danger')}
        </div>
      </details>
    </div>
  );
}

export function ProductList({
  order,
  closed,
  unsaved,
}: {
  order: OrderView;
  closed: boolean;
  /** Hay datos generales escritos sin guardar. */
  unsaved: boolean;
}) {
  const [open, setOpen] = useState<Open>();
  const [notice, setNotice] = useState('');
  const focusNext = useRef<string>(undefined);
  const locked = Boolean(useOrderWrites(order.id).lock);
  const today = localDate();

  // Tras guardar, el botón usado puede haber desaparecido: el foco va a la línea afectada. Se hace
  // después de cerrar el diálogo, que antes lo devuelve a quien lo abrió.
  useEffect(() => {
    if (open || !focusNext.current) return;
    const target = document.getElementById(focusNext.current);
    target?.closest('li')?.querySelector('details')?.removeAttribute('open');
    target?.focus();
    focusNext.current = undefined;
  }, [open]);

  const pick = (next: Open) => {
    if (locked) return;
    setNotice('');
    setOpen(next);
  };

  const dialog: DialogProps = {
    order,
    onClose: () => setOpen(undefined),
    onDone: (message, focusItemId) => {
      focusNext.current = focusItemId ? headingId(focusItemId) : ADD_ID;
      setNotice(message);
      setOpen(undefined);
    },
  };

  function renderDialog(current: Open) {
    if (current.action === 'add') return <AddItemDialog {...dialog} />;
    const item = order.items.find((line) => line.id === current.item.id) ?? current.item;
    if (current.action === 'remove') return <RemoveItemDialog {...dialog} item={item} />;
    if (current.action === 'edit' || current.action === 'confirm_price') {
      return (
        <EditItemDialog
          {...dialog}
          item={item}
          confirmingPrice={current.action === 'confirm_price'}
        />
      );
    }
    return <OperationDialog {...dialog} item={item} type={current.action} unsaved={unsaved} />;
  }

  return (
    <Section
      title="Productos"
      action={
        !closed &&
        order.items.length < MAX_ITEMS && (
          <button
            id={ADD_ID}
            type="button"
            className="button"
            aria-disabled={locked}
            onClick={() => pick({ action: 'add' })}
          >
            Agregar producto
          </button>
        )
      }
    >
      <p role="status" className="text-tone-success text-sm font-semibold empty:hidden">
        {notice}
      </p>
      <ul aria-label="Productos del pedido" className="divide-line divide-y">
        {order.items.map((item) => {
          const { prepared } = itemLimits(order, item);
          return (
            <li key={item.id} className="space-y-1.5 py-3 text-sm first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-3">
                <h3
                  id={headingId(item.id)}
                  tabIndex={-1}
                  className="min-w-0 font-semibold wrap-anywhere"
                >
                  {item.name}
                </h3>
                <span
                  className={`shrink-0 tabular-nums ${item.unitPriceCents === null ? 'text-tone-pending' : ''}`}
                >
                  {item.unitPriceCents === null
                    ? 'Precio por definir'
                    : `${formatMoney(item.unitPriceCents)} c/u`}
                </span>
              </div>
              <p className="text-muted flex flex-wrap gap-x-3 tabular-nums">
                {QUANTITIES.filter(({ key }) => item[key] > 0).map(({ key, label }) => (
                  <span key={key}>
                    {label}: {item[key]}
                  </span>
                ))}
              </p>
              {prepared > 0 && <p className="text-muted">En la entrega preparada: {prepared}</p>}
              {item.expectedArrivalDate && (
                <p className="text-muted flex flex-wrap items-center gap-x-2">
                  <span>Llegada estimada: {formatDate(item.expectedArrivalDate)}</span>
                  {!closed && isOverdue(item, today) && (
                    <span className="text-tone-pending inline-flex items-center gap-1 font-semibold">
                      <Icon name="alert" />
                      Fecha vencida
                    </span>
                  )}
                </p>
              )}
              {!closed && (
                <ItemActions
                  order={order}
                  item={item}
                  locked={locked}
                  onPick={(action) => pick({ action, item })}
                />
              )}
            </li>
          );
        })}
      </ul>
      {open && renderDialog(open)}
    </Section>
  );
}
