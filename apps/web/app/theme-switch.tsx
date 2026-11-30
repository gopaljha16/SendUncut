'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
    <Button
      type="button"
      variant="outline"
      size="sm"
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
      {light ? <Moon className="size-3.5 text-indigo-500" /> : <Sun className="size-3.5 text-indigo-300" />}
      <span>{light ? 'Dark mode' : 'Light mode'}</span>
    </Button>
  );
}
