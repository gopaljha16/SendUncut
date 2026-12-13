'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Bell, BellRing } from 'lucide-react';
import type { Phase } from '@senduncut/transfer-engine';
import { Button } from '@/components/ui/button';

// Notifications appear outside the page, so they never mention file names, sizes or the other person.
const notices: Partial<Record<Phase, string>> = {
  approval: 'A recipient is waiting for your approval.',
  relay: 'The direct connection was blocked.',
  compare: 'Compare the verification code to continue.',
  'select-save': 'Choose where to save the files.',
  complete: 'The transfer finished and every file was verified.',
  failed: 'The transfer was interrupted.',
  canceled: 'The transfer was canceled.',
};

async function show(body: string) {
  const options = { body, icon: '/icons/192.png', tag: 'senduncut-transfer' };
  const registration = await navigator.serviceWorker?.getRegistration();
  // Android only allows notifications that come from the service worker.
  if (registration) await registration.showNotification('SendUncut', options);
  else new Notification('SendUncut', options);
}

const noSubscription = () => () => {};
const available = () => 'Notification' in window && Notification.permission !== 'denied';

export function NotifyToggle({ phase, visible }: { phase?: Phase; visible: boolean }) {
  const supported = useSyncExternalStore(noSubscription, available, () => false);
  const [on, setOn] = useState(false);
  const previous = useRef(phase);

  useEffect(() => {
    const changed = previous.current !== phase;
    previous.current = phase;
    const notice = phase && notices[phase];
    if (changed && on && notice && document.hidden) show(notice).catch(() => {});
  }, [phase, on]);

  async function toggle() {
    if (on) return setOn(false);
    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
    setOn(permission === 'granted');
  }

  if (!supported || !visible) return null;
  return (
    <Button variant={on ? 'default' : 'outline'} aria-pressed={on} onClick={() => toggle().catch(() => {})}>
      {on ? <BellRing /> : <Bell />}
      Notify me
    </Button>
  );
}
