// Pictures and files attached to a message. They are saved in the app's data folder, one folder per chat.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

import { IMAGE_LIMIT } from './attachLimit.js';

export { IMAGE_LIMIT };
const SIZE_LIMIT = 5 * 1024 * 1024;

// The type is read from the file's own first bytes, not from what the window says.
export function kind(b) {
  if (b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (b.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpg';
  if (/^GIF8[79]a/.test(b.toString('latin1', 0, 6))) return 'gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

const FILE_LIMIT = 10 * 1024 * 1024;

// A file's own name, made safe to save under. The random start keeps two with one name apart.
const safeName = (name) => String(name ?? '').split(/[\\/]/).pop().replace(/[^\p{L}\p{N} ._()-]/gu, '_').replace(/^[. ]+|[. ]+$/g, '').slice(-80) || 'file';

// What was attached to a message: pictures as bytes, other files as { name, data }.
export function readAttachments(list) {
  if (!Array.isArray(list) || list.length > IMAGE_LIMIT) throw new Error(`A message can have up to ${IMAGE_LIMIT} attachments.`);
  return list.map((item) => {
    const named = !(item instanceof Uint8Array);
    const data = named ? item?.data : item;
    if (!(data instanceof Uint8Array) || !data.length) throw new Error('That attachment is empty or could not be read.');
    const bytes = Buffer.from(data);
    const ext = kind(bytes);
    if (ext && bytes.length > SIZE_LIMIT) throw new Error('A picture can be up to 5 MB.');
    if (!ext && !named) throw new Error('Only PNG, JPEG, GIF and WebP pictures can be pasted.');
    if (bytes.length > FILE_LIMIT) throw new Error('A file can be up to 10 MB.');
    return ext ? { bytes, name: `${randomUUID()}.${ext}`, picture: true } : { bytes, name: `${randomUUID().slice(0, 8)}-${safeName(item.name)}`, picture: false };
  });
}

// Saves them and returns their names, pictures and other files apart.
export function saveAttachments(dir, items) {
  mkdirSync(dir, { recursive: true });
  for (const item of items) writeFileSync(join(dir, item.name), item.bytes);
  return { images: items.filter((i) => i.picture).map((i) => i.name), files: items.filter((i) => !i.picture).map((i) => i.name) };
}
