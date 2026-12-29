import { Link, Outlet, useLocation } from 'react-router';
import { Icon } from './Icon.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

const WIDTH = 'mx-auto w-full max-w-6xl px-4 sm:px-6';

export function Layout() {
  // Solo la ruta: filtrar o paginar no vuelve a presentar la página entera.
  const { pathname } = useLocation();

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#content"
        className="button sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10"
      >
        Saltar al contenido
      </a>
      <header className="border-line bg-surface border-b">
        <div className={`${WIDTH} flex h-16 items-center justify-between gap-3`}>
          <Link
            to="/"
            className="group font-display rounded-control flex items-center gap-2.5 text-lg font-bold tracking-tight"
          >
            <span className="bg-accent text-on-accent ease-standard rounded-[0.55rem] p-1.5 transition-transform group-hover:-rotate-6 group-active:scale-95">
              <Icon name="logo" className="size-[1.15rem]" />
            </span>
            Encargo
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main id="content" tabIndex={-1} className={`${WIDTH} flex-1 py-6 sm:py-8`}>
        <div key={pathname} className="motion-enter" data-page>
          <Outlet />
        </div>
      </main>
      <footer className={`${WIDTH} py-5`}>
        <Link
          to="/estado"
          className="text-muted hover:text-text rounded-sm text-sm underline-offset-4 transition-colors hover:underline"
        >
          Estado del sistema
        </Link>
      </footer>
    </div>
  );
}
