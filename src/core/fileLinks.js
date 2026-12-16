import { realpathSync, statSync } from 'node:fs';
import { extname, relative, isAbsolute } from 'node:path';

// What a click on a file path does. Pages, PDFs and pictures open wherever they are, as they are only looked
// at. Other documents open when they are inside the project. Everything else, such as scripts and programs,
// is only shown in File Explorer.
const VIEWABLE = new Set(['.html', '.htm', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
const OPENABLE = new Set(['.html', '.htm', '.md', '.txt', '.log', '.json', '.css', '.csv', '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
const DRIVE = /^[A-Za-z]:[\\/]/;

export function fileAction(address, folder) {
  // No network paths, and no second colon (a hidden stream inside a file).
  if (typeof address !== 'string' || !DRIVE.test(address) || address.slice(2).includes(':')) return null;
  let path;
  let root;
  try { path = realpathSync.native(address); root = folder ? realpathSync.native(folder) : null; } catch { return null; }
  if (!DRIVE.test(path)) return null; // a link that leads to a network drive
  const within = root !== null && !relative(root, path).startsWith('..') && !isAbsolute(relative(root, path));
  const type = extname(path).toLowerCase();
  const open = statSync(path).isFile() && (VIEWABLE.has(type) || (within && OPENABLE.has(type)));
  return { path, open };
}
