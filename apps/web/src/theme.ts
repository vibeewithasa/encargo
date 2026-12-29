import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';

// La misma clave que lee el script de index.html antes de pintar.
const STORAGE_KEY = 'encargo:theme';

function savedTheme(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

let fading: ReturnType<typeof setTimeout> | undefined;

/** Cambia el tema en vivo, con un fundido de colores. La primera pintura no pasa por aquí. */
function apply(theme: Theme) {
  const root = document.documentElement;
  if (root.dataset.theme === theme) return;
  root.classList.add('theme-changing');
  root.dataset.theme = theme;
  clearTimeout(fading);
  // Algo más que --duration-base, para no cortar el fundido.
  fading = setTimeout(() => root.classList.remove('theme-changing'), 250);
}

/** Sigue al sistema hasta que la persona elige; desde entonces manda su elección. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );

  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)');
    const follow = () => {
      if (savedTheme() !== null) return;
      const next = system.matches ? 'dark' : 'light';
      apply(next);
      setTheme(next);
    };
    system.addEventListener('change', follow);
    return () => system.removeEventListener('change', follow);
  }, []);

  function choose(next: Theme) {
    apply(next);
    setTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Sin almacenamiento la elección dura lo que dure la pestaña.
    }
  }

  return { theme, choose };
}
