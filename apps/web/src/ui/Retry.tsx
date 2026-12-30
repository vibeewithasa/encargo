/** Reintentar una lectura, y el aviso de que lo que se ve puede estar atrasado. */
import { Icon } from './Icon.tsx';

export function RetryButton({ busy, onRetry }: { busy: boolean; onRetry: () => void }) {
  return (
    // `aria-disabled` y no `disabled`: mientras reintenta conserva el foco.
    <button
      type="button"
      className="button"
      aria-disabled={busy}
      onClick={() => {
        if (!busy) onRetry();
      }}
    >
      {busy ? 'Reintentando…' : 'Reintentar'}
    </button>
  );
}

export function StaleNotice({ busy, onRetry }: { busy: boolean; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="motion-enter border-line border-l-tone-pending bg-surface rounded-panel mb-3 flex flex-wrap items-center gap-3 border border-l-4 p-3 pl-4 text-sm"
    >
      <Icon name="alert" className="text-tone-pending size-5" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">No se pudo actualizar</p>
        <p className="text-muted">Se muestran los últimos datos cargados.</p>
      </div>
      <RetryButton busy={busy} onRetry={onRetry} />
    </div>
  );
}
