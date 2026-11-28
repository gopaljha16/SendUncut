import { sha256 } from '@noble/hashes/sha2.js';

let digest = sha256.create();
self.onmessage = (event: MessageEvent<ArrayBuffer | 'digest'>) => {
  if (event.data === 'digest') {
    const result = digest.digest();
    digest = sha256.create();
    self.postMessage(Array.from(result, (value) => value.toString(16).padStart(2, '0')).join(''));
  } else {
    digest.update(new Uint8Array(event.data));
    self.postMessage('updated');
  }
};
