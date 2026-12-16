// A file named in a message. When the project has it, it is highlighted and opens in the editor.
import { createContext, useContext } from 'react';
import { findFile } from '../core/fileRefs.js';
import { openedHere } from './openPage.js';

export const Files = createContext(null); // { files, folder, open }

// A picture opens in your image viewer, and Ctrl+click opens the editor instead. A browser on another computer
// cannot use the viewer on this PC, so there it always opens the editor.
const PICTURE = /\.(?:png|jpe?g|gif|webp|svg)$/i;

// A page named in a message opens in the browser part, and Ctrl+click opens it in your own browser. A PDF opens
// in your reader. In the file list both open in the editor, where you go to change them.
const PAGE = /\.(?:html?|pdf)$/i;

// True when the click was taken care of by the viewer.
export function viewed(e, folder, path, types = PICTURE) {
  if (e.ctrlKey || e.metaKey || window.relaydesk.remote || !types.test(path)) return false;
  window.relaydesk.openPath(`${folder}\\${path.replace(/\//g, '\\')}`);
  return true;
}

export function FileRef({ target, children, fallback = children }) {
  const project = useContext(Files);
  const found = project && findFile(target, project.files, project.folder);
  if (!found) return fallback;
  // A reference to a line is about the code, so it goes to the editor.
  const types = found.line ? PICTURE : PICTURE.test(found.path) ? PICTURE : PAGE;
  const outside = types.test(found.path) && !window.relaydesk.remote;
  const page = outside && /\.html?$/i.test(found.path);
  const press = (e) => {
    e.preventDefault();
    const full = `${project.folder}\\${found.path.replace(/\//g, '\\')}`;
    if (page && openedHere(e, { file: full })) return;
    if (page && (e.ctrlKey || e.metaKey)) return window.relaydesk.openPath(full);
    if (!viewed(e, project.folder, found.path, types)) project.open(found.path, found.line);
  };
  const how = page ? `Open ${found.path} here. Ctrl+click for your browser` : outside ? `Open ${found.path} in ${types === PICTURE ? 'your image viewer' : 'its own program'}. Ctrl+click for the editor` : `Open ${found.path}${found.line ? ` at line ${found.line}` : ''}`;
  return <a href="#" className="fileref" title={how} onClick={press}>{children}</a>;
}
