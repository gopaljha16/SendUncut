import { createSHA256 } from 'hash-wasm';
import { sha256 } from '@noble/hashes/sha2.js';

type Digest = { update(bytes: Uint8Array): void; peek(): string; finish(): string };
const toHex = (bytes: Uint8Array) => Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');

/** WebAssembly hashing keeps up with gigabit links. Browsers that refuse WebAssembly use plain JavaScript. */
async function createDigest(): Promise<Digest> {
  try {
    const hasher = await createSHA256();
    hasher.init();
    return {
      update: (bytes) => { hasher.update(bytes); },
      peek() {
        const state = hasher.save();
        const result = hasher.digest('hex');
        hasher.load(state);
        return result;
      },
      finish() {
        const result = hasher.digest('hex');
        hasher.init();
        return result;
      },
    };
  } catch {
    let digest = sha256.create();
    return {
      update: (bytes) => { digest.update(bytes); },
      peek: () => toHex(digest.clone().digest()),
      finish() {
        const result = toHex(digest.digest());
        digest = sha256.create();
        return result;
      },
    };
  }
}

const ready = createDigest();
// The session sends one request at a time and waits for its answer, so messages cannot overtake each other.
self.onmessage = async (event: MessageEvent<ArrayBuffer | 'digest' | 'prefix'>) => {
  const digest = await ready;
  if (event.data === 'prefix') self.postMessage(digest.peek());
  else if (event.data === 'digest') self.postMessage(digest.finish());
  else {
    digest.update(new Uint8Array(event.data as ArrayBuffer));
    self.postMessage('updated');
  }
};
