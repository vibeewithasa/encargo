import type { ReactNode } from 'react';
import { Icon, type IconName } from './Icon.tsx';

/** Panel para lo que ocupa el lugar del contenido: vacío, error o página inexistente. */
export function Notice({
  icon,
  title,
  children,
  action,
  role,
}: {
  icon: IconName;
  title: string;
  children: ReactNode;
  action?: ReactNode;
  role?: 'alert' | 'status';
}) {
  return (
    <div
      role={role}
      className="panel motion-enter flex flex-col items-center gap-2 px-6 py-12 text-center"
    >
      <span
        className={`bg-surface-muted mb-2 rounded-full p-3 ${role === 'alert' ? 'text-tone-danger' : 'text-muted'}`}
      >
        <Icon name={icon} className="size-6" />
      </span>
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      <p className="text-muted max-w-md text-sm">{children}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
