'use client';

import { useState } from 'react';

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

export default function Calculator({ bitrate }: { bitrate: boolean }) {
  const [first, setFirst] = useState(bitrate ? '100' : '1');
  const [second, setSecond] = useState(bitrate ? '600' : '50');
  const a = Number(first);
  const b = Number(second);
  const valid = Boolean(first && second && Number.isFinite(a) && Number.isFinite(b) && a >= 0 && (bitrate ? b >= 0 : b > 0));
  const seconds = a * 8_000 / b;
  const size = a * b / 8_000;
  const formatted = bitrate ? number.format(size) + ' GB'
    : seconds >= 3600 ? number.format(seconds / 3600) + ' hours'
      : seconds >= 60 ? number.format(seconds / 60) + ' minutes'
        : number.format(seconds) + ' seconds';
  return <div className="workspace">
    <label className="field-label" htmlFor="first-value">{bitrate ? 'Video bitrate (Mbps)' : 'Total file size (GB)'}</label>
    <input className="link-field" id="first-value" type="number" min="0" step="any" value={first} onChange={(event) => setFirst(event.target.value)} />
    <label className="field-label" htmlFor="second-value">{bitrate ? 'Duration (seconds)' : 'Effective transfer speed (Mbps)'}</label>
    <input className="link-field" id="second-value" type="number" min="0" step="any" value={second} onChange={(event) => setSecond(event.target.value)} />
    <output className="verify-code" aria-live="polite">
      {valid && Number.isFinite(bitrate ? size : seconds) ? formatted : 'Enter valid values'}
    </output>
    <p>{bitrate
      ? 'Estimate based on the supplied total bitrate, using decimal gigabytes.'
      : 'Use the lower of the sender’s upload speed and the recipient’s download speed. Real transfers can take longer.'}</p>
  </div>;
}
