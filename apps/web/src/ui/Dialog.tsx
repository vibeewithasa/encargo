/**
 * Diálogo modal sobre `<dialog>` nativo: el navegador retiene el foco dentro, cierra con Escape y, al
 * cerrar, lo devuelve a quien lo abrió. Recibe el foco inicial lo marcado con `data-autofocus` o, si
 * no hay, lo primero que se pueda enfocar.
 */
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';

export function Dialog({
  title,
  busy,
  onClose,
  children,
}: {
  title: string;
  /** Mientras se guarda, Escape no cierra: se vería como si se hubiera cancelado. */
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    // Se cierra antes de salir del documento, para que el navegador devuelva el foco.
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      // Si el navegador lo cierra por su cuenta, la pantalla se entera.
      onClose={() => {
        if (ref.current && !ref.current.open) onClose();
      }}
    >
      <div className="p-4 sm:p-5">
        <h2 id={titleId} className="font-display mb-4 text-lg font-semibold wrap-anywhere">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
