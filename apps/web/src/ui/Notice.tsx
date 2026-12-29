import type { ReactNode } from 'react';

/** Panel para lo que ocupa el lugar del contenido: vacío, error o página inexistente. */
export function Notice({
  title,
  children,
  action,
  role,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div role={role} className="panel flex flex-col items-center gap-2 px-6 py-12 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-muted max-w-md text-sm">{children}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
