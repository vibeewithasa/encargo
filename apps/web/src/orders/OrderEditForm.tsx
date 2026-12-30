import type { OrderView, UpdateOrderInput } from '@encargo/shared';
import { useEffect, useRef } from 'react';
import { FormProvider, useForm } from 'react-hook-form';
import { useOrderWrites, type useUpdateOrder } from './api.ts';
import { CustomerSection, DeliverySection, NotesSection } from './form/GeneralFields.tsx';
import { SubmitArea } from './form/SubmitArea.tsx';
import { toGeneralValues, updateResolver, type GeneralValues } from './form/values.ts';

export function OrderEditForm({
  order,
  save,
  onDirtyChange,
}: {
  order: OrderView;
  save: ReturnType<typeof useUpdateOrder>;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const form = useForm<GeneralValues, unknown, UpdateOrderInput>({
    defaultValues: toGeneralValues(order),
    // Una relectura actualiza lo que no se ha tocado y respeta lo que se está escribiendo.
    values: toGeneralValues(order),
    resetOptions: { keepDirtyValues: true },
    resolver: updateResolver(order),
  });
  const sending = useRef(false);
  const { lock } = useOrderWrites(order.id);
  const delivered = order.deliveries.some((delivery) => delivery.deliveredAt !== null);
  // Se leen siempre: React Hook Form solo avisa de lo que se consultó al pintar.
  const { errors, isDirty } = form.formState;

  // Quien cambia productos necesita saber si aquí hay algo sin guardar.
  useEffect(() => onDirtyChange(isDirty), [isDirty, onDirtyChange]);

  // Si llega una entrega mientras se editaba, lo que ya no se puede cambiar vuelve a lo guardado.
  const { resetField } = form;
  useEffect(() => {
    if (!delivered) return;
    resetField('fulfillmentMode');
    resetField('deliveryPreference');
  }, [delivered, resetField]);

  function send(input: UpdateOrderInput) {
    if (sending.current || save.blocked()) return;
    sending.current = true;
    const submitted = JSON.stringify(form.getValues());
    save.mutate(input, {
      onSuccess: (saved) => {
        // Se muestra lo guardado, ya normalizado, salvo que se haya seguido escribiendo.
        const typedSince = JSON.stringify(form.getValues()) !== submitted;
        form.reset(toGeneralValues(saved), { keepDirtyValues: typedSince });
      },
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return (
    <FormProvider {...form}>
      <form
        noValidate
        aria-label="Datos del pedido"
        onSubmit={(event) => void form.handleSubmit(send)(event)}
        className="panel divide-line divide-y"
      >
        <CustomerSection />
        <DeliverySection locked={delivered} />
        <NotesSection />
        <div className="px-4 pb-4 sm:px-5 sm:pb-5">
          <SubmitArea
            label="Guardar cambios"
            busyLabel="Guardando…"
            busy={save.isPending}
            blocked={lock && 'Podrás guardar cuando se confirme el estado del pedido.'}
            invalid={Object.keys(errors).length > 0}
            failure={save.error?.message}
            success={save.isSuccess && !isDirty ? 'Cambios guardados.' : undefined}
          />
        </div>
      </form>
    </FormProvider>
  );
}
