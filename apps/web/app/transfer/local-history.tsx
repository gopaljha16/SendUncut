'use client';

import { useState, useSyncExternalStore } from 'react';
import { History, Trash2 } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatBytes } from '@/lib/format';

type Summary = { date: number; count: number; bytes: number };
const key = 'senduncut:history:v1';
const eventName = 'senduncut-history-change';

function snapshot() {
  try {
    return localStorage.getItem(key) ?? '[]';
  } catch {
    return '[]';
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(eventName, listener);
  window.addEventListener('storage', listener);
  return () => {
    window.removeEventListener(eventName, listener);
    window.removeEventListener('storage', listener);
  };
}

function parse(value: string): Summary[] {
  try {
    const data: unknown = JSON.parse(value);
    if (!Array.isArray(data)) return [];
    return data
      .filter(
        (record) =>
          record &&
          typeof record === 'object' &&
          [record.date, record.count, record.bytes].every((v) => Number.isSafeInteger(v) && v >= 0) &&
          record.date <= 8_640_000_000_000_000
      )
      .slice(0, 20)
      .map(({ date, count, bytes }) => ({ date, count, bytes }));
  } catch {
    return [];
  }
}

export default function LocalHistory({ result }: { result?: Omit<Summary, 'date'> }) {
  const saved = useSyncExternalStore(subscribe, snapshot, () => '[]');
  const records = parse(saved);
  const [added, setAdded] = useState(false);
  const [message, setMessage] = useState('');

  function save() {
    if (!result || added) return;
    try {
      const next = [{ date: Date.now(), count: result.count, bytes: result.bytes }, ...parse(snapshot())].slice(0, 20);
      localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event(eventName));
      setAdded(true);
      setMessage('Summary saved on this device.');
    } catch {
      setMessage('This browser could not save a local summary.');
    }
  }

  function clear() {
    try {
      localStorage.removeItem(key);
      window.dispatchEvent(new Event(eventName));
      setAdded(false);
      setMessage('Local transfer history cleared.');
    } catch {
      setMessage('This browser could not clear the saved summaries.');
    }
  }

  if (!result && !records.length && !message) return null;
  return (
    <section aria-label="Local transfer history" className="space-y-3 border-t border-border pt-5">
      {result && !added && (
        <Button variant="secondary" onClick={save}>
          <History />
          Save local summary
        </Button>
      )}
      {records.length > 0 && (
        <details className="rounded-lg border border-border bg-background/50 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-foreground">Local transfer history</summary>
          <ul className="mt-3 divide-y divide-border/70">
            {records.map((record, index) => (
              <li key={record.date + '-' + index} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <time className="text-muted-foreground" dateTime={new Date(record.date).toISOString()}>
                  {new Date(record.date).toLocaleString()}
                </time>
                <div className="flex items-center gap-3 tabular-nums text-xs text-muted-foreground">
                  <span>
                    {record.count} {record.count === 1 ? 'file' : 'files'}
                  </span>
                  <span className="font-mono text-foreground" title={record.bytes.toLocaleString() + ' bytes'}>
                    {formatBytes(record.bytes)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <Button variant="ghost" size="sm" className="mt-2 text-muted-foreground" onClick={clear}>
            <Trash2 />
            Clear local history
          </Button>
        </details>
      )}
      {message && (
        <Alert role="status">
          <span>{message}</span>
        </Alert>
      )}
    </section>
  );
}
