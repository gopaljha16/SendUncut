import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const mime = new Map([
  ['.html', 'text/html; charset=utf-8'], ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.txt', 'text/plain; charset=utf-8'],
  ['.json', 'application/json'], ['.xml', 'application/xml'], ['.png', 'image/png'],
  ['.webmanifest', 'application/manifest+json'],
  ['.ico', 'image/x-icon'], ['.svg', 'image/svg+xml'], ['.woff2', 'font/woff2'],
]);

export function mountStatic(app, directory) {
  const root = resolve(directory);
  app.get('/*', async (request, reply) => {
    let path;
    try { path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
    catch { return reply.code(400).send(); }
    if (/[\\\u0000]/.test(path) || path.split('/').some((part) => part.startsWith('.'))) {
      return reply.code(404).send();
    }
    const target = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
    if (!target.startsWith(root + sep) || !mime.has(extname(target))) return reply.code(404).send();
    let info;
    try { info = await stat(target); } catch { return reply.code(404).send(); }
    if (!info.isFile()) return reply.code(404).send();
    if (path.startsWith('/_next/static/')) reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    if (path.startsWith('/transfer/')) reply.header('X-Robots-Tag', 'noindex, nofollow');
    if (extname(target) === '.html') {
      reply.header('X-Frame-Options', 'DENY');
      reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    }
    return reply.header('Content-Length', info.size).type(mime.get(extname(target))).send(createReadStream(target));
  });
}
