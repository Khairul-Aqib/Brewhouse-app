// Which file of a project a reply is talking about: "src/app.js:12", a bare "app.js", or a full Windows path.
// Only files that exist are matched, so nothing is highlighted by guesswork. No Node here: the window uses it too.
export function findFile(text, files, folder) {
  let ref = String(text ?? '').trim();
  let line = null;
  const at = /(?::(\d{1,6})(?::\d+)?|#L(\d{1,6})(?:-L?\d+)?)$/.exec(ref);
  if (at) { line = Number(at[1] ?? at[2]); ref = ref.slice(0, at.index); }
  ref = ref.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!ref || !files?.length) return null;
  if (/^[A-Za-z]:\//.test(ref)) {
    const root = String(folder ?? '').replace(/\\/g, '/').replace(/\/$/, '') + '/';
    if (!ref.toLowerCase().startsWith(root.toLowerCase())) return null;
    ref = ref.slice(root.length);
  }
  const wanted = ref.toLowerCase();
  // The exact path, or else the least deeply placed file that ends with it.
  const found = files.find((f) => f.toLowerCase() === wanted)
    ?? files.filter((f) => f.toLowerCase().endsWith('/' + wanted)).sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length)[0];
  return found ? { path: found, line } : null;
}
