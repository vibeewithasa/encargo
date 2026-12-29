import { Link, Outlet } from 'react-router';
import { Icon } from './Icon.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

const WIDTH = 'mx-auto w-full max-w-6xl px-4 sm:px-6';

export function Layout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#content"
        className="button sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10"
      >
        Saltar al contenido
      </a>
      <header className="border-line bg-surface border-b">
        <div className={`${WIDTH} flex h-14 items-center justify-between gap-3`}>
          <Link to="/" className="flex items-center gap-2 rounded-md text-lg font-semibold">
            <span className="bg-accent text-on-accent rounded-lg p-1.5">
              <Icon name="logo" className="size-4" />
            </span>
            Encargo
          </Link>
          <ThemeToggle />
        </div>
      </header>
      <main id="content" tabIndex={-1} className={`${WIDTH} flex-1 py-6 sm:py-8`}>
        <Outlet />
      </main>
      <footer className={`${WIDTH} py-4`}>
        <Link to="/estado" className="text-muted hover:text-text text-sm underline">
          Estado del sistema
        </Link>
      </footer>
    </div>
  );
}
