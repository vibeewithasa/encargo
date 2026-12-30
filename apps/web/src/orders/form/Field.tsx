/** Controles con su etiqueta, su ayuda y su error ya asociados. */
import { useId, type ReactNode } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

interface ControlProps {
  id: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
  className: string;
}

export function FieldError({ id, children }: { id: string; children: string | undefined }) {
  if (!children) return null;
  return (
    <p id={id} className="text-tone-danger motion-enter mt-1.5 text-[0.8125rem] font-medium">
      {children}
    </p>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error: string | undefined;
  hint?: string;
  children: (control: ControlProps) => ReactNode;
}) {
  const id = useId();
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ');
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      {children({
        id,
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy || undefined,
        className: 'control',
      })}
      <FieldError id={`${id}-error`}>{error}</FieldError>
      {hint && (
        <p id={`${id}-hint`} className="text-muted mt-1.5 text-[0.8125rem]">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Opciones excluyentes: radios nativos, así que las flechas del teclado ya funcionan. */
export function Choices<Value extends string>({
  legend,
  options,
  labels,
  registration,
  error,
  stacked = false,
}: {
  legend: string;
  options: readonly Value[];
  labels: Record<Value, string>;
  registration: UseFormRegisterReturn;
  error?: string | undefined;
  /** Una opción por fila, para etiquetas largas. */
  stacked?: boolean;
}) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="mb-1.5 text-sm font-semibold">{legend}</legend>
      <div className={`flex gap-2 ${stacked ? 'flex-col' : 'flex-wrap'}`}>
        {options.map((option) => (
          <label key={option} className="choice">
            <input type="radio" value={option} className="accent-accent" {...registration} />
            {labels[option]}
          </label>
        ))}
      </div>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </fieldset>
  );
}
