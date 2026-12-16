// Themes: colours, a background, and your own pictures and names for the agents. They are kept in the data folder,
// which an update of the app does not touch. A theme file from someone else is untrusted, so everything read is checked.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { readJson, writeJson } from './files.js';
import { kind as pictureKind } from './images.js';

export const DEFAULT_COLOURS = { bg: '#211815', panel: '#1a1210', text: '#f6e9d8', accent: '#e3a56e', mine: '#503626', ai: '#382821' };
export const PRESETS = [
  { id: 'espresso', name: 'Espresso', colours: DEFAULT_COLOURS },
  { id: 'matcha', name: 'Matcha', colours: { bg: '#161c15', panel: '#10150f', text: '#e9f0df', accent: '#a9c97e', mine: '#35452a', ai: '#232d20' } },
  { id: 'mocha', name: 'Mocha', colours: { bg: '#1c1722', panel: '#15111a', text: '#efe6f5', accent: '#c79ad9', mine: '#43304f', ai: '#2c2335' } },
  { id: 'latte', name: 'Latte', colours: { bg: '#f7efe3', panel: '#eadccb', text: '#35241b', accent: '#a45f2c', mine: '#e5c9a8', ai: '#fffaf1' } },
];
export const PICTURES = ['background', 'avatar', ...['claude', 'codex', 'agy'].flatMap((who) => ['idle', 'working', 'waiting'].map((mood) => `${who}-${mood}`))];
const AGENTS = ['claude', 'codex', 'agy'];
const PICTURE_LIMIT = 8 * 1024 * 1024;
const isId = (id) => typeof id === 'string' && /^t[0-9a-f]{16}$/.test(id);

export function cleanTheme(raw) {
  const colours = {};
  for (const [key, fallback] of Object.entries(DEFAULT_COLOURS)) {
    const given = raw?.colours?.[key];
    colours[key] = typeof given === 'string' && /^#[0-9a-f]{6}$/i.test(given) ? given.toLowerCase() : fallback;
  }
  const names = {};
  for (const who of AGENTS) {
    const given = raw?.names?.[who];
    names[who] = typeof given === 'string' ? given.replace(/[\u0000-\u001f]/g, '').slice(0, 24) : '';
  }
  const amount = (v, most, fallback) => (Number.isFinite(v) ? Math.round(Math.min(most, Math.max(0, v))) : fallback);
  return { name: (typeof raw?.name === 'string' && raw.name.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40)) || 'My theme',
    colours, names, dim: amount(raw?.dim, 100, 60), blur: amount(raw?.blur, 30, 4) };
}

export class Themes {
  constructor(dataDir) { this.dir = join(dataDir, 'themes'); }

  folder(id) {
    if (!isId(id) || !existsSync(join(this.dir, id, 'theme.json'))) throw new Error('That theme is no longer there.');
    return join(this.dir, id);
  }

  own() {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir).filter(isId).flatMap((id) => {
      try { return [{ id, ...cleanTheme(readJson(join(this.dir, id, 'theme.json'), null)) }]; } catch { return []; }
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  activeId() {
    let id = 'espresso';
    try { id = readJson(join(this.dir, 'active.json'), {}).id; } catch { /* damaged: the usual look */ }
    return PRESETS.some((p) => p.id === id) || (isId(id) && existsSync(join(this.dir, id, 'theme.json'))) ? id : 'espresso';
  }

  use(id) {
    if (!PRESETS.some((p) => p.id === id)) this.folder(id);
    mkdirSync(this.dir, { recursive: true });
    writeJson(join(this.dir, 'active.json'), { id });
  }

  create(raw = {}) {
    const id = 't' + randomBytes(8).toString('hex');
    mkdirSync(join(this.dir, id), { recursive: true });
    writeJson(join(this.dir, id, 'theme.json'), cleanTheme(raw));
    return id;
  }

  save(id, raw) { writeJson(join(this.folder(id), 'theme.json'), cleanTheme(raw)); }

  remove(id) { rmSync(this.folder(id), { recursive: true }); }

  setPicture(id, key, bytes) {
    if (!PICTURES.includes(key)) throw new Error('That is not a picture a theme has.');
    if (bytes.length > PICTURE_LIMIT) throw new Error('That picture is over 8 MB. Choose a smaller one.');
    if (!pictureKind(bytes)) throw new Error('That file is not a PNG, JPG, GIF or WebP picture.');
    writeFileSync(join(this.folder(id), key), bytes);
  }

  clearPicture(id, key) {
    if (PICTURES.includes(key)) rmSync(join(this.folder(id), key), { force: true });
  }

  pictures(id) {
    const out = {};
    if (!isId(id)) return out;
    for (const key of PICTURES) {
      try {
        const bytes = readFileSync(join(this.folder(id), key));
        const ext = pictureKind(bytes);
        if (ext) out[key] = `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${bytes.toString('base64')}`;
      } catch { /* not set */ }
    }
    return out;
  }

  // A theme as one file, pictures included.
  exported(id) {
    const theme = cleanTheme(readJson(join(this.folder(id), 'theme.json'), null));
    const pictures = {};
    for (const key of PICTURES) {
      const path = join(this.folder(id), key);
      if (existsSync(path)) pictures[key] = readFileSync(path).toString('base64');
    }
    return JSON.stringify({ brewhouseTheme: 1, ...theme, pictures });
  }

  imported(text) {
    let raw = null;
    try { raw = JSON.parse(text); } catch { /* said below */ }
    if (raw?.brewhouseTheme !== 1) throw new Error('That is not a Brewhouse theme file.');
    const id = this.create(raw);
    try {
      for (const key of PICTURES) if (typeof raw.pictures?.[key] === 'string') this.setPicture(id, key, Buffer.from(raw.pictures[key], 'base64'));
    } catch (e) { this.remove(id); throw e; }
    return id;
  }
}

// ----- Recolouring. Every brown in the app's stylesheet is moved to where it belongs in the theme's colours. -----

const parse = (hex) => {
  let h = hex.slice(1);
  if (h.length <= 4) h = [...h].map((c) => c + c).join('');
  return { rgb: [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)), alpha: h.slice(6) };
};
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const light = (rgb) => (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
function hsl([r, g, b]) {
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const h = max === x ? ((y - z) / d) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}

export function mapper(colours) {
  const rgb = Object.fromEntries(Object.entries(colours).map(([k, v]) => [k, parse(v).rgb]));
  const { bg, panel, text, accent } = rgb;
  const dark = light(bg) < light(text);
  // The app's own shades, darkest first, and what each becomes.
  const scale = [
    ['#000000', dark ? [0, 0, 0] : mix(panel, text, 0.12)], ['#17100e', mix(panel, dark ? [0, 0, 0] : text, dark ? 0.12 : 0.05)],
    ['#1a1210', panel], ['#211815', bg], ['#33251f', mix(bg, text, 0.07)], ['#3e2d25', mix(bg, text, 0.11)], ['#503a2f', mix(bg, text, 0.19)],
    ['#8a6450', mix(bg, text, 0.42)], ['#c4aa97', mix(bg, text, 0.72)], ['#f6e9d8', text], ['#ffffff', dark ? [255, 255, 255] : mix(text, [0, 0, 0], 0.2)],
  ].map(([from, to]) => [light(parse(from).rgb), to]);
  return (hex) => {
    const { rgb: c, alpha } = parse(hex);
    const [h, s, l] = hsl(c);
    if (c.every((v) => v === 0)) return hex; // shadows stay shadows
    const warm = s < 0.12 || (h >= 8 && h <= 48);
    if (!warm) return hex; // red, green and blue mean something
    let out;
    if (s > 0.45 && l > 0.38 && l < 0.82) {
      const shift = l - 0.66; // lighter and darker caramels become lighter and darker accents
      out = shift > 0 ? mix(accent, [255, 255, 255], shift * 1.6) : mix(accent, [0, 0, 0], -shift * 1.3);
    } else {
      const y = light(c);
      let i = scale.findIndex(([at]) => at >= y);
      if (i <= 0) out = scale[i < 0 ? scale.length - 1 : 0][1];
      else out = mix(scale[i - 1][1], scale[i][1], (y - scale[i - 1][0]) / (scale[i][0] - scale[i - 1][0] || 1));
    }
    return toHex(out) + alpha;
  };
}

export function themeCss(sheet, theme, pictures) {
  const map = mapper(theme.colours);
  const c = theme.colours;
  const onAccent = light(parse(c.accent).rgb) > 0.5 ? '#1a1008' : '#fffaf2';
  let css = sheet.replace(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g, map);
  css += `\n:root { color-scheme: ${light(parse(c.bg).rgb) < 0.5 ? 'dark' : 'light'}; --bg: ${c.bg}; --side: ${c.panel}; --ink: ${c.text}; --accent: ${c.accent}; --accent-ink: ${onAccent}; --mine: ${c.mine}; }`;
  css += `\n.msg.from-claude, .msg.from-codex, .msg.from-agy { background: ${c.ai}; }`;
  if (pictures.background) {
    css += `\nhtml { background: ${c.bg}; } body { background: transparent; isolation: isolate; }
body::before { content: ''; position: fixed; inset: -${theme.blur * 2}px; z-index: -1; pointer-events: none;
  background: linear-gradient(color-mix(in srgb, ${c.bg} ${theme.dim}%, transparent), color-mix(in srgb, ${c.bg} ${theme.dim}%, transparent)), url("${pictures.background}") center / cover; filter: blur(${theme.blur}px); }`;
  }
  return css;
}
