/** Datos generales del pedido: los comparten el alta y la edición. */
import {
  DELIVERY_PREFERENCE_LABELS,
  DELIVERY_PREFERENCES,
  FULFILLMENT_MODE_LABELS,
  FULFILLMENT_MODES,
} from '@encargo/shared';
import type { ReactNode } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { Choices, Field } from './Field.tsx';
import type { GeneralValues } from './values.ts';

export function Section({
  title,
  titleId,
  action,
  children,
}: {
  title: string;
  /** Para poder llevar el foco al título tras una acción. */
  titleId?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id={titleId}
          tabIndex={titleId ? -1 : undefined}
          className="font-display text-lg font-semibold"
        >
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function CustomerSection() {
  const { register, formState } = useFormContext<GeneralValues>();
  const { errors } = formState;
  return (
    <Section title="Cliente">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre del cliente" error={errors.customerName?.message}>
          {(control) => <input {...control} {...register('customerName')} autoComplete="off" />}
        </Field>
        <Field
          label="Teléfono"
          error={errors.customerPhone?.message}
          hint="10 dígitos; admite +52."
        >
          {(control) => (
            <input {...control} {...register('customerPhone')} type="tel" autoComplete="off" />
          )}
        </Field>
      </div>
    </Section>
  );
}

export function DeliverySection({ locked = false }: { locked?: boolean }) {
  const { register, formState } = useFormContext<GeneralValues>();
  const { errors } = formState;
  const mode = useWatch<GeneralValues, 'fulfillmentMode'>({ name: 'fulfillmentMode' });
  return (
    <Section title="Entrega">
      {locked && (
        <p className="text-muted text-sm">
          Ya hay entregas: la modalidad y la preferencia no se pueden cambiar.
        </p>
      )}
      <fieldset disabled={locked} className="space-y-4">
        <Choices
          legend="Modalidad"
          options={FULFILLMENT_MODES}
          labels={FULFILLMENT_MODE_LABELS}
          // Al cambiar de modalidad, la dirección se vuelve a comprobar o deja de exigirse.
          registration={register('fulfillmentMode', { deps: ['deliveryAddress'] })}
          error={errors.fulfillmentMode?.message}
        />
        <Choices
          legend="Preferencia"
          options={DELIVERY_PREFERENCES}
          labels={DELIVERY_PREFERENCE_LABELS}
          registration={register('deliveryPreference')}
          error={errors.deliveryPreference?.message}
        />
      </fieldset>
      {mode === 'local_delivery' && (
        <div className="motion-enter">
          <Field label="Dirección de entrega" error={errors.deliveryAddress?.message}>
            {(control) => (
              <textarea
                {...control}
                {...register('deliveryAddress')}
                rows={2}
                autoComplete="off"
                className="control py-2"
              />
            )}
          </Field>
        </div>
      )}
    </Section>
  );
}

export function NotesSection() {
  const { register, formState } = useFormContext<GeneralValues>();
  return (
    <Section title="Notas">
      <Field label="Notas del pedido (opcional)" error={formState.errors.notes?.message}>
        {(control) => (
          <textarea {...control} {...register('notes')} rows={3} className="control py-2" />
        )}
      </Field>
    </Section>
  );
}
