/**
 * Preparar, corregir, confirmar y descartar una entrega, y cancelar el pedido. Cada diálogo guarda
 * su propia petición y muestra su propio fallo.
 */
import {
  MAX_TEXT_LENGTH,
  ORDER_STATUS_LABELS,
  PAYMENT_AGREEMENT_LABELS,
  PAYMENT_AGREEMENTS,
  type Delivery,
  type OrderView,
  type PrepareDeliveryInput,
  type UpdateDeliveryInput,
} from '@encargo/shared';
import { useForm, useWatch } from 'react-hook-form';
import { CancelButton, Dialog, Note } from '../../ui/Dialog.tsx';
import { useOrderAction, useStatusChange, useSubmitOnce } from '../api.ts';
import {
  prepareResolver,
  toDeliveryValues,
  updateDeliveryResolver,
  type DeliveryValues,
} from '../form/delivery-values.ts';
import { Choices, Field, FieldError } from '../form/Field.tsx';
import { SubmitArea } from '../form/SubmitArea.tsx';
import { DeliveryContent } from './DeliveryContent.tsx';
import { statusAfterConfirm } from './limits.ts';

export interface DeliveryDialogProps {
  order: OrderView;
  onClose: () => void;
  /** Ya guardado: qué contar. */
  onDone: (message: string) => void;
}

const AGREEMENT_OPTIONS = ['', ...PAYMENT_AGREEMENTS] as const;
const AGREEMENT_LABELS = { '': 'Por definir', ...PAYMENT_AGREEMENT_LABELS };

function ProductQuantities({
  order,
  register,
  rows,
  errors,
}: {
  order: OrderView;
  register: ReturnType<typeof useForm<DeliveryValues>>['register'];
  rows: DeliveryValues['items'];
  errors: ReturnType<typeof useForm<DeliveryValues>>['formState']['errors']['items'];
}) {
  const listError = errors?.message ?? errors?.root?.message;
  const unavailable = order.items.filter((item) => item.availableQuantity === 0);

  return (
    <fieldset className="space-y-3">
      <legend className="mb-1.5 text-sm font-semibold">Qué se entrega</legend>
      {rows.map(({ orderItemId }, row) => {
        const item = order.items.find((line) => line.id === orderItemId);
        if (!item) return null;
        const details = [
          `Disponibles: ${item.availableQuantity} de ${item.requestedQuantity} solicitadas`,
          item.deliveredQuantity > 0 && `entregadas: ${item.deliveredQuantity}`,
          item.pendingQuantity > 0 && `por confirmar: ${item.pendingQuantity}`,
          item.orderedQuantity > 0 && `encargadas: ${item.orderedQuantity}`,
        ].filter(Boolean);
        const unpriced =
          item.unitPriceCents === null ? ' Sin precio: habrá que definirlo para confirmar.' : '';
        return (
          <Field
            key={orderItemId}
            label={`Unidades de ${item.name}`}
            error={errors?.[row]?.quantity?.message}
            hint={`${details.join(', ')}.${unpriced}`}
          >
            {(control) => (
              <input
                {...control}
                {...register(`items.${row}.quantity`)}
                inputMode="numeric"
                autoComplete="off"
              />
            )}
          </Field>
        );
      })}
      <FieldError id="delivery-items-error">{listError}</FieldError>
      <Note>Deja 0 en lo que no va en esta entrega.</Note>
      {unavailable.length > 0 && (
        <Note>Sin unidades disponibles: {unavailable.map((item) => item.name).join(', ')}.</Note>
      )}
    </fieldset>
  );
}

/** Con `prepared` corrige la preparación; sin ella, la crea. */
export function DeliveryFormDialog({
  order,
  prepared,
  unsaved,
  onClose,
  onDone,
}: DeliveryDialogProps & { prepared?: Delivery | undefined; unsaved: boolean }) {
  const local = order.fulfillmentMode === 'local_delivery';
  const form = useForm<DeliveryValues, unknown, PrepareDeliveryInput | UpdateDeliveryInput>({
    defaultValues: toDeliveryValues(order, prepared),
    resolver: prepared ? updateDeliveryResolver(prepared.id, local) : prepareResolver(local),
  });
  const action = useSubmitOnce(useOrderAction(order.id));
  const { errors } = form.formState;
  const [agreement, rows] = useWatch({
    control: form.control,
    name: ['paymentAgreement', 'items'],
  });

  const send = (input: PrepareDeliveryInput | UpdateDeliveryInput) =>
    action.send(
      'deliveryId' in input
        ? { type: 'update_prepared_delivery', input }
        : { type: 'prepare_delivery', input },
      () => onDone(prepared ? 'Preparación guardada.' : 'Entrega preparada.'),
    );

  return (
    <Dialog
      title={prepared ? 'Editar la entrega preparada' : 'Preparar entrega'}
      busy={action.busy}
      onClose={onClose}
    >
      <form
        noValidate
        onSubmit={(event) => void form.handleSubmit(send)(event)}
        className="space-y-4"
      >
        <Note>
          Preparar no entrega nada: las unidades cuentan como entregadas solo al confirmar.
          {order.deliveryPreference === 'complete' &&
            ' Este pedido pide entrega completa: para confirmar tendrá que incluir todo lo que falta.'}
        </Note>
        <ProductQuantities
          order={order}
          register={form.register}
          rows={rows}
          errors={errors.items}
        />
        {local && (
          <>
            {prepared ? (
              <Field
                label="Dirección de esta entrega"
                error={errors.deliveryAddress?.message}
                hint="Solo cambia esta entrega, no los datos del pedido."
              >
                {(control) => (
                  <textarea
                    {...control}
                    {...form.register('deliveryAddress')}
                    rows={2}
                    maxLength={MAX_TEXT_LENGTH + 1}
                    autoComplete="off"
                    className="control py-2"
                  />
                )}
              </Field>
            ) : (
              <Note>
                Irá a la dirección guardada del pedido: <strong>{order.deliveryAddress}</strong>.
                Después puedes cambiarla solo para esta entrega.
              </Note>
            )}
            <Field
              label="Costo de envío (MXN)"
              error={errors.shippingCostCents?.message}
              hint={
                agreement === 'business_collects_all'
                  ? 'Hace falta para confirmar, porque lo cobra el negocio.'
                  : 'Vacío: aún no se sabe. 0: sin costo.'
              }
            >
              {(control) => (
                <input
                  {...control}
                  {...form.register('shippingCostCents')}
                  inputMode="decimal"
                  autoComplete="off"
                />
              )}
            </Field>
            <Choices
              legend="Acuerdo de pago"
              options={AGREEMENT_OPTIONS}
              labels={AGREEMENT_LABELS}
              registration={form.register('paymentAgreement')}
              error={errors.paymentAgreement?.message}
              stacked
            />
          </>
        )}
        {unsaved && (
          <Note>
            Hay cambios sin guardar en los datos del pedido: esta entrega usa lo que está guardado.
          </Note>
        )}
        <SubmitArea
          label={prepared ? 'Guardar preparación' : 'Preparar entrega'}
          busyLabel="Guardando…"
          busy={action.busy}
          invalid={Object.keys(errors).length > 0}
          failure={action.failure}
          sticky
        >
          <CancelButton busy={action.busy} onClose={onClose} />
        </SubmitArea>
      </form>
    </Dialog>
  );
}

export function ConfirmDeliveryDialog({
  order,
  delivery,
  unsaved,
  onClose,
  onDone,
}: DeliveryDialogProps & { delivery: Delivery; unsaved: boolean }) {
  const action = useSubmitOnce(useOrderAction(order.id));
  const after = statusAfterConfirm(order, delivery.id);
  const closes = after === 'delivered' || after === 'cancelled';
  const first = order.deliveries.every(({ deliveredAt }) => deliveredAt === null);

  return (
    <Dialog title="¿Confirmar la entrega?" busy={action.busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          action.send({ type: 'confirm_delivery', input: { deliveryId: delivery.id } }, () =>
            onDone('Entrega confirmada.'),
          );
        }}
        className="space-y-4 text-sm"
      >
        <DeliveryContent order={order} delivery={delivery} />
        <div className="border-line border-l-tone-danger rounded-control space-y-1 border border-l-4 p-3">
          <p className="font-semibold">Confirmar no se puede deshacer.</p>
          <p>La entrega quedará en el historial y no se podrá modificar.</p>
          {closes && (
            <p>
              No quedará nada por entregar: el pedido pasará a {ORDER_STATUS_LABELS[after]} y ya no
              admitirá cambios.
            </p>
          )}
          {first && !closes && (
            <p>Después ya no cambiarán la modalidad ni la preferencia del pedido.</p>
          )}
          {unsaved && (closes || first) && (
            <p className="text-tone-danger font-semibold">
              {closes
                ? 'Los cambios sin guardar de los datos del pedido se perderán.'
                : 'Si cambiaste la modalidad o la preferencia sin guardar, se descartarán.'}
            </p>
          )}
        </div>
        <SubmitArea
          label="Confirmar entrega"
          busyLabel="Confirmando…"
          busy={action.busy}
          invalid={false}
          failure={action.failure}
          danger
          sticky
        >
          {/* El foco empieza en lo seguro. */}
          <CancelButton busy={action.busy} onClose={onClose} autoFocus />
        </SubmitArea>
      </form>
    </Dialog>
  );
}

export function DiscardDeliveryDialog({
  order,
  delivery,
  onClose,
  onDone,
}: DeliveryDialogProps & { delivery: Delivery }) {
  const action = useSubmitOnce(useOrderAction(order.id));
  return (
    <Dialog title="¿Descartar la preparación?" busy={action.busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          action.send(
            { type: 'discard_prepared_delivery', input: { deliveryId: delivery.id } },
            () => onDone('Preparación descartada.'),
          );
        }}
      >
        <Note>
          No se ha entregado nada. Las unidades quedan libres y se pierden los datos de reparto de
          esta preparación.
        </Note>
        <SubmitArea
          label="Descartar preparación"
          busyLabel="Descartando…"
          busy={action.busy}
          invalid={false}
          failure={action.failure}
          danger
        >
          <CancelButton busy={action.busy} onClose={onClose} autoFocus label="Conservar" />
        </SubmitArea>
      </form>
    </Dialog>
  );
}

export function CancelOrderDialog({
  order,
  unsaved,
  onClose,
  onDone,
}: DeliveryDialogProps & { unsaved: boolean }) {
  const action = useSubmitOnce(useStatusChange(order.id));
  return (
    <Dialog title="¿Cancelar el pedido?" busy={action.busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          action.send({ status: 'cancelled' }, () => onDone('Pedido cancelado.'));
        }}
        className="space-y-2"
      >
        <Note>
          No se puede deshacer. El pedido queda de solo lectura, con sus productos y cantidades como
          registro.
        </Note>
        {unsaved && (
          <p className="text-tone-danger text-sm font-semibold">
            Los cambios sin guardar de los datos del pedido se perderán.
          </p>
        )}
        <SubmitArea
          label="Cancelar pedido"
          busyLabel="Cancelando…"
          busy={action.busy}
          invalid={false}
          failure={action.failure}
          danger
        >
          <CancelButton busy={action.busy} onClose={onClose} autoFocus label="Volver" />
        </SubmitArea>
      </form>
    </Dialog>
  );
}

/** Soltar a mano la pausa de un pedido cuyo «Listo» quedó sin confirmar. No envía nada. */
export function ResumeOrderDialog({
  onClose,
  onConfirm,
}: {
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog title="¿Continuar gestionando el pedido?" busy={false} onClose={onClose}>
      <Note>
        No pudimos confirmar el resultado de la solicitud anterior. Es posible que el servidor todavía
        la esté procesando y que el pedido pase a «Listo» más tarde. Si continúas, revisa su estado
        antes de hacer otros cambios.
      </Note>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="button button-primary" onClick={onConfirm}>
          Continuar
        </button>
        <CancelButton busy={false} onClose={onClose} autoFocus />
      </div>
    </Dialog>
  );
}
