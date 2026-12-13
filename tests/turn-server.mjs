import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';

// A minimal TURN server over UDP (RFC 8656) for tests. It checks shared-secret credentials the way coturn does.
const COOKIE = 0x2112a442;
const REALM = 'test';

function parse(packet) {
  const attributes = new Map();
  for (let at = 20; at + 4 <= packet.length;) {
    const type = packet.readUInt16BE(at);
    const length = packet.readUInt16BE(at + 2);
    if (!attributes.has(type)) attributes.set(type, { at, value: packet.subarray(at + 4, at + 4 + length) });
    at += 4 + Math.ceil(length / 4) * 4;
  }
  return { type: packet.readUInt16BE(0), id: packet.subarray(8, 20), attributes };
}
const attribute = (type, value) => {
  const bytes = Buffer.from(value);
  const result = Buffer.alloc(4 + Math.ceil(bytes.length / 4) * 4);
  result.writeUInt16BE(type, 0);
  result.writeUInt16BE(bytes.length, 2);
  bytes.copy(result, 4);
  return result;
};
const number = (value) => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(value); return bytes; };
const xorAddress = ({ address, port }) => {
  const bytes = Buffer.alloc(8);
  bytes[1] = 1;
  bytes.writeUInt16BE(port ^ (COOKIE >>> 16), 2);
  bytes.writeUInt32BE((Buffer.from(address.split('.').map(Number)).readUInt32BE() ^ COOKIE) >>> 0, 4);
  return bytes;
};
const readAddress = (bytes) => ({
  port: bytes.readUInt16BE(2) ^ (COOKIE >>> 16),
  address: [...number((bytes.readUInt32BE(4) ^ COOKIE) >>> 0)].join('.'),
});
function message(type, id, attributes, key) {
  const body = Buffer.concat(attributes);
  const header = Buffer.alloc(20);
  header.writeUInt16BE(type, 0);
  header.writeUInt16BE(body.length + (key ? 24 : 0), 2);
  header.writeUInt32BE(COOKIE, 4);
  id.copy(header, 8);
  const unsigned = Buffer.concat([header, body]);
  return key ? Buffer.concat([unsigned, attribute(0x0008, createHmac('sha1', key).update(unsigned).digest())]) : unsigned;
}

export async function startTurn(t, address, secret) {
  const state = { relayedBytes: 0, allocations: 0, rejected: 0 };
  const clients = new Map();
  const nonce = randomBytes(8).toString('hex');
  const server = createSocket('udp4');
  server.on('error', () => {});
  server.bind(0, address);
  await once(server, 'listening');
  t.after(() => { server.close(); for (const client of clients.values()) client.relay.close(); });

  function authorize({ attributes }, packet) {
    const username = attributes.get(0x0006)?.value.toString();
    const signature = attributes.get(0x0008);
    if (!username || !signature || Number(username.split(':')[0]) < Date.now() / 1000) return;
    const password = createHmac('sha1', secret).update(username).digest('base64');
    const key = createHash('md5').update(username + ':' + REALM + ':' + password).digest();
    const signed = Buffer.from(packet.subarray(0, signature.at));
    signed.writeUInt16BE(signature.at - 20 + 24, 2);
    return createHmac('sha1', key).update(signed).digest().equals(signature.value) ? key : undefined;
  }

  server.on('message', async (packet, from) => {
    const id = from.address + ':' + from.port;
    const reply = (...parts) => server.send(message(...parts), from.port, from.address);
    const client = clients.get(id);
    if (packet[0] >= 0x40 && packet[0] < 0x80) {
      const peer = client?.channels.get(packet.readUInt16BE(0));
      const data = packet.subarray(4, 4 + packet.readUInt16BE(2));
      if (peer) { state.relayedBytes += data.length; client.relay.send(data, peer.port, peer.address); }
      return;
    }
    if (packet.length < 20 || packet.readUInt32BE(4) !== COOKIE) return;
    const request = parse(packet);
    const { attributes } = request;
    if (request.type === 0x0001) return reply(0x0101, request.id, [attribute(0x0020, xorAddress(from))]);
    if (request.type === 0x0016) {
      const peer = readAddress(attributes.get(0x0012).value);
      const data = attributes.get(0x0013).value;
      if (client) { state.relayedBytes += data.length; client.relay.send(data, peer.port, peer.address); }
      return;
    }
    const key = authorize(request, packet);
    if (!key) {
      if (attributes.has(0x0006)) state.rejected++;
      return reply(request.type | 0x0110, request.id, [
        attribute(0x0009, Buffer.concat([Buffer.from([0, 0, 4, 1]), Buffer.from('Unauthorized')])),
        attribute(0x0014, REALM), attribute(0x0015, nonce),
      ]);
    }
    if (request.type === 0x0003) {
      let current = client;
      if (!current) {
        const relay = createSocket('udp4');
        current = { relay, channels: new Map() };
        clients.set(id, current);
        relay.on('error', () => {});
        relay.on('message', (data, peer) => {
          state.relayedBytes += data.length;
          const channel = [...current.channels].find(([, known]) => known.port === peer.port && known.address === peer.address)?.[0];
          if (!channel) {
            return server.send(message(0x0017, randomBytes(12), [attribute(0x0012, xorAddress(peer)), attribute(0x0013, data)]), from.port, from.address);
          }
          const header = Buffer.alloc(4);
          header.writeUInt16BE(channel, 0);
          header.writeUInt16BE(data.length, 2);
          server.send(Buffer.concat([header, data]), from.port, from.address);
        });
        relay.bind(0, address);
        await once(relay, 'listening');
        state.allocations++;
      }
      return reply(0x0103, request.id, [attribute(0x0016, xorAddress({ address, port: current.relay.address().port })),
        attribute(0x0020, xorAddress(from)), attribute(0x000d, number(600))], key);
    }
    if (request.type === 0x0004) return reply(0x0104, request.id, [attribute(0x000d, number(600))], key);
    if (request.type === 0x0008) return reply(0x0108, request.id, [], key);
    if (request.type === 0x0009 && client) {
      client.channels.set(attributes.get(0x000c).value.readUInt16BE(0), readAddress(attributes.get(0x0012).value));
      return reply(0x0109, request.id, [], key);
    }
  });
  return { state, url: 'turn:' + address + ':' + server.address().port + '?transport=udp' };
}
