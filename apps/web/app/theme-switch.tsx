'use client';

import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { themeColors, themeEventName, themeStorageKey, type Theme } from './theme';

function paint(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColors[theme]);
}

function subscribe(change: () => void) {
  // Keep every open tab in step when the theme is changed in another one.
  const syncFromStorage = (event: StorageEvent) => {
    if (event.key !== themeStorageKey) return;
    if (event.newValue === 'light' || event.newValue === 'dark') paint(event.newValue);
    change();
  };
  window.addEventListener(themeEventName, change);
  window.addEventListener('storage', syncFromStorage);
  return () => {
    window.removeEventListener(themeEventName, change);
    window.removeEventListener('storage', syncFromStorage);
  };
}

function applyTheme(theme: Theme) {
  paint(theme);
  try {
    localStorage.setItem(themeStorageKey, theme);
  } catch {}
  window.dispatchEvent(new Event(themeEventName));
}

export default function ThemeSwitch() {
  const light = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'light', () => false);
  const label = light ? 'Dark mode' : 'Light mode';

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-pressed={light}
      aria-label="Light theme"
      title={'Switch to ' + label.toLowerCase()}
      onClick={() => applyTheme(light ? 'dark' : 'light')}
    >
      {light ? <Moon className="size-3.5 text-indigo-500" /> : <Sun className="size-3.5 text-indigo-300" />}
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}
