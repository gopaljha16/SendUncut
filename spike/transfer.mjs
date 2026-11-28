import { sha256 } from '/hashes/sha2.js';

const CHUNK = 16 * 1024;
const WINDOW = 512 * 1024;
const hex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const byId = (name) => document.getElementById(name);
const status = byId('status');
const invite = byId('invite');
const input = byId('file');
const create = byId('create');
const save = byId('save');
const progress = byId('progress');
const result = byId('result');
const fragment = new URLSearchParams(location.hash.slice(1));
const invitation = fragment.get('invite');
const receiving = invitation !== null;

let file;
let peer;
let socket;
let channel;
let writer;
let manifest;
let digest;
let offset = 0;
let acknowledged = 0;
let inFlight = 0;
let peakBuffered = 0;
let pendingWrite;
let pendingLength = 0;
let queue = Promise.resolve();
let selectedPath = Promise.resolve({ path: 'unknown' });
let started;
let state = 'initial';

function fail(error) {
  if (state === 'done' || state === 'failed') return;
  state = 'failed';
  status.textContent = error instanceof Error ? error.message : String(error);
  create.disabled = true;
  save.disabled = true;
  channel?.close();
  peer?.close();
  socket?.close();
  writer?.abort().catch(() => {});
}

function control(message) {
  channel.send(JSON.stringify(message));
}

function requireState(expected) {
  if (state !== expected) throw new Error('Unexpected transfer message.');
}

function showProgress(bytes, total) {
  progress.max = Math.max(total, 1);
  progress.value = total === 0 ? 1 : bytes;
}

async function currentPath() {
  const stats = await peer.getStats();
  const transport = [...stats.values()].find((entry) => entry.type === 'transport' && entry.selectedCandidatePairId);
  const selected = stats.get(transport?.selectedCandidatePairId);
  const local = stats.get(selected?.localCandidateId)?.candidateType;
  const remote = stats.get(selected?.remoteCandidateId)?.candidateType;
  if (!local || !remote) return { path: 'unknown' };
  return {
    path: local === 'relay' || remote === 'relay' ? 'relay' : 'direct',
    candidateTypes: [local, remote],
  };
}

async function finish(bytes, hash) {
  state = 'done';
  result.textContent = JSON.stringify({
    bytes, sha256: hash, ...await selectedPath, elapsedMs: Math.round(performance.now() - started), peakBuffered,
  });
  status.textContent = receiving ? 'Verified and saved.' : 'Recipient verified and saved the file.';
  showProgress(bytes, bytes);
  socket.close();
  if (!receiving) peer.close();
}

function safeFilename(name) {
  const clean = name.replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 180);
  return clean && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? clean : 'received-file';
}

async function sendWindow() {
  const limit = Math.min(file.size, offset + WINDOW);
  const maxMessage = peer.sctp?.maxMessageSize;
  const chunkSize = maxMessage > 0 ? Math.min(maxMessage, CHUNK) : CHUNK;
  if (offset < limit) {
    const buffer = new Uint8Array(await file.slice(offset, limit).arrayBuffer());
    if (state !== 'sending') return;
    digest.update(buffer);
    for (let cursor = 0; cursor < buffer.byteLength; cursor += chunkSize) {
      channel.send(buffer.subarray(cursor, cursor + chunkSize));
      peakBuffered = Math.max(peakBuffered, buffer.byteLength + channel.bufferedAmount);
    }
    offset = limit;
  }
  if (state === 'sending' && acknowledged === file.size) {
    const hash = hex(digest.digest());
    state = 'verifying';
    manifest.sha256 = hash;
    control({ type: 'end', sha256: hash });
  }
}

async function receiveControl(message) {
  if (message.type === 'manifest') {
    requireState('waiting-manifest');
    if (typeof message.name !== 'string' || !message.name.length || message.name.length > 1024 ||
        !Number.isSafeInteger(message.size) || message.size < 0) throw new Error('Invalid file details.');
    manifest = { name: safeFilename(message.name), size: message.size };
    byId('incoming').textContent = manifest.name + ' (' + manifest.size.toLocaleString() + ' bytes)';
    if (!window.showSaveFilePicker) throw new Error('Open the receiver in desktop Chrome or Edge with HTTPS.');
    state = 'choose-save';
    save.disabled = false;
    status.textContent = 'Choose where to save the file.';
    return;
  }
  requireState('receiving');
  if (message.type !== 'end' || offset !== manifest.size || typeof message.sha256 !== 'string') {
    throw new Error('Unexpected end of file.');
  }
  const hash = hex(digest.digest());
  if (message.sha256 !== hash) throw new Error('SHA-256 mismatch.');
  await writer.close();
  control({ type: 'verified', sha256: hash });
  await finish(offset, hash);
}

async function sendControl(message) {
  switch (message.type) {
    case 'accept':
      requireState('waiting-save');
      state = 'sending';
      started = performance.now();
      status.textContent = 'Sending file…';
      await sendWindow();
      break;
    case 'ack':
      requireState('sending');
      if (message.offset !== offset || offset <= acknowledged) throw new Error('Invalid file acknowledgement.');
      acknowledged = offset;
      showProgress(acknowledged, file.size);
      await sendWindow();
      break;
    case 'verified':
      requireState('verifying');
      if (message.sha256 !== manifest.sha256) throw new Error('Invalid verification digest.');
      await finish(offset, message.sha256);
      break;
    default:
      throw new Error('Unexpected transfer message.');
  }
}

async function receiveChunk(buffer) {
  requireState('receiving');
  const bytes = new Uint8Array(buffer);
  const windowSize = Math.min(WINDOW, manifest.size - offset);
  if (bytes.byteLength < 1 || bytes.byteLength > CHUNK || pendingLength + bytes.byteLength > windowSize) {
    throw new Error('Invalid file chunk.');
  }
  pendingWrite ??= new Uint8Array(windowSize);
  peakBuffered = Math.max(peakBuffered, pendingWrite.byteLength + inFlight);
  pendingWrite.set(bytes, pendingLength);
  pendingLength += bytes.byteLength;
  if (pendingLength !== windowSize) return;
  await writer.write(pendingWrite);
  digest.update(pendingWrite);
  offset += pendingLength;
  pendingWrite = undefined;
  pendingLength = 0;
  showProgress(offset, manifest.size);
  control({ type: 'ack', offset });
}

function attachDataChannel(dataChannel) {
  channel = dataChannel;
  channel.binaryType = 'arraybuffer';
  channel.addEventListener('error', () => fail('The direct channel failed.'));
  channel.addEventListener('close', () => fail('The direct channel closed before completion.'));
  channel.addEventListener('open', () => {
    selectedPath = currentPath().catch(() => ({ path: 'unknown' }));
    status.textContent = receiving ? 'Waiting for file details…' : 'Waiting for recipient to choose where to save…';
    state = receiving ? 'waiting-manifest' : 'waiting-save';
    if (!receiving) {
      manifest = { name: file.name, size: file.size };
      digest = sha256.create();
      control({ type: 'manifest', ...manifest });
    }
  });
  channel.addEventListener('message', ({ data }) => {
    const size = typeof data === 'string' ? data.length : data.byteLength;
    inFlight += size;
    peakBuffered = Math.max(peakBuffered, inFlight + (pendingWrite?.byteLength ?? 0));
    if (inFlight > WINDOW + 8192 || (typeof data === 'string' && size > 8192)) {
      fail('The peer exceeded the receive buffer.');
      return;
    }
    queue = queue.then(async () => {
      if (state === 'failed' || state === 'done') return;
      if (typeof data === 'string') {
        const message = JSON.parse(data);
        if (receiving) await receiveControl(message);
        else await sendControl(message);
      } else if (receiving) {
        await receiveChunk(data);
      } else {
        throw new Error('Unexpected binary message.');
      }
    }).catch(fail).finally(() => { inFlight -= size; });
  });
}

async function waitForIce() {
  if (peer.iceGatheringState === 'complete') return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      peer.removeEventListener('icegatheringstatechange', check);
      reject(new Error('Timed out gathering direct connection candidates.'));
    }, 15_000);
    function check() {
      if (peer.iceGatheringState !== 'complete') return;
      clearTimeout(timer);
      peer.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    peer.addEventListener('icegatheringstatechange', check);
  });
}

async function start(token) {
  const response = await fetch('/ice.json');
  if (!response.ok) throw new Error('Connection settings are unavailable.');
  peer = new RTCPeerConnection({ iceServers: await response.json() });
  peer.addEventListener('connectionstatechange', () => {
    if (peer.connectionState === 'failed') fail('A direct connection could not be established.');
  });
  if (receiving) peer.addEventListener('datachannel', (event) => attachDataChannel(event.channel), { once: true });
  else attachDataChannel(peer.createDataChannel('senduncut', { ordered: true }));
  const url = new URL('/signal', location.href);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  socket = new WebSocket(url);
  socket.addEventListener('open', () => socket.send(JSON.stringify({
    type: 'join', token, role: receiving ? 'receiver' : 'sender',
  })));
  socket.addEventListener('close', () => {
    if (channel?.readyState !== 'open') fail('The invitation expired or signaling disconnected.');
  });
  socket.addEventListener('message', async ({ data }) => {
    try {
      const message = JSON.parse(data);
      if (message.type === 'waiting' && !receiving) {
        invite.href = '/#invite=' + token;
        invite.hidden = false;
        status.textContent = 'Waiting for recipient. Keep this tab open.';
        return;
      }
      if (message.type === 'answer' && !receiving) {
        await peer.setRemoteDescription(message.description);
        return;
      }
      if (message.type === 'offer' && receiving) {
        await peer.setRemoteDescription(message.description);
        await peer.setLocalDescription(await peer.createAnswer());
      } else if (message.type === 'ready' && !receiving) {
        status.textContent = 'Connecting directly…';
        await peer.setLocalDescription(await peer.createOffer());
      } else {
        throw new Error('Unexpected signaling message.');
      }
      await waitForIce();
      socket.send(JSON.stringify({ type: peer.localDescription.type, description: peer.localDescription }));
    } catch (error) {
      fail(error);
    }
  });
}

if (receiving) {
  byId('receive').hidden = false;
  status.textContent = 'Connecting directly…';
  if (/^[a-f0-9]{64}$/.test(invitation)) start(invitation).catch(fail);
  else fail('Invalid invitation.');
} else {
  byId('send').hidden = false;
  input.addEventListener('change', () => { create.disabled = !input.files.length; });
  create.addEventListener('click', () => {
    file = input.files[0];
    input.disabled = true;
    create.disabled = true;
    start(hex(crypto.getRandomValues(new Uint8Array(32)))).catch(fail);
  });
}

save.addEventListener('click', async () => {
  save.disabled = true;
  try {
    const handle = await window.showSaveFilePicker({ suggestedName: manifest.name });
    if (state !== 'choose-save') return;
    writer = await handle.createWritable();
    if (state !== 'choose-save') {
      await writer.abort();
      return;
    }
    digest = sha256.create();
    state = 'receiving';
    started = performance.now();
    status.textContent = 'Receiving file…';
    control({ type: 'accept' });
  } catch (error) {
    if (error.name === 'AbortError' && state === 'choose-save') save.disabled = false;
    else fail(error);
  }
});
