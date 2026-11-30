import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, open, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { release } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { buildSignaling } from '../apps/signaling/src/server.mjs';

async function allocatePort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  return port;
}

async function makeSource(target, size) {
  const file = await open(target, 'wx');
  try {
    for (let remaining = size; remaining > 0;) {
      const bytes = randomBytes(Math.min(remaining, 2 * 1024 * 1024));
      await file.writeFile(bytes);
      remaining -= bytes.length;
    }
  } finally {
    await file.close();
  }
}

async function digest(path) {
  const sha = createHash('sha256');
  for await (const chunk of createReadStream(path)) sha.update(chunk);
  return sha.digest('hex');
}

const size = Number(process.env.TRANSFER_TEST_BYTES ?? 16_777_219);
const tlsTest = process.env.TRANSFER_TEST_TLS === '1';
const hosted = process.env.TRANSFER_TEST_HOSTED === '1';
const testTimeout = Number(process.env.TRANSFER_TEST_TIMEOUT_MS ?? 900_000);

test('approved and verified browsers transfer ' + size + ' bytes to disk', { timeout: testTimeout }, async (t) => {
  assert.ok(Number.isSafeInteger(size) && size >= 0);
  await mkdir('.local', { recursive: true });
  const folder = await mkdtemp(join('.local', 'production-flow-'));
  const port = hosted ? undefined : await allocatePort();
  const origin = hosted ? new URL(process.env.NEXT_PUBLIC_SITE_URL).origin : (tlsTest ? 'https:' : 'http:') + '//127.0.0.1:' + port;
  let server;
  let signaling;
  let browser;
  let receiverContext;
  t.after(async () => {
    try { await Promise.all([browser?.close(), receiverContext?.close(), server?.close(), signaling?.close()]); }
    finally { await rm(folder, { recursive: true, force: true, maxRetries: 4 }); }
  });
  const output = resolve(process.env.TRANSFER_TEST_BUILD || 'apps/web/out');
  let https;
  let signalOrigin;
  if (hosted) {
    signalOrigin = new URL(process.env.NEXT_PUBLIC_SIGNAL_URL).origin;
    assert.ok([origin, signalOrigin].every((value) => value.startsWith('https://')));
  } else if (tlsTest) {
    const signalPort = await allocatePort();
    signalOrigin = 'https://127.0.0.1:' + signalPort;
    const key = resolve(folder, 'key.pem');
    const cert = resolve(folder, 'cert.pem');
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj',
      '/CN=127.0.0.1', '-keyout', key, '-out', cert], { stdio: 'ignore' });
    https = { key: await readFile(key), cert: await readFile(cert) };
    execFileSync(process.execPath, ['scripts/build.mjs'], {
      cwd: 'apps/web', stdio: 'inherit',
      env: { ...process.env, SENDUNCUT_VERCEL_BUILD: '1', NEXT_PUBLIC_SITE_URL: origin, NEXT_PUBLIC_SIGNAL_URL: signalOrigin },
    });
    signaling = buildSignaling({ origins: [origin], https });
    await signaling.listen({ host: '127.0.0.1', port: signalPort });
  }
  if (!hosted) {
    server = buildSignaling({ origins: [origin], staticDir: output, https });
    await server.listen({ host: '127.0.0.1', port });
  }
  browser = await chromium.launch();
  const sender = await (await browser.newContext({ ignoreHTTPSErrors: tlsTest && !hosted })).newPage();
  receiverContext = await chromium.launchPersistentContext(join(folder, 'receiver-profile'), {
    ignoreHTTPSErrors: tlsTest && !hosted,
  });
  // Headless Chromium substitutes a disk-backed handle for the interactive OS picker.
  await receiverContext.addInitScript(() => {
    window.showSaveFilePicker = async ({ suggestedName }) =>
      (await navigator.storage.getDirectory()).getFileHandle(suggestedName, { create: true });
  });
  const receiver = await receiverContext.newPage();
  let secureSocket = false;
  sender.on('websocket', (socket) => {
    secureSocket ||= Boolean(signalOrigin && socket.url() === signalOrigin.replace(/^https:/, 'wss:') + '/v1/signal');
  });
  const contexts = [await sender.context().newCDPSession(sender), await receiverContext.newCDPSession(receiver)];
  const heapPeaks = [0, 0];
  await Promise.all(contexts.map((context) => context.send('Performance.enable')));
  const sampleHeaps = () => Promise.all(contexts.map(async (context, index) => {
    const { metrics } = await context.send('Performance.getMetrics');
    heapPeaks[index] = Math.max(heapPeaks[index], metrics.find(({ name }) => name === 'JSHeapUsedSize')?.value ?? 0);
  }));
  for (const [role, page] of [['sender', sender], ['receiver', receiver]]) {
    page.setDefaultTimeout(45_000);
    page.on('pageerror', (error) => t.diagnostic(role + ': ' + error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && /Content Security Policy/i.test(message.text())) t.diagnostic(role + ': ' + message.text());
    });
  }
  const name = 'random-source.bin';
  const source = join(folder, name);
  const excludedSource = join(folder, 'excluded.bin');
  await makeSource(source, size);
  await makeSource(excludedSource, 16);
  const expected = await digest(source);

  await sender.goto(origin + '/transfer/');
  if (signalOrigin) {
    const policy = await sender.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    assert.ok(policy?.includes(signalOrigin.replace(/^https:/, 'wss:')));
  }
  await sender.getByLabel('Choose files').setInputFiles([excludedSource, source]);
  await sender.getByRole('button', { name: 'Create invitation' }).click();
  const invite = await sender.getByLabel('Private invitation link').inputValue();
  await sender.getByRole('button', { name: 'Show QR code' }).click();
  await sender.waitForFunction(() => {
    const qr = document.querySelector('canvas[aria-label="QR code for the private invitation"]');
    return qr?.getContext('2d')?.getImageData(0, 0, 1, 1).data[3] === 255;
  });
  assert.equal(new URL(invite).origin, origin);
  await receiver.goto(invite);
  await receiver.getByRole('button', { name: 'Join transfer' }).click();
  assert.equal(await receiver.getByText(name, { exact: true }).count(), 0);
  await sender.getByRole('button', { name: 'Approve recipient' }).click();
  const [first, second] = await Promise.all([sender, receiver].map(async (page) =>
    page.getByLabel('Peer verification code').textContent()));
  assert.match(first ?? '', /^(?:[0-9a-f]{4} ){3}[0-9a-f]{4}$/);
  assert.equal(first, second);
  await sender.getByRole('button', { name: 'Codes match' }).click();
  assert.equal(await receiver.getByText(name, { exact: true }).count(), 0);
  await receiver.getByRole('button', { name: 'Codes match' }).click();
  await receiver.getByRole('checkbox', { name: 'Save excluded.bin' }).uncheck();
  const sampler = setInterval(() => sampleHeaps().catch(() => {}), 1_000);
  try {
    await sampleHeaps();
    await receiver.getByRole('button', { name: 'Choose save location' }).click();
    await Promise.all([sender, receiver].map(async (page) => {
      const outcome = page.getByRole('heading', { name: /Transfer verified|Transfer interrupted/ });
      await outcome.waitFor({ timeout: Math.max(60_000, testTimeout - 120_000) });
      const result = await outcome.textContent();
      assert.equal(result, 'Transfer verified', result === 'Transfer interrupted' ? await page.locator('.workspace [role="alert"]').textContent() : undefined);
      assert.equal(await page.getByText('Direct connection', { exact: true }).count(), 1);
    }));
  } catch (error) {
    const progress = await Promise.all([sender, receiver].map((page) => page.locator('#transfer-progress')
      .getAttribute('value', { timeout: 2_000 }).catch(() => null)));
    t.diagnostic('Byte progress before failure: ' + progress.join(', '));
    throw error;
  } finally {
    clearInterval(sampler);
  }
  const [senderProgress, receiverProgress] = [sender, receiver].map((page) => page.getByRole('progressbar'));
  const elapsed = Number(await receiverProgress.getAttribute('data-elapsed-ms'));
  const peakBufferBytes = await Promise.all([senderProgress, receiverProgress].map(async (progress) =>
    Number(await progress.getAttribute('data-peak-buffered'))));
  assert.ok(peakBufferBytes.reduce((total, peak) => total + peak, 0) <= 32 * 1024 * 1024);
  const event = receiver.waitForEvent('download');
  await receiver.evaluate(async (filename) => {
    const file = await (await (await navigator.storage.getDirectory()).getFileHandle(filename)).getFile();
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }, name);
  const saved = join(folder, 'received.bin');
  await (await event).saveAs(saved);
  assert.equal(await digest(saved), expected);
  for (const page of [sender, receiver]) {
    await page.getByText('View SHA-256 hashes', { exact: true }).click();
    assert.equal(await page.locator('.verification-hashes code').textContent(), expected);
  }
  assert.ok(!signalOrigin || secureSocket, 'The export should use the configured WSS endpoint.');
  assert.equal(await receiver.evaluate(async () => {
    const directory = await navigator.storage.getDirectory();
    try { await directory.getFileHandle('excluded.bin'); return true; }
    catch (error) { if (error.name === 'NotFoundError') return false; throw error; }
  }), false);
  t.diagnostic(JSON.stringify({
    browser: browser.version(), platform: process.platform, osRelease: release(),
    size, sha256: expected, elapsedMs: elapsed, mbps: elapsed ? Math.round(size * .08 / elapsed) / 10 : 0,
    peakBufferBytes, sampledJsHeapBytes: heapPeaks,
  }));
});
