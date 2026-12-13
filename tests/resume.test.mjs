import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { bothSee, invite, pair, startSite } from './helpers.mjs';

const MiB = 1024 * 1024;
const file = (name, buffer) => ({ name, mimeType: 'application/octet-stream', buffer });
const useFolder = () => { window.showDirectoryPicker = () => navigator.storage.getDirectory(); };
const listSaved = (page) => page.evaluate(async () => {
  const found = {};
  for await (const [name, handle] of (await navigator.storage.getDirectory()).entries()) {
    const saved = await handle.getFile();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await saved.arrayBuffer()));
    found[name] = saved.size + ':' + Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return found;
});
const summary = async (page, buffer) => page.evaluate(async (bytes) => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)));
  return bytes.length + ':' + Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
}, [...buffer]);

test('a folder transfer skips files that already match and never overwrites different ones', { timeout: 180_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const [sender, receiver] = [await newPage(), await newPage(useFolder)];
  const done = randomBytes(2 * MiB + 5);
  const clash = randomBytes(4_000);
  const unrelated = randomBytes(4_000);
  const fresh = randomBytes(MiB + 9);
  const later = randomBytes(3_000);
  await receiver.goto(origin + '/transfer/');
  await receiver.evaluate(async (files) => {
    const root = await navigator.storage.getDirectory();
    for (const [name, bytes] of files) {
      const stream = await (await root.getFileHandle(name, { create: true })).createWritable();
      await stream.write(new Uint8Array(bytes));
      await stream.close();
    }
  }, [['done.bin', [...done]], ['clash.bin', [...unrelated]], ['fresh.bin', []], ['later.bin', [...later]]]);

  let networkBytes = 0;
  await sender.exposeFunction('countSent', (size) => { networkBytes += size; });
  await sender.addInitScript(() => {
    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function (data) {
      if (data instanceof ArrayBuffer) window.countSent(data.byteLength - 16);
      return send.call(this, data);
    };
  });
  await pair(sender, receiver, await invite(origin, sender, [
    file('done.bin', done), file('clash.bin', clash), file('fresh.bin', fresh), file('empty.bin', Buffer.alloc(0)), file('later.bin', later),
  ]));
  await receiver.getByRole('button', { name: 'Choose destination folder' }).click();
  await bothSee([sender, receiver], 'Transfer verified');
  assert.deepEqual(await listSaved(receiver), {
    'done.bin': await summary(receiver, done),
    'clash.bin': await summary(receiver, unrelated),
    'clash (1).bin': await summary(receiver, clash),
    'fresh.bin': await summary(receiver, fresh),
    'empty.bin': await summary(receiver, Buffer.alloc(0)),
    'later.bin': await summary(receiver, later),
  });
  assert.equal(networkBytes, clash.length + fresh.length);
  for (const page of [sender, receiver]) {
    const progress = page.getByRole('progressbar');
    assert.equal(await progress.getAttribute('value'), await progress.getAttribute('max'));
  }
});

test('an interrupted folder transfer leaves no partial file and finishes on the second attempt', { timeout: 180_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const [sender, receiver] = [await newPage(), await newPage(useFolder)];
  const first = randomBytes(MiB);
  const second = randomBytes(40 * MiB);
  const files = [file('first.bin', first), file('second.bin', second)];
  await pair(sender, receiver, await invite(origin, sender, files));
  await receiver.evaluate(() => {
    const write = FileSystemWritableFileStream.prototype.write;
    FileSystemWritableFileStream.prototype.write = async function (data) {
      await new Promise((done) => setTimeout(done, 150));
      return write.call(this, data);
    };
  });
  await receiver.getByRole('button', { name: 'Choose destination folder' }).click();
  await receiver.getByText('1 of 2 files verified').waitFor();
  await receiver.getByRole('button', { name: 'Cancel transfer' }).click();
  await sender.getByRole('heading', { name: 'Transfer canceled' }).waitFor();
  await receiver.waitForFunction(async () => {
    const names = [];
    for await (const name of (await navigator.storage.getDirectory()).keys()) names.push(name);
    return names.join() === 'first.bin';
  });
  await sender.getByRole('button', { name: 'Retry with selected files' }).click();
  await sender.getByRole('button', { name: 'Create invitation' }).click();
  await pair(sender, receiver, await sender.getByLabel('Private invitation link').inputValue());
  await receiver.getByRole('button', { name: 'Choose destination folder' }).click();
  await bothSee([sender, receiver], 'Transfer verified');
  const saved = await listSaved(receiver);
  assert.deepEqual(Object.keys(saved).sort(), ['first.bin', 'second.bin']);
  assert.ok(saved['second.bin'].startsWith(second.length + ':'));
});
