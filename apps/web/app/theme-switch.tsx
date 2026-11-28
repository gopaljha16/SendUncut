'use client';

import { useSyncExternalStore } from 'react';

const eventName = 'senduncut-theme-change';

function subscribe(change: () => void) {
  window.addEventListener(eventName, change);
  return () => window.removeEventListener(eventName, change);
}

export default function ThemeSwitch() {
  const light = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'light', () => false);
  return <button type="button" className="button secondary small" aria-pressed={light} onClick={() => {
    document.documentElement.dataset.theme = light ? 'dark' : 'light';
    window.dispatchEvent(new Event(eventName));
  }} aria-label="Light theme">Light theme</button>;
}
