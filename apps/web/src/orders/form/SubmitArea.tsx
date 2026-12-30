/** Botón de guardar con lo que ha pasado: datos por revisar, fallo del servidor o éxito. */
import type { ReactNode } from 'react';
import { Icon } from '../../ui/Icon.tsx';

export function SubmitArea({
  label,
  busyLabel,
  busy,
  blocked,
  invalid,
  failure,
  success,
  danger = false,
  sticky = false,
  children,
}: {
  label: string;
  busyLabel: string;
  busy: boolean;
  /** Por qué todavía no se puede enviar. */
  blocked?: string | undefined;
  invalid: boolean;
  failure: string | undefined;
  success?: string | undefined;
  /** La acción no se puede deshacer. */
  danger?: boolean;
  /** En un diálogo largo, el botón y el fallo se quedan a la vista al desplazarse. */
  sticky?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="mt-4 space-y-3" data-sticky={sticky || undefined}>
      {failure && !busy && (
        <div
          role="alert"
          className="motion-enter border-line border-l-tone-danger rounded-control flex gap-2.5 border border-l-4 p-3 text-sm"
        >
          <Icon name="alert" className="text-tone-danger mt-0.5 size-4" />
          <div>
            <p className="font-semibold">No se pudo guardar</p>
            <p className="text-muted">{failure}</p>
          </div>
        </div>
      )}
      <p role="status" className="text-sm">
        {invalid && <span className="text-tone-danger">Revisa los campos marcados.</span>}
        {!invalid && success && (
          <span className="text-tone-success motion-enter font-semibold">{success}</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {/* `aria-disabled`: mientras se envía conserva el foco; el segundo envío se ignora. */}
        <button
          type="submit"
          aria-disabled={busy || Boolean(blocked)}
          className={`button ${danger ? 'button-danger' : 'button-primary'}`}
        >
          {busy ? busyLabel : label}
        </button>
        {children}
      </div>
      {blocked && <p className="text-muted text-sm">{blocked}</p>}
    </div>
  );
}
