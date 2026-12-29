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

const apply = (theme: Theme) => {
  document.documentElement.dataset.theme = theme;
};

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
