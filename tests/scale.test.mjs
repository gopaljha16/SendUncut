import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { bothSee, invite, pair, startSite } from './helpers.mjs';

const hashFile = async (path) => {
  const sha = createHash('sha256');
  for await (const chunk of createReadStream(path)) sha.update(chunk);
  return sha.digest('hex');
};
const withoutPickers = () => {
  window.showSaveFilePicker = undefined;
  window.showOpenFilePicker = undefined;
  window.showDirectoryPicker = undefined;
};

test('one transfer carries hundreds of files in their folders', { timeout: 240_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const [sender, receiver] = [await newPage(), await newPage(() => {
    window.showDirectoryPicker = () => navigator.storage.getDirectory();
  })];
  await mkdir('.local', { recursive: true });
  const folder = await mkdtemp(join('.local', 'many-files-'));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }));
  const root = join(folder, 'Wedding');
  const count = 700;
  for (const card of ['Card A', 'Card B']) await mkdir(join(root, card), { recursive: true });
  await Promise.all(Array.from({ length: count }, (_, i) =>
    writeFile(join(root, i % 2 ? 'Card A' : 'Card B', 'IMG_' + i + '.CR3'), 'photo ' + i)));
  await sender.goto(origin + '/transfer/');
  await sender.getByLabel('Choose folder').setInputFiles(root);
  await sender.getByRole('button', { name: 'Create invitation' }).click();
  await pair(sender, receiver, await sender.getByLabel('Private invitation link').inputValue());
  await receiver.getByRole('button', { name: 'Choose destination folder' }).click();
  await bothSee([sender, receiver], 'Transfer verified');
  const saved = await receiver.evaluate(async () => {
    const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('Wedding');
    const texts = [];
    for (const card of ['Card A', 'Card B']) {
      for await (const [name, handle] of (await top.getDirectoryHandle(card)).entries()) {
        texts.push(name + '=' + await (await handle.getFile()).text());
      }
    }
    return texts;
  });
  assert.equal(saved.length, count);
  assert.ok(Array.from({ length: count }, (_, i) => 'IMG_' + i + '.CR3=photo ' + i).every((line) => saved.includes(line)));
  t.diagnostic(await receiver.getByText(/^Finished in/).textContent() + ' for ' + count + ' files');
});

test('browsers without disk saving receive large files through private storage', { timeout: 240_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const [sender, receiver] = [await newPage(), await newPage(withoutPickers)];
  await mkdir('.local', { recursive: true });
  const folder = await mkdtemp(join('.local', 'staged-'));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }));
  const large = join(folder, 'clip.mov');
  const small = join(folder, 'notes.txt');
  await writeFile(large, randomBytes(140 * 1024 * 1024 + 3));
  await writeFile(small, 'notes');
  const link = await invite(origin, sender, [large, small]);
  await receiver.goto(link);
  await receiver.getByText(/This browser cannot save straight to disk/).waitFor();
  await pair(sender, receiver, link);
  await receiver.getByRole('button', { name: 'Prepare downloads' }).click();
  await bothSee([sender, receiver], 'Transfer verified');
  const downloads = [];
  receiver.on('download', (download) => downloads.push(download));
  await receiver.getByRole('button', { name: 'Download all 2 files' }).click();
  while (downloads.length < 2) await receiver.waitForEvent('download');
  assert.deepEqual(downloads.map((download) => download.suggestedFilename()), ['clip.mov', 'notes.txt']);
  assert.equal(await hashFile(await downloads[0].path()), await hashFile(large));

  const staged = (page) => page.evaluate(async () => {
    const names = [];
    for await (const name of (await navigator.storage.getDirectory()).keys()) names.push(name);
    return names.length;
  });
  const second = await receiver.context().newPage();
  await second.goto(origin + '/transfer/');
  await second.waitForTimeout(500);
  assert.equal(await staged(second), 1, 'A tab that is still open keeps its files.');
  await receiver.close();
  await second.reload();
  await second.waitForFunction(async () => {
    for await (const name of (await navigator.storage.getDirectory()).keys()) if (name) return false;
    return true;
  });
});

test('a hidden tab can announce a waiting recipient, and each step moves focus to its heading', { timeout: 120_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  // Headless Chromium always reports notifications as denied, so the permission is simulated.
  const [sender, receiver] = [await newPage(() => {
    Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
  }), await newPage()];
  const link = await invite(origin, sender, { name: 'secret-name.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  assert.equal(await sender.locator(':focus').textContent(), 'Waiting for the other person');
  await sender.waitForFunction(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active));
  await sender.evaluate(() => {
    Object.defineProperty(document, 'hidden', { get: () => true });
    window.notices = [];
    ServiceWorkerRegistration.prototype.showNotification = async (title, options) => { window.notices.push(options.body); };
  });
  await sender.getByRole('button', { name: 'Notify me' }).click();
  await receiver.goto(link);
  await receiver.getByRole('button', { name: 'Join transfer' }).click();
  await sender.waitForFunction(() => window.notices.length === 1);
  assert.deepEqual(await sender.evaluate(() => window.notices), ['A recipient is waiting for your approval.']);
  assert.equal(await sender.locator(':focus').textContent(), 'A recipient is waiting');
});
