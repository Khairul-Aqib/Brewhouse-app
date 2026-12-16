// Opening a page in the browser part, from wherever its link is drawn. The window says how, once it has a chat open.
let opener = null;
export const setPageOpener = (fn) => { opener = fn; };

// True when the click was taken care of. Ctrl+click and Shift+click keep their usual meaning, and so does
// everything in a browser on another computer, which has no browser part.
export function openedHere(e, target) {
  if (!opener || window.relaydesk.remote || e.ctrlKey || e.metaKey || e.shiftKey) return false;
  opener(target);
  return true;
}
