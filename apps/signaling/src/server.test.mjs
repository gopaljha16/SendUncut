import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { WebSocket } from 'ws';
import { buildSignaling } from './server.mjs';
import { roomStore } from './rooms.mjs';
import { networkConfig } from './network-config.mjs';

const origin = 'https://senduncut.example';
const queues = new WeakMap();

test('production signaling requires explicit HTTPS origins and STUN', () => {
  assert.throws(() => networkConfig({ NODE_ENV: 'production' }), /HTTPS ALLOWED_ORIGINS/);
  assert.throws(() => networkConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'http://site.example', STUN_URLS: 'stun:stun.example:3478' }),
    /browser origins/);
  const configured = networkConfig({
    NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://site.example/', STUN_URLS: 'stuns:stun.example:5349', TRUST_PROXY_HOPS: '1',
  });
  assert.deepEqual(configured.origins, ['https://site.example']);
  assert.equal(configured.trustProxy, 1);
  assert.deepEqual(configured.limits, { maxRooms: 500 });
  assert.equal(networkConfig({ MAX_ROOMS: '2000' }).limits.maxRooms, 2000);
  assert.throws(() => networkConfig({ MAX_ROOMS: 'many' }), /MAX_ROOMS/);
  assert.throws(() => buildSignaling({ ...configured, stunUrls: ['turn:turn.example:3478'] }), /direct-only/);
});

async function receive(socket) {
  const { value: [bytes] } = await queues.get(socket).next();
  return JSON.parse(bytes.toString());
}

function send(socket, frame) {
  socket.send(JSON.stringify(frame));
}

test('room leases enforce idle time and absolute expiry', () => {
  let now = 0;
  const store = roomStore({ now: () => now, idleMs: 10, maxAgeMs: 18, maxRooms: 1 });
  const { id, senderToken, inviteToken } = store.create();
  const room = store.get(id);
  const sender = store.join(room, 'sender', senderToken, false);
  sender.peer.socket = { close() {} };
  assert.ok(store.join(room, 'receiver', inviteToken, false));
  assert.equal(store.create(), undefined);
  now = 9;
  store.touch(store.get(id));
  now = 17;
  assert.ok(store.get(id));
  now = 18;
  assert.equal(store.get(id), undefined);
  assert.ok(store.create());
});

test('a waiting sender cannot extend an unused invitation past its original expiry', () => {
  let now = 0;
  const store = roomStore({ now: () => now, idleMs: 10, maxAgeMs: 60 });
  const { id, expiresAt } = store.create();
  now = 9;
  store.touch(store.get(id));
  now = expiresAt;
  assert.equal(store.get(id), undefined);
});

test('signaling checks origins, one-time roles, approval and negotiation order', { timeout: 15_000 }, async (t) => {
  const reports = [];
  const app = buildSignaling({ origins: [origin], reportCounts: (counts) => reports.push(counts) });
  t.after(() => app.close());
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const request = (extra = {}) => app.inject({ method: 'POST', url: '/v1/sessions', ...extra });
  assert.equal((await request()).statusCode, 403);
  assert.equal((await request({ headers: { origin }, payload: { unexpected: true } })).statusCode, 400);
  const response = await request({ headers: { origin } });
  assert.equal(response.statusCode, 201);
  assert.equal(response.headers['cache-control'], 'no-store');
  const { id, senderToken, inviteToken } = response.json();
  assert.notEqual(senderToken, inviteToken);

  const connect = async (browserOrigin = origin) => {
    const socket = new WebSocket(address.replace('http:', 'ws:') + '/v1/signal', { origin: browserOrigin });
    await once(socket, 'open');
    queues.set(socket, on(socket, 'message', { close: ['close'] }));
    return socket;
  };
  const join = (socket, role, token, type = 'JOIN') => {
    const received = receive(socket);
    send(socket, { type, id, role, token });
    return received;
  };
  await assert.rejects(connect('https://other.example'), /403/);
  const denied = await connect();
  assert.equal((await join(denied, 'sender', inviteToken)).type, 'ERROR');

  const sender = await connect();
  const senderJoin = await join(sender, 'sender', senderToken);
  assert.equal(senderJoin.type, 'JOINED');
  assert.notEqual(senderJoin.reconnectToken, senderToken);
  const receiver = await connect();
  const peerReady = receive(sender);
  const receiverJoin = await join(receiver, 'receiver', inviteToken);
  assert.equal(receiverJoin.type, 'JOINED');
  assert.equal((await peerReady).type, 'PEER_READY');

  const duplicate = await connect();
  assert.equal((await join(duplicate, 'receiver', inviteToken)).type, 'ERROR');
  const approvals = Promise.all([receive(sender), receive(receiver)]);
  send(sender, { type: 'APPROVE' });
  assert.deepEqual((await approvals).map(({ type }) => type), ['APPROVE', 'APPROVE']);
  const offer = receive(receiver);
  send(sender, { type: 'OFFER', description: { type: 'offer', sdp: 'example offer' }, ignored: true });
  assert.deepEqual(await offer, { type: 'OFFER', description: { type: 'offer', sdp: 'example offer' } });
  const answer = receive(sender);
  send(receiver, { type: 'ANSWER', description: { type: 'answer', sdp: 'example answer' } });
  assert.equal((await answer).type, 'ANSWER');

  const inFlightOffer = receive(receiver);
  send(sender, { type: 'OFFER', description: { type: 'offer', sdp: 'dropped offer' } });
  assert.equal((await inFlightOffer).type, 'OFFER');
  const disconnected = receive(sender);
  receiver.close();
  assert.equal((await disconnected).type, 'PEER_OFFLINE');
  const reconnect = await connect();
  const senderPeerReady = receive(sender);
  assert.equal((await join(reconnect, 'receiver', receiverJoin.reconnectToken, 'RECONNECT')).type, 'JOINED');
  assert.equal((await senderPeerReady).type, 'PEER_READY');
  // Reconnecting resets negotiation to 'offer' even if an offer was in flight before disconnect.
  assert.equal((await receive(reconnect)).type, 'APPROVE');
  const restartedOffer = receive(reconnect);
  send(sender, { type: 'OFFER', description: { type: 'offer', sdp: 'restarted offer' } });
  assert.equal((await restartedOffer).type, 'OFFER');
  const wrongOrder = receive(reconnect);
  send(reconnect, { type: 'OFFER', description: { type: 'offer', sdp: 'wrong role' } });
  assert.equal((await wrongOrder).type, 'ERROR');
  // The server may still hold a dead socket after a network switch: a valid reconnect replaces it.
  const staleClosed = once(reconnect, 'close');
  const takeover = await connect();
  assert.equal((await join(takeover, 'receiver', receiverJoin.reconnectToken, 'RECONNECT')).type, 'JOINED');
  await staleClosed;
  const stolen = await connect();
  assert.equal((await join(stolen, 'receiver', '0'.repeat(64), 'RECONNECT')).type, 'ERROR');
  const closed = once(sender, 'close');
  send(sender, { type: 'LEAVE', outcome: 'failed', cause: 'space' });
  await closed;
  await app.close();
  assert.deepEqual(reports, [{ created: 1, approved: 1, complete: 0, failed: 1, canceled: 0, deniedJoins: 3, relayed: 0, relayDenied: 0, causes: { space: 1 } }]);
});

test('signaling limits concurrent WebSocket connections per IP', { timeout: 15_000 }, async (t) => {
  const app = buildSignaling({ origins: [origin] });
  t.after(() => app.close());
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const wsUrl = address.replace('http:', 'ws:') + '/v1/signal';
  const opened = [];
  t.after(() => opened.forEach((ws) => ws.terminate()));
  for (let i = 0; i < 16; i++) {
    const ws = new WebSocket(wsUrl, { origin });
    await once(ws, 'open');
    opened.push(ws);
  }
  await assert.rejects(once(new WebSocket(wsUrl, { origin }), 'open'), /429/);
});

test('a proxy in front of an untrusting service is reported once', async (t) => {
  const warnings = [];
  const app = buildSignaling({ origins: [origin], warn: (message) => warnings.push(message) });
  t.after(() => app.close());
  for (let i = 0; i < 2; i++) await app.inject({ url: '/readyz', headers: { 'x-forwarded-for': '203.0.113.9' } });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /TRUST_PROXY_HOPS/);
});

test('static pages are compressed for browsers that accept it', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'senduncut-static-'));
  const html = '<!doctype html><p>' + 'original bytes '.repeat(400);
  await writeFile(join(folder, 'index.html'), html);
  const app = buildSignaling({ origins: [origin], staticDir: folder });
  t.after(async () => { await app.close(); await rm(folder, { recursive: true, force: true }); });
  const plain = await app.inject({ url: '/' });
  assert.equal(plain.body, html);
  assert.equal(plain.headers['content-encoding'], undefined);
  for (const [accept, encoding, decode] of [['gzip, br', 'br', brotliDecompressSync], ['gzip', 'gzip', gunzipSync]]) {
    const packed = await app.inject({ url: '/', headers: { 'accept-encoding': accept } });
    assert.equal(packed.headers['content-encoding'], encoding);
    assert.equal(packed.headers.vary, 'Accept-Encoding');
    assert.ok(packed.rawPayload.length < html.length / 2);
    assert.equal(decode(packed.rawPayload).toString(), html);
  }
});
