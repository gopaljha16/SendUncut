import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';

const output = resolve('apps/web/out');
const types = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.txt': 'text/plain',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png',
};

test('the static export supports keyboard navigation and keeps private routes out of search', { timeout: 60_000 }, async (t) => {
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url, 'http://localhost').pathname;
      const target = resolve(output, '.' + (path.endsWith('/') ? path + 'index.html' : path));
      if (!target.startsWith(output + sep)) throw new Error('Invalid path');
      const bytes = await readFile(target);
      response.writeHead(200, { 'Content-Type': types[extname(target)] || 'application/octet-stream' }).end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const systemLight = await browser.newPage({ colorScheme: 'light' });
  await systemLight.goto('http://127.0.0.1:' + server.address().port);
  assert.equal(await systemLight.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await systemLight.locator('meta[name="theme-color"]').getAttribute('content'), '#f8fafc');
  await systemLight.close();
  const page = await browser.newPage({ viewport: { width: 375, height: 800 }, locale: 'en-US', colorScheme: 'dark' });
  await page.goto('http://127.0.0.1:' + server.address().port);
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').textContent(), 'Skip to content');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole('button', { name: 'Light theme' }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.getByRole('link', { name: 'Start a transfer' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForURL('**/transfer/');
  await page.getByRole('heading', { name: /Private transfer|Send original files/ }).waitFor();
  await page.waitForFunction(() =>
    document.querySelector('button[aria-label="Light theme"]')?.getAttribute('aria-pressed') === 'true');
  await page.reload();
  await page.waitForFunction(() =>
    document.documentElement.dataset.theme === 'light' &&
    document.querySelector('button[aria-label="Light theme"]')?.getAttribute('aria-pressed') === 'true');
  assert.match(await page.locator('meta[name=robots]').getAttribute('content'), /noindex/);
  assert.equal(await page.locator('meta[name=referrer]').getAttribute('content'), 'no-referrer');
  await page.goto('http://127.0.0.1:' + server.address().port + '/tools/transfer-time-calculator/');
  await page.getByLabel('Total file size (GB)').fill('2');
  await page.waitForFunction(() => document.querySelector('output')?.textContent === '5.33 minutes');
  const manifest = await page.request.get('http://127.0.0.1:' + server.address().port + '/manifest.webmanifest');
  assert.equal((await manifest.json()).display, 'standalone');
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  await page.context().setOffline(true);
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.getByRole('heading', { name: 'You’re offline' }).waitFor();
});
