'use client';

import { useSyncExternalStore } from 'react';

const eventName = 'senduncut-theme-change';

function subscribe(change: () => void) {
  window.addEventListener(eventName, change);
  return () => window.removeEventListener(eventName, change);
}

export default function ThemeSwitch() {
  const light = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'light', () => false);
  return (
    <button
      type="button"
      className="button secondary small theme-toggle"
      aria-pressed={light}
      aria-label="Light theme"
      onClick={() => {
        document.documentElement.dataset.theme = light ? 'dark' : 'light';
        window.dispatchEvent(new Event(eventName));
      }}
    >
      <span className="theme-dot" aria-hidden="true" />
      <span>{light ? 'Dark mode' : 'Light mode'}</span>
    </button>
  );
}
