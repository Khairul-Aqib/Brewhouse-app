// Videos a reply names, so they can be watched in the chat. Only files inside the project are offered: a reply is
// written by an AI, and watching must not reach anything else on the computer.
import { realpathSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';

const ENDING = String.raw`\.(?:mp4|m4v|webm|mov)`;
const ANY = new RegExp(ENDING, 'i');
// In order: a link to <a path with spaces>, a plain link, `code`, "quoted full path", and a bare name or path.
const NAMED = new RegExp([
  String.raw`\]\(<([^<>\n]+?${ENDING})>\)`,
  String.raw`\]\(([^\s()<>]+${ENDING})\)`,
  String.raw`\x60([^\x60\n]+?${ENDING})\x60`,
  String.raw`"([A-Za-z]:[\\/][^"\n]+?${ENDING})"`,
  String.raw`((?:[A-Za-z]:[\\/])?(?:[\w.@-]+[\\/])*[\w@-][\w.@-]*${ENDING})(?![\w\\/])`,
].join('|'), 'gi');
const LIMIT = 4;

export function videosIn(text, folder) {
  if (!folder || typeof text !== 'string' || !ANY.test(text)) return [];
  let root;
  try { root = realpathSync(folder); } catch { return []; }
  const found = new Map(); // by real path, so one video named twice shows once
  for (const match of text.matchAll(NAMED)) {
    const name = match.slice(1).find(Boolean);
    if (name.includes('://') || /^[\\/]{2}/.test(name)) continue; // web and network addresses are never touched
    // A bare file name is often one of the results in edits.
    const places = isAbsolute(name) ? [name] : [resolve(folder, name), join(folder, 'edits', name)];
    for (const place of places) {
      try {
        const path = realpathSync(place);
        const inside = relative(root, path);
        if (!inside || inside === '..' || inside.startsWith(`..${sep}`) || isAbsolute(inside) || !ANY.test(path)) continue;
        const info = statSync(path);
        if (!info.isFile() || !info.size) continue; // an empty one is still being made
        found.set(path, { path, name: basename(path), size: info.size });
        break;
      } catch { /* not there */ }
    }
    if (found.size === LIMIT) break;
  }
  return [...found.values()];
}

// The replies that name a video carry what was found; the others are passed on untouched.
export const withVideos = (messages, folder, agents) => messages.map((m) => {
  const videos = agents.includes(m.from) ? videosIn(m.text, folder) : [];
  return videos.length ? { ...m, videos } : m;
});
