import assert from 'node:assert/strict';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { WebSocket } from 'ws';

const statusTimeout = AbortSignal.timeout(30_000);
const httpsOrigin = (value, name) => {
  if (!value) throw new Error('Set ' + name + ' before running the deployed smoke test.');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error(name + ' must use HTTPS.');
  return url.origin;
};
const frontend = httpsOrigin(process.env.NEXT_PUBLIC_SITE_URL, 'NEXT_PUBLIC_SITE_URL');
const signaling = httpsOrigin(process.env.NEXT_PUBLIC_SIGNAL_URL, 'NEXT_PUBLIC_SIGNAL_URL');
const get = (base, path, init) => fetch(new URL(path, base), { ...init, signal: statusTimeout, redirect: 'error' });
const browser = { origin: frontend };

const page = await get(frontend, '/transfer/');
assert.equal(page.status, 200);
assert.match(page.headers.get('x-robots-tag') ?? '', /noindex/i);
const html = await page.text();
assert.match(html, /Content-Security-Policy/i);
assert.ok(html.includes(signaling.replace(/^https:/, 'wss:')), 'The private page must allow its expected signaling origin.');
assert.ok((await get(signaling, '/readyz')).ok);
const rtc = await get(signaling, '/v1/ice', { method: 'POST', headers: browser });
assert.equal(rtc.headers.get('access-control-allow-origin'), frontend);
assert.ok(rtc.ok);
const { iceServers } = await rtc.json();
assert.ok(iceServers?.length && iceServers.every(({ urls }) => /^stuns?:/.test(urls)));

const created = await get(signaling, '/v1/sessions', { method: 'POST', headers: browser });
assert.equal(created.status, 201);
const { id, senderToken } = await created.json();
const socket = new WebSocket(signaling.replace(/^https:/, 'wss:') + '/v1/signal', {
  origin: frontend, handshakeTimeout: 8_000,
});
try {
  await once(socket, 'open', { signal: statusTimeout });
  const joined = once(socket, 'message', { signal: statusTimeout });
  socket.send(JSON.stringify({ type: 'JOIN', role: 'sender', id, token: senderToken }));
  assert.equal(JSON.parse((await joined)[0].toString()).type, 'JOINED');
  const closed = once(socket, 'close', { signal: statusTimeout });
  socket.send(JSON.stringify({ type: 'LEAVE' }));
  await closed;
} finally {
  socket.terminate();
}
console.log('Production frontend, HTTPS signaling and WSS authentication passed.');
execFileSync(process.execPath, ['--test', 'tests/transfer.test.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, TRANSFER_TEST_HOSTED: '1' },
});
