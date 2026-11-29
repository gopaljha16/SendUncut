'use client';

import { useState, useSyncExternalStore } from 'react';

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
    <section aria-label="Local transfer history" className="transfer-history">
      {result && !added && (
        <button type="button" className="button secondary" onClick={save}>
          Save local summary
        </button>
      )}
      {records.length > 0 && (
        <details>
          <summary>Local transfer history</summary>
          <ul className="file-list">
            {records.map((record, index) => (
              <li key={record.date + '-' + index}>
                <time dateTime={new Date(record.date).toISOString()}>{new Date(record.date).toLocaleString()}</time>
                <span className="file-size">
                  {record.count} {record.count === 1 ? 'file' : 'files'}
                </span>
                <span className="file-size">{record.bytes.toLocaleString()} bytes</span>
              </li>
            ))}
          </ul>
          <button type="button" className="text-button" onClick={clear}>
            Clear local history
          </button>
        </details>
      )}
      {message && (
        <p className="status-banner" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
