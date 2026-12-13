import Fastify from 'fastify';
import { WebSocket, WebSocketServer } from 'ws';
import { pathToFileURL } from 'node:url';
import { idPattern, roomStore } from './rooms.mjs';
import { mountStatic } from './static.mjs';
import { networkConfig } from './network-config.mjs';
import { createRelay } from './relay.mjs';

const MAX_MESSAGE = 48 * 1024;
const OPEN = WebSocket.OPEN;
const failureCauses = new Set(['network', 'expired', 'peer', 'space', 'permission', 'source', 'integrity', 'other']);
const roles = new Set(['sender', 'receiver']);
const opposite = (role) => role === 'sender' ? 'receiver' : 'sender';
const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value);
const emit = (socket, body) => {
  if (socket?.readyState !== OPEN) return;
  if (socket.bufferedAmount > MAX_MESSAGE * 4) return socket.close(1008, 'Slow signaling connection');
  socket.send(JSON.stringify(body));
};
const takeWindowSlot = (limits, ip, maxCount, now) => {
  if (!limits.has(ip) && limits.size >= 2_000) {
    for (const [key, entry] of limits) if (entry.until <= now) limits.delete(key);
    if (limits.size >= 2_000) return false;
  }
  let usage = limits.get(ip);
  if (!usage || usage.until <= now) {
    usage = { count: 0, until: now + 60_000 };
    limits.set(ip, usage);
  }
  return ++usage.count <= maxCount;
};
const upgradeIp = (request, trustProxy) => {
  const remote = request.socket.remoteAddress ?? 'unknown';
  if (!trustProxy) return remote;
  const forwarded = request.headers['x-forwarded-for'];
  if (typeof forwarded !== 'string' || !forwarded) return remote;
  const hops = forwarded.split(',').map((part) => part.trim()).filter(Boolean);
  return hops[Math.max(0, hops.length - Number(trustProxy))] ?? remote;
};

export function buildSignaling({ origins, limits, trustProxy = false, stunUrls = [], staticDir, https, reportCounts, warn, relay } = {}) {
  if (!origins?.length) throw new Error('Configure at least one allowed browser origin.');
  if (stunUrls.some((url) => !/^stuns?:[^/\s]+$/.test(url))) throw new Error('Expected direct-only STUN URLs.');
  const allowed = new Set(origins.map((origin) => new URL(origin).origin));
  const app = Fastify({ logger: false, bodyLimit: 1024, trustProxy, ...(https && { https }) });
  const rooms = roomStore({ ...limits, onRemove: (room) => { if (room.relay) relay.settle(room.relay, room.relayedBytes); } });
  // Two people per room, plus headroom for reconnects that briefly overlap.
  const maxSockets = Math.ceil((limits?.maxRooms ?? 500) * 2.4);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE, perMessageDeflate: false });
  const creationLimits = new Map();
  const upgradeLimits = new Map();
  const relayLimits = new Map();
  const activePerIp = new Map();
  const counts = { created: 0, approved: 0, complete: 0, failed: 0, canceled: 0, deniedJoins: 0, relayed: 0, relayDenied: 0 };
  const causes = {};
  const report = () => {
    if (!reportCounts || !Object.values(counts).some(Boolean)) return;
    reportCounts({ ...counts, ...(Object.keys(causes).length && { causes: { ...causes } }) });
    for (const key of Object.keys(causes)) delete causes[key];
    for (const key of Object.keys(counts)) counts[key] = 0;
  };
  const clocks = setInterval(() => {
    report();
    rooms.sweep();
    const now = Date.now();
    for (const map of [creationLimits, upgradeLimits, relayLimits]) {
      for (const [ip, entry] of map) if (entry.until <= now) map.delete(ip);
    }
    for (const socket of sockets.clients) {
      if (!socket.isAlive) socket.terminate();
      else if (socket.readyState === OPEN) {
        socket.isAlive = false;
        socket.ping();
      }
    }
  }, 30_000);
  clocks.unref();

  let proxyWarned = false;
  app.addHook('onRequest', async (request, reply) => {
    if (!trustProxy && !proxyWarned && request.headers['x-forwarded-for']) {
      proxyWarned = true;
      warn?.('Requests arrive through a proxy but TRUST_PROXY_HOPS is 0, so every visitor shares one rate limit. ' +
        'Set TRUST_PROXY_HOPS to the number of proxies in front of this service.');
    }
    reply.header('Cache-Control', 'no-store');
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    if (!request.url.startsWith('/v1/')) return;
    const origin = request.headers.origin;
    if (typeof origin !== 'string' || !allowed.has(origin)) return reply.code(403).send({ error: 'Origin denied.' });
    reply.header('Access-Control-Allow-Origin', origin).header('Vary', 'Origin');
  });
  app.options('/v1/*', async (_, reply) => reply
    .header('Access-Control-Allow-Methods', 'GET, POST')
    .header('Access-Control-Allow-Headers', 'Content-Type')
    .code(204).send());
  app.get('/healthz', async () => ({ ok: true }));
  app.get('/readyz', async () => ({ ready: true }));
  app.post('/v1/ice', async (request, reply) => {
    if (request.body != null) return reply.code(400).send({ error: 'ICE configuration takes an empty request.' });
    return { iceServers: stunUrls.map((urls) => ({ urls })), ...(relay && { relay: { maxBytes: relay.maxTransferBytes } }) };
  });
  app.post('/v1/sessions', async (request, reply) => {
    if (request.body != null) return reply.code(400).send({ error: 'Session creation takes an empty request.' });
    if (!takeWindowSlot(creationLimits, request.ip, 12, Date.now())) {
      return reply.code(429).send({ error: 'Please wait before creating another session.' });
    }
    const room = rooms.create();
    if (room) counts.created++;
    return room ? reply.code(201).send(room) : reply.code(503).send({ error: 'All session slots are in use.' });
  });
  if (staticDir) mountStatic(app, staticDir);

  app.server.on('upgrade', (request, socket, head) => {
    if (request.url !== '/v1/signal' || !allowed.has(request.headers.origin)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const ip = upgradeIp(request, trustProxy);
    const active = activePerIp.get(ip) ?? 0;
    if (sockets.clients.size >= maxSockets || active >= 16 || !takeWindowSlot(upgradeLimits, ip, 40, Date.now())) {
      socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit('connection', ws, ip));
  });
  /** Gives both people temporary relay access after the sender asks for it, within the configured limits. */
  async function openRelay(room, bytes, ip) {
    if (room.relay || room.relayPending) return;
    room.relayPending = true;
    const grant = takeWindowSlot(relayLimits, ip, 6, Date.now()) ? await relay.grant(bytes) : { denied: 'unavailable' };
    room.relayPending = false;
    if (grant.denied) {
      counts.relayDenied++;
      return emit(room.sender.socket, { type: 'RELAY_DENIED', reason: grant.denied });
    }
    if (rooms.get(room.id) !== room) return relay.settle(grant, 0);
    counts.relayed++;
    room.relay = grant;
    room.negotiation = 'offer';
    // The recipient comes first, so its settings are in place before the sender's new offer arrives.
    for (const role of ['receiver', 'sender']) emit(room[role].socket, { type: 'RELAY', iceServers: grant.iceServers });
  }
  sockets.on('connection', (socket, ip = 'unknown') => {
    activePerIp.set(ip, (activePerIp.get(ip) ?? 0) + 1);
    socket.isAlive = true;
    socket.on('pong', () => { socket.isAlive = true; });
    socket.on('error', () => socket.terminate());
    const deadline = setTimeout(() => socket.close(1008, 'Join timeout'), 8_000);
    let role;
    let room;
    let received = 0;
    let nextWindow = Date.now() + 10_000;
    const reject = () => {
      if (!room) counts.deniedJoins++;
      emit(socket, { type: 'ERROR', message: 'Signaling request denied.' });
      socket.close(1008, 'Request denied');
    };
    socket.on('close', () => {
      clearTimeout(deadline);
      const count = (activePerIp.get(ip) ?? 1) - 1;
      if (count <= 0) activePerIp.delete(ip);
      else activePerIp.set(ip, count);
      if (!room || room[role].socket !== socket) return;
      room[role].socket = undefined;
      emit(room[opposite(role)].socket, { type: 'PEER_OFFLINE' });
    });
    socket.on('message', (data, binary) => {
      if (socket.readyState !== OPEN) return;
      if (Date.now() >= nextWindow) {
        received = 0;
        nextWindow = Date.now() + 10_000;
      }
      if (binary || ++received > 120) return reject();
      let message;
      try { message = JSON.parse(data.toString()); } catch { return reject(); }
      if (!isObject(message)) return reject();
      if (!room) {
        const reconnect = message.type === 'RECONNECT';
        if ((!reconnect && message.type !== 'JOIN') || !roles.has(message.role) ||
            typeof message.id !== 'string' || !idPattern.test(message.id)) return reject();
        const target = rooms.get(message.id);
        if (!target) return reject();
        const join = rooms.join(target, message.role, message.token, reconnect);
        if (!join) return reject();
        room = target;
        role = message.role;
        join.peer.socket = socket;
        join.stale?.close(1000, 'Replaced by a newer connection');
        clearTimeout(deadline);
        rooms.touch(room);
        if (reconnect && room.approved) room.negotiation = 'offer';
        emit(socket, { type: 'JOINED', role, reconnectToken: join.issued, approved: room.approved });
        if (room.sender.socket && room.receiver.socket) {
          emit(room.sender.socket, { type: 'PEER_READY' });
          if (room.approved) emit(room.receiver.socket, { type: 'APPROVE' });
        }
        return;
      }
      if (rooms.get(room.id) !== room) return reject();
      rooms.touch(room);
      const peer = room[opposite(role)].socket;
      if (message.type === 'HEARTBEAT') return emit(socket, { type: 'HEARTBEAT' });
      if (message.type === 'LEAVE') {
        if (['complete', 'failed', 'canceled'].includes(message.outcome)) counts[message.outcome]++;
        if (message.outcome === 'failed' && failureCauses.has(message.cause)) causes[message.cause] = (causes[message.cause] ?? 0) + 1;
        if (message.relayed !== undefined) room.relayedBytes = message.relayed;
        return rooms.remove(room);
      }
      if (message.type === 'APPROVE' && role === 'sender' && !room.approved && peer?.readyState === OPEN) {
        room.approved = true;
        counts.approved++;
        emit(peer, { type: 'APPROVE' });
        return emit(socket, { type: 'APPROVE' });
      }
      if (!room.approved || peer?.readyState !== OPEN) return reject();
      if (message.type === 'RELAY' && role === 'sender' && relay) return void openRelay(room, message.bytes, ip);
      const expected = role === 'sender' ? 'offer' : 'answer';
      if (message.type === expected.toUpperCase() && room.negotiation === expected &&
          isObject(message.description) && message.description.type === expected &&
          typeof message.description.sdp === 'string' && message.description.sdp.length <= 32_000) {
        room.negotiation = expected === 'offer' ? 'answer' : 'offer';
        return emit(peer, { type: message.type, description: { type: expected, sdp: message.description.sdp } });
      }
      return reject();
    });
  });
  app.addHook('preClose', async () => {
    clearInterval(clocks);
    report();
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { host, port, relay, ...options } = networkConfig(process.env);
  const warn = (message) => console.warn(JSON.stringify({ event: 'warning', message }));
  const app = buildSignaling({ ...options, staticDir: process.env.STATIC_DIR, warn,
    relay: relay && createRelay(relay, { warn }),
    reportCounts: (counts) => console.log(JSON.stringify({ event: 'transfer_counts', ...counts })),
  });
  await app.listen({ host, port });
  console.log('SendUncut signaling listening on port ' + port + (relay ? ', relay limited to ' + relay.monthlyBytes / 1e9 + ' GB a month' : ''));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().catch(() => { process.exitCode = 1; }));
}
