import { useCallback, useState } from 'react';
import { flushSync } from 'react-dom';

const THEME_COLORS = { dark: '#000000', light: '#ffffff' };

function readTheme() {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
  try {
    localStorage.setItem('theme', theme);
  } catch {
    /* storage can be blocked; the choice still applies to this visit */
  }
}

export function useTheme() {
  const [theme, setTheme] = useState(readTheme);

  const toggle = useCallback(() => {
    const next = readTheme() === 'dark' ? 'light' : 'dark';
    const commit = () => {
      applyTheme(next);
      setTheme(next);
    };
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (document.startViewTransition && !reduced) {
      document.startViewTransition(() => flushSync(commit));
    } else {
      commit();
    }
  }, []);

  return { theme, toggle };
}
