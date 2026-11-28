import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { buildSignaling } from '../apps/signaling/src/server.mjs';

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
