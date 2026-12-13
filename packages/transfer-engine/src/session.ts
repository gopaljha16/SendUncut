import {
  BATCH_BYTES, CHUNK_BYTES, CREDIT_BYTES, FRAME_HEADER, MAX_CONTROL, MAX_CREDIT_BYTES, SINGLE_PART_FILES, VERSION, decodeChunk, encodeChunk,
  readControl, readManifest, sha256Pattern, splitManifest, type Control, type Entry,
} from '@senduncut/protocol';
import type { Destination, OpenDestination } from './save';

export type Role = 'sender' | 'receiver';
export type Phase = 'connecting' | 'relay' | 'waiting' | 'approval' | 'compare' | 'select-save' | 'running' | 'complete' | 'failed' | 'canceled';
export type Snapshot = {
  phase: Phase; entries: Entry[]; code?: string; approvedLocally?: boolean; invite?: string;
  expiresAt?: number; bytes: number; total: number; completed: number; path?: 'direct' | 'relay';
  elapsedMs: number; peakBuffered: number; hashes: string[]; message?: string;
  bytesPerSecond?: number; etaSeconds?: number;
  resumable?: boolean; checking?: boolean; paused?: boolean; pausedLocally?: boolean; connection?: 'reconnecting' | 'signaling';
};
type Credential = { id: string; token: string; proof: string };
type Signal = { type: string; description?: RTCSessionDescriptionInit; reconnectToken?: string; iceServers?: unknown; reason?: string };
const idPattern = /^[0-9a-f]{32}$/;
const tokenPattern = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();

const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
const reason = (error: unknown) => {
  if (error instanceof DOMException) {
    if (error.name === 'QuotaExceededError') return 'The destination is out of space. Free up space and try again.';
    if (error.name === 'NotAllowedError') return 'The browser lost permission to write to the destination.';
    if (error.name === 'NotReadableError') return 'The original file could not be read. Choose an accessible source file.';
  }
  return error instanceof Error ? error.message : String(error);
};
// Failures worth explaining to the other person. Only these fixed codes cross the connection or reach the
// signaling counters, never the local error text.
export const failureCodes = {
  space: 'The other person’s device ran out of storage space.',
  permission: 'The other person’s browser lost permission to save the files.',
  source: 'The other person’s browser could no longer read the original file.',
  integrity: 'A file failed its SHA-256 check on the other person’s device.',
  other: 'The transfer stopped because of a problem on the other person’s device.',
} as const;
type FailureCode = keyof typeof failureCodes;
type FailureCause = FailureCode | 'network' | 'expired' | 'peer';
const causeOf = (error: unknown): FailureCause => {
  if (error instanceof FailureError) return error.cause;
  if (!(error instanceof DOMException)) return 'other';
  if (error.name === 'QuotaExceededError') return 'space';
  if (error.name === 'NotAllowedError') return 'permission';
  return error.name === 'NotReadableError' ? 'source' : 'other';
};
class FailureError extends Error {
  readonly cause: FailureCause;
  constructor(message: string, cause: FailureCause) { super(message); this.cause = cause; }
}
const BLOCKED = 'These networks could not connect directly. Try a mobile hotspot and create a new invitation.';
const relayRefusals: Record<string, string> = {
  limit: 'The encrypted relay has reached its monthly limit. Try a mobile hotspot and create a new invitation.',
  size: 'These files are too large for the encrypted relay. Send fewer files, or try a mobile hotspot.',
};

/** Relay access comes from the signaling service, so check its shape before handing it to the browser. */
function readRelayServers(value: unknown): RTCIceServer[] {
  if (!Array.isArray(value) || !value.length || value.length > 8) throw new Error('Invalid relay configuration.');
  return value.map((server) => {
    const urls: unknown[] = [server?.urls].flat();
    if (!urls.length || urls.some((url) => typeof url !== 'string' || !/^(?:stun|turn)s?:[^/\s]+$/.test(url)) ||
        typeof server.username !== 'string' || typeof server.credential !== 'string') throw new Error('Invalid relay configuration.');
    return { urls: urls as string[], username: server.username, credential: server.credential };
  });
}
const EXPIRED = 'The invitation expired or the other person went offline.';
// How long a dropped connection may take to come back while both tabs stay open.
const RECONNECT_MS = 10 * 60_000;
const ICE_RETRY_MS = 15_000;
const terminal = (phase: Phase) => ['complete', 'failed', 'canceled'].includes(phase);

class HashWorker {
  private worker = new Worker(new URL('./hash-worker.ts', import.meta.url), { type: 'module' });
  private current?: { resolve: (value: string) => void; reject: (error: Error) => void };
  private failure?: Error;

  constructor() {
    this.worker.onmessage = (event: MessageEvent<string>) => {
      const pending = this.current;
      this.current = undefined;
      pending?.resolve(event.data);
    };
    this.worker.onerror = () => this.close(new Error('The file integrity worker failed.'));
  }

  process(data: ArrayBuffer | 'digest' | 'prefix'): Promise<string> {
    if (this.failure) return Promise.reject(this.failure);
    if (this.current) return Promise.reject(new Error('A hash update is already running.'));
    return new Promise((resolve, reject) => {
      this.current = { resolve, reject };
      this.worker.postMessage(data, typeof data === 'string' ? [] : [data]);
    });
  }

  close(error = new Error('The integrity worker stopped.')) {
    this.failure = error;
    this.current?.reject(error);
    this.current = undefined;
    this.worker.terminate();
  }
}

export function parseInvite(value: string): Credential {
  const fragment = new URLSearchParams(value.replace(/^#/, ''));
  const id = fragment.get('room') ?? '';
  const token = fragment.get('invite') ?? '';
  const proof = fragment.get('proof') ?? '';
  if (!idPattern.test(id) || !tokenPattern.test(token) || !tokenPattern.test(proof)) throw new Error('This invitation is incomplete.');
  return { id, token, proof };
}

function fingerprint(description: RTCSessionDescriptionInit | null) {
  const values = new Set([...description?.sdp?.matchAll(/^a=fingerprint:sha-256 ([A-F0-9:]{95})\r?$/gim) ?? []]
    .map((match) => match[1].toLowerCase()));
  if (values.size !== 1) throw new Error('The peer fingerprint could not be validated.');
  return [...values][0];
}

async function comparisonCode(peer: RTCPeerConnection, role: Role, credentials: Credential) {
  const local = fingerprint(peer.localDescription);
  const remote = fingerprint(peer.remoteDescription);
  const pair = role === 'sender' ? [local, remote] : [remote, local];
  const keyBytes = Uint8Array.from(credentials.proof.match(/../g) ?? [], (part) => Number.parseInt(part, 16));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const result = await crypto.subtle.sign('HMAC', key, encoder.encode(['senduncut-peer-v1', credentials.id, ...pair].join('|')));
  return toHex(new Uint8Array(result, 0, 8)).match(/.{4}/g)?.join(' ') ?? '';
}

function gather(peer: RTCPeerConnection) {
  const hasLocalCandidate = () => /^a=candidate:/m.test(peer.localDescription?.sdp ?? '');
  // Right after an ICE restart the state still reads "complete" from the previous round, while the new
  // description has no candidates yet. Sending it like that would leave the other browser nothing to reach.
  if (peer.iceGatheringState === 'complete' && hasLocalCandidate()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let hasCandidate = false;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(() => {
      if (hasCandidate || hasLocalCandidate()) finish();
      else finish(new Error('Timed out gathering connection candidates.'));
    }, 18_000);
    function finish(error?: Error) {
      clearTimeout(deadline);
      clearTimeout(settleTimer);
      peer.removeEventListener('icegatheringstatechange', check);
      peer.removeEventListener('icecandidate', onCandidate);
      if (error) reject(error);
      else resolve();
    }
    function check() { if (peer.iceGatheringState === 'complete') finish(); }
    function onCandidate(event: RTCPeerConnectionIceEvent) {
      if (!event.candidate) return finish();
      hasCandidate = true;
      const isReflexive = event.candidate.type === 'srflx' || /\btyp srflx\b/.test(event.candidate.candidate);
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => finish(), isReflexive ? 600 : 2_000);
    }
    peer.addEventListener('icegatheringstatechange', check);
    peer.addEventListener('icecandidate', onCandidate);
  });
}

function waitForDrain(channel: RTCDataChannel, signal: AbortSignal, isPaused: () => boolean) {
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (isPaused()) schedule();
        else fail('The network stopped accepting data.');
      }, 60_000);
    }
    function clear() {
      clearTimeout(timer);
      channel.removeEventListener('bufferedamountlow', drained);
      channel.removeEventListener('close', disconnected);
      signal.removeEventListener('abort', disconnected);
    }
    function drained() { clear(); resolve(); }
    function fail(message: string) { clear(); reject(new Error(message)); }
    function disconnected() { fail('The transfer connection closed.'); }
    channel.addEventListener('bufferedamountlow', drained, { once: true });
    channel.addEventListener('close', disconnected, { once: true });
    signal.addEventListener('abort', disconnected, { once: true });
    if (signal.aborted || channel.readyState !== 'open') disconnected();
    else if (channel.bufferedAmount <= channel.bufferedAmountLowThreshold) drained();
    else schedule();
  });
}

export class TransferSession {
  private snapshot: Snapshot = {
    phase: 'connecting', entries: [], bytes: 0, total: 0, completed: 0, elapsedMs: 0, peakBuffered: 0, hashes: [],
  };
  private abort = new AbortController();
  private credentials?: Credential;
  private signalSocket?: WebSocket;
  private peer?: RTCPeerConnection;
  private data?: RTCDataChannel;
  private signalHeartbeat?: ReturnType<typeof setInterval>;
  private signalRetry?: ReturnType<typeof setTimeout>;
  private iceRetry?: ReturnType<typeof setTimeout>;
  private iceDeadline?: ReturnType<typeof setTimeout>;
  private reconnectToken?: string;
  private signalFailures = 0;
  private signalReady = false;
  private signalUrl?: URL;
  private signalDenied = 0;
  private signalStopped = false;
  private lastSignal = 0;
  private peerOnline = false;
  private peerResumes = false;
  private peerReadsParts = false;
  private manifest: Entry[] = [];
  private dataOpened = false;
  private trustedRemoteFingerprint?: string;
  private pausedLocally = false;
  private pausedRemotely = false;
  private connectionTimer?: ReturnType<typeof setTimeout>;
  private signalQueue = Promise.resolve();
  private queue = Promise.resolve();
  private pendingBytes = 0;
  private writer?: Destination;
  private openDestination?: OpenDestination;
  private hash?: HashWorker;
  private hashTail: Promise<void> = Promise.resolve();
  private sendCredit = CREDIT_BYTES;
  private receiveCredit = MAX_CREDIT_BYTES;
  private sent = 0;
  private acknowledged = 0;
  private batch?: Uint8Array<ArrayBuffer>;
  private batchLength = 0;
  private fileIndex = 0;
  private pendingDigest?: string;
  private remoteCompared = false;
  private paired = false;
  private started = 0;
  private lastUpdate = 0;
  private speedSamples: { time: number; bytes: number }[] = [];
  private files: File[] = [];
  private failure?: FailureCause;
  private relayLimit?: number;
  private relayIssued = false;
  private relayGranted = false;
  private relayUsed = false;
  private networkBytes = 0;

  constructor(privateRole: Role, base: string, onChange: (state: Snapshot) => void) {
    this.role = privateRole;
    this.base = base;
    this.onChange = onChange;
  }

  readonly role: Role;
  private readonly base: string;
  private readonly onChange: (state: Snapshot) => void;

  private update(patch: Partial<Snapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    this.onChange(this.snapshot);
  }

  private get finished() { return terminal(this.snapshot.phase); }
  private get entry() { return this.snapshot.entries[this.fileIndex]; }

  private async request(path: string) {
    let response: Response;
    try {
      response = await fetch(new URL(path, this.base), {
        method: 'POST', credentials: 'omit', cache: 'no-store', signal: this.abort.signal, redirect: 'error',
      });
    } catch (error) {
      if (this.finished) throw error;
      throw new Error('The signaling service could not be reached.');
    }
    if (!response.ok) {
      if (response.status === 429) throw new Error('Too many invitations. Try again shortly.');
      throw new Error('The signaling service is unavailable.');
    }
    return response.json();
  }

  async start(filesOrInvite: File[] | string) {
    this.update({ phase: 'connecting' });
    try {
      if (!window.isSecureContext || typeof RTCPeerConnection !== 'function' || typeof Worker !== 'function') {
        throw new Error('Open SendUncut using HTTPS in a browser with WebRTC support.');
      }
      if (this.role === 'sender' && Array.isArray(filesOrInvite)) {
        this.files = filesOrInvite;
        const entries = readManifest(this.files.map((file, id) => ({
          id, name: file.name, size: file.size, folders: file.webkitRelativePath?.split('/').slice(0, -1),
        })));
        const created = await this.request('/v1/sessions');
        const proof = toHex(crypto.getRandomValues(new Uint8Array(32)));
        if (!idPattern.test(created.id) || !tokenPattern.test(created.senderToken) || !tokenPattern.test(created.inviteToken)) {
          throw new Error('The signaling service returned invalid session details.');
        }
        this.credentials = { id: created.id, token: created.senderToken, proof };
        const invite = new URL(location.href);
        invite.search = '';
        invite.hash = new URLSearchParams({ room: created.id, invite: created.inviteToken, proof }).toString();
        this.update({ entries, total: entries.reduce((total, entry) => total + entry.size, 0), invite: invite.href, expiresAt: created.expiresAt });
      } else if (this.role === 'receiver' && typeof filesOrInvite === 'string') {
        this.credentials = parseInvite(filesOrInvite);
      } else {
        throw new Error('Invalid transfer selection.');
      }
      const { iceServers, relay } = await this.request('/v1/ice');
      if (Number.isSafeInteger(relay?.maxBytes) && relay.maxBytes > 0) this.relayLimit = relay.maxBytes;
      if (!Array.isArray(iceServers) || iceServers.some((server) => typeof server?.urls !== 'string' || !/^stuns?:/.test(server.urls))) {
        throw new Error('Invalid direct connection configuration.');
      }
      if (this.finished) return;
      this.peer = new RTCPeerConnection({ iceServers });
      this.peer.onconnectionstatechange = () => this.onPeerState();
      if (this.role === 'sender') this.attach(this.peer.createDataChannel('senduncut-v1', { ordered: true }));
      else this.peer.ondatachannel = ({ channel }) => this.attach(channel);
      const url = new URL('/v1/signal', this.base);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      this.signalUrl = url;
      window.addEventListener('online', () => {
        if (!this.signalReady || this.iceDeadline) this.reopenSignal();
      }, { signal: this.abort.signal });
      this.openSignal(url);
    } catch (error) {
      this.fail(reason(error));
    }
  }

  private openSignal(url: URL, reconnect = false) {
    const socket = new WebSocket(url);
    this.signalSocket = socket;
    socket.onopen = () => this.sendSignal({
      type: reconnect ? 'RECONNECT' : 'JOIN', id: this.credentials?.id,
      token: reconnect ? this.reconnectToken : this.credentials?.token, role: this.role,
    });
    socket.onclose = ({ code, reason: closeReason }) => {
      if (this.finished || socket !== this.signalSocket) return;
      clearInterval(this.signalHeartbeat);
      this.signalReady = false;
      // The server removed the room on purpose, so there is nothing left to reconnect to.
      const gone = (code === 1000 && closeReason === 'Room closed') || this.signalDenied >= 3;
      const connected = this.data?.readyState === 'open';
      if (gone || !this.reconnectToken || (this.signalFailures >= 8 && !connected)) {
        this.signalStopped = true;
        if (!connected) this.fail(EXPIRED, 'expired');
        // Without signaling a dropped connection cannot be renegotiated. An intact one carries on alone.
        else if (this.iceDeadline) this.expectRecoveryWithin(45_000);
        else this.update({ connection: undefined });
        return;
      }
      this.update({ connection: this.iceDeadline ? 'reconnecting' : 'signaling' });
      const delay = Math.min(30_000, 500 * 2 ** Math.min(this.signalFailures++, 6));
      this.signalRetry = setTimeout(() => {
        if (!this.finished) this.openSignal(url, true);
      }, delay + Math.random() * 350);
    };
    socket.onmessage = ({ data }) => {
      this.lastSignal = performance.now();
      this.signalQueue = this.signalQueue.then(() => {
        if (this.signalSocket === socket) return this.handleSignal(JSON.parse(data), reconnect);
      }).catch((error) => {
        // Once files are flowing, a failed renegotiation is retried rather than ending the transfer.
        if (!this.dataOpened || error instanceof FailureError) this.fail(reason(error), causeOf(error));
      });
    };
  }

  /** Replaces a signaling socket that may be dead without the browser having noticed yet. */
  private reopenSignal() {
    if (this.finished || this.signalStopped || !this.reconnectToken || !this.signalUrl) return;
    clearTimeout(this.signalRetry);
    clearInterval(this.signalHeartbeat);
    this.signalReady = false;
    const stale = this.signalSocket;
    this.openSignal(this.signalUrl, true);
    stale?.close();
  }

  private expectRecoveryWithin(ms: number) {
    clearTimeout(this.iceDeadline);
    this.iceDeadline = setTimeout(() => this.fail('The direct connection could not recover. Start a new transfer.', 'network'), ms);
  }

  private scheduleIceRetry(delay: number) {
    clearTimeout(this.iceRetry);
    this.iceRetry = setTimeout(() => {
      this.signalQueue = this.signalQueue.then(() => this.retryIce()).catch(() => {});
      if (this.iceDeadline && !this.finished) this.scheduleIceRetry(ICE_RETRY_MS);
    }, delay);
  }

  private async retryIce() {
    if (!this.iceDeadline || !this.peer) return;
    const silent = performance.now() - this.lastSignal > 25_000;
    // An unanswered offer or a silent socket means signaling itself is stale. Joining again makes the
    // server announce both people, which starts a fresh negotiation.
    if (silent || this.peer.signalingState === 'have-local-offer') this.reopenSignal();
    else if (this.peerOnline) await this.restartIce();
  }

  private sendSignal(value: Record<string, unknown>) {
    if (this.signalSocket?.readyState !== WebSocket.OPEN) throw new Error('Signaling disconnected.');
    this.signalSocket.send(JSON.stringify(value));
  }

  private onPeerState() {
    if (this.finished || !this.peer) return;
    const state = this.peer.connectionState;
    if (state === 'connected' && this.iceDeadline) {
      clearTimeout(this.iceRetry);
      clearTimeout(this.iceDeadline);
      this.iceRetry = undefined;
      this.iceDeadline = undefined;
      this.update({ connection: this.signalReady ? undefined : 'signaling' });
      this.readPath().catch(() => {});
    }
    if (state !== 'failed' && state !== 'disconnected') return;
    if (!this.dataOpened) {
      // With a relay, the old attempt may still report its failure after the new one has begun.
      if (state === 'failed' && !this.relayGranted) this.directBlocked();
      return;
    }
    if (this.iceDeadline) return;
    this.update({ connection: 'reconnecting' });
    this.expectRecoveryWithin(this.signalStopped ? 45_000 : RECONNECT_MS);
    this.scheduleIceRetry(1_500);
  }

  /** No direct route exists. The sender may allow a relay if the service offers one. */
  private directBlocked() {
    if (this.finished || this.dataOpened || this.snapshot.phase === 'relay') return;
    clearTimeout(this.connectionTimer);
    if (!this.relayLimit) return this.fail(BLOCKED, 'network');
    if (this.role === 'sender' && this.snapshot.total > this.relayLimit) return this.fail(relayRefusals.size, 'network');
    this.connectionTimer = setTimeout(() => this.fail(BLOCKED, 'network'), 10 * 60_000);
    this.update({ phase: 'relay' });
  }

  allowRelay() {
    if (this.role !== 'sender' || this.snapshot.phase !== 'relay') return;
    try {
      this.sendSignal({ type: 'RELAY', bytes: this.snapshot.total });
      this.update({ phase: 'connecting' });
    } catch (error) { this.fail(reason(error)); }
  }

  /** Finds out whether bytes flow directly or through the relay. */
  private async readPath() {
    const stats = await this.peer!.getStats();
    const transport = [...stats.values()].find((stat) => stat.type === 'transport' && stat.selectedCandidatePairId);
    const pair = stats.get(transport?.selectedCandidatePairId);
    const local = stats.get(pair?.localCandidateId)?.candidateType;
    const remote = stats.get(pair?.remoteCandidateId)?.candidateType;
    const path = local && remote ? (local === 'relay' || remote === 'relay' ? 'relay' : 'direct') : undefined;
    if (path === 'relay') this.relayUsed = true;
    if (!this.finished && path) this.update({ path });
    return path;
  }

  private async sendOffer(iceRestart: boolean) {
    const peer = this.peer;
    if (!peer || this.role !== 'sender' || !this.signalReady || peer.connectionState === 'connected') return;
    if (peer.signalingState === 'have-local-offer') await peer.setLocalDescription({ type: 'rollback' });
    if (peer.signalingState !== 'stable') return;
    await peer.setLocalDescription(await peer.createOffer({ iceRestart }));
    await gather(peer);
    if (!this.finished) this.sendSignal({ type: 'OFFER', description: peer.localDescription });
  }

  private async restartIce() {
    if (!this.iceDeadline) return;
    await this.sendOffer(true);
  }

  private async handleSignal(message: Signal, reconnect: boolean) {
    const peer = this.peer;
    if (!peer || this.finished) return;
    switch (message.type) {
      case 'JOINED':
        if (message.reconnectToken && tokenPattern.test(message.reconnectToken)) this.reconnectToken = message.reconnectToken;
        this.signalFailures = 0;
        this.signalDenied = 0;
        this.signalReady = true;
        this.update(reconnect ? { connection: this.iceDeadline ? 'reconnecting' : undefined } : { phase: 'waiting' });
        clearInterval(this.signalHeartbeat);
        this.signalHeartbeat = setInterval(() => {
          if (this.signalSocket?.readyState === WebSocket.OPEN) this.sendSignal({ type: 'HEARTBEAT' });
        }, 20_000);
        break;
      case 'PEER_READY':
        this.peerOnline = true;
        if (this.dataOpened) await this.restartIce();
        else if (this.role === 'sender' && this.snapshot.phase === 'connecting' && this.connectionTimer) {
          await this.sendOffer(Boolean(peer.localDescription));
        } else if (this.role === 'sender' && ['waiting', 'approval'].includes(this.snapshot.phase)) {
          this.update({ phase: 'approval', connection: undefined });
        }
        break;
      case 'APPROVE':
        if (this.dataOpened || this.relayGranted || this.snapshot.phase === 'relay') break;
        this.update({ phase: 'connecting' });
        clearTimeout(this.connectionTimer);
        // Offer the relay early. The direct attempt continues meanwhile and still wins if it succeeds.
        this.connectionTimer = setTimeout(() => this.directBlocked(),
          this.relayLimit && (this.role === 'receiver' || this.snapshot.total <= this.relayLimit) ? 20_000 : 45_000);
        if (this.role === 'sender') await this.sendOffer(false);
        break;
      case 'OFFER':
        if (this.role !== 'receiver' || !message.description) throw new Error('Invalid connection offer.');
        if (this.trustedRemoteFingerprint && fingerprint(message.description) !== this.trustedRemoteFingerprint) {
          throw new FailureError('The peer identity changed during reconnection.', 'other');
        }
        await peer.setRemoteDescription(message.description);
        await peer.setLocalDescription(await peer.createAnswer());
        await gather(peer);
        if (!this.finished) this.sendSignal({ type: 'ANSWER', description: peer.localDescription });
        break;
      case 'ANSWER':
        if (this.role !== 'sender' || !message.description) throw new Error('Invalid connection answer.');
        if (this.trustedRemoteFingerprint && fingerprint(message.description) !== this.trustedRemoteFingerprint) {
          throw new FailureError('The peer identity changed during reconnection.', 'other');
        }
        await peer.setRemoteDescription(message.description);
        break;
      case 'RELAY':
        // Remembered even if a direct connection won in the meantime, so the unused reservation is returned.
        this.relayIssued = true;
        if (this.dataOpened || this.relayGranted || !this.relayLimit) break;
        peer.setConfiguration({ iceServers: readRelayServers(message.iceServers) });
        this.relayGranted = true;
        this.update({ phase: 'connecting' });
        clearTimeout(this.connectionTimer);
        this.connectionTimer = setTimeout(() => this.fail('The encrypted relay could not connect these networks. Try a mobile hotspot and create a new invitation.', 'network'), 45_000);
        if (this.role === 'sender') await this.sendOffer(true);
        break;
      case 'RELAY_DENIED':
        throw new FailureError(relayRefusals[message.reason ?? ''] ?? 'The encrypted relay is not available right now. Try a mobile hotspot and create a new invitation.', 'network');
      case 'PEER_OFFLINE':
        this.peerOnline = false;
        if (!this.dataOpened) this.update({ connection: 'signaling' });
        break;
      case 'ERROR':
        if (reconnect) { this.signalDenied++; break; }
        throw new Error('This invitation could not be opened.');
    }
  }

  approve() {
    if (this.role !== 'sender' || this.snapshot.phase !== 'approval') return;
    try {
      this.sendSignal({ type: 'APPROVE' });
      this.update({ phase: 'connecting' });
    } catch (error) { this.fail(reason(error)); }
  }

  private sendControl(type: string, properties: Record<string, unknown> = {}) {
    if (this.data?.readyState !== 'open') throw new Error('The transfer connection is closed.');
    const message = JSON.stringify({ v: VERSION, type, ...properties });
    if (encoder.encode(message).byteLength > MAX_CONTROL) throw new Error('Transfer details exceed the protocol limit.');
    this.data.send(message);
  }

  private attach(channel: RTCDataChannel) {
    if (this.data && this.data !== channel || channel.label !== 'senduncut-v1' || !channel.ordered) {
      channel.close();
      return;
    }
    this.data = channel;
    channel.binaryType = 'arraybuffer';
    channel.bufferedAmountLowThreshold = Math.min(2 * 1024 * 1024, CREDIT_BYTES / 2);
    channel.onerror = () => this.fail('The direct transfer connection failed.', 'network');
    channel.onclose = () => { if (!this.finished) this.fail('The other person closed the connection.', 'peer'); };
    channel.onopen = async () => {
      this.dataOpened = true;
      clearTimeout(this.connectionTimer);
      try {
        if (!this.peer || !this.credentials) throw new Error('No authenticated peer is available.');
        // The channel can open while the browser is still applying the answer, before its fingerprint is readable.
        if (!this.peer.remoteDescription) await this.signalQueue;
        if (this.finished) return;
        this.trustedRemoteFingerprint = fingerprint(this.peer.remoteDescription);
        const code = await comparisonCode(this.peer, this.role, this.credentials);
        const path = await this.readPath();
        // The sender must have agreed to a relay first.
        if (path === 'relay' && !this.relayGranted) throw new Error('The selected connection would require a relay.');
        if (!this.finished) this.update({ phase: 'compare', code });
      } catch (error) { this.fail(reason(error)); }
    };
    channel.onmessage = ({ data }) => {
      if (this.finished) return;
      const size = typeof data === 'string' ? data.length : data.byteLength;
      this.pendingBytes += size;
      this.trackBuffer(this.pendingBytes + (this.batch?.byteLength ?? 0));
      if (this.pendingBytes > this.receiveCredit + CHUNK_BYTES + MAX_CONTROL) return this.fail('The peer exceeded the receive window.');
      this.queue = this.queue.then(async () => {
        if (this.finished) return;
        if (typeof data === 'string') await this.handleControl(readControl(data));
        else if (data instanceof ArrayBuffer) await this.receiveChunk(data);
        else throw new Error('Invalid transfer frame.');
      }).catch((error) => this.fail(reason(error), causeOf(error))).finally(() => { this.pendingBytes -= size; });
    };
  }

  compare() {
    if (this.snapshot.phase !== 'compare' || !this.snapshot.code || this.snapshot.approvedLocally) return;
    try {
      this.update({ approvedLocally: true });
      this.sendControl('HELLO', { resumable: true, resumeFiles: true, manifestParts: true, maxCredit: MAX_CREDIT_BYTES });
      this.tryPair();
    } catch (error) { this.fail(reason(error)); }
  }

  private tryPair() {
    if (this.paired || !this.remoteCompared || !this.snapshot.approvedLocally) return;
    this.paired = true;
    if (this.role !== 'sender') return;
    const parts = splitManifest(this.snapshot.entries);
    if (!this.peerReadsParts && (parts.length > 1 || this.snapshot.entries.length > SINGLE_PART_FILES)) {
      throw new Error('The other person has an older version of this page open. Ask them to reload it, then create a new invitation.');
    }
    parts.forEach((entries, index) => this.sendControl('MANIFEST', { entries, more: index < parts.length - 1 }));
  }

  private selectEntries(ids: unknown, apply = true) {
    if (!Array.isArray(ids) || !ids.length || ids.some((id) => !Number.isSafeInteger(id))) throw new Error('Choose at least one file.');
    const wanted = new Set(ids);
    const selected = this.snapshot.entries.filter((entry) => wanted.has(entry.id));
    if (selected.length !== ids.length) throw new Error('The selected files do not match the transfer.');
    if (apply) this.update({ entries: selected, total: selected.reduce((sum, entry) => sum + entry.size, 0) });
    return selected;
  }

  async accept(openDestination: OpenDestination, ids: number[]) {
    if (this.role !== 'receiver' || this.snapshot.phase !== 'select-save' || this.openDestination) return;
    let selected: Entry[];
    try {
      selected = this.selectEntries(ids, false);
      const writer = await openDestination(selected[0], { resume: this.peerResumes });
      if (this.finished) {
        await writer.abort();
        return;
      }
      this.writer = writer;
      const prefix = writer.prefix;
      const offset = prefix?.size ?? 0;
      const proof = prefix && offset ? await this.hashPrefix(prefix, offset) : undefined;
      if (this.finished) return;
      this.openDestination = openDestination;
      this.update({ entries: selected, total: selected.reduce((sum, entry) => sum + entry.size, 0) });
      this.acknowledged = offset;
      this.started = performance.now();
      this.update({ phase: 'running', bytes: offset });
      this.sendControl('ACCEPT', { credit: this.receiveCredit, ids, offset, proof, restartable: writer.restartable });
    } catch (error) {
      this.openDestination = undefined;
      await this.writer?.abort().catch(() => {});
      this.writer = undefined;
      this.hash?.close();
      this.hash = undefined;
      if (this.finished) return;
      if (this.data?.readyState !== 'open') {
        this.fail(reason(error));
        return;
      }
      throw new Error(reason(error));
    }
  }

  /** Opens the next file. The result tells the sender how much of it is already saved, if anything. */
  private async prepareReceiver(resume = this.peerResumes) {
    if (!this.openDestination || !this.entry) throw new Error('A file destination is missing.');
    const writer = await this.openDestination(this.entry, { resume });
    if (this.finished) {
      await writer.abort();
      return;
    }
    this.writer = writer;
    const offset = writer.prefix?.size;
    if (!offset) return;
    const proof = await this.hashPrefix(writer.prefix!, offset);
    this.acknowledged = offset;
    this.skip(offset);
    return { offset, proof, restartable: writer.restartable };
  }

  /** Counts bytes that did not cross the network, without letting them distort the measured speed. */
  private skip(bytes: number) {
    this.speedSamples = [];
    this.update({ bytes: this.snapshot.bytes + bytes, bytesPerSecond: undefined, etaSeconds: undefined });
  }

  /** Sender: continue after bytes the recipient already has, once their hash matches the source. */
  private async continueAfter(message: Control) {
    const file = this.files[this.fileIndex];
    const offset = message.offset === undefined ? 0 : message.offset;
    if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset > file.size ||
        (offset !== file.size && offset % BATCH_BYTES !== 0)) throw new Error('Invalid checkpoint offset.');
    if (!offset) return true;
    const restartable = message.restartable === true;
    if ((this.files.length !== 1 && !restartable) || typeof message.proof !== 'string' || !sha256Pattern.test(message.proof)) {
      throw new Error('Invalid checkpoint proof.');
    }
    if (await this.hashPrefix(file, offset) === message.proof) {
      this.sent = this.acknowledged = offset;
      return true;
    }
    if (restartable) {
      await this.integrity().process('digest');
      this.sendControl('RESTART', { id: this.entry.id });
      return true;
    }
    try { if (this.data?.readyState === 'open') this.sendControl('CHECKPOINT_MISMATCH'); } catch {}
    this.update({ phase: 'failed', message: 'The saved partial file differs from the source.' });
    setTimeout(() => this.teardown(), 150);
    return false;
  }

  private integrity() {
    this.hash ??= new HashWorker();
    return this.hash;
  }

  private async enqueueHash(buffer: ArrayBuffer) {
    await this.hashTail;
    if (this.finished) return;
    this.hashTail = this.integrity()
      .process(buffer)
      .then(() => undefined)
      .catch((error) => {
        this.fail(reason(error), causeOf(error));
      });
  }

  private async finishDigest() {
    await this.hashTail;
    if (this.finished) throw new Error('Transfer stopped.');
    return this.integrity().process('digest');
  }

  private async hashPrefix(file: File, length: number) {
    await this.hashTail;
    this.update({ checking: true });
    try {
      for (let offset = 0; offset < length; offset += BATCH_BYTES) {
        if (this.finished) throw new Error('Transfer stopped.');
        const block = await file.slice(offset, Math.min(length, offset + BATCH_BYTES)).arrayBuffer();
        if (this.finished) throw new Error('Transfer stopped.');
        await this.integrity().process(block);
      }
      return await this.integrity().process('prefix');
    } finally {
      if (!this.finished) this.update({ checking: false });
    }
  }

  private trackBuffer(bytes: number) {
    if (bytes > this.snapshot.peakBuffered) this.snapshot = { ...this.snapshot, peakBuffered: bytes };
  }

  private progress(added: number, force = false) {
    this.snapshot = { ...this.snapshot, bytes: this.snapshot.bytes + added };
    const now = performance.now();
    if (force || now - this.lastUpdate >= 120) {
      this.lastUpdate = now;
      this.speedSamples.push({ time: now, bytes: this.snapshot.bytes });
      while (this.speedSamples.length > 1 && this.speedSamples[1].time < now - 5_000) this.speedSamples.shift();
      const first = this.speedSamples[0];
      const bytesPerSecond = now > first.time ? (this.snapshot.bytes - first.bytes) * 1000 / (now - first.time) : undefined;
      const etaSeconds = bytesPerSecond ? Math.ceil((this.snapshot.total - this.snapshot.bytes) / bytesPerSecond) : undefined;
      this.update({ elapsedMs: now - this.started, bytesPerSecond, etaSeconds });
    }
  }

  private async sendBatch() {
    const file = this.files[this.fileIndex];
    const entry = this.entry;
    const data = this.data;
    if (this.finished) return;
    if (!file || !entry || !data) throw new FailureError('The source file is unavailable.', 'source');
    const end = Math.min(file.size, this.sent + BATCH_BYTES);
    const buffer = await file.slice(this.sent, end).arrayBuffer();
    if (this.finished) return;
    if (buffer.byteLength !== end - this.sent) throw new FailureError('The source file changed during transfer.', 'source');
    const bytes = new Uint8Array(buffer);
    const negotiated = this.peer?.sctp?.maxMessageSize ?? 16 * 1024;
    const chunkLimit = Math.min(CHUNK_BYTES, (negotiated || CHUNK_BYTES + FRAME_HEADER) - FRAME_HEADER);
    if (chunkLimit <= 0) throw new Error('The peer cannot receive transfer frames.');
    for (let cursor = 0; cursor < bytes.byteLength; cursor += chunkLimit) {
      const frame = encodeChunk(entry.id, this.sent + cursor, bytes.subarray(cursor, cursor + chunkLimit));
      if (data.bufferedAmount + frame.byteLength > this.sendCredit) {
        await waitForDrain(data, this.abort.signal, () => Boolean(this.snapshot.paused || this.iceDeadline));
      }
      if (this.finished) return;
      data.send(frame);
      this.networkBytes += frame.byteLength;
      this.trackBuffer(buffer.byteLength + data.bufferedAmount);
    }
    this.sent = end;
    await this.enqueueHash(buffer);
  }

  private async pump() {
    const file = this.files[this.fileIndex];
    const entry = this.entry;
    if (this.finished || this.snapshot.paused || !file || !entry) return;
    while (!this.finished && !this.snapshot.paused && this.sent < file.size && this.sent - this.acknowledged < this.sendCredit) {
      await this.sendBatch();
    }
    // The channel is ordered, so the digest can follow the last byte without waiting for its acknowledgement.
    // That saves a round trip per file, which adds up for folders of small files.
    if (!this.finished && !this.snapshot.paused && this.sent === file.size && !this.pendingDigest) {
      this.pendingDigest = await this.finishDigest();
      if (!this.finished) this.sendControl('FILE_END', { id: entry.id, size: file.size, digest: this.pendingDigest });
    }
  }

  private async receiveChunk(buffer: ArrayBuffer) {
    if (this.role !== 'receiver' || this.snapshot.phase !== 'running' || !this.entry || !this.writer) {
      throw new Error('A chunk arrived before the destination was ready.');
    }
    const { id, offset, bytes } = decodeChunk(buffer);
    this.networkBytes += buffer.byteLength;
    const capacity = Math.min(this.entry.size - this.acknowledged, BATCH_BYTES);
    if (id !== this.entry.id || offset !== this.acknowledged + this.batchLength || this.batchLength + bytes.byteLength > capacity) {
      throw new Error('Unexpected file offset or receive window.');
    }
    this.batch ??= new Uint8Array(capacity);
    this.trackBuffer(this.pendingBytes + this.batch.byteLength);
    this.batch.set(bytes, this.batchLength);
    this.batchLength += bytes.byteLength;
    if (this.batchLength !== capacity) return;
    const batch = this.batch;
    const size = batch.byteLength;
    await this.writer.write(batch);
    await this.enqueueHash(batch.buffer);
    this.acknowledged += size;
    this.batchLength = 0;
    this.batch = undefined;
    this.progress(size);
    if (!this.finished) this.sendControl('ACK', { id, offset: this.acknowledged });
  }

  private async handleControl(message: Control) {
    if (message.type === 'CANCEL') {
      this.update({ phase: 'canceled', message: 'The other person canceled the transfer.' });
      this.teardown();
      return;
    }
    if (message.type === 'ERROR') {
      const code = typeof message.code === 'string' && Object.hasOwn(failureCodes, message.code) ? message.code as FailureCode : 'other';
      this.fail(failureCodes[code], 'peer');
      return;
    }
    if (message.type === 'HELLO' && !this.remoteCompared) {
      this.remoteCompared = true;
      const peerMaxCredit = typeof message.maxCredit === 'number' && Number.isSafeInteger(message.maxCredit) &&
        message.maxCredit >= CREDIT_BYTES && message.maxCredit <= MAX_CREDIT_BYTES && message.maxCredit % BATCH_BYTES === 0
        ? message.maxCredit : CREDIT_BYTES;
      this.receiveCredit = Math.min(MAX_CREDIT_BYTES, peerMaxCredit);
      this.peerResumes = message.resumeFiles === true;
      this.peerReadsParts = message.manifestParts === true;
      this.update({ resumable: message.resumable === true });
      this.tryPair();
      return;
    }
    if (!this.paired) throw new Error('Confirm the matching verification code before sending files.');
    if (message.type === 'MANIFEST' && this.role === 'receiver' && this.snapshot.phase === 'compare') {
      this.manifest.push(...readManifest(message.entries, this.manifest));
      if (message.more === true) return;
      const entries = this.manifest;
      this.update({ entries, total: entries.reduce((sum, entry) => sum + entry.size, 0), phase: 'select-save' });
      return;
    }
    if (message.type === 'ACCEPT' && this.role === 'sender' && this.snapshot.phase === 'compare') {
      if (typeof message.credit !== 'number' || !Number.isSafeInteger(message.credit) ||
          message.credit < CREDIT_BYTES || message.credit > MAX_CREDIT_BYTES || message.credit % BATCH_BYTES !== 0) {
        throw new Error('The recipient offered an invalid receive window.');
      }
      this.sendCredit = message.credit;
      this.files = this.selectEntries(message.ids).map((entry) => this.files[entry.id]);
      if (!await this.continueAfter(message) || this.finished) return;
      this.started = performance.now();
      this.update({ phase: 'running', bytes: this.acknowledged });
      await this.pump();
      return;
    }
    if (this.snapshot.phase !== 'running') throw new Error('Unexpected transfer state.');
    if (message.type === 'PAUSE' || message.type === 'RESUME') {
      this.pausedRemotely = message.type === 'PAUSE';
      this.updatePause();
      if (this.role === 'sender' && !this.snapshot.paused) await this.pump();
      return;
    }
    if (this.role === 'sender') await this.senderControl(message);
    else await this.receiverControl(message);
  }

  private async senderControl(message: Control) {
    const nextOffset = Math.min(this.acknowledged + BATCH_BYTES, this.entry?.size ?? 0);
    const id = this.entry?.id;
    if (message.type === 'ACK' && message.id === id && message.offset === nextOffset &&
        nextOffset <= this.sent && nextOffset > this.acknowledged) {
      this.progress(nextOffset - this.acknowledged);
      this.acknowledged = nextOffset;
      await this.pump();
      return;
    }
    if (message.type === 'VERIFIED' && message.id === id && this.pendingDigest && this.acknowledged === this.entry?.size && message.digest === this.pendingDigest) {
      this.advance(this.pendingDigest);
      this.pendingDigest = undefined;
      if (this.entry) {
        if (!await this.continueAfter(message) || this.finished) return;
        if (this.acknowledged) this.skip(this.acknowledged);
        await this.pump();
      } else {
        this.sendControl('TRANSFER_END');
        this.complete();
      }
      return;
    }
    throw new Error('Invalid acknowledgement or verification result.');
  }

  private async receiverControl(message: Control) {
    if (message.type === 'CHECKPOINT_MISMATCH') throw new Error('The saved partial file differs from the source. Choose the correct file or a new destination.');
    if (message.type === 'RESTART' && this.writer?.restartable && message.id === this.entry?.id && !this.batchLength) {
      // Another file already had this name and size. Leave it alone and save the original beside it.
      await this.integrity().process('digest');
      this.skip(-this.acknowledged);
      this.acknowledged = 0;
      this.writer = undefined;
      await this.prepareReceiver(false);
      return;
    }
    if (message.type === 'TRANSFER_END' && !this.entry) return this.complete();
    if (message.type !== 'FILE_END' || !this.entry || !this.writer || message.id !== this.entry.id ||
        message.size !== this.entry.size || this.acknowledged !== this.entry.size ||
        typeof message.digest !== 'string' || !sha256Pattern.test(message.digest)) {
      throw new Error('The file ended before all bytes arrived.');
    }
    const digest = await this.finishDigest();
    if (digest !== message.digest) throw new FailureError('The saved file failed its SHA-256 check.', 'integrity');
    await this.writer.close();
    if (this.writer?.savedFile) {
      const saved = await this.writer.savedFile();
      if (saved.size !== this.entry.size || await this.hashPrefix(saved, saved.size) !== digest) {
        throw new FailureError('The saved file changed. Its final SHA-256 check failed.', 'integrity');
      }
      await this.integrity().process('digest');
    }
    if (this.finished) return;
    this.writer = undefined;
    const id = this.entry.id;
    this.advance(digest);
    const next = this.entry ? await this.prepareReceiver() : undefined;
    if (!this.finished) this.sendControl('VERIFIED', { id, digest, ...next });
  }

  private advance(digest: string) {
    this.fileIndex++;
    this.sent = 0;
    this.acknowledged = 0;
    this.update({ completed: this.fileIndex, hashes: [...this.snapshot.hashes, digest] });
  }

  private complete() {
    this.progress(0, true);
    this.update({ phase: 'complete' });
    if (this.role === 'receiver') this.teardown();
    else setTimeout(() => this.teardown(), 2_000);
  }

  private updatePause() {
    this.speedSamples = [];
    this.update({
      paused: this.pausedLocally || this.pausedRemotely, pausedLocally: this.pausedLocally,
      bytesPerSecond: undefined, etaSeconds: undefined,
    });
  }

  setPaused(paused: boolean) {
    if (this.snapshot.phase !== 'running' || this.pausedLocally === paused) return;
    try {
      this.pausedLocally = paused;
      this.updatePause();
      this.sendControl(paused ? 'PAUSE' : 'RESUME');
      if (!this.snapshot.paused && this.role === 'sender') {
        this.queue = this.queue.then(() => this.pump()).catch((error) => this.fail(reason(error), causeOf(error)));
      }
    } catch (error) { this.fail(reason(error)); }
  }

  cancel() {
    if (this.finished) return;
    try { if (this.data?.readyState === 'open') this.sendControl('CANCEL'); } catch {}
    this.update({ phase: 'canceled', message: 'Transfer canceled.' });
    setTimeout(() => this.teardown(), 150);
  }

  dispose() {
    if (!this.finished) this.cancel();
    else this.teardown();
  }

  private fail(message: string, cause: FailureCause = 'other') {
    if (this.finished) return;
    this.failure = cause;
    let notified = false;
    if (Object.hasOwn(failureCodes, cause)) {
      try {
        this.sendControl('ERROR', { code: cause });
        notified = true;
      } catch {}
    }
    this.update({ phase: 'failed', message });
    // Give the explanation a moment to leave before the connection closes.
    if (notified) setTimeout(() => this.teardown(), 150);
    else this.teardown();
  }

  private teardown() {
    this.abort.abort();
    clearInterval(this.signalHeartbeat);
    clearTimeout(this.connectionTimer);
    clearTimeout(this.signalRetry);
    clearTimeout(this.iceRetry);
    clearTimeout(this.iceDeadline);
    this.hash?.close();
    this.data?.close();
    this.peer?.close();
    if (this.signalSocket?.readyState === WebSocket.OPEN) {
      this.signalSocket.send(JSON.stringify({ type: 'LEAVE', outcome: this.snapshot.phase, cause: this.failure,
        ...(this.relayIssued && { relayed: this.relayUsed ? this.networkBytes : 0 }) }));
    }
    this.signalSocket?.close();
    const writer = this.writer;
    // Keep received bytes for a later attempt, unless they are the ones that failed verification.
    const settled = writer?.keep && this.failure !== 'integrity' ? writer.keep() : writer?.abort();
    settled?.catch(() => {});
    this.writer = undefined;
    this.files = [];
    this.batch = undefined;
  }
}
