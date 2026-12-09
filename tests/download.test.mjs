import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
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

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('browsers without disk saving download the exact original bytes', { timeout: 120_000 }, async (t) => {
  const port = await allocatePort();
  const origin = 'http://127.0.0.1:' + port;
  const server = buildSignaling({ origins: [origin], staticDir: resolve('apps/web/out') });
  await server.listen({ host: '127.0.0.1', port });
  const browser = await chromium.launch();
  t.after(() => Promise.all([browser.close(), server.close()]));

  const sender = await (await browser.newContext()).newPage();
  const receiverContext = await browser.newContext({ acceptDownloads: true });
  // Behave like Firefox, Safari or a phone: no File System Access pickers.
  await receiverContext.addInitScript(() => {
    window.showSaveFilePicker = undefined;
    window.showDirectoryPicker = undefined;
  });
  const receiver = await receiverContext.newPage();
  for (const page of [sender, receiver]) page.setDefaultTimeout(45_000);

  // Sizes span several 1 MiB batches and end mid-batch, plus an empty file.
  const sources = [
    { name: 'clip.mov', mimeType: 'video/quicktime', buffer: randomBytes(3 * 1024 * 1024 + 4_321) },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: randomBytes(70_001) },
    { name: 'empty.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(0) },
  ];

  await sender.goto(origin + '/transfer/');
  await sender.getByLabel('Choose files').setInputFiles(sources);
  await sender.getByRole('button', { name: 'Create invitation' }).click();
  await receiver.goto(await sender.getByLabel('Private invitation link').inputValue());
  await receiver.getByRole('button', { name: 'Join transfer' }).click();
  await sender.getByRole('button', { name: 'Approve recipient' }).click();
  for (const page of [sender, receiver]) await page.getByRole('button', { name: 'Codes match' }).click();
  await receiver.getByRole('button', { name: 'Prepare downloads' }).click();
  await Promise.all([sender, receiver].map((page) => page.getByRole('heading', { name: 'Transfer verified' }).waitFor()));

  const downloaded = [];
  for (const link of await receiver.locator('ul[aria-label="Verified downloads"] a').all()) {
    const [download] = await Promise.all([receiver.waitForEvent('download'), link.click()]);
    const bytes = await readFile(await download.path());
    downloaded.push({ name: download.suggestedFilename(), size: bytes.length, sha256: sha256(bytes) });
  }
  assert.deepEqual(downloaded, sources.map(({ name, buffer }) => ({ name, size: buffer.length, sha256: sha256(buffer) })));
});
