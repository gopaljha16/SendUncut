import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { buildSignaling } from '../apps/signaling/src/server.mjs';

test('single-file checkpoints survive reload and reject a different source', { timeout: 180_000 }, async (t) => {
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const port = reservation.address().port;
  await new Promise((done) => reservation.close(done));
  const origin = 'http://127.0.0.1:' + port;
  const createApp = () => buildSignaling({ origins: [origin], staticDir: resolve('apps/web/out') });
  let app = createApp();
  t.after(() => app.close());
  await app.listen({ host: '127.0.0.1', port });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const sender = await browser.newPage();
  const receiver = await browser.newPage();
  await receiver.addInitScript(() => {
    const pick = async () => {
      const handle = await (await navigator.storage.getDirectory()).getFileHandle('checkpoint.bin', { create: true });
      return {
        name: 'checkpoint.bin',
        requestPermission: async () => 'granted',
        getFile: () => handle.getFile(),
        async createWritable(options) {
          const stream = await handle.createWritable(options);
          return {
            async write(data) {
              if (window.diskFailure) throw new DOMException('Write refused', window.diskFailure);
              await new Promise((done) => setTimeout(done, 90));
              await stream.write(data);
            },
            seek: (position) => stream.seek(position), close: () => stream.close(), abort: () => stream.abort(),
          };
        },
      };
    };
    // Real browsers empty the chosen file in the save picker, so continuing must go through the open picker.
    window.showSaveFilePicker = async () => {
      const stream = await (await (await navigator.storage.getDirectory()).getFileHandle('checkpoint.bin', { create: true })).createWritable();
      await stream.close();
      return pick();
    };
    window.showOpenFilePicker = async () => [await pick()];
  });
  const original = randomBytes(20 * 1024 * 1024 + 7);
  const pair = async (bytes) => {
    await sender.goto(origin + '/transfer/');
    await sender.getByLabel('Choose files').setInputFiles({ name: 'source.bin', mimeType: 'application/octet-stream', buffer: bytes });
    await sender.getByRole('button', { name: 'Create invitation' }).click();
    await receiver.goto(await sender.getByLabel('Private invitation link').inputValue());
    await receiver.getByRole('button', { name: 'Join transfer' }).click();
    await sender.getByRole('button', { name: 'Approve recipient' }).click();
    for (const page of [sender, receiver]) await page.getByRole('button', { name: 'Codes match' }).click();
  };
  const save = () => receiver.getByRole('button', { name: 'Save with checkpoints' }).click();
  const resume = () => receiver.getByRole('button', { name: 'Continue a partial file' }).click();
  const saved = () => receiver.evaluate(async () => {
    const handle = await (await navigator.storage.getDirectory()).getFileHandle('checkpoint.bin');
    const file = await handle.getFile();
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    return { size: file.size, hash: Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('') };
  });
  await pair(original);
  await save();
  await receiver.waitForFunction(() => Number(document.querySelector('progress')?.value) >= 8 * 1024 * 1024);
  await receiver.reload();
  const partial = await saved();
  assert.ok(partial.size > 0 && partial.size < original.length);
  const altered = Buffer.from(original);
  altered[0] ^= 1;
  await pair(altered);
  await resume();
  await Promise.all([
    sender.getByText('The saved partial file differs from the source.', { exact: true }).waitFor(),
    receiver.getByText(/saved partial file differs from the source/i).waitFor(),
  ]);
  assert.deepEqual(await saved(), partial);
  for (const [failure, message] of [['QuotaExceededError', /out of space/], ['NotAllowedError', /lost permission/]]) {
    await receiver.reload();
    await pair(original);
    await receiver.evaluate((name) => { window.diskFailure = name; }, failure);
    await resume();
    await receiver.getByRole('alert').filter({ hasText: message }).waitFor();
    assert.deepEqual(await saved(), partial);
  }
  await receiver.reload();
  await pair(original);
  await resume();
  await receiver.getByRole('button', { name: 'Cancel transfer' }).click();
  await Promise.all([sender, receiver].map((page) => page.getByRole('heading', { name: 'Transfer canceled' }).waitFor()));
  await receiver.reload();
  await pair(original);
  await resume();
  await receiver.getByRole('button', { name: 'Pause transfer' }).click();
  await sender.getByRole('heading', { name: 'Transfer paused' }).waitFor();
  await app.close();
  app = createApp();
  await app.listen({ host: '127.0.0.1', port });
  await receiver.getByRole('button', { name: 'Resume transfer' }).click();
  await Promise.all([sender, receiver].map((page) => page.getByRole('heading', { name: 'Transfer verified' }).waitFor()));
  assert.deepEqual(await saved(), { size: original.length, hash: createHash('sha256').update(original).digest('hex') });
});

test('an approved folder transfer reconnects, pauses and saves an optional local summary', { timeout: 240_000 }, async (t) => {
  await mkdir('.local', { recursive: true });
  const folder = await mkdtemp(join('.local', 'folder-proof-'));
  const reservation = createServer().listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const { port } = reservation.address();
  await new Promise((done) => reservation.close(done));
  const origin = 'http://127.0.0.1:' + port;
  const server = buildSignaling({ origins: [origin], staticDir: resolve('apps/web/out') });
  let browser;
  t.after(async () => {
    try { await Promise.all([browser?.close(), server.close()]); }
    finally { await rm(folder, { recursive: true, force: true, maxRetries: 4 }); }
  });
  await server.listen({ host: '127.0.0.1', port });
  browser = await chromium.launch();
  const sender = await (await browser.newContext()).newPage();
  const receiverContext = await browser.newContext();
  await receiverContext.addInitScript(() => {
    window.signalJoins = 0;
    const Native = window.WebSocket;
    window.WebSocket = class extends Native {
      constructor(...args) {
        super(...args);
        window.testSignalSocket = this;
        this.addEventListener('message', ({ data }) => {
          if (JSON.parse(data).type === 'JOINED') window.signalJoins++;
        });
      }
    };
    function wrap(directory) {
      return {
        async getDirectoryHandle(name, options) { return wrap(await directory.getDirectoryHandle(name, options)); },
        async getFileHandle(name, options) {
          const handle = await directory.getFileHandle(name, options);
          return {
            async createWritable() {
              const output = await handle.createWritable();
              return {
                async write(bytes) {
                  await new Promise((done) => setTimeout(done, 700));
                  return output.write(bytes);
                },
                close: () => output.close(),
                abort: () => output.abort(),
              };
            },
          };
        },
      };
    }
    window.showDirectoryPicker = async () => wrap(await navigator.storage.getDirectory());
  });
  const receiver = await receiverContext.newPage();
  for (const page of [sender, receiver]) page.setDefaultTimeout(45_000);
  const source = randomBytes(10 * 1024 * 1024 + 7);
  const name = 'pause-reconnect.bin';
  await mkdir(join(folder, 'Rushes'));
  await writeFile(join(folder, 'Rushes', name), source);
  await sender.goto(origin + '/transfer/');
  await sender.getByLabel('Choose folder').setInputFiles(folder);
  await sender.getByRole('button', { name: 'Create invitation' }).click();
  await receiver.goto(await sender.getByLabel('Private invitation link').inputValue());
  await receiver.getByRole('button', { name: 'Join transfer' }).click();
  await sender.getByRole('button', { name: 'Approve recipient' }).click();
  await sender.getByRole('button', { name: 'Codes match' }).click();
  await receiver.getByRole('button', { name: 'Codes match' }).click();

  const save = receiver.getByRole('button', { name: 'Choose destination folder' });
  await save.waitFor();
  await receiver.evaluate(() => window.testSignalSocket.close());
  await receiver.waitForFunction(() => window.signalJoins === 2);
  await save.click();
  await receiver.getByRole('button', { name: 'Pause transfer' }).click();
  await Promise.all([sender, receiver].map((page) => page.getByRole('heading', { name: 'Transfer paused' }).waitFor()));
  const resume = receiver.getByRole('button', { name: 'Resume transfer' });
  await resume.click();
  await Promise.all([sender, receiver].map((page) => page.getByRole('heading', { name: 'Transfer verified' }).waitFor()));
  const receivedHash = await receiver.evaluate(async ({ rootName, filename }) => {
    const root = await navigator.storage.getDirectory();
    const parent = await (await root.getDirectoryHandle(rootName)).getDirectoryHandle('Rushes');
    const file = await (await parent.getFileHandle(filename)).getFile();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }, { rootName: basename(folder), filename: name });
  assert.equal(receivedHash, createHash('sha256').update(source).digest('hex'));
  const storage = 'senduncut:history:v1';
  assert.equal(await receiver.evaluate((key) => localStorage.getItem(key), storage), null);
  await receiver.getByRole('button', { name: 'Save local summary' }).click();
  const [summary] = JSON.parse(await receiver.evaluate((key) => localStorage.getItem(key), storage));
  assert.deepEqual(Object.keys(summary).sort(), ['bytes', 'count', 'date']);
  assert.equal(summary.bytes, source.length);
  await receiver.getByText('Local transfer history', { exact: true }).click();
  await receiver.getByRole('button', { name: 'Clear local history' }).click();
  assert.equal(await receiver.evaluate((key) => localStorage.getItem(key), storage), null);
});
