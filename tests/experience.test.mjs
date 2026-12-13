import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_FILES } from '../packages/protocol/src/protocol.ts';
import { bothSee, invite, pair, startSite } from './helpers.mjs';

const textFile = (name, text = name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

test('leaving through a site link asks first, and a refreshed recipient learns why the transfer ended', { timeout: 120_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const [sender, receiver] = [await newPage(), await newPage()];
  await pair(sender, receiver, await invite(origin, sender, textFile('note.txt')));
  await receiver.getByRole('heading', { name: 'Choose where to save' }).waitFor();

  const questions = [];
  let accept = false;
  sender.on('dialog', (dialog) => { questions.push(dialog.type()); return accept ? dialog.accept() : dialog.dismiss(); });
  await sender.getByRole('link', { name: 'SendUncut home' }).first().click();
  assert.deepEqual(questions, ['confirm']);
  assert.equal(new URL(sender.url()).pathname, '/transfer/');
  await receiver.getByRole('heading', { name: 'Choose where to save' }).waitFor();

  await receiver.reload();
  await receiver.getByRole('heading', { name: 'This invitation was already used' }).waitFor();
  await sender.getByRole('heading', { name: /Transfer (interrupted|canceled)/ }).waitFor();
  await sender.getByRole('button', { name: 'Retry with selected files' }).click();
  await sender.getByText('1 file ready').waitFor();
  await receiver.goto((await sender.getByRole('button', { name: 'Create invitation' }).click(),
    await sender.getByLabel('Private invitation link').inputValue()));
  await receiver.getByRole('button', { name: 'Join transfer' }).waitFor();
  accept = true;
  await sender.getByRole('link', { name: 'SendUncut home' }).first().click();
  await sender.waitForURL(origin + '/');
});

test('files over the limit are reported, and files dropped anywhere on the page are added', { timeout: 120_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const page = await newPage();
  await page.goto(origin + '/transfer/');
  const drop = (count) => page.evaluate((total) => {
    const data = new DataTransfer();
    for (let i = 0; i < total; i++) data.items.add(new File(['x'], 'file-' + i + '.txt', { lastModified: 1 }));
    document.querySelector('footer').dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, count);
  // Drops are only handled once the page has started.
  await page.waitForFunction(() => {
    const event = new DragEvent('dragover', { dataTransfer: new DataTransfer(), cancelable: true });
    event.dataTransfer.items.add(new File(['x'], 'probe.txt'));
    return !window.dispatchEvent(event);
  });
  await drop(2);
  await page.getByText('2 files ready').waitFor();
  await drop(MAX_FILES + 3);
  await page.getByText(MAX_FILES + ' files ready').waitFor();
  await page.getByText(/^3 files were not added/).waitFor();
});

test('the sender learns why the recipient stopped', { timeout: 120_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const sender = await newPage();
  const receiver = await newPage(() => {
    const open = FileSystemFileHandle.prototype.createWritable;
    let files = 0;
    const handle = (name) => ({
      getFile: async () => new File([], name),
      async createWritable() {
        if (++files > 1) throw new DOMException('Full', 'QuotaExceededError');
        const real = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
        return open.call(real);
      },
    });
    window.showDirectoryPicker = async () => ({
      async getFileHandle(name, options) {
        if (!options?.create) throw new DOMException('Missing', 'NotFoundError');
        return handle(name);
      },
      async removeEntry() {},
    });
  });
  await pair(sender, receiver, await invite(origin, sender, [textFile('a.txt'), textFile('b.txt')]));
  await receiver.getByRole('button', { name: 'Choose destination folder' }).click();
  await bothSee([sender, receiver], 'Transfer interrupted');
  await receiver.getByText(/destination is out of space/).waitFor();
  await sender.getByText('The other person’s device ran out of storage space.').waitFor();
});

test('a connection that opens before the answer is fully applied still reaches verification', { timeout: 120_000 }, async (t) => {
  const { origin, newPage } = await startSite(t);
  const [sender, receiver] = [await newPage(() => {
    const apply = RTCPeerConnection.prototype.setRemoteDescription;
    const { get } = Object.getOwnPropertyDescriptor(RTCPeerConnection.prototype, 'remoteDescription');
    const applied = new WeakSet();
    RTCPeerConnection.prototype.setRemoteDescription = async function (description) {
      await apply.call(this, description);
      await new Promise((done) => setTimeout(done, 800));
      applied.add(this);
    };
    Object.defineProperty(RTCPeerConnection.prototype, 'remoteDescription', {
      get() { return applied.has(this) ? get.call(this) : null; },
    });
  }), await newPage()];
  await pair(sender, receiver, await invite(origin, sender, textFile('note.txt')));
  await receiver.getByRole('heading', { name: 'Choose where to save' }).waitFor();
});
