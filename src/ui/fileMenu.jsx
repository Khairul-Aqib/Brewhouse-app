// The file tree's right-click menu, and the windows it opens: a name for a new or renamed item, and Properties.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog } from './dialog.jsx';

// items: [label, action] pairs, with null for a dividing line.
export function FileMenu({ at, items, close }) {
  const box = useRef(null);
  const [place, setPlace] = useState(at);
  // Kept inside the window, whatever the menu's size turns out to be.
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = box.current;
    setPlace({ x: Math.max(4, Math.min(at.x, window.innerWidth - w - 4)), y: Math.max(4, Math.min(at.y, window.innerHeight - h - 4)) });
    box.current.querySelector('button')?.focus();
  }, [at]);
  useEffect(() => {
    const away = (e) => { if (!box.current.contains(e.target)) close(); };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close(); }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const buttons = [...box.current.querySelectorAll('button')];
      buttons[(buttons.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus();
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, []);
  return (
    <div className="menu file-menu" role="menu" ref={box} style={{ left: place.x, top: place.y }} onContextMenu={(e) => e.preventDefault()}>
      {items.map((item, i) => (item
        ? <button key={item[0]} role="menuitem" onClick={() => { close(); item[1](); }}>{item[0]}</button>
        : <hr key={`line${i}`} />))}
    </div>
  );
}

// Renames `entry`, or without one asks for the name of a new file or folder.
export function NameBox({ entry, isFolder, where, save, close }) {
  const [name, setName] = useState(entry?.name ?? '');
  const [error, setError] = useState('');
  const box = useRef(null);
  // The name is selected without its ending, as File Explorer does.
  useEffect(() => {
    const dot = isFolder ? -1 : name.lastIndexOf('.');
    box.current.focus();
    box.current.setSelectionRange(0, dot > 0 ? dot : name.length);
  }, []);
  const send = async (e) => {
    e.preventDefault();
    if (name === entry?.name) return close();
    const problem = await save(name);
    if (problem) setError(problem); else close();
  };
  const kind = isFolder ? 'folder' : 'file';
  return (
    <Dialog close={close} title={entry ? `Rename ${kind}` : `New ${kind}`} sub={where}>
      <form onSubmit={send}>
        <input ref={box} className="rename-name" aria-label="Name" placeholder="Name" value={name} onChange={(e) => { setName(e.target.value); setError(''); }} />
        {error && <p className="question">{error}</p>}
        <div className="row end">
          <button type="button" onClick={close}>Cancel</button>
          <button type="submit" className="primary" disabled={!name.trim()}>{entry ? 'Rename' : 'Create'}</button>
        </div>
      </form>
    </Dialog>
  );
}

const bytes = (n) => {
  if (n < 1024) return `${n} bytes`;
  const unit = n < 1024 ** 2 ? 'KB' : n < 1024 ** 3 ? 'MB' : 'GB';
  const size = n / 1024 ** ['KB', 'MB', 'GB'].indexOf(unit) / 1024;
  return `${size.toFixed(size < 10 ? 2 : size < 100 ? 1 : 0)} ${unit} (${n.toLocaleString()} bytes)`;
};
const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const typeOf = (info) => {
  if (info.dir) return 'Folder';
  const dot = info.name.lastIndexOf('.');
  return dot > 0 ? `${info.name.slice(dot + 1).toUpperCase()} file` : 'File';
};

export function Properties({ info, close }) {
  const rows = [
    ['Type', typeOf(info)],
    ['Location', info.full.slice(0, info.full.lastIndexOf('\\'))],
    ['Size', `${info.partial ? 'Over ' : ''}${bytes(info.size)}`],
    ...(info.dir ? [['Contains', `${info.partial ? 'Over ' : ''}${info.files.toLocaleString()} files, ${info.folders.toLocaleString()} folders`]] : []),
    ['Modified', when(info.modified)],
    ['Created', when(info.created)],
  ];
  return (
    <Dialog close={close} title={info.name} sub="Properties">
      <dl className="properties">{rows.map(([term, value]) => <div key={term}><dt>{term}</dt><dd>{value}</dd></div>)}</dl>
      <div className="row end"><button autoFocus className="primary" onClick={close}>Close</button></div>
    </Dialog>
  );
}
