import { useCallback, useState } from 'react';
import { flushSync } from 'react-dom';
import { themeWave } from '../lib/themeWave';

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

  // origin: where the new theme spreads from (the switch's centre, in viewport px)
  const toggle = useCallback((origin) => {
    const prev = readTheme();
    const next = prev === 'dark' ? 'light' : 'dark';
    const commit = () => flushSync(() => {
      applyTheme(next);
      setTheme(next);
    });
    const at = origin || { x: window.innerWidth / 2, y: 0 };
    themeWave(commit, { x: at.x, y: at.y, from: THEME_COLORS[prev], to: THEME_COLORS[next] });
  }, []);

  return { theme, toggle };
}
