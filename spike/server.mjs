import { createServer as createHttpServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';

const assets = new Map([
  ['/', ['text/html; charset=utf-8', new URL('index.html', import.meta.url)]],
  ['/transfer.mjs', ['text/javascript; charset=utf-8', new URL('transfer.mjs', import.meta.url)]],
  ...['sha2.js', '_md.js', '_u64.js', 'utils.js'].map((name) => [
    '/hashes/' + name,
    ['text/javascript; charset=utf-8', new URL('../node_modules/@noble/hashes/' + name, import.meta.url)],
  ]),
]);

export function createSpikeServer({ tls, iceServers = [] } = {}) {
  const serve = async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method === 'GET' && request.url === '/ice.json') {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(iceServers));
      return;
    }
    const asset = request.method === 'GET' && assets.get(request.url);
    if (!asset) {
      response.writeHead(404).end();
      return;
    }
    try {
      const bytes = await readFile(asset[1]);
      response.writeHead(200, { 'Content-Type': asset[0] }).end(bytes);
    } catch {
      response.writeHead(500).end();
    }
  };
  const server = tls ? createHttpsServer(tls, serve) : createHttpServer(serve);
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const rooms = new Map();

  server.on('upgrade', (request, socket, head) => {
    const scheme = tls ? 'https' : 'http';
    if (request.url !== '/signal' || request.headers.origin !== scheme + '://' + request.headers.host) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (websocket) => sockets.emit('connection', websocket));
  });

  sockets.on('connection', (socket) => {
    let token;
    let role;
    const timeout = setTimeout(() => socket.close(1008), 10_000);
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearTimeout(timeout);
      const room = rooms.get(token);
      if (room?.[role] !== socket) return;
      rooms.delete(token);
      clearTimeout(room.expiry);
      room.sender?.close();
      room.receiver?.close();
    });
    socket.on('message', (bytes, binary) => {
      if (binary) return socket.close(1003);
      let message;
      try { message = JSON.parse(bytes.toString()); } catch { return socket.close(1007); }
      if (!message || typeof message !== 'object') return socket.close(1007);
      if (!token) {
        if (message.type !== 'join' || !/^[a-f0-9]{64}$/.test(message.token) ||
            !['sender', 'receiver'].includes(message.role)) return socket.close(1008);
        let room = rooms.get(message.token);
        if (message.role === 'sender' && !room && rooms.size < 100) {
          room = { expiry: setTimeout(() => room.sender?.close(1008), 30 * 60_000) };
          rooms.set(message.token, room);
        }
        if (!room || room[message.role]) return socket.close(1008);
        token = message.token;
        role = message.role;
        room[role] = socket;
        clearTimeout(timeout);
        if (role === 'sender') socket.send(JSON.stringify({ type: 'waiting' }));
        else room.sender.send(JSON.stringify({ type: 'ready' }));
        return;
      }
      const room = rooms.get(token);
      const peer = room?.[role === 'sender' ? 'receiver' : 'sender'];
      const expected = role === 'sender' ? 'offer' : 'answer';
      if (message.type !== expected || message.description?.type !== expected ||
          typeof message.description.sdp !== 'string' || peer?.readyState !== WebSocket.OPEN) {
        return socket.close(1008);
      }
      peer.send(JSON.stringify({ type: expected, description: {
        type: expected, sdp: message.description.sdp,
      } }));
    });
  });

  server.on('close', () => sockets.close());
  return { server, close: () => {
    for (const socket of sockets.clients) socket.terminate();
    return new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
  } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { SPIKE_CERT, SPIKE_KEY, SPIKE_STUN_URL, SPIKE_HOST, SPIKE_PORT } = process.env;
  if (Boolean(SPIKE_CERT) !== Boolean(SPIKE_KEY)) throw new Error('Set both SPIKE_CERT and SPIKE_KEY.');
  if (SPIKE_STUN_URL && !/^stuns?:/.test(SPIKE_STUN_URL)) throw new Error('Use a STUN URL for the direct-only spike.');
  const tls = SPIKE_CERT ? { cert: await readFile(SPIKE_CERT), key: await readFile(SPIKE_KEY) } : undefined;
  const host = SPIKE_HOST || '127.0.0.1';
  if (!tls && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('TLS is required outside localhost.');
  const { server } = createSpikeServer({ tls, iceServers: SPIKE_STUN_URL ? [{ urls: SPIKE_STUN_URL }] : [] });
  server.listen(Number(SPIKE_PORT || 4173), host, () => console.log('SendUncut spike listening at ' +
    (tls ? 'https' : 'http') + '://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + server.address().port));
}
