import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const tokenPattern = /^[\da-f]{64}$/;
export const idPattern = /^[\da-f]{32}$/;
const identifier = (bytes) => randomBytes(bytes).toString('hex');
const hash = (secret) => createHash('sha256').update(secret).digest();
const matches = (secret, expected) => typeof secret === 'string' && tokenPattern.test(secret) &&
  Boolean(expected) && timingSafeEqual(hash(secret), expected);

export function roomStore({ maxRooms = 500, idleMs = 30 * 60_000, maxAgeMs = 24 * 60 * 60_000, now = Date.now, onRemove } = {}) {
  const rooms = new Map();
  const expires = (room) => Math.min(
    room.touched + idleMs, room.created + maxAgeMs, room.receiver.join ? room.receiver.inviteExpires : Infinity,
  );
  const remove = (room) => {
    if (!rooms.delete(room.id)) return;
    onRemove?.(room);
    for (const role of ['sender', 'receiver']) room[role].socket?.close(1000, 'Room closed');
  };
  const get = (id) => {
    const room = rooms.get(id);
    if (!room) return;
    if (expires(room) > now()) return room;
    remove(room);
  };
  const sweep = () => { for (const id of rooms.keys()) get(id); };

  return {
    create() {
      sweep();
      if (rooms.size >= maxRooms) return;
      const id = identifier(16);
      const senderToken = identifier(32);
      const inviteToken = identifier(32);
      const created = now();
      const room = {
        id, created, touched: created, approved: false, negotiation: 'offer',
        sender: { join: hash(senderToken) }, receiver: { join: hash(inviteToken), inviteExpires: created + idleMs },
      };
      rooms.set(id, room);
      return { id, senderToken, inviteToken, expiresAt: expires(room) };
    },
    get,
    sweep,
    remove,
    touch(room) { room.touched = now(); },
    join(room, role, secret, reconnect) {
      const peer = room[role];
      // A valid reconnect token may take over from a socket the server has not yet noticed is dead
      // (network switch, sleeping laptop). Without that token a live connection is never replaced.
      if (reconnect) return matches(secret, peer.reconnect) ? { peer, stale: peer.socket } : undefined;
      if (peer.socket || (role === 'receiver' && !room.sender.socket)) return;
      if (!matches(secret, peer.join)) return;
      const issued = identifier(32);
      peer.join = undefined;
      peer.reconnect = hash(issued);
      return { peer, issued };
    },
  };
}
