import { createHash } from 'node:crypto';
import { glob, readFile, writeFile } from 'node:fs/promises';

export function signalOrigin(value) {
  if (!value) return;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('NEXT_PUBLIC_SIGNAL_URL must be a plain HTTPS origin.');
  }
  return url.origin;
}

export function addPolicy(html, origin) {
  if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) return html;
  const hashes = new Set();
  for (const [, script] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (script) hashes.add("'sha256-" + createHash('sha256').update(script, 'utf8').digest('base64') + "'");
  }
  const connectTargets = origin ? [origin, origin.replace(/^https:/, 'wss:')] : [];
  const policy = [
    "default-src 'none'", "base-uri 'none'", "object-src 'none'", "form-action 'none'",
    "style-src 'self'", "worker-src 'self'", "manifest-src 'self'", "font-src 'self'", "img-src 'self' blob: data:",
    ["script-src 'self'", ...hashes].join(' '),
    ["connect-src 'self'", ...connectTargets].join(' '),
  ].join('; ');
  return html.replace(/<head>/i, '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">');
}

export async function hardenExport(configured) {
  const origin = signalOrigin(configured);
  for await (const path of glob('out/transfer/**/*.html')) {
    await writeFile(path, addPolicy(await readFile(path, 'utf8'), origin), 'utf8');
  }
}
