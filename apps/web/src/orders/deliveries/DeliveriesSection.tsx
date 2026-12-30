/**
 * Entregas y estado del pedido: la preparación activa con su siguiente paso y lo que la impide, el
 * historial de lo entregado, que solo se lee, y la cancelación.
 */
import {
  ORDER_STATUS_LABELS,
  preparedDelivery,
  type Delivery,
  type DomainErrorCode,
  type OrderView,
  type StatusChangeInput,
} from '@encargo/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../ui/Icon.tsx';
import {
  checkOrder,
  isRejection,
  useMarkReady,
  useOrderWrites,
  useStatusChange,
  useSubmitOnce,
} from '../api.ts';
import { Section } from '../form/GeneralFields.tsx';
import { formatDay, formatTime } from '../format.ts';
import { DeliveryContent } from './DeliveryContent.tsx';
import {
  CancelOrderDialog,
  ConfirmDeliveryDialog,
  DeliveryFormDialog,
  DiscardDeliveryDialog,
  ResumeOrderDialog,
  type DeliveryDialogProps,
} from './DeliveryDialogs.tsx';
import { canReleaseReady, orderLock, releaseReady } from '../optimistic.ts';
import { canPrepare, confirmationBlockers, statusOptions } from './limits.ts';

const TITLE_ID = 'deliveries-title';
const PREPARED_ID = 'prepared-delivery';
/** No es un éxito: se anuncia sin su color. */
const RELEASED =
  'Puedes seguir gestionando el pedido. Revisa su estado antes de hacer otros cambios.';

/** `delivery` guarda cómo era al abrir, por si cambia mientras el diálogo sigue abierto. */
type Open =
  | { action: 'prepare' }
  | { action: 'cancel' }
  | { action: 'resume' }
  | { action: 'edit' | 'confirm' | 'discard'; delivery: Delivery };

const HOW_TO_SOLVE: Partial<Record<DomainErrorCode, string>> = {
  ORDER_NOT_COMPLETE:
    'En Productos, registra la espera y la llegada o rechaza esas unidades; o cambia la preferencia a parcial en los datos del pedido.',
  DELIVERY_NOT_COMPLETE: 'Edita la entrega e incluye todo lo disponible.',
  UNKNOWN_PRICE: 'Confirma el precio en Productos.',
  DELIVERY_ADDRESS_REQUIRED: 'Edita la entrega.',
  PAYMENT_AGREEMENT_REQUIRED: 'Edita la entrega.',
  SHIPPING_COST_REQUIRED: 'Edita la entrega.',
};

const STAGES = [
  { status: 'ready', label: 'Marcar como listo', done: 'Pedido marcado como listo.' },
  { status: 'out_for_delivery', label: 'Iniciar reparto', done: 'Reparto iniciado.' },
  { status: 'preparing', label: 'Volver a preparación', done: 'El pedido volvió a preparación.' },
] as const satisfies { status: StatusChangeInput['status']; label: string; done: string }[];

function Prepared({
  order,
  delivery,
  onPick,
  onReady,
  onStage,
}: {
  order: OrderView;
  delivery: Delivery;
  onPick: (action: 'edit' | 'confirm' | 'discard') => void;
  onReady: () => void;
  onStage: (message: string) => void;
}) {
  const change = useSubmitOnce(useStatusChange(order.id));
  const { writing, lock } = useOrderWrites(order.id);
  const locked = Boolean(lock);
  const blockers = confirmationBlockers(order, delivery.id);
  const options = statusOptions(order);
  const delivered = order.deliveries.some(({ deliveredAt }) => deliveredAt !== null);

  const stage = ({ status, label, done }: (typeof STAGES)[number]) => {
    // Solo «En preparación → Listo» es optimista; desde «En reparto» se espera la respuesta. Se
    // puede repetir aunque su resultado anterior siga en duda.
    const optimistic = status === 'ready' && order.status === 'preparing';
    return (
      options[status] && (
        <button
          key={status}
          type="button"
          className="button"
          aria-disabled={optimistic ? writing : change.busy || locked}
          onClick={() => {
            if (optimistic) {
              if (writing) return;
              // El botón va a desaparecer: el foco pasa antes a algo que se queda.
              document.getElementById(PREPARED_ID)?.focus();
              return onReady();
            }
            change.send({ status }, () => {
              onStage(done);
              document.getElementById(PREPARED_ID)?.focus();
            });
          }}
        >
          {label}
        </button>
      )
    );
  };
  const [ready, outForDelivery, preparing] = STAGES;

  return (
    <div className="border-line border-l-tone-pending rounded-control space-y-3 border border-l-4 p-3 text-sm">
      <div>
        <h3 id={PREPARED_ID} tabIndex={-1} className="font-semibold">
          Entrega preparada
        </h3>
        <p className="text-muted">Todavía no se ha entregado.</p>
      </div>
      <DeliveryContent order={order} delivery={delivery} />
      {blockers.length > 0 && (
        <div>
          <p className="text-tone-pending flex items-center gap-1 font-semibold">
            <Icon name="alert" />
            Para confirmar falta:
          </p>
          <ul aria-label="Impedimentos para confirmar" className="list-disc space-y-1 pl-5">
            {blockers.map(({ code, message }) => (
              <li key={code}>
                {message} <span className="text-muted">{HOW_TO_SOLVE[code]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {delivered && (
        <p className="text-muted">
          Con entregas realizadas, el pedido sigue como parcialmente entregado hasta completarse.
        </p>
      )}
      {change.failure && !change.busy && (
        <p role="alert" className="text-tone-danger font-semibold">
          No se pudo cambiar el estado. {change.failure}
        </p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {blockers.length === 0 && (
          <button
            type="button"
            className="button button-primary"
            aria-disabled={locked}
            onClick={() => onPick('confirm')}
          >
            Confirmar entrega
          </button>
        )}
        {stage(ready)}
        {stage(outForDelivery)}
        <button
          type="button"
          className="button"
          aria-disabled={locked}
          onClick={() => onPick('edit')}
        >
          Editar entrega
        </button>
        <details className="group basis-full">
          <summary
            className="button button-quiet -ml-3.5"
            aria-label="Más acciones: entrega preparada"
          >
            Más acciones
            <Icon
              name="chevronDown"
              className="size-4 transition-transform group-open:rotate-180"
            />
          </summary>
          <div className="motion-enter flex flex-wrap gap-2 pt-2">
            {stage(preparing)}
            <button
              type="button"
              className="button button-danger"
              aria-disabled={locked}
              onClick={() => onPick('discard')}
            >
              Descartar entrega
            </button>
          </div>
        </details>
      </div>
    </div>
  );
}

/** Por qué no hay nada que preparar, o qué frenará la confirmación. */
function preparationNote(order: OrderView) {
  const waiting = order.items.reduce(
    (sum, item) => sum + item.pendingQuantity + item.orderedQuantity,
    0,
  );
  if (!canPrepare(order)) {
    return 'No hay unidades disponibles para preparar. Registra llegadas o corrige la disponibilidad en Productos.';
  }
  if (order.deliveryPreference === 'complete' && waiting > 0) {
    return `El pedido pide entrega completa: para confirmar habrá que resolver ${waiting} ${waiting === 1 ? 'unidad' : 'unidades'} por confirmar o encargadas.`;
  }
  return undefined;
}

const ALERT =
  'motion-enter border-line border-l-tone-danger rounded-control space-y-2 border border-l-4 p-3 text-sm';

/** Un «Marcar como listo» que ya terminó mal. No depende de que siga habiendo botón ni preparación. */
function ReadyFailure({ order, error, retry }: { order: OrderView; error: Error; retry: boolean }) {
  // Sin un rechazo del primer envío, si ya no hay duda es porque se leyó que se había guardado. Al
  // repetir, el rechazo puede deberse precisamente a eso.
  if (!isRejection(error) || retry) {
    return (
      <p role="status" className="text-tone-success text-sm font-semibold">
        No llegó la confirmación, pero el servidor muestra el pedido como{' '}
        {ORDER_STATUS_LABELS[order.status]}.
      </p>
    );
  }
  return (
    <div role="alert" className={ALERT}>
      <p className="text-tone-danger font-semibold">No se pudo cambiar el estado. {error.message}</p>
    </div>
  );
}

/** No se sabe si «Listo» se guardó. Sigue a la vista, también tras recargar, hasta que se sepa. */
function ReadyUncertain({
  order,
  rejection,
  checked,
  onCheck,
  onRelease,
}: {
  order: OrderView;
  rejection: string | undefined;
  checked: string | undefined;
  onCheck: () => void;
  /** Solo cuando una comprobación correcta no resolvió la duda. */
  onRelease: (() => void) | undefined;
}) {
  const repeatable = order.status === 'preparing' && statusOptions(order).ready;
  return (
    <div role="alert" className={ALERT}>
      <p className="text-tone-danger font-semibold">No se pudo confirmar el estado.</p>
      <p>
        No sabemos si el servidor guardó «Listo»: la petición podría seguir en camino. Las demás
        acciones del pedido quedan en pausa.
      </p>
      <p>
        {repeatable
          ? 'Comprueba el estado o vuelve a marcarlo como listo.'
          : 'Ahora no se puede repetir. Comprueba el estado; si sigue sin confirmarse, podrás decidir si continuar.'}
      </p>
      {rejection && <p>El último intento fue rechazado: {rejection}</p>}
      {checked && <p className="font-semibold">{checked}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button" onClick={onCheck}>
          Comprobar estado
        </button>
        {onRelease && (
          <button type="button" className="button button-quiet" onClick={onRelease}>
            Continuar sin confirmar
          </button>
        )}
      </div>
    </div>
  );
}

function CancelOrder({
  order,
  locked,
  onPick,
}: {
  order: OrderView;
  locked: boolean;
  onPick: () => void;
}) {
  const { cancelled, cancelBlocker } = statusOptions(order);
  if (cancelled) {
    return (
      <button
        type="button"
        className="button button-danger"
        aria-disabled={locked}
        onClick={onPick}
      >
        Cancelar pedido
      </button>
    );
  }
  return (
    <p className="text-muted text-sm">
      {cancelBlocker?.code === 'CANCEL_AFTER_DELIVERY'
        ? `${cancelBlocker.message} Para cerrar lo que falta, rechaza las unidades en Productos.`
        : 'Para cancelar el pedido, descarta antes la entrega preparada.'}
    </p>
  );
}

export function DeliveriesSection({
  order,
  closed,
  unsaved,
}: {
  order: OrderView;
  closed: boolean;
  unsaved: boolean;
}) {
  const [open, setOpen] = useState<Open>();
  const [notice, setNotice] = useState('');
  const focusNext = useRef<string>(undefined);
  const prepared = preparedDelivery(order);
  const completed = order.deliveries.filter(({ deliveredAt }) => deliveredAt !== null);
  const note = !closed && !prepared ? preparationNote(order) : undefined;
  const ready = useMarkReady(order.id);
  const { lock } = useOrderWrites(order.id);
  const locked = Boolean(lock);
  const client = useQueryClient();
  /** Última comprobación a mano: qué contar y, si leyó bien, cuándo se pidió. */
  const [check, setCheck] = useState<{ orderId: string; message: string; askedAt?: number }>();
  const checked = check?.orderId === order.id ? check : undefined;
  const releasable =
    checked?.askedAt !== undefined && canReleaseReady(client, order.id, checked.askedAt);

  let progress: string | undefined;
  if (ready.last?.status === 'pending') {
    progress = ready.last.context?.failed
      ? 'Comprobando el estado en el servidor…'
      : 'Guardando estado…';
  }
  let outcome = notice;
  const saved = ready.last?.status === 'success' ? ready.last.data?.status : undefined;
  if (saved) {
    const now = ORDER_STATUS_LABELS[order.status];
    if (saved !== order.status) outcome = `El pedido cambió después: ahora está en ${now}.`;
    else if (saved === 'ready') outcome = 'Pedido marcado como listo.';
    else outcome = `El servidor dejó el pedido en ${now}.`;
  }
  const rejection =
    ready.last?.error && isRejection(ready.last.error) ? ready.last.error.message : undefined;

  // Cuando el botón usado desaparece, el foco pasa a algo que se queda.
  const remaining = () => (prepared && !closed ? PREPARED_ID : TITLE_ID);

  async function verify() {
    const orderId = order.id;
    setCheck(undefined);
    const read = await checkOrder(client, orderId);
    // Mientras tanto se pudo volver a enviar: esa lectura ya no dice nada.
    if (orderLock(client, orderId) === 'saving') return;
    if (!read) return setCheck({ orderId, message: 'No se pudo leer el pedido.' });
    const label = ORDER_STATUS_LABELS[read.order.status];
    if (orderLock(client, orderId)) {
      return setCheck({
        orderId,
        askedAt: read.askedAt,
        message: `El servidor muestra «${label}». Eso no demuestra que la petición haya terminado.`,
      });
    }
    ready.dismiss();
    setNotice(`Estado comprobado: el pedido está en ${label}.`);
    document.getElementById(remaining())?.focus();
  }

  /** Se comprueba otra vez al confirmar: con el diálogo abierto pudo cambiar algo. */
  function resume() {
    if (checked?.askedAt !== undefined && releaseReady(client, order.id, checked.askedAt)) {
      ready.dismiss();
      setCheck(undefined);
      setNotice(RELEASED);
    } else {
      setCheck({ orderId: order.id, message: 'No se pudo continuar. Comprueba el estado otra vez.' });
    }
    focusNext.current = remaining();
    setOpen(undefined);
  }

  // Si falló y la preparación ya no existe, el foco se habría quedado sin sitio.
  const failed = ready.last?.status === 'error';
  useEffect(() => {
    if (failed && document.activeElement === document.body) {
      document.getElementById(TITLE_ID)?.focus();
    }
  }, [failed]);

  // Tras guardar, el botón usado puede haber desaparecido. Se hace después de cerrar el diálogo,
  // que antes devuelve el foco a quien lo abrió.
  useEffect(() => {
    if (open || !focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = undefined;
  }, [open]);

  const pick = (next: Open) => {
    if (locked) return;
    ready.dismiss();
    setNotice('');
    setOpen(next);
  };

  const dialog: DeliveryDialogProps = {
    order,
    onClose: () => setOpen(undefined),
    onDone: (message) => {
      const keepsPrepared = open?.action === 'prepare' || open?.action === 'edit';
      focusNext.current = keepsPrepared ? PREPARED_ID : TITLE_ID;
      setNotice(message);
      setOpen(undefined);
    },
  };

  function renderDialog(current: Open) {
    if (current.action === 'resume') {
      return <ResumeOrderDialog onClose={() => setOpen(undefined)} onConfirm={resume} />;
    }
    if (current.action === 'cancel') return <CancelOrderDialog {...dialog} unsaved={unsaved} />;
    if (current.action === 'prepare') return <DeliveryFormDialog {...dialog} unsaved={unsaved} />;
    const opened = current.delivery;
    const delivery = order.deliveries.find(({ id }) => id === opened.id) ?? opened;
    if (current.action === 'edit') {
      return <DeliveryFormDialog {...dialog} prepared={delivery} unsaved={unsaved} />;
    }
    if (current.action === 'discard') {
      return <DiscardDeliveryDialog {...dialog} delivery={delivery} />;
    }
    return <ConfirmDeliveryDialog {...dialog} delivery={delivery} unsaved={unsaved} />;
  }

  return (
    <Section
      title="Entregas"
      titleId={TITLE_ID}
      action={
        !closed &&
        canPrepare(order) && (
          <button
            type="button"
            className="button"
            aria-disabled={locked}
            onClick={() => pick({ action: 'prepare' })}
          >
            Preparar entrega
          </button>
        )
      }
    >
      <p role="status" className="text-sm font-semibold empty:hidden">
        {progress ? (
          <span className="text-muted inline-flex items-center gap-1.5">
            <span className="bg-accent size-1.5 rounded-full motion-safe:animate-pulse" />
            {progress}
          </span>
        ) : (
          outcome && (
            <span className={outcome === RELEASED ? 'text-muted' : 'text-tone-success'}>
              {outcome}
            </span>
          )
        )}
      </p>
      {lock === 'unverified' ? (
        <ReadyUncertain
          order={order}
          rejection={rejection}
          checked={checked?.message}
          onCheck={() => void verify()}
          onRelease={releasable ? () => setOpen({ action: 'resume' }) : undefined}
        />
      ) : (
        ready.last?.status === 'error' &&
        ready.last.error && (
          <ReadyFailure
            order={order}
            error={ready.last.error}
            retry={ready.last.context?.retry ?? false}
          />
        )
      )}
      {note && <p className="text-muted text-sm">{note}</p>}
      {prepared && !closed && (
        <Prepared
          order={order}
          delivery={prepared}
          onPick={(action) => pick({ action, delivery: prepared })}
          onReady={() => {
            setNotice('');
            setCheck(undefined);
            ready.markReady();
          }}
          onStage={(message) => {
            ready.dismiss();
            setNotice(message);
          }}
        />
      )}
      {completed.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">Entregas completadas</h3>
          <ol aria-label="Entregas del pedido" className="divide-line divide-y">
            {completed.map((delivery) => (
              <li key={delivery.id} className="space-y-2 py-3 text-sm first:pt-0 last:pb-0">
                <p className="text-muted font-semibold">
                  Entregada el {formatDay(delivery.deliveredAt ?? '')},{' '}
                  {formatTime(delivery.deliveredAt ?? '')}
                </p>
                <DeliveryContent order={order} delivery={delivery} />
              </li>
            ))}
          </ol>
        </div>
      ) : (
        closed && <p className="text-muted text-sm">No se realizó ninguna entrega.</p>
      )}
      {!closed && (
        <div className="border-line border-t pt-4">
          <CancelOrder
            order={order}
            locked={locked}
            onPick={() => pick({ action: 'cancel' })}
          />
        </div>
      )}
      {open && renderDialog(open)}
    </Section>
  );
}
