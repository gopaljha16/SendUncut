import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { test } from 'node:test';
import { bothSee, invite, pair, startSite } from './helpers.mjs';

// Long enough to outlast the browser's own patience, so only a renegotiated connection can finish the transfer.
const OUTAGE_MS = Number(process.env.OUTAGE_TEST_MS ?? 60_000);

/** Sends all WebRTC traffic through local sockets that can drop every packet, like a lost network. */
function cuttableNetwork(t) {
  const sockets = [];
  t.after(() => sockets.forEach((socket) => socket.close()));
  let link;
  const state = { down: false, negotiations: 0, forwarded: 0 };
  async function rewrite({ type, sdp }) {
    const lines = sdp.split('\r\n');
    const candidate = lines.find((line) => /^a=candidate:\S+ 1 udp \S+ \d+\.\d+\.\d+\.\d+ \d+ typ host/i.test(line));
    assert.ok(candidate, 'Expected a UDP host candidate.');
    const parts = candidate.split(' ');
    const real = { address: parts[4], port: Number(parts[5]) };
    const socket = createSocket('udp4');
    sockets.push(socket);
    socket.on('error', () => {});
    socket.bind(0, real.address);
    await once(socket, 'listening');
    if (type === 'offer') {
      link = {};
      state.negotiations++;
    }
    const current = link;
    current[type] = { socket, real };
    // What arrives at one person's stand-in address leaves from the other's, so both keep seeing the address they know.
    socket.on('message', (packet) => {
      const other = current[type === 'offer' ? 'answer' : 'offer'];
      if (state.down || !other) return;
      state.forwarded++;
      other.socket.send(packet, real.port, real.address);
    });
    parts[5] = String(socket.address().port);
    return { type, sdp: lines.filter((line) => !line.startsWith('a=candidate:') || line === candidate)
      .map((line) => line === candidate ? parts.join(' ') : line).join('\r\n') };
  }
  return { state, rewrite };
}

test('a transfer continues by itself after a long network outage', { timeout: 300_000 }, async (t) => {
  const { origin, newPage } = await startSite(t, {}, { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const network = cuttableNetwork(t);
  const setup = () => {
    const apply = RTCPeerConnection.prototype.setRemoteDescription;
    RTCPeerConnection.prototype.setRemoteDescription = async function (description) {
      return apply.call(this, await window.rewriteDescription({ type: description.type, sdp: description.sdp }));
    };
    const write = FileSystemWritableFileStream.prototype.write;
    FileSystemWritableFileStream.prototype.write = async function (data) {
      await new Promise((done) => setTimeout(done, 200));
      return write.call(this, data);
    };
    window.showDirectoryPicker = () => navigator.storage.getDirectory();
  };
  const [sender, receiver] = [await newPage(setup), await newPage(setup)];
  for (const page of [sender, receiver]) await page.exposeFunction('rewriteDescription', network.rewrite);
  const files = [0, 1].map((index) => ({ name: index + '.bin', mimeType: 'application/octet-stream', buffer: randomBytes(20 * 1024 * 1024) }));
  await pair(sender, receiver, await invite(origin, sender, files));
  await receiver.getByRole('button', { name: 'Choose destination folder' }).click();
  await receiver.waitForFunction(() => Number(document.querySelector('progress')?.value) > 4_000_000);
  assert.ok(network.state.forwarded > 1_000, 'File bytes must use the cuttable network.');
  network.state.down = true;
  for (const page of [sender, receiver]) await page.getByText(/The connection dropped/).waitFor();
  const before = await receiver.getByRole('progressbar').getAttribute('value');
  await new Promise((done) => setTimeout(done, OUTAGE_MS));
  assert.ok(Number(before) < 41_943_040);
  network.state.down = false;
  await bothSee([sender, receiver], 'Transfer verified');
  t.diagnostic('Negotiations: ' + network.state.negotiations);
  assert.ok(network.state.negotiations > 1);
});
