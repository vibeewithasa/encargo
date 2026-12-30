/** Cabecera de una página interior: cómo volver y un título que recibe el foco al llegar. */
import type { ReactNode } from 'react';
import { Link, type To } from 'react-router';
import { Icon } from './Icon.tsx';

/** Quien usa teclado o lector de pantalla empieza donde empieza la página nueva. */
const arrive = (heading: HTMLHeadingElement | null) => {
  if (!heading) return;
  window.scrollTo(0, 0);
  heading.focus({ preventScroll: true });
};

export function PageHeading({
  back,
  title,
  children,
}: {
  back: To;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div>
      <Link
        to={back}
        className="text-muted hover:text-text mb-2 inline-flex min-h-8 items-center gap-1 rounded-sm text-sm font-semibold transition-colors"
      >
        <Icon name="chevronLeft" />
        Volver a pedidos
      </Link>
      <h1
        ref={arrive}
        tabIndex={-1}
        // `w-fit`: el anillo de foco rodea el título, no toda la fila.
        className="font-display w-fit max-w-full rounded-sm text-3xl font-bold tracking-tight wrap-anywhere"
      >
        {title}
      </h1>
      {children}
    </div>
  );
}
