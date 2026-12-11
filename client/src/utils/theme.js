import { useCallback, useEffect, useState } from 'react';

/**
 * Light / Dark theme for the signed-in portals. Light is the default; the choice is remembered in
 * this browser. Dark mode is the `dark` class on <html> (see the dark palette in index.css), so
 * modals and popups rendered outside the layout follow it too.
 */
const THEME_KEY = 'slms_theme';

export function savedTheme() {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function apply(theme) {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme === 'dark' ? 'dark' : '';
}

/** Applies the saved theme while the calling layout is mounted (public pages stay light). */
export function useTheme() {
  const [theme, setThemeState] = useState(savedTheme);
  useEffect(() => {
    apply(theme);
  }, [theme]);
  useEffect(() => () => apply('light'), []);
  const setTheme = useCallback((next) => {
    setThemeState(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* remembered for this visit only */
    }
  }, []);
  return [theme, setTheme];
}
