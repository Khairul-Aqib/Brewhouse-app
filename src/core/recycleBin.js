// Brings back what was deleted, for Ctrl+Z. Windows keeps each deleted item in the drive's $Recycle.Bin as a
// pair: $I... says where it came from and when, and $R... is the item itself.
import { existsSync } from 'node:fs';
import { readdir, readFile, rename, unlink } from 'node:fs/promises';
import { join, parse } from 'node:path';

const EPOCH = 11644473600000n; // milliseconds from 1601, where Windows counts from, to 1970

export const binOf = (path) => join(parse(path).root, '$Recycle.Bin');

export function readRecord(data) {
  if (data.length < 28) return null;
  const version = data.readBigInt64LE(0);
  if (version !== 1n && version !== 2n) return null;
  const at = Number(data.readBigInt64LE(16) / 10000n - EPOCH);
  const path = data.subarray(version === 2n ? 28 : 24).toString('utf16le').split('\0')[0];
  return path ? { at, path } : null;
}

// Puts back the newest item deleted from each of these places at or after `since`. All are found before any
// is moved, and nothing is written over.
export async function restoreFromBin(paths, since, bin = binOf) {
  const found = [];
  for (const path of paths) {
    if (existsSync(path)) throw new Error(`Something is already at ${path}.`);
    const root = bin(path);
    let best = null;
    // One folder per person who has used this PC. Only your own can be read.
    for (const user of await readdir(root).catch(() => [])) {
      const dir = join(root, user);
      for (const name of await readdir(dir).catch(() => [])) {
        if (!name.startsWith('$I')) continue;
        const record = await readFile(join(dir, name)).then(readRecord, () => null);
        if (!record || record.path.toLowerCase() !== path.toLowerCase() || record.at < since || record.at <= (best?.at ?? 0)) continue;
        const item = join(dir, `$R${name.slice(2)}`);
        if (existsSync(item)) best = { at: record.at, item, note: join(dir, name), path };
      }
    }
    if (!best) throw new Error(`${parse(path).base} is no longer in the Recycle Bin.`);
    found.push(best);
  }
  for (const { item, note, path } of found) {
    await rename(item, path);
    await unlink(note).catch(() => {});
  }
}
