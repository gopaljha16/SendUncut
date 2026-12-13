import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRelay } from '../apps/signaling/src/relay.mjs';
import { bothSee, invite, startSite } from './helpers.mjs';
import { startTurn } from './turn-server.mjs';

const address = Object.values(networkInterfaces()).flat().find((item) => item.family === 'IPv4' && !item.internal)?.address ?? '127.0.0.1';

// Like two networks that cannot reach each other: a browser only ever learns the other's relay address.
const blockDirectRoutes = () => {
  const apply = RTCPeerConnection.prototype.setRemoteDescription;
  RTCPeerConnection.prototype.setRemoteDescription = function (description) {
    const kept = description.sdp.split('\r\n').filter((line) => !line.startsWith('a=candidate:') || / typ relay /.test(line + ' '));
    // An address where nothing answers lets the direct attempt fail the way a firewall does.
    if (!kept.some((line) => line.startsWith('a=candidate:'))) {
      const at = kept.findIndex((line) => line.startsWith('a=ice-ufrag:'));
      kept.splice(at, 0, 'a=candidate:1 1 udp 2113937151 192.0.2.1 9 typ host generation 0');
    }
    return apply.call(this, { type: description.type, sdp: kept.join('\r\n') });
  };
  window.showDirectoryPicker = () => navigator.storage.getDirectory();
};

async function setUp(t, { monthlyBytes = 1e9, maxTransferBytes = 1e8 } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'senduncut-relay-'));
  const turn = await startTurn(t, address, 'test-secret');
  const relay = createRelay({ monthlyBytes, maxTransferBytes, usageFile: join(folder, 'usage.json'), urls: [turn.url], secret: 'test-secret' });
  const site = await startSite(t, { relay });
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }));
  const [sender, receiver] = [await site.newPage(blockDirectRoutes), await site.newPage(blockDirectRoutes)];
  const connect = async (files) => {
    const link = await invite(site.origin, sender, files);
    await receiver.goto(link);
    await receiver.getByRole('button', { name: 'Join transfer' }).click();
    await sender.getByRole('button', { name: 'Approve recipient' }).click();
  };
  return { turn, relay, sender, receiver, connect };
}
const file = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer });

test('a blocked connection continues through the relay only after the sender agrees', { timeout: 180_000 }, async (t) => {
  const { turn, relay, sender, receiver, connect } = await setUp(t);
  const bytes = randomBytes(6 * 1024 * 1024 + 11);
  await connect([file('clip.bin', bytes), file('note.bin', Buffer.from('note'))]);
  await bothSee([sender, receiver], 'Direct connection blocked');
  assert.equal(turn.state.allocations, 0, 'The relay must stay untouched until the sender agrees.');
  assert.equal(await receiver.getByRole('button', { name: 'Use encrypted relay' }).count(), 0);
  await sender.getByRole('button', { name: 'Use encrypted relay' }).click();
  await bothSee([sender, receiver], 'Verify the connection');
  for (const page of [sender, receiver]) await page.getByText('Encrypted relay', { exact: true }).waitFor();
  assert.ok(relay.usedBytes > bytes.length, 'The whole transfer is reserved up front.');
  for (const page of [sender, receiver]) await page.getByRole('button', { name: 'Codes match' }).click();
  await receiver.getByRole('button', { name: 'Choose destination folder' }).click();
  await bothSee([sender, receiver], 'Transfer verified');
  assert.ok(turn.state.relayedBytes > bytes.length);
  assert.equal(turn.state.rejected, 0);
  const saved = await receiver.evaluate(async () => {
    const handle = await (await navigator.storage.getDirectory()).getFileHandle('clip.bin');
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await (await handle.getFile()).arrayBuffer())));
  });
  const { createHash } = await import('node:crypto');
  assert.deepEqual(Buffer.from(saved), createHash('sha256').update(bytes).digest());
  assert.ok(relay.usedBytes > bytes.length && relay.usedBytes < bytes.length * 1.3 + 5_000_000);
});

test('a spent monthly limit and oversized transfers are explained instead of relayed', { timeout: 180_000 }, async (t) => {
  const { turn, sender, receiver, connect } = await setUp(t, { monthlyBytes: 1_000, maxTransferBytes: 50_000 });
  await connect(file('small.bin', randomBytes(100)));
  await sender.getByRole('button', { name: 'Use encrypted relay' }).click();
  await sender.getByText(/relay has reached its monthly limit/).waitFor();
  await receiver.getByRole('heading', { name: 'Transfer interrupted' }).waitFor();
  await connect(file('large.bin', randomBytes(60_000)));
  await sender.getByText(/too large for the encrypted relay/).waitFor({ timeout: 70_000 });
  assert.equal(turn.state.allocations, 0);
});
