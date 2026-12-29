/** Los campos de un producto y la lista del alta. Los de un pedido registrado reutilizan los campos. */
import { MAX_ITEMS } from '@encargo/shared';
import { useRef } from 'react';
import {
  useFieldArray,
  useFormContext,
  useWatch,
  type UseFormRegisterReturn,
} from 'react-hook-form';
import { Icon } from '../../ui/Icon.tsx';
import { Choices, Field } from './Field.tsx';
import { Section } from './GeneralFields.tsx';
import { AVAILABILITY_LABELS, emptyItem, type Availability, type OrderValues } from './values.ts';

const AVAILABILITY = Object.keys(AVAILABILITY_LABELS) as Availability[];

/** Precio en pesos o la marca de que aún no se sabe. Nunca un cero por omisión. */
export function PriceField({
  amount,
  unknown,
  isUnknown,
  locked = false,
  error,
  autoFocus = false,
}: {
  amount: UseFormRegisterReturn;
  unknown: UseFormRegisterReturn;
  isUnknown: boolean;
  locked?: boolean;
  error: string | undefined;
  autoFocus?: boolean;
}) {
  return (
    <div>
      <Field label="Precio unitario (MXN)" error={error}>
        {(control) => (
          <input
            {...control}
            {...amount}
            inputMode="decimal"
            autoComplete="off"
            disabled={isUnknown || locked}
            placeholder={isUnknown ? 'Por confirmar' : '0.00'}
            data-autofocus={autoFocus || undefined}
          />
        )}
      </Field>
      <label className="mt-2 flex min-h-8 cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" {...unknown} disabled={locked} className="accent-accent size-4" />
        Precio pendiente de confirmar
      </label>
    </div>
  );
}

/** `standalone` es un único producto fuera de la lista: sin número ni botón de quitar. */
export function ProductRow({
  index,
  onRemove,
  standalone = false,
}: {
  index: number;
  onRemove?: (() => void) | undefined;
  standalone?: boolean;
}) {
  const { register, formState } = useFormContext<OrderValues>();
  const item = useWatch<OrderValues, `items.${number}`>({ name: `items.${index}` });
  const errors = formState.errors.items?.[index];
  const path = `items.${index}` as const;
  // Corregir una cantidad vuelve a comprobar la que depende de ella.
  const deps = [`${path}.availableQuantity` as const];

  return (
    <fieldset className="motion-enter border-line space-y-4 border-t pt-4 first-of-type:border-t-0 first-of-type:pt-0">
      <legend className="sr-only">
        {standalone ? 'Datos del producto' : `Producto ${index + 1}`}
      </legend>
      {!standalone && (
        <div className="flex items-center justify-between gap-3">
          <span aria-hidden="true" className="text-muted text-xs font-semibold">
            Producto {index + 1}
          </span>
          {onRemove && (
            <button
              type="button"
              aria-label={`Quitar producto ${index + 1}`}
              onClick={onRemove}
              className="button button-quiet"
            >
              <Icon name="close" />
              Quitar
            </button>
          )}
        </div>
      )}

      <Field label="Nombre del producto" error={errors?.name?.message}>
        {(control) => <input {...control} {...register(`${path}.name`)} autoComplete="off" />}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cantidad" error={errors?.requestedQuantity?.message}>
          {(control) => (
            <input
              {...control}
              {...register(`${path}.requestedQuantity`, { deps })}
              inputMode="numeric"
              autoComplete="off"
            />
          )}
        </Field>
        <PriceField
          amount={register(`${path}.unitPriceCents`)}
          unknown={register(`${path}.priceUnknown`, { deps: [`${path}.unitPriceCents`] })}
          isUnknown={item.priceUnknown}
          error={errors?.unitPriceCents?.message}
        />
      </div>

      <Choices
        legend="Disponibilidad"
        options={AVAILABILITY}
        labels={AVAILABILITY_LABELS}
        registration={register(`${path}.availability`, { deps })}
      />

      {item.availability !== 'all' && (
        <div className="motion-enter grid gap-4 sm:grid-cols-2">
          {item.availability === 'partial' && (
            <Field label="Unidades disponibles ahora" error={errors?.availableQuantity?.message}>
              {(control) => (
                <input
                  {...control}
                  {...register(`${path}.availableQuantity`)}
                  inputMode="numeric"
                  autoComplete="off"
                />
              )}
            </Field>
          )}
          <Field
            label="Fecha estimada de llegada (opcional)"
            error={errors?.expectedArrivalDate?.message}
            hint="Lo que falta queda por confirmar con el cliente."
          >
            {(control) => (
              <input {...control} {...register(`${path}.expectedArrivalDate`)} type="date" />
            )}
          </Field>
        </div>
      )}
    </fieldset>
  );
}

export function ProductsSection() {
  const { fields, append, remove } = useFieldArray<OrderValues, 'items'>({ name: 'items' });
  const addButton = useRef<HTMLButtonElement>(null);

  return (
    <Section title="Productos">
      {fields.map((field, index) => (
        <ProductRow
          key={field.id}
          index={index}
          onRemove={
            fields.length > 1
              ? () => {
                  remove(index);
                  // El botón usado desaparece: el foco no puede quedarse en la nada.
                  addButton.current?.focus();
                }
              : undefined
          }
        />
      ))}
      {fields.length < MAX_ITEMS && (
        <button
          ref={addButton}
          type="button"
          // Con nombre: el orden de registro de los campos no es el de la pantalla.
          onClick={() => append(emptyItem(), { focusName: `items.${fields.length}.name` })}
          className="button"
        >
          Agregar producto
        </button>
      )}
    </Section>
  );
}
