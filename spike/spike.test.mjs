import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { createSpikeServer } from './server.mjs';

async function sha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function createFixture(path, size) {
  const file = await open(path, 'wx');
  try {
    for (let remaining = size; remaining > 0;) {
      const block = randomBytes(Math.min(remaining, 1024 * 1024));
      await file.writeFile(block);
      remaining -= block.length;
    }
  } finally {
    await file.close();
  }
}

const size = Number(process.env.SPIKE_TEST_BYTES ?? 100_000_000);
test('two browser tabs save and verify ' + size + ' original bytes over a direct channel', { timeout: 360_000 }, async (t) => {
  await mkdir('.local', { recursive: true });
  const temp = await mkdtemp(join('.local', 'spike-'));
  let runtime;
  let browser;
  t.after(async () => {
    try {
      await Promise.all([browser?.close(), runtime?.close()]);
    } finally {
      await rm(temp, { recursive: true, force: true, maxRetries: 4 });
    }
  });
  const cert = join(temp, 'cert.pem');
  const key = join(temp, 'key.pem');
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-keyout', key, '-out', cert,
  ], { stdio: 'ignore' });
  const tls = { cert: await readFile(cert), key: await readFile(key) };
  const stun = process.env.SPIKE_TEST_STUN_URL;
  assert.ok(!stun || /^stuns?:/.test(stun), 'Use a STUN server for the direct test');
  runtime = createSpikeServer({ tls, iceServers: stun ? [{ urls: stun }] : [] });
  runtime.server.listen(0, '127.0.0.1');
  await once(runtime.server, 'listening');
  const base = 'https://localhost:' + runtime.server.address().port;
  browser = await chromium.launch({ executablePath: process.env.SPIKE_TEST_BROWSER });
  const senderContext = await browser.newContext({ ignoreHTTPSErrors: true });
  const receiverContext = await browser.newContext({ ignoreHTTPSErrors: true });
  // The native picker is interactive. This substitutes a browser disk-backed file handle.
  await receiverContext.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) =>
      (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true });
  });
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();
  for (const [role, page] of [['sender', sender], ['receiver', receiver]]) {
    page.setDefaultTimeout(20_000);
    page.on('pageerror', (error) => t.diagnostic(role + ': ' + error.message));
    page.on('response', (response) => {
      if (!response.ok()) t.diagnostic(role + ': HTTP ' + response.status() + ' ' + new URL(response.url()).pathname);
    });
  }
  let usedWss = false;
  sender.on('websocket', (socket) => { usedWss ||= socket.url() === base.replace('https:', 'wss:') + '/signal'; });
  const cdpSessions = await Promise.all([
    senderContext.newCDPSession(sender), receiverContext.newCDPSession(receiver),
  ]);
  await Promise.all(cdpSessions.map((session) => session.send('Performance.enable')));
  const heapPeaks = [0, 0];
  async function sampleHeaps() {
    await Promise.all(cdpSessions.map(async (session, index) => {
      const { metrics } = await session.send('Performance.getMetrics');
      const used = metrics.find((entry) => entry.name === 'JSHeapUsedSize')?.value ?? 0;
      heapPeaks[index] = Math.max(heapPeaks[index], used);
    }));
  }
  assert.ok(Number.isSafeInteger(size) && size >= 0);
  const name = 'original.bin';
  const source = join(temp, name);
  await createFixture(source, size);
  const expected = await sha256(source);
  await sender.goto(base);
  await sender.locator('#file').setInputFiles(source);
  await sender.getByRole('button', { name: 'Create invitation' }).click();
  const invite = sender.getByRole('link', { name: 'Open receiver tab' });
  await invite.waitFor().catch(async (error) => {
    t.diagnostic('sender: ' + await sender.locator('#status').textContent());
    throw error;
  });
  await receiver.goto(new URL(await invite.getAttribute('href'), base).href);
  const timer = setInterval(() => sampleHeaps().catch(() => {}), 250);
  try {
    await sampleHeaps();
    await receiver.getByRole('button', { name: 'Choose where to save' }).click({ timeout: 45_000 });
    await Promise.all([sender, receiver].map((page) =>
      page.waitForFunction(() =>
        document.querySelector('#result').textContent.length ||
        !document.querySelector('#status').textContent.endsWith('…'),
      null, { timeout: 240_000 })));
    await sampleHeaps();
  } catch (error) {
    const statuses = await Promise.all([sender, receiver].map((page) => page.locator('#status').textContent()));
    t.diagnostic(JSON.stringify({ senderStatus: statuses[0], receiverStatus: statuses[1] }));
    throw error;
  } finally {
    clearInterval(timer);
  }
  assert.ok(usedWss);
  const reports = await Promise.all([sender, receiver].map(async (page) => {
    const value = await page.locator('#result').textContent();
    assert.ok(value, await page.locator('#status').textContent());
    return JSON.parse(value);
  }));
  for (const report of reports) {
    assert.equal(report.bytes, size);
    assert.equal(report.sha256, expected);
    assert.equal(report.path, 'direct');
    assert.ok(report.peakBuffered <= 1024 * 1024);
  }

  const downloadStarted = receiver.waitForEvent('download');
  await receiver.evaluate(async (filename) => {
    const handle = await (await navigator.storage.getDirectory()).getFileHandle(filename);
    const url = URL.createObjectURL(await handle.getFile());
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }, name);
  const saved = join(temp, 'received.bin');
  await (await downloadStarted).saveAs(saved);
  assert.equal(await sha256(saved), expected);
  t.diagnostic(JSON.stringify({
    chromium: browser.version(), sender: reports[0], receiver: reports[1], sampledJsHeapBytes: heapPeaks,
  }));
});
