import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BATCH_BYTES, CREDIT_BYTES, MAX_CREDIT_BYTES, decodeChunk, encodeChunk, readControl, readManifest, safeName, splitManifest, MAX_CONTROL, MAX_FILES } from './protocol.ts';

test('flow-control credit bounds stay aligned to batch size', () => {
  assert.ok(CREDIT_BYTES >= BATCH_BYTES && MAX_CREDIT_BYTES >= CREDIT_BYTES);
  assert.equal(CREDIT_BYTES % BATCH_BYTES, 0);
  assert.equal(MAX_CREDIT_BYTES % BATCH_BYTES, 0);
});

test('chunk codec preserves exact bytes and large safe offsets', () => {
  const original = Uint8Array.from([0, 255, 17]);
  const encoded = encodeChunk(3, 50_000_000_000, original);
  assert.deepEqual(decodeChunk(encoded), { id: 3, offset: 50_000_000_000, bytes: original });
  new DataView(encoded).setUint32(12, 4);
  assert.throws(() => decodeChunk(encoded), /header/);
});

test('manifest validates IDs, safe sizes and file names', () => {
  assert.deepEqual(readManifest([{ id: 0, name: '../demo.mov', size: 0 }]), [{ id: 0, name: '_demo.mov', size: 0 }]);
  assert.equal(safeName('CON.txt'), 'received-file');
  assert.throws(() => readManifest([{ id: 1, name: 'file', size: 0 }]), /details/);
  assert.throws(() => readManifest([{ id: 0, name: 'file', size: Infinity }]), /details/);
  assert.throws(() => readControl('{"v":2,"type":"ACK"}'), /Unsupported/);
});

test('safe names keep extensions, dotfiles and joiners but drop disguising characters', () => {
  const long = safeName('a'.repeat(300) + '.mov');
  assert.equal(Array.from(long).length, 120);
  assert.ok(long.endsWith('.mov'));
  assert.equal(safeName('.gitignore'), '.gitignore');
  assert.equal(safeName('क्\u200dष.mp4'), 'क्\u200dष.mp4');
  assert.equal(safeName('👨\u200d👩.jpg'), '👨\u200d👩.jpg');
  assert.equal(safeName('photo\u202egpj.exe'), 'photo_gpj.exe');
  for (const name of ['.', '..', '...', ' . ']) assert.equal(safeName(name), 'received-file');
});

test('long file lists travel in parts that fit a control message and keep their order', () => {
  const entries = Array.from({ length: MAX_FILES }, (_, id) => ({ id, name: 'फोटो-' + id + '.cr3', size: id, folders: ['शादी', 'कैमरा'] }));
  const parts = splitManifest(entries);
  assert.ok(parts.length > 1);
  const received: ReturnType<typeof readManifest> = [];
  for (const part of parts) {
    const message = JSON.stringify({ v: 1, type: 'MANIFEST', entries: part, more: true });
    assert.ok(new TextEncoder().encode(message).byteLength <= MAX_CONTROL);
    received.push(...readManifest(readControl(message).entries, received));
  }
  assert.deepEqual(received, entries);
  assert.throws(() => readManifest([{ id: MAX_FILES, name: 'one-more', size: 0 }], received), /file list/);
  assert.throws(() => readManifest([{ id: 0, name: 'repeated', size: 0 }], received.slice(0, 5)), /details/);
});

test('folder names are bounded and cannot escape the selected directory', () => {
  assert.deepEqual(readManifest([{ id: 0, name: 'shot.mov', size: 3, folders: ['Rushes', '../outside'] }]), [
    { id: 0, name: 'shot.mov', size: 3, folders: ['Rushes', '_outside'] },
  ]);
  assert.throws(() => readManifest([{ id: 0, name: 'shot.mov', size: 3, folders: Array(13).fill('nested') }]), /folder path/);
});
