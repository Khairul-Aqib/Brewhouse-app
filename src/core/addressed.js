// A message that starts with @Latte, @Mocha or @Matcha goes to that AI, whichever one is picked. A name further in
// is just part of the message.
const AGENT = { latte: 'claude', mocha: 'codex', matcha: 'agy', macha: 'agy' };

export function addressed(text) {
  // What you wrote comes after the quote, when you are replying to a message.
  const words = String(text ?? '').replace(/^> Replying to .*\n\n/, '');
  const name = /^\s*@(latte|mocha|mat?cha)(?![\w-])/i.exec(words)?.[1];
  return name ? AGENT[name.toLowerCase()] : null;
}

// Everyone named at the start, in order: "@Mocha @Latte discuss this" is for both.
export function addressedAll(text) {
  let words = String(text ?? '').replace(/^> Replying to .*\n\n/, '');
  const found = [];
  for (let m; (m = /^\s*(?:(?:,|&|and\b)\s*)*@(latte|mocha|mat?cha)(?![\w-])/i.exec(words));) {
    const agent = AGENT[m[1].toLowerCase()];
    if (!found.includes(agent)) found.push(agent);
    words = words.slice(m[0].length);
  }
  return found;
}

// "@latte" is written "@Latte". While you are still typing, a name is only changed once something follows it, so
// the letters do not shift under your keyboard. A name in `code` is left alone.
export function capitalNames(text, typing = false) {
  const name = new RegExp(`(?<![\\w@.\`])@(latte|mocha|mat?cha)(?${typing ? '=[^\\w-]' : '![\\w-]'})`, 'gi');
  return text.replace(name, (_, who) => '@' + { l: 'Latte', m: who.toLowerCase() === 'mocha' ? 'Mocha' : 'Matcha' }[who[0].toLowerCase()]);
}
