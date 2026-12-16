// How short labels are written: they start with a capital letter.
export const cap = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text);
// "gpt-6-luna" is how Codex names a model; it reads as "GPT-6-Luna". Gemini's "gemini-4-hydrogen-low", shown when
// its own names have not been read yet, reads as they do: "Gemini 4 Hydrogen (Low)".
const LEVEL = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh' };
export const modelLabel = (name) => {
  if (/^gpt-/i.test(name ?? '')) return name.split('-').map((part, i) => (i ? cap(part) : 'GPT')).join('-');
  if (!/^gemini-/i.test(name ?? '')) return cap(name);
  const parts = name.split('-');
  const level = LEVEL[parts.at(-1).toLowerCase()];
  return (level ? parts.slice(0, -1) : parts).map(cap).join(' ') + (level ? ` (${level})` : '');
};

export const NAME = { user: 'You', claude: 'Latte', codex: 'Mocha', agy: 'Matcha', app: 'Espresso' }; // "user" becomes your name
export const AI = { claude: 'Claude', codex: 'Codex', agy: 'Gemini' }; // for accounts, models and usage
export const AGENTS = Object.keys(AI);
// What a project is doing, as shown on the rail and under its name.
export const STATUS = { working: 'Working', needs: 'Needs you', done: 'Done', failed: 'Did not finish' };
const EFFORT = { '': 'Default', none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
export const effortName = (level) => EFFORT[level] ?? level;
