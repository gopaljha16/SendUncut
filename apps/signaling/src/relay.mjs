import { createHmac, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';

const GB = 1_000_000_000;
const HOUR = 3_600;
// Encryption, packet headers and retransmissions add to the file bytes that the provider bills.
const billedBytes = (bytes) => Math.ceil(bytes * 1.15) + 5_000_000;

/** Reads relay settings. Without a provider the relay stays off; with one, a monthly limit is mandatory. */
export function relaySettings(env) {
  const cloudflare = env.TURN_KEY_ID || env.TURN_KEY_API_TOKEN;
  const shared = env.TURN_URLS || env.TURN_SECRET;
  if (!cloudflare && !shared) return;
  if (cloudflare && shared) throw new Error('Configure either Cloudflare TURN or your own TURN server, not both.');
  if (cloudflare && !/^[\w-]+$/.test(env.TURN_KEY_ID ?? '')) throw new Error('Set TURN_KEY_ID and TURN_KEY_API_TOKEN together.');
  if (cloudflare && !env.TURN_KEY_API_TOKEN) throw new Error('Set TURN_KEY_ID and TURN_KEY_API_TOKEN together.');
  const urls = (env.TURN_URLS ?? '').split(',').map((url) => url.trim()).filter(Boolean);
  if (shared && (!env.TURN_SECRET || !urls.length || urls.some((url) => !/^turns?:[^/\s]+$/.test(url)))) {
    throw new Error('Set TURN_SECRET and turn: or turns: addresses in TURN_URLS together.');
  }
  const monthly = Number(env.RELAY_MONTHLY_GB);
  if (!env.RELAY_MONTHLY_GB || !Number.isFinite(monthly) || monthly <= 0) {
    throw new Error('Set RELAY_MONTHLY_GB before enabling a relay. It limits what the relay may cost each month.');
  }
  if (!env.RELAY_USAGE_FILE) throw new Error('Set RELAY_USAGE_FILE to a file that survives restarts, so the monthly limit does too.');
  const transfer = Number(env.RELAY_MAX_TRANSFER_GB ?? 5);
  if (!Number.isFinite(transfer) || transfer <= 0) throw new Error('RELAY_MAX_TRANSFER_GB must be a positive number.');
  return {
    monthlyBytes: monthly * GB, maxTransferBytes: Math.floor(transfer * GB), usageFile: env.RELAY_USAGE_FILE,
    ...(cloudflare ? { keyId: env.TURN_KEY_ID, apiToken: env.TURN_KEY_API_TOKEN } : { urls, secret: env.TURN_SECRET }),
  };
}

function cloudflareTurn({ keyId, apiToken, request }) {
  const call = (path, body) => request('https://rtc.live.cloudflare.com/v1/turn/keys/' + keyId + '/credentials/' + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8_000),
    headers: { Authorization: 'Bearer ' + apiToken, 'Content-Type': 'application/json' },
    ...(body && { body: JSON.stringify(body) }),
  });
  return {
    async issue(ttl) {
      const response = await call('generate-ice-servers', { ttl });
      if (!response.ok) throw new Error('The relay provider refused the request: ' + response.status);
      const { iceServers } = await response.json();
      const usable = iceServers?.filter?.((server) => typeof server?.username === 'string' && typeof server.credential === 'string');
      if (!usable?.length) throw new Error('The relay provider returned no usable servers.');
      return usable.map(({ urls, username, credential }) => ({ urls, username, credential }));
    },
    async revoke([{ username }]) {
      const response = await call(encodeURIComponent(username) + '/revoke');
      if (!response.ok) throw new Error('The relay provider did not revoke access: ' + response.status);
    },
  };
}

/** The shared-secret scheme used by coturn (use-auth-secret): access ends at the time inside the user name. */
function sharedSecretTurn({ urls, secret, now }) {
  return {
    async issue(ttl) {
      const username = Math.floor(now() / 1000) + ttl + ':' + randomBytes(8).toString('hex');
      return [{ urls, username, credential: createHmac('sha1', secret).update(username).digest('base64') }];
    },
    async revoke() {},
  };
}

export function createRelay(settings, { request = fetch, now = Date.now, warn } = {}) {
  const { monthlyBytes, maxTransferBytes, usageFile } = settings;
  const provider = settings.secret ? sharedSecretTurn({ ...settings, now }) : cloudflareTurn({ ...settings, request });
  const month = () => new Date(now()).toISOString().slice(0, 7);
  let usage = { month: month(), bytes: 0 };
  try {
    const saved = JSON.parse(readFileSync(usageFile, 'utf8'));
    if (!/^\d{4}-\d\d$/.test(saved.month) || !Number.isSafeInteger(saved.bytes) || saved.bytes < 0) throw new Error('Invalid contents.');
    usage = { month: saved.month, bytes: saved.bytes };
  } catch (error) {
    // Starting from zero after a damaged file could spend the month's allowance twice.
    if (error.code !== 'ENOENT') throw new Error('RELAY_USAGE_FILE could not be read: ' + error.message, { cause: error });
  }
  const save = () => {
    writeFileSync(usageFile + '.tmp', JSON.stringify(usage));
    renameSync(usageFile + '.tmp', usageFile);
  };
  save();
  const roll = () => { if (usage.month !== month()) usage = { month: month(), bytes: 0 }; };

  return {
    maxTransferBytes,
    get usedBytes() { roll(); return usage.bytes; },
    /** Reserves the whole transfer before granting access, so parallel transfers cannot overshoot the limit. */
    async grant(bytes) {
      if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > maxTransferBytes) return { denied: 'size' };
      roll();
      const reserved = billedBytes(bytes);
      if (usage.bytes + reserved > monthlyBytes) return { denied: 'limit' };
      usage.bytes += reserved;
      const grant = { reserved, month: usage.month };
      try {
        save();
        // Long enough for a slow connection, short enough to bound what copied access could be used for.
        grant.iceServers = await provider.issue(Math.round(Math.min(48 * HOUR, Math.max(HOUR, bytes / 125_000))));
        return grant;
      } catch (error) {
        warn?.('Relay access could not be issued: ' + error.message);
        this.settle(grant, 0);
        return { denied: 'unavailable' };
      }
    },
    /** Returns the unused part of a reservation. Without a believable report the full amount stays counted. */
    settle(grant, relayedBytes) {
      if (grant.settled) return;
      grant.settled = true;
      if (grant.iceServers) provider.revoke(grant.iceServers).catch((error) => warn?.(error.message));
      roll();
      if (grant.month !== usage.month || !Number.isSafeInteger(relayedBytes) || relayedBytes < 0) return;
      const spent = relayedBytes ? Math.min(grant.reserved, billedBytes(relayedBytes)) : 0;
      usage.bytes = Math.max(0, usage.bytes - grant.reserved + spent);
      try { save(); } catch (error) { warn?.('Relay usage could not be saved: ' + error.message); }
    },
  };
}
