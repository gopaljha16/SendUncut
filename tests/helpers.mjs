import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { buildSignaling } from '../apps/signaling/src/server.mjs';

/** Serves the built site and signaling together on a free port, with a browser, cleaned up after the test. */
export async function startSite(t, options = {}, launch = {}) {
  const { createServer } = await import('node:net');
  const port = await new Promise((done) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address();
      probe.close(() => done(free));
    });
  });
  const origin = 'http://127.0.0.1:' + port;
  const server = buildSignaling({ origins: [origin], staticDir: resolve('apps/web/out'), ...options });
  await server.listen({ host: '127.0.0.1', port });
  const browser = await chromium.launch(launch);
  t.after(() => Promise.all([browser.close(), server.close()]));
  const newPage = async (setup) => {
    const context = await browser.newContext({ acceptDownloads: true });
    if (setup) await context.addInitScript(setup);
    const page = await context.newPage();
    page.setDefaultTimeout(45_000);
    return page;
  };
  return { origin, server, browser, newPage };
}

/** Creates an invitation for `files` and returns the link. */
export async function invite(origin, sender, files) {
  await sender.goto(origin + '/transfer/');
  await sender.getByLabel('Choose files').setInputFiles(files);
  await sender.getByRole('button', { name: 'Create invitation' }).click();
  return sender.getByLabel('Private invitation link').inputValue();
}

/** Opens the invitation, approves the recipient and confirms the verification code on both sides. */
export async function pair(sender, receiver, link) {
  await receiver.goto(link);
  await receiver.getByRole('button', { name: 'Join transfer' }).click();
  await sender.getByRole('button', { name: 'Approve recipient' }).click();
  for (const page of [sender, receiver]) await page.getByRole('button', { name: 'Codes match' }).click();
}

export const bothSee = (pages, name) =>
  Promise.all(pages.map((page) => page.getByRole('heading', { name }).waitFor()));
