import { relaySettings } from './relay.mjs';

const localOrigins = 'http://localhost:3000,http://127.0.0.1:3000';
const split = (value) => value.split(',').map((entry) => entry.trim()).filter(Boolean);

export function networkConfig(env) {
  const production = env.NODE_ENV === 'production';
  const origins = split(env.ALLOWED_ORIGINS ?? (production ? '' : localOrigins)).map((origin) => {
    const url = new URL(origin);
    const validScheme = url.protocol === 'https:' || (!production && url.protocol === 'http:');
    if (!validScheme || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('ALLOWED_ORIGINS must contain only browser origins.');
    }
    return url.origin;
  });
  const stunUrls = split(env.STUN_URLS ?? '');
  if (production && (!origins.length || !stunUrls.length)) {
    throw new Error('Production requires HTTPS ALLOWED_ORIGINS and a permitted STUN_URLS endpoint.');
  }
  const port = Number(env.PORT ?? 8787);
  const proxyHops = Number(env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) throw new Error('PORT is outside the supported range.');
  if (!Number.isSafeInteger(proxyHops) || proxyHops < 0 || proxyHops > 4) throw new Error('Invalid TRUST_PROXY_HOPS.');
  const maxRooms = Number(env.MAX_ROOMS ?? 500);
  if (!Number.isSafeInteger(maxRooms) || maxRooms < 1 || maxRooms > 50_000) throw new Error('MAX_ROOMS is outside the supported range.');
  return { relay: relaySettings(env), limits: { maxRooms }, origins, stunUrls, trustProxy: proxyHops || false, port, host: env.HOST ?? '127.0.0.1' };
}
