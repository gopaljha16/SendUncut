import { sha256 } from '@noble/hashes/sha2.js';

let digest = sha256.create();
self.onmessage = (event: MessageEvent<ArrayBuffer | 'digest' | 'prefix'>) => {
  if (typeof event.data === 'string') {
    const result = event.data === 'prefix' ? digest.clone().digest() : digest.digest();
    if (event.data === 'digest') digest = sha256.create();
    self.postMessage(Array.from(result, (value) => value.toString(16).padStart(2, '0')).join(''));
  } else {
    digest.update(new Uint8Array(event.data));
    self.postMessage('updated');
  }
};
