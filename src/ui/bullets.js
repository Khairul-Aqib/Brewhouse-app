// Bullet points while typing in a text box. "- " at the start of a line becomes "• ", a new line carries the
// bullet on, and a new line on an empty bullet ends the list. Edits go through the browser, so Ctrl+Z works.
// Call from onKeyDown. `newline` says whether this Enter makes a new line. Returns true if it did the typing.
export function bullets(e, newline) {
  const box = e.target;
  const { value, selectionStart: at, selectionEnd: end } = box;
  if (at !== end || e.nativeEvent.isComposing) return false;
  const line = value.slice(0, at).split('\n').pop();
  if (e.key === ' ' && /^\s*[-*]$/.test(line)) {
    box.setSelectionRange(at - 1, at);
    document.execCommand('insertText', false, '• ');
  } else if (e.key === 'Enter' && newline) {
    const found = line.match(/^(\s*)• (.*)$/);
    if (!found) return false;
    if (!found[2].trim() && /^(\n|$)/.test(value.slice(at))) {
      box.setSelectionRange(at - line.length, at);
      document.execCommand('delete');
    } else document.execCommand('insertText', false, `\n${found[1]}• `);
  } else return false;
  e.preventDefault();
  return true;
}
