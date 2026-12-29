import {
  FULFILLMENT_MODE_LABELS,
  FULFILLMENT_MODES,
  MAX_NAME_LENGTH,
  ORDER_STATUS_LABELS,
  ORDER_STATUSES,
  type OrderListQuery,
} from '@encargo/shared';
import { useEffect, useEffectEvent, useState } from 'react';
import { NavigationType, useLocation, useNavigationType } from 'react-router';
import { Icon } from '../ui/Icon.tsx';

const SEARCH_DELAY_MS = 300;

/** Borrador local de la búsqueda; llega a la URL tras una pausa al escribir o con Intro. */
function SearchField({ value, onCommit }: { value: string; onCommit: (search: string) => void }) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const [draft, setDraft] = useState(value);
  const [committed, setCommitted] = useState(value);
  const [seenLocation, setSeenLocation] = useState(location.key);

  // Atrás, adelante o «Limpiar filtros» mandan sobre el borrador; la propia búsqueda no lo pisa.
  if (location.key !== seenLocation) {
    setSeenLocation(location.key);
    if (navigationType === NavigationType.Pop || value !== committed) {
      setDraft(value);
      setCommitted(value);
    }
  }

  const next = draft.trim();
  function commit() {
    setCommitted(next);
    onCommit(next);
  }
  const commitAfterPause = useEffectEvent(commit);

  useEffect(() => {
    if (next === value) return;
    const timer = setTimeout(() => commitAfterPause(), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [next, value]);

  return (
    <search>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <label htmlFor="order-search" className="text-muted mb-1.5 block text-xs font-semibold">
          Buscar
        </label>
        <div className="relative">
          <Icon
            name="search"
            className="text-muted pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <input
            id="order-search"
            type="search"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={MAX_NAME_LENGTH}
            placeholder="Cliente, teléfono o producto"
            autoComplete="off"
            className="control pl-9"
          />
        </div>
      </form>
    </search>
  );
}

interface SelectProps<Value extends string> {
  id: string;
  label: string;
  all: string;
  values: readonly Value[];
  labels: Record<Value, string>;
  value: Value | undefined;
  onChange: (value: Value | undefined) => void;
}

function FilterSelect<Value extends string>(props: SelectProps<Value>) {
  const { id, label, all, values, labels, value, onChange } = props;
  return (
    <div>
      <label htmlFor={id} className="text-muted mb-1.5 block text-xs font-semibold">
        {label}
      </label>
      <div className="relative">
        {/* El control sigue siendo nativo; solo cambia la flecha. */}
        <select
          id={id}
          value={value ?? ''}
          onChange={(event) => onChange(values.find((option) => option === event.target.value))}
          className={`control cursor-pointer appearance-none pr-9 ${value ? 'border-accent font-semibold' : ''}`}
        >
          <option value="">{all}</option>
          {values.map((option) => (
            <option key={option} value={option}>
              {labels[option]}
            </option>
          ))}
        </select>
        <Icon
          name="chevronDown"
          className="text-muted pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2"
        />
      </div>
    </div>
  );
}

export function OrderFilters({
  query,
  onSearch,
  onFilter,
}: {
  query: OrderListQuery;
  onSearch: (search: string) => void;
  onFilter: (changes: Pick<OrderListQuery, 'status' | 'fulfillmentMode'>) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_14rem_14rem]">
      <div className="sm:col-span-2 lg:col-span-1">
        <SearchField value={query.q ?? ''} onCommit={onSearch} />
      </div>
      <FilterSelect
        id="order-status"
        label="Estado"
        all="Todos los estados"
        values={ORDER_STATUSES}
        labels={ORDER_STATUS_LABELS}
        value={query.status}
        onChange={(status) => onFilter({ status })}
      />
      <FilterSelect
        id="order-fulfillment"
        label="Modalidad"
        all="Todas las modalidades"
        values={FULFILLMENT_MODES}
        labels={FULFILLMENT_MODE_LABELS}
        value={query.fulfillmentMode}
        onChange={(fulfillmentMode) => onFilter({ fulfillmentMode })}
      />
    </div>
  );
}
