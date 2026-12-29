/** Los diálogos que cambian productos. Cada uno guarda su propia acción y muestra su propio fallo. */
import {
  ORDER_STATUS_LABELS,
  type CreateItemInput,
  type ItemOperationInput,
  type OrderActionInput,
  type OrderView,
  type UpdateItemInput,
} from '@encargo/shared';
import { useRef, type ReactNode } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { Dialog } from '../../ui/Dialog.tsx';
import { ApiRequestError, useOrderAction } from '../api.ts';
import { Choices, Field } from '../form/Field.tsx';
import {
  addItemResolver,
  editItemResolver,
  operationResolver,
  toEditValues,
  type EditItemValues,
  type NewItemValues,
  type OperationType,
  type OperationValues,
} from '../form/item-values.ts';
import { PriceField, ProductRow } from '../form/ProductFields.tsx';
import { SubmitArea } from '../form/SubmitArea.tsx';
import { emptyItem, toNumber } from '../form/values.ts';
import { itemLimits, statusAfter, type ItemView } from './limits.ts';

export interface DialogProps {
  order: OrderView;
  onClose: () => void;
  /** Ya guardado: qué contar y en qué producto dejar el foco (ninguno: el botón de agregar). */
  onDone: (message: string, focusItemId?: string) => void;
}

/** Un envío cada vez, sin reintentos automáticos: repetir una acción la aplicaría dos veces. */
function useProductAction(orderId: string) {
  const action = useOrderAction(orderId);
  const sending = useRef(false);
  const unanswered = action.error instanceof ApiRequestError && action.error.status === 0;
  const doubt = unanswered
    ? ' Antes de repetirlo, revisa el producto: puede que sí se haya guardado.'
    : '';
  return {
    busy: action.isPending,
    failure: action.error ? `${action.error.message}${doubt}` : undefined,
    send(input: OrderActionInput, onSuccess: (saved: OrderView) => void) {
      if (sending.current) return;
      sending.current = true;
      action.mutate(input, {
        onSuccess,
        onSettled: () => {
          sending.current = false;
        },
      });
    },
  };
}

const Cancel = ({
  busy,
  onClose,
  autoFocus = false,
}: {
  busy: boolean;
  onClose: () => void;
  autoFocus?: boolean;
}) => (
  <button
    type="button"
    className="button"
    data-autofocus={autoFocus || undefined}
    aria-disabled={busy}
    onClick={() => {
      if (!busy) onClose();
    }}
  >
    Cancelar
  </button>
);

const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-muted text-sm">{children}</p>
);

export function AddItemDialog({ order, onClose, onDone }: DialogProps) {
  const form = useForm<NewItemValues, unknown, { items: [CreateItemInput] }>({
    defaultValues: { items: [emptyItem()] },
    resolver: addItemResolver,
  });
  const action = useProductAction(order.id);
  const invalid = Object.keys(form.formState.errors).length > 0;

  const send = ({ items: [input] }: { items: [CreateItemInput] }) =>
    action.send({ type: 'add_item', input }, (saved) =>
      onDone('Producto agregado.', saved.items.at(-1)?.id),
    );

  return (
    <Dialog title="Agregar producto" busy={action.busy} onClose={onClose}>
      <FormProvider {...form}>
        <form noValidate onSubmit={(event) => void form.handleSubmit(send)(event)}>
          <ProductRow index={0} standalone />
          <SubmitArea
            label="Agregar al pedido"
            busyLabel="Agregando…"
            busy={action.busy}
            invalid={invalid}
            failure={action.failure}
          >
            <Cancel busy={action.busy} onClose={onClose} />
          </SubmitArea>
        </form>
      </FormProvider>
    </Dialog>
  );
}

export function EditItemDialog({
  order,
  item,
  confirmingPrice,
  onClose,
  onDone,
}: DialogProps & { item: ItemView; confirmingPrice: boolean }) {
  const defaults = toEditValues(item);
  const form = useForm<EditItemValues, unknown, UpdateItemInput>({
    defaultValues: confirmingPrice ? { ...defaults, priceUnknown: false } : defaults,
    resolver: editItemResolver(item.id),
  });
  const action = useProductAction(order.id);
  const { errors } = form.formState;
  const [priceUnknown, requested] = useWatch({
    control: form.control,
    name: ['priceUnknown', 'requestedQuantity'],
  });
  const limits = itemLimits(order, item);
  // La fecha solo importa si algo está por llegar, ahora o al subir la cantidad.
  const awaiting =
    item.pendingQuantity + item.orderedQuantity > 0 ||
    item.expectedArrivalDate !== null ||
    toNumber(requested) > item.requestedQuantity;

  let quantityHint = 'Las unidades que añadas quedan por confirmar.';
  if (limits.hasHistory) {
    quantityHint =
      'Solo puede aumentar: tiene unidades encargadas, rechazadas o entregadas. Para reducir, rechaza unidades.';
  } else if (limits.prepared > 0) {
    quantityHint = `No puede bajar de ${limits.prepared}: están en la entrega preparada.`;
  }

  const send = (input: UpdateItemInput) =>
    action.send({ type: 'update_item', input }, () => onDone('Producto actualizado.', item.id));

  return (
    <Dialog
      title={confirmingPrice ? `Confirmar precio de ${item.name}` : `Editar ${item.name}`}
      busy={action.busy}
      onClose={onClose}
    >
      <form
        noValidate
        onSubmit={(event) => void form.handleSubmit(send)(event)}
        className="space-y-4"
      >
        {limits.delivered && (
          <Note>Ya hubo una entrega de este producto: su nombre y su precio no cambian.</Note>
        )}
        <Field label="Nombre del producto" error={errors.name?.message}>
          {(control) => (
            <input
              {...control}
              {...form.register('name')}
              autoComplete="off"
              disabled={limits.delivered}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Cantidad solicitada"
            error={errors.requestedQuantity?.message}
            hint={quantityHint}
          >
            {(control) => (
              <input
                {...control}
                {...form.register('requestedQuantity')}
                inputMode="numeric"
                autoComplete="off"
              />
            )}
          </Field>
          <PriceField
            amount={form.register('unitPriceCents')}
            unknown={form.register('priceUnknown', { deps: ['unitPriceCents'] })}
            isUnknown={priceUnknown}
            locked={limits.delivered}
            error={errors.unitPriceCents?.message}
            autoFocus={confirmingPrice}
          />
        </div>
        {awaiting && (
          <Field
            label="Fecha estimada de llegada (opcional)"
            error={errors.expectedArrivalDate?.message}
          >
            {(control) => (
              <input {...control} {...form.register('expectedArrivalDate')} type="date" />
            )}
          </Field>
        )}
        <SubmitArea
          label="Guardar producto"
          busyLabel="Guardando…"
          busy={action.busy}
          invalid={Object.keys(errors).length > 0}
          failure={action.failure}
        >
          <Cancel busy={action.busy} onClose={onClose} />
        </SubmitArea>
      </form>
    </Dialog>
  );
}

const OPERATIONS = {
  accept_wait: {
    title: 'Aceptar espera',
    intro: 'El cliente acepta esperar: las unidades pasan de por confirmar a encargadas.',
    quantity: 'Unidades que acepta esperar',
    submit: 'Registrar espera',
    done: 'Espera registrada.',
  },
  register_arrival: {
    title: 'Registrar llegada',
    intro: 'Las unidades encargadas que llegaron pasan a disponibles.',
    quantity: 'Unidades que llegaron',
    submit: 'Registrar llegada',
    done: 'Llegada registrada.',
  },
  reject: {
    title: 'Rechazar unidades',
    intro: 'Unidades que ya no se van a entregar. La línea y su historial se conservan.',
    quantity: 'Unidades a rechazar',
    submit: 'Rechazar',
    done: 'Unidades rechazadas.',
  },
  correct_availability: {
    title: 'Corregir disponibilidad',
    intro: 'Cuántas unidades sin entregar hay disponibles ahora.',
    quantity: 'Disponibles ahora',
    submit: 'Corregir disponibilidad',
    done: 'Disponibilidad corregida.',
  },
} as const satisfies Record<OperationType, unknown>;

const SOURCE_LABELS = { pending: 'Por confirmar', ordered: 'Encargadas', available: 'Disponibles' };
const SOURCES = ['pending', 'ordered', 'available'] as const;
const COUNTERPARTS = ['pending', 'ordered'] as const;

export function OperationDialog({
  order,
  item,
  type,
  unsaved,
  onClose,
  onDone,
}: DialogProps & { item: ItemView; type: OperationType; unsaved: boolean }) {
  const limits = itemLimits(order, item);
  const sources = SOURCES.filter((source) => limits.rejectable[source] > 0);
  // Lo habitual es gestionar todo lo que espera; rechazar empieza en una unidad.
  const initialQuantity = {
    accept_wait: item.pendingQuantity,
    register_arrival: item.orderedQuantity,
    reject: 1,
    correct_availability: 0,
  }[type];
  const form = useForm<OperationValues, unknown, ItemOperationInput>({
    defaultValues: {
      quantity: String(initialQuantity),
      from: sources[0] ?? 'pending',
      availableQuantity: String(item.availableQuantity),
      counterpart: item.pendingQuantity === 0 && item.orderedQuantity > 0 ? 'ordered' : 'pending',
    },
    resolver: operationResolver(type, item.id),
  });
  const action = useProductAction(order.id);
  const { errors } = form.formState;
  const [quantity, from, counterpart] = useWatch({
    control: form.control,
    name: ['quantity', 'from', 'counterpart'],
  });
  const text = OPERATIONS[type];
  const correcting = type === 'correct_availability';

  const limit = {
    accept_wait: item.pendingQuantity,
    register_arrival: item.orderedQuantity,
    reject: limits.rejectable[from],
    correct_availability: limits.availability.max[counterpart],
  }[type];
  let hint = correcting ? `Entre ${limits.availability.min} y ${limit}.` : `Hasta ${limit}.`;
  if (limits.prepared > 0 && (correcting || from === 'available')) {
    hint += ` ${limits.prepared} en la entrega preparada no se pueden retirar.`;
  }

  // Rechazar lo último cierra el pedido: se avisa antes, preguntando al dominio.
  const rejected = type === 'reject' ? toNumber(quantity) : NaN;
  const after =
    Number.isInteger(rejected) && rejected > 0 && rejected <= limit
      ? statusAfter(order, { type: 'reject', itemId: item.id, quantity: rejected, from })
      : undefined;
  const closes = after === 'cancelled' || after === 'delivered';

  const send = (input: ItemOperationInput) =>
    action.send({ type: 'apply_item_operation', input }, () => onDone(text.done, item.id));

  return (
    <Dialog title={`${text.title}: ${item.name}`} busy={action.busy} onClose={onClose}>
      <form
        noValidate
        onSubmit={(event) => void form.handleSubmit(send)(event)}
        className="space-y-4"
      >
        <Note>{text.intro}</Note>
        {type === 'reject' && (
          <Choices
            legend="¿De cuáles?"
            options={sources}
            labels={{
              pending: `${SOURCE_LABELS.pending} (${limits.rejectable.pending})`,
              ordered: `${SOURCE_LABELS.ordered} (${limits.rejectable.ordered})`,
              available: `${SOURCE_LABELS.available} (${limits.rejectable.available})`,
            }}
            registration={form.register('from')}
            error={errors.from?.message}
          />
        )}
        {correcting && (
          <Choices
            legend="La diferencia sale de, o vuelve a"
            options={COUNTERPARTS}
            labels={{
              pending: `${SOURCE_LABELS.pending} (${item.pendingQuantity})`,
              ordered: `${SOURCE_LABELS.ordered} (${item.orderedQuantity})`,
            }}
            registration={form.register('counterpart')}
            error={errors.counterpart?.message}
          />
        )}
        <Field
          label={text.quantity}
          error={(correcting ? errors.availableQuantity : errors.quantity)?.message}
          hint={hint}
        >
          {(control) => (
            <input
              {...control}
              {...form.register(correcting ? 'availableQuantity' : 'quantity')}
              inputMode="numeric"
              autoComplete="off"
              data-autofocus
            />
          )}
        </Field>
        {type === 'reject' && (
          <div
            role="status"
            className="border-line border-l-tone-danger rounded-control space-y-1 border border-l-4 p-3 text-sm"
          >
            <p className="font-semibold">El rechazo no se puede deshacer.</p>
            {closes && (
              <p>
                No quedará nada por entregar: el pedido pasará a {ORDER_STATUS_LABELS[after]} y ya
                no admitirá cambios.
              </p>
            )}
            {closes && unsaved && (
              <p className="text-tone-danger font-semibold">
                Los cambios sin guardar de los datos del pedido se perderán.
              </p>
            )}
          </div>
        )}
        <SubmitArea
          label={
            type === 'reject' && after !== undefined
              ? `Rechazar ${rejected} ${rejected === 1 ? 'unidad' : 'unidades'}`
              : text.submit
          }
          busyLabel="Guardando…"
          busy={action.busy}
          invalid={Object.keys(errors).length > 0}
          failure={action.failure}
          danger={type === 'reject'}
        >
          <Cancel busy={action.busy} onClose={onClose} />
        </SubmitArea>
      </form>
    </Dialog>
  );
}

export function RemoveItemDialog({
  order,
  item,
  onClose,
  onDone,
}: DialogProps & { item: ItemView }) {
  const action = useProductAction(order.id);
  return (
    <Dialog title={`¿Quitar ${item.name}?`} busy={action.busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          action.send({ type: 'remove_item', input: { itemId: item.id } }, () =>
            onDone('Producto quitado.'),
          );
        }}
      >
        <Note>
          La línea desaparece del pedido y no queda registro. No es un rechazo: para conservar el
          historial, usa «Rechazar unidades».
        </Note>
        <SubmitArea
          label="Quitar producto"
          busyLabel="Quitando…"
          busy={action.busy}
          invalid={false}
          failure={action.failure}
          danger
        >
          {/* El foco empieza en lo seguro. */}
          <Cancel busy={action.busy} onClose={onClose} autoFocus />
        </SubmitArea>
      </form>
    </Dialog>
  );
}
