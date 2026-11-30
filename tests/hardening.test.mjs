import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { addPolicy, signalOrigin } from '../apps/web/scripts/harden-transfer.mjs';

test('the production site requires a plain, secure signaling origin', () => {
  assert.equal(signalOrigin('https://signal.example/'), 'https://signal.example');
  for (const input of ['http://signal.example', 'https://signal.example/api', 'https://token@signal.example']) {
    assert.throws(() => signalOrigin(input), /plain HTTPS origin/);
  }
});

test('private export permits generated scripts and the configured WSS origin', () => {
  const script = 'self.__next_f.push([1,"hello"]);';
  const html = addPolicy('<html><head><script>' + script + '</script></head><body></body></html>', 'https://signal.example');
  const digest = createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes("'sha256-" + digest + "'"));
  assert.ok(html.includes("connect-src 'self' https://signal.example wss://signal.example"));
  assert.ok(html.indexOf('Content-Security-Policy') < html.indexOf('<script>'));
  assert.ok(!html.includes("'unsafe-inline'"));
});

test('same-origin private export still receives a strict self CSP', () => {
  const html = addPolicy('<html><head><script>self.__next_f=[]</script></head><body></body></html>');
  assert.ok(html.includes("connect-src 'self'"));
  assert.ok(!html.includes("'unsafe-inline'"));
  assert.equal(addPolicy(html), html);
});
