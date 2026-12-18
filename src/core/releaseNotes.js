// @ts-check
// The notes of every published version, for the Updates tab. They come from the public releases on GitHub, and the
// last answer is kept so the tab still has them offline. Nothing here needs Node, as the window uses summaryOf too.
const URL_OF = 'https://api.github.com/repos/Khairul-Aqib/Brewhouse-releases/releases?per_page=50';

/**
 * Published versions, newest first, with only the expected fields.
 * @param {unknown} raw
 */
export function cleanReleases(raw) {
  if (!Array.isArray(raw)) return [];
  const found = [];
  for (const r of raw) {
    const version = /^v?(\d{1,4}\.\d{1,4}\.\d{1,4})$/.exec(String(r?.tag_name))?.[1];
    if (!version || r.draft || r.prerelease) continue;
    found.push({ version, date: Date.parse(r.published_at) || 0, body: typeof r.body === 'string' ? r.body.slice(0, 20000) : '' });
  }
  const parts = (/** @type {string} */ v) => v.split('.').map(Number);
  return found.sort((a, b) => { const x = parts(a.version), y = parts(b.version); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; });
}

/**
 * One line saying what was in a version: its bold headings, or its first line of text.
 * @param {string} body
 */
export function summaryOf(body) {
  const titles = [...body.matchAll(/^\s*[-*]\s+\*\*(.+?)\*\*/gm)].map((m) => m[1].replace(/`/g, '').replace(/[.:!\s]+$/, ''));
  if (titles.length) return titles.slice(0, 3).join(', ');
  const line = body.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
  return line ? line.replace(/[*`]/g, '') : '';
}

export class ReleaseNotes {
  /**
   * @param {{ read: () => string, write: (text: string) => void, get?: typeof fetch, now?: () => number }} io
   */
  constructor({ read, write, get = fetch, now = Date.now }) {
    Object.assign(this, { write, get, now });
    this.write = write; this.get = get; this.now = now;
    /** @type {{ version: string, date: number, body: string }[]} */
    this.releases = [];
    this.at = 0;
    try {
      const saved = JSON.parse(read());
      this.releases = cleanReleases(saved.map((/** @type {any} */ r) => ({ tag_name: r.version, published_at: new Date(r.date).toISOString(), body: r.body })));
    } catch { /* nothing saved yet */ }
  }

  async list() {
    // GitHub answers 60 times an hour without a sign-in, so it is not asked every time the tab opens.
    if (this.at && this.now() - this.at < 5 * 60000) return this.releases;
    try {
      const res = await this.get(URL_OF, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Brewhouse' }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(String(res.status));
      const found = cleanReleases(await res.json());
      if (found.length) {
        this.releases = found;
        this.at = this.now();
        try { this.write(JSON.stringify(found)); } catch { /* kept for this run only */ }
      }
    } catch { /* offline: what was saved last time is shown */ }
    return this.releases;
  }
}
