'use client';

import { useEffect, useSyncExternalStore } from 'react';

const eventName = 'senduncut-theme-change';
const storageKey = 'senduncut:theme';

function subscribe(change: () => void) {
  window.addEventListener(eventName, change);
  window.addEventListener('storage', change);
  return () => {
    window.removeEventListener(eventName, change);
    window.removeEventListener('storage', change);
  };
}

function readStoredTheme(): 'light' | 'dark' | undefined {
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {}
  return undefined;
}

export default function ThemeSwitch() {
  const light = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'light', () => false);

  useEffect(() => {
    const saved = readStoredTheme();
    if (saved && document.documentElement.dataset.theme !== saved) {
      document.documentElement.dataset.theme = saved;
      window.dispatchEvent(new Event(eventName));
    }
  }, []);

  return (
    <button
      type="button"
      className="button secondary small theme-toggle"
      aria-pressed={light}
      aria-label="Light theme"
      onClick={() => {
        const next = light ? 'dark' : 'light';
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem(storageKey, next);
        } catch {}
        window.dispatchEvent(new Event(eventName));
      }}
    >
      <span className="theme-dot" aria-hidden="true" />
      <span>{light ? 'Dark mode' : 'Light mode'}</span>
    </button>
  );
}
