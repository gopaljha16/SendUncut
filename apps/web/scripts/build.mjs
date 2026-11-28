import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { hardenExport, signalOrigin } from './harden-transfer.mjs';

const require = createRequire(import.meta.url);
const configured = process.env.NEXT_PUBLIC_SIGNAL_URL;
const production = process.env.VERCEL_ENV === 'production' || process.env.SENDUNCUT_VERCEL_BUILD === '1';
if (production && !signalOrigin(configured)) {
  throw new Error('Set NEXT_PUBLIC_SIGNAL_URL to the production signaling HTTPS origin before building for Vercel.');
}

const result = spawnSync(process.execPath, [require.resolve('next/dist/bin/next'), 'build'], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
await hardenExport(configured);
