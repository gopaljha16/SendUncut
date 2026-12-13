import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createRelay, relaySettings } from './relay.mjs';

const GB = 1_000_000_000;
const usageFile = (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'senduncut-relay-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return join(folder, 'usage.json');
};
const own = { TURN_URLS: 'turn:turn.example:3478', TURN_SECRET: 'shared' };

test('the relay is off by default and cannot be enabled without a monthly limit', () => {
  assert.equal(relaySettings({}), undefined);
  assert.throws(() => relaySettings(own), /RELAY_MONTHLY_GB/);
  assert.throws(() => relaySettings({ ...own, RELAY_MONTHLY_GB: '0', RELAY_USAGE_FILE: 'x' }), /RELAY_MONTHLY_GB/);
  assert.throws(() => relaySettings({ ...own, RELAY_MONTHLY_GB: '10' }), /RELAY_USAGE_FILE/);
  assert.throws(() => relaySettings({ TURN_KEY_ID: 'key', RELAY_MONTHLY_GB: '10', RELAY_USAGE_FILE: 'x' }), /TURN_KEY_API_TOKEN/);
  assert.throws(() => relaySettings({ ...own, TURN_KEY_ID: 'key', TURN_KEY_API_TOKEN: 'token' }), /not both/);
  const settings = relaySettings({ ...own, RELAY_MONTHLY_GB: '10', RELAY_USAGE_FILE: 'x' });
  assert.equal(settings.monthlyBytes, 10 * GB);
  assert.equal(settings.maxTransferBytes, 5 * GB);
});

test('the monthly limit holds across parallel transfers, restarts and false reports, and resets next month', async (t) => {
  const file = usageFile(t);
  let time = Date.UTC(2026, 11, 13);
  const open = () => createRelay({ monthlyBytes: 10 * GB, maxTransferBytes: 5 * GB, usageFile: file, urls: ['turn:t.example'], secret: 's' },
    { now: () => time });
  let relay = open();
  assert.deepEqual(await relay.grant(5 * GB + 1), { denied: 'size' });
  assert.deepEqual(await relay.grant(-1), { denied: 'size' });
  assert.deepEqual(await relay.grant('1'), { denied: 'size' });
  const grants = await Promise.all([relay.grant(4 * GB), relay.grant(4 * GB), relay.grant(4 * GB)]);
  assert.deepEqual(grants.map(({ denied }) => denied), [undefined, undefined, 'limit']);

  relay = open();
  assert.deepEqual(await relay.grant(4 * GB), { denied: 'limit' }, 'A restart must not forget earlier use.');
  const before = relay.usedBytes;
  relay.settle(grants[0], undefined);
  assert.equal(relay.usedBytes, before, 'Without a report the whole reservation stays counted.');
  relay.settle(grants[1], GB);
  relay.settle(grants[1], 0);
  assert.ok(relay.usedBytes < before && relay.usedBytes > before - 4 * GB, 'Only the unused part returns, once.');
  relay.settle({ ...grants[0], settled: false }, 900 * GB);
  assert.ok(relay.usedBytes <= before);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).bytes, relay.usedBytes);

  time = Date.UTC(2027, 0, 1);
  assert.equal(relay.usedBytes, 0);
  relay.settle({ reserved: GB, month: '2026-12' }, 0);
  assert.equal(relay.usedBytes, 0);
  writeFileSync(file, 'damaged');
  assert.throws(open, /RELAY_USAGE_FILE/);
});

test('shared-secret access follows the coturn scheme and expires', async (t) => {
  const time = Date.UTC(2026, 11, 13);
  const relay = createRelay({ monthlyBytes: 10 * GB, maxTransferBytes: 5 * GB, usageFile: usageFile(t), urls: ['turn:t.example'], secret: 's' },
    { now: () => time });
  const { iceServers: [{ username, credential }] } = await relay.grant(1_000);
  assert.equal(Number(username.split(':')[0]), time / 1000 + 3_600);
  assert.equal(credential, createHmac('sha1', 's').update(username).digest('base64'));
});

test('Cloudflare access is requested with a lifetime, revoked afterwards, and not charged when it fails', async (t) => {
  const calls = [];
  let status = 201;
  const request = async (url, options) => {
    calls.push({ url, authorization: options.headers.Authorization, body: options.body });
    if (url.endsWith('/revoke')) return new Response(null, { status: 204 });
    return Response.json({ iceServers: [
      { urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'user', credential: 'pass' },
    ] }, { status });
  };
  const warnings = [];
  const relay = createRelay({ monthlyBytes: 10 * GB, maxTransferBytes: 5 * GB, usageFile: usageFile(t), keyId: 'key', apiToken: 'token' },
    { request, warn: (message) => warnings.push(message) });
  const grant = await relay.grant(2 * GB);
  assert.deepEqual(grant.iceServers, [{ urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'user', credential: 'pass' }]);
  assert.deepEqual(calls[0], {
    url: 'https://rtc.live.cloudflare.com/v1/turn/keys/key/credentials/generate-ice-servers',
    authorization: 'Bearer token', body: '{"ttl":16000}',
  });
  relay.settle(grant, 0);
  assert.equal(calls[1].url, 'https://rtc.live.cloudflare.com/v1/turn/keys/key/credentials/user/revoke');
  assert.equal(relay.usedBytes, 0);
  status = 500;
  assert.deepEqual(await relay.grant(GB), { denied: 'unavailable' });
  assert.equal(relay.usedBytes, 0);
  assert.equal(warnings.length, 1);
  assert.ok(!warnings[0].includes('token'));
});
