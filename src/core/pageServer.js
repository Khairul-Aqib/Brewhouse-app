// Serves an HTML file you chose to open, and what is in its folder, to the built-in browser. The browser itself
// still refuses file: addresses. Each folder gets its own port, and nothing is answered without that folder's key.
import { createServer } from 'node:http';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { randomBytes } from 'node:crypto';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
};

export const isPage = (path) => /\.html?$/i.test(path);

// The file a request is for, or null. Links that lead out of the folder, and names starting with a dot, are refused.
function fileFor(root, pathname) {
  let parts;
  try { parts = decodeURIComponent(pathname).split('/').filter(Boolean); } catch { return null; }
  if (parts.some((part) => part.startsWith('.') || /[\\:\0]/.test(part))) return null;
  try {
    let path = realpathSync.native(join(root, ...parts));
    if (statSync(path).isDirectory()) path = realpathSync.native(join(path, 'index.html'));
    const inside = relative(root, path);
    if (isAbsolute(inside) || inside.split(sep).some((part) => part.startsWith('.'))) return null;
    return statSync(path).isFile() ? path : null;
  } catch { return null; }
}

export class PageServers {
  constructor() { this.folders = new Map(); } // real folder -> Promise of { server, port, key }

  // The address that opens this file. `file` must already be a real path to an HTML file.
  async address(file) {
    if (!isPage(file)) throw new Error('Only HTML files open in the browser part.');
    const path = realpathSync.native(file);
    const root = dirname(path);
    if (!this.folders.has(root)) {
      const starting = this.start(root);
      this.folders.set(root, starting);
      starting.catch(() => this.folders.delete(root));
    }
    const { port, key } = await this.folders.get(root);
    return `http://127.0.0.1:${port}/${encodeURIComponent(basename(path))}?brewhouse-key=${key}`;
  }

  start(root) {
    const key = randomBytes(24).toString('base64url');
    let port = 0;
    const server = createServer((req, res) => {
      const refuse = (status) => { res.writeHead(status); res.end(); };
      if (req.headers.host !== `127.0.0.1:${port}`) return refuse(403); // a name that was pointed at this PC
      if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(405);
      let url;
      try { url = new URL(req.url, `http://127.0.0.1:${port}`); } catch { return refuse(400); }
      // Cookies are shared between ports, so each folder's has its own name.
      const cookie = `brewhouse-page-${port}`;
      if (url.searchParams.get('brewhouse-key') === key) {
        url.searchParams.delete('brewhouse-key');
        res.writeHead(302, { 'Set-Cookie': `${cookie}=${key}; HttpOnly; SameSite=Strict; Path=/`, Location: url.pathname.replace(/^\/+/, '/') + url.search });
        return res.end();
      }
      if (!(req.headers.cookie ?? '').split(/;\s*/).includes(`${cookie}=${key}`)) return refuse(403);
      const path = fileFor(root, url.pathname);
      if (!path) return refuse(404);
      res.writeHead(200, { 'Content-Type': TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' });
      if (req.method === 'HEAD') return res.end();
      createReadStream(path).on('error', () => res.destroy()).pipe(res);
    });
    return new Promise((ok, no) => {
      server.once('error', no);
      server.listen(0, '127.0.0.1', () => { port = server.address().port; server.unref(); ok({ server, port, key }); });
    });
  }

  closeAll() {
    for (const starting of this.folders.values()) starting.then(({ server }) => { server.close(); server.closeAllConnections(); }, () => {});
    this.folders.clear();
  }
}
