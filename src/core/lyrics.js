// @ts-check
// Timed lyrics from lrclib.net. It is sent the song's title, artist and length, and nothing else.
const API = 'https://lrclib.net/api';

/**
 * @param {unknown} lrc
 * @returns {{ at: number, text: string }[]}
 */
export function parseLrc(lrc) {
  const lines = [];
  for (const row of String(lrc ?? '').split(/\r?\n/)) {
    const stamps = row.match(/^(?:\[\d+:\d+(?:\.\d+)?\])+/);
    if (!stamps) continue;
    const text = row.slice(stamps[0].length).trim();
    for (const [, m, s] of stamps[0].matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) lines.push({ at: Number(m) * 60 + Number(s), text });
  }
  return lines.sort((a, b) => a.at - b.at);
}

/**
 * Timed lines only from a version of the song that is as long as this one, as another cut would run early or late.
 * @param {{ title: string, artist: string, duration: number }} song
 * @param {typeof fetch} get
 */
export async function findLyrics({ title, artist, duration }, get) {
  /** @param {string} path @param {Record<string, string>} query */
  const ask = async (path, query) => {
    const res = await get(`${API}/${path}?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`lrclib answered ${res.status}`);
    return res.json();
  };
  const close = (/** @type {any} */ x) => x && Math.abs(Number(x.duration) - duration) <= 2;
  let hit = await ask('get', { track_name: title, artist_name: artist, duration: String(duration) });
  let plain = String(hit?.plainLyrics ?? '');
  if (!close(hit) || !hit.syncedLyrics) {
    const all = (await ask('search', { track_name: title, artist_name: artist })) ?? [];
    hit = all.find((/** @type {any} */ x) => close(x) && x.syncedLyrics) ?? null;
    plain ||= String(all.find((/** @type {any} */ x) => x.plainLyrics)?.plainLyrics ?? '');
  }
  return { lines: hit ? parseLrc(hit.syncedLyrics) : [], plain: plain.slice(0, 50_000) };
}
