'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export default function Calculator({ bitrate }: { bitrate: boolean }) {
  const [first, setFirst] = useState(bitrate ? '100' : '1');
  const [second, setSecond] = useState(bitrate ? '600' : '50');
  const a = Number(first);
  const b = Number(second);
  const valid = Boolean(first && second && Number.isFinite(a) && Number.isFinite(b) && a >= 0 && (bitrate ? b >= 0 : b > 0));
  const seconds = (a * 8_000) / b;
  const size = (a * b) / 8_000;
  const formatted = bitrate
    ? number.format(size) + ' GB'
    : seconds >= 3600
      ? number.format(seconds / 3600) + ' hours'
      : seconds >= 60
        ? number.format(seconds / 60) + ' minutes'
        : number.format(seconds) + ' seconds';
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="first-value">{bitrate ? 'Video bitrate (Mbps)' : 'Total file size (GB)'}</Label>
        <Input id="first-value" type="number" min="0" step="any" value={first} onChange={(event) => setFirst(event.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="second-value">{bitrate ? 'Duration (seconds)' : 'Effective transfer speed (Mbps)'}</Label>
        <Input id="second-value" type="number" min="0" step="any" value={second} onChange={(event) => setSecond(event.target.value)} />
      </div>
      <output
        className="block rounded-lg border border-border bg-background px-4 py-3 text-center font-mono text-xl font-bold text-foreground tabular-nums"
        aria-live="polite"
      >
        {valid && Number.isFinite(bitrate ? size : seconds) ? formatted : 'Enter valid values'}
      </output>
      <p className="text-sm text-muted-foreground leading-relaxed">
        {bitrate
          ? 'Estimate based on the supplied total bitrate, using decimal gigabytes.'
          : 'Use the lower of the sender’s upload speed and the recipient’s download speed. Real transfers can take longer.'}
      </p>
    </div>
  );
}
