import { openedHere } from './openPage.js';
// The editor's file list: selecting, opening, the right-click menu, the keyboard, and dragging. As in File
// Explorer, Ctrl and Shift pick several; a folder opens or closes with one press and a file opens with two.
import { useEffect, useRef, useState } from 'react';
import { viewed } from './fileRef.jsx';
import { confirmHere } from './dialog.jsx';
import { FileMenu, NameBox, Properties } from './fileMenu.jsx';
import { topmost } from '../core/movedPath.js';

const api = window.relaydesk;
const DRAG = 'application/x-brewhouse-paths';
const parentOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1);
const backslashed = (path) => path.replace(/\//g, '\\');

function Folder(props) {
  const { chatId, dir, depth, under, tick, poll, changed, marks, folds, tree } = props;
  const [list, setList] = useState(null);
  const last = useRef(null);
  useEffect(() => {
    let gone = false;
    api.listFiles(chatId, dir).then((r) => {
      const now = JSON.stringify(r);
      if (gone || now === last.current) return;
      // Something was added or removed outside Brewhouse, so Git's marks are asked for again too.
      if (last.current !== null) changed();
      last.current = now;
      setList(r);
    });
    return () => { gone = true; };
  }, [chatId, dir, tick, poll]);
  if (!list) return null;
  if (list.error) return <p className="muted">{list.error}</p>;
  return (
    <>
      {list.entries.map((e) => {
        const ignored = under || marks.ignored.has(e.path);
        const own = marks.files.get(e.path); // a folder has one only when it is a repository of its own
        const inside = e.dir ? marks.folders.get(e.path) : undefined;
        const why = own?.note ?? (ignored ? 'Ignored by Git' : inside ? 'Has changes inside' : '');
        return (
          <div key={e.path} className={tree.cut.has(e.path) ? 'cut' : undefined}>
            <button ref={(el) => tree.show(el, e.path)} className={`file${tree.selected.has(e.path) ? ' on' : ''}${tree.drop === e.path ? ' drop' : ''}`}
              data-path={e.path} data-dir={e.dir || undefined} style={{ paddingLeft: 8 + depth * 14 }} title={why ? `${e.path}\n${why}` : e.path}
              data-git={own?.mark ?? inside} data-ignored={ignored || undefined} aria-expanded={e.dir ? folds.has(e.path) : undefined}
              draggable={!api.remote} onDragStart={(event) => tree.lift(event, e)}
              onContextMenu={(event) => tree.menu(event, e)}
              onClick={(event) => tree.press(event, e)}
              onDoubleClick={(event) => { if (!e.dir && !event.shiftKey) tree.open(event, e); }}>
              <span className="twist" aria-hidden="true">{e.dir ? (folds.has(e.path) ? '▾' : '▸') : ''}</span>
              <span className="name">{e.name}</span>
              {own ? <em>{own.mark}</em> : inside && <i className="git-dot" aria-hidden="true" />}
            </button>
            {e.dir && folds.has(e.path) && <Folder {...props} dir={e.path} depth={depth + 1} under={ignored} />}
          </div>
        );
      })}
      {list.more > 0 && <p className="muted">{list.more} more not listed</p>}
    </>
  );
}

// follow(moves) keeps the editor's tabs with files that moved ({ from, to }) or were deleted (to: null).
export function FileTree({ chatId, folder, hidden, shown, active, pick, unsaved, follow, folds, setFolds, marks, tick, refresh, say }) {
  const [selected, setSelected] = useState(() => new Set(active ? [active] : []));
  const [cut, setCut] = useState(() => new Set());
  const [menu, setMenu] = useState(null); // { x, y, entry, several }; no entry for the empty space below the files
  const [naming, setNaming] = useState(null); // { entry } to rename, or { dir, isFolder } for a new one
  const [info, setInfo] = useState(null);
  const [drop, setDrop] = useState(null); // the folder a drag is over; '' for the project folder
  const [poll, setPoll] = useState(0);
  const box = useRef(null);
  const anchor = useRef(active); // where a Shift selection starts
  const reveal = useRef(active); // a row to scroll to once it is on screen
  const history = useRef([]); // what Ctrl+Z can take back, newest last

  // The file on the tab you are on is selected, with the folders around it opened.
  useEffect(() => {
    if (!active) return setSelected(new Set());
    setSelected(new Set([active]));
    anchor.current = active;
    reveal.current = active;
    const around = active.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'));
    if (around.length) setFolds((f) => new Set([...f, ...around]));
  }, [active]);

  // Looks for files made or removed outside Brewhouse while the list is on screen.
  useEffect(() => {
    if (!shown || hidden) return;
    const timer = setInterval(() => { if (!document.hidden) setPoll((n) => n + 1); }, api.remote ? 10000 : 3000);
    return () => clearInterval(timer);
  }, [shown, hidden]);
  // Coming back from another program: Git's marks may have changed, and so may the clipboard.
  useEffect(() => {
    if (!shown) return;
    const back = () => {
      refresh();
      if (cut.size && !api.remote) api.stillCut(chatId, [...cut]).then((r) => { if (r && !r.still) setCut(new Set()); });
    };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [shown, cut]);

  // The rows on screen, top to bottom. Only these can be acted on, so nothing hidden in a closed folder is.
  const rows = () => [...box.current.querySelectorAll('button.file')].map((el) => ({ el, path: el.dataset.path, dir: el.dataset.dir !== undefined, name: nameOf(el.dataset.path) }));
  const chosen = (also) => {
    const list = rows().filter((r) => selected.has(r.path) || r.path === also);
    const top = new Set(topmost(list.map((r) => r.path)));
    return list.filter((r) => top.has(r.path));
  };
  const only = (path) => { setSelected(new Set([path])); anchor.current = path; };
  const range = (to) => {
    const all = rows().map((r) => r.path);
    const a = all.indexOf(anchor.current);
    const b = all.indexOf(to);
    if (a < 0) return only(to);
    setSelected(new Set(all.slice(Math.min(a, b), Math.max(a, b) + 1)));
  };
  const toggle = (path) => setFolds((f) => { const next = new Set(f); if (!next.delete(path)) next.add(path); return next; });
  const open = (event, e) => { if (e.dir) toggle(e.path); else if (!viewed(event, folder, e.path)) pick(e.path); };
  const press = (event, e) => {
    if (event.shiftKey) return range(e.path);
    if (event.ctrlKey || event.metaKey) {
      anchor.current = e.path;
      return setSelected((now) => { const next = new Set(now); if (!next.delete(e.path)) next.add(e.path); return next; });
    }
    only(e.path);
    // detail is 0 when the row was pressed with Enter or Space.
    if (e.dir || event.detail === 0) open(event, e);
  };
  const show = (el, path) => {
    if (!el || reveal.current !== path || el.offsetParent === null) return;
    reveal.current = null;
    el.scrollIntoView({ block: 'nearest' });
  };

  // ---- what the menu and the keyboard do
  const act = async (call, done) => {
    say('');
    const r = await call;
    if (r?.error) return say(r.error);
    done?.(r);
  };
  const moved = (moves) => {
    if (!moves.length) return;
    follow(moves);
    setCut(new Set());
    setSelected(new Set(moves.filter((m) => m.to !== null).map((m) => m.to)));
  };
  // A window or a removed row can leave the keyboard nowhere, so it is put back on the list.
  const refocus = () => setTimeout(() => {
    if (document.activeElement === document.body) (box.current.querySelector('button.file.on') ?? box.current).focus({ preventScroll: true });
  }, 100);
  const record = (step) => { history.current = [...history.current.slice(-49), step]; };
  // Steps: { label } and one of moves (move back), restore (from the Recycle Bin) or remove (what was made).
  const undo = async () => {
    const step = history.current.pop();
    if (!step) return say('There is nothing to undo.');
    if (step.remove) {
      const lost = unsaved().filter((path) => step.remove.some((made) => path === made || path.startsWith(`${made}/`)));
      const detail = `${step.remove.join(', ')} will go to the Recycle Bin.${lost.length ? ` Unsaved changes in ${lost.join(', ')} will be lost.` : ''}`;
      if (!(await confirmHere(`Undo ${step.label}?`, detail, 'Undo'))) { history.current.push(step); return refocus(); }
    }
    say('');
    const r = await (step.moves ? api.moveBack(chatId, step.moves) : step.restore ? api.restoreEntries(chatId, step.restore, step.since) : api.deleteEntries(chatId, step.remove));
    if (r.error || r.problem) say(r.error ?? r.problem);
    else say(`Undid the ${step.label}`);
    if (r.moved) moved(r.moved);
    if (r.deleted) moved(r.deleted.map((path) => ({ from: path, to: null })));
    if (step.restore && !r.error) setSelected(new Set(step.restore));
    refresh();
    refocus();
  };
  const expand = (dir) => { if (dir) setFolds((f) => new Set(f).add(dir)); };
  const paste = (dir) => act(api.pasteEntries(chatId, dir), (r) => {
    moved(r.moved);
    if (r.moved.length) record({ label: 'move', moves: r.moved });
    else if (r.made.length) record({ label: 'paste', remove: r.made });
    refocus();
    expand(dir);
    say(r.problem ?? (r.kept.length ? `Copied. The originals of ${r.kept.join(', ')} are on another drive, so they were left there.` : r.count ? 'Pasted' : 'It is already in that folder.'));
    refresh();
  });
  const clip = (list, cutting) => {
    const what = list.length === 1 ? list[0].name : `${list.length} items`;
    act(api.copyEntries(chatId, list.map((r) => r.path), cutting), () => {
      setCut(new Set(cutting ? list.map((r) => r.path) : []));
      say(`${cutting ? 'Cut' : 'Copied'} ${what}`);
    });
  };
  const copyPaths = (list, relative) => {
    setCut(new Set()); // the clipboard now holds words, not files
    api.copy(list.map((r) => (relative ? backslashed(r.path) : `${folder}\\${backslashed(r.path)}`)).join('\r\n'));
  };
  const remove = async (list) => {
    if (!list.length) return;
    const lost = unsaved().filter((path) => list.some((r) => path === r.path || path.startsWith(`${r.path}/`)));
    const one = list.length === 1 ? list[0] : null;
    const what = one ? `${one.path}${one.dir ? ' and everything in it' : ''} goes` : `${list.length} items go`;
    const detail = `${what} to the Recycle Bin.${lost.length ? ` Unsaved changes in ${lost.join(', ')} will be lost.` : ''}`;
    if (!(await confirmHere(`Delete ${one ? one.name : `${list.length} items`}?`, detail, 'Delete'))) return;
    const since = Date.now() - 2000;
    act(api.deleteEntries(chatId, list.map((r) => r.path)), (r) => {
      if (r.deleted.length) record({ label: 'delete', restore: r.deleted, since });
      refocus();
      moved(r.deleted.map((path) => ({ from: path, to: null })));
      if (r.problem) say(r.problem);
      refresh();
    });
  };
  const move = async (paths, dir) => {
    const list = paths.filter((path) => parentOf(path) !== dir);
    if (!list.length) return;
    const what = list.length === 1 ? nameOf(list[0]) : `${list.length} items`;
    if (!(await confirmHere(`Move ${what}?`, `Into ${dir || 'the project folder'}.`, 'Move'))) return;
    act(api.moveEntries(chatId, list, dir), (r) => {
      moved(r.moved);
      if (r.moved.length) record({ label: 'move', moves: r.moved });
      refocus();
      expand(dir);
      if (r.problem) say(r.problem);
      refresh();
    });
  };
  // Returns why it could not be done, for the window that asked for the name.
  const named = async (name) => {
    const { entry, dir, isFolder } = naming;
    const r = await (entry ? api.renameEntry(chatId, entry.path, name) : api.createEntry(chatId, dir, name, isFolder));
    if (r.error) return r.error;
    if (entry) {
      moved([{ from: entry.path, to: r.path }]);
      record({ label: 'rename', moves: [{ from: entry.path, to: r.path }] });
    } else {
      record({ label: isFolder ? 'new folder' : 'new file', remove: [r.path] });
      expand(dir);
      only(r.path);
      reveal.current = r.path;
      if (!isFolder) pick(r.path);
    }
    refresh();
    refocus();
    return '';
  };

  const menuItems = ({ entry, several }) => {
    const fresh = (dir) => [['New file…', () => setNaming({ dir, isFolder: false })], ['New folder…', () => setNaming({ dir, isFolder: true })]];
    const last = history.current.at(-1);
    const back = last ? [[`Undo ${last.label}`, undo]] : [];
    if (!entry) return [...back, ...fresh(''), null, ['Paste', () => paste('')], ['Open file location', () => api.openFolder()]];
    const into = entry.dir ? entry.path : parentOf(entry.path);
    const list = several ?? [entry];
    const paths = [[several ? 'Copy paths' : 'Copy path', () => copyPaths(list, false)], [several ? 'Copy relative paths' : 'Copy relative path', () => copyPaths(list, true)]];
    const clipboard = [['Cut', () => clip(list, true)], ['Copy', () => clip(list, false)], ['Paste', () => paste(into)]];
    if (api.remote) return [...(several ? [] : [['Open', () => open({}, entry)], null]), ...paths];
    if (several) return [...back, ...clipboard, null, ...paths, null, ['Delete…', () => remove(list)]];
    return [
      ...back,
      ['Open', () => open({}, entry)],
      ...(!entry.dir && /\.html?$/i.test(entry.name) ? [['Open in preview', () => openedHere({}, { file: `${folder}\\${entry.path.replace(/\//g, '\\')}` })]] : []),
      ...(entry.dir ? [] : [['Open with…', () => act(api.openEntryWith(chatId, entry.path))]]),
      ['Open file location', () => act(api.revealEntry(chatId, entry.path))],
      null,
      ...fresh(into),
      null,
      ...clipboard,
      null,
      ...paths,
      null,
      ['Rename…', () => setNaming({ entry })],
      ['Delete…', () => remove(list)],
      null,
      ['Properties', () => act(api.entryInfo(chatId, entry.path), setInfo)],
    ];
  };
  const openMenu = (event, entry) => {
    event.preventDefault();
    event.stopPropagation();
    if (!entry && api.remote) return;
    let several = null;
    if (entry && selected.has(entry.path)) { const list = chosen(); if (list.length > 1) several = list; }
    else if (entry) only(entry.path);
    setMenu({ x: event.clientX, y: event.clientY, entry, several });
  };

  const keys = (event) => {
    const row = event.target.closest?.('button.file');
    if (event.altKey) return;
    // With the keyboard on the list but on no row, only Undo and Paste make sense.
    if (!row) {
      if (api.remote || !(event.ctrlKey || event.metaKey) || event.shiftKey) return;
      const k = event.key.toLowerCase();
      if (k !== 'z' && k !== 'v') return;
      event.preventDefault();
      return k === 'z' ? undo() : paste('');
    }
    const all = rows();
    const at = all.findIndex((r) => r.el === row);
    const here = all[at];
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const go = (next) => {
      if (!next) return;
      next.el.focus();
      if (event.shiftKey) range(next.path); else only(next.path);
    };
    const list = () => (selected.has(here.path) ? chosen() : [here]);
    let did = null;
    if (!ctrl && key === 'ArrowDown') did = () => go(all[at + 1]);
    else if (!ctrl && key === 'ArrowUp') did = () => go(all[at - 1]);
    else if (!ctrl && key === 'ArrowRight') did = () => { if (here.dir && !folds.has(here.path)) toggle(here.path); else if (here.dir) go(all[at + 1]); };
    else if (!ctrl && key === 'ArrowLeft') did = () => { if (here.dir && folds.has(here.path)) toggle(here.path); else go(all.find((r) => r.path === parentOf(here.path))); };
    else if (api.remote) return;
    else if (!ctrl && key === 'F2') did = () => setNaming({ entry: here });
    else if (!ctrl && key === 'Delete') did = () => remove(list());
    else if (ctrl && !event.shiftKey && (key === 'c' || key === 'x')) did = () => clip(list(), key === 'x');
    else if (ctrl && !event.shiftKey && key === 'z') did = undo;
    else if (ctrl && !event.shiftKey && key === 'v') did = () => paste(here.dir ? here.path : parentOf(here.path));
    if (!did) return;
    event.preventDefault();
    did();
  };

  // ---- dragging rows onto folders
  const lift = (event, e) => {
    if (!selected.has(e.path)) only(e.path);
    const paths = selected.has(e.path) ? chosen().map((r) => r.path) : [e.path];
    event.dataTransfer.setData(DRAG, JSON.stringify(paths));
    event.dataTransfer.effectAllowed = 'move';
  };
  const target = (event) => {
    const row = event.target.closest?.('button.file');
    return !row ? '' : row.dataset.dir !== undefined ? row.dataset.path : parentOf(row.dataset.path);
  };
  const over = (event) => {
    if (!event.dataTransfer.types.includes(DRAG)) return;
    event.preventDefault();
    setDrop(target(event));
  };
  const dropped = (event) => {
    if (!event.dataTransfer.types.includes(DRAG)) return;
    event.preventDefault();
    setDrop(null);
    move(JSON.parse(event.dataTransfer.getData(DRAG)), target(event));
  };

  const tree = { selected, cut, drop, show, press, open, menu: openMenu, lift };
  return (
    <>
      <div className={drop === '' ? 'tree drop-root' : 'tree'} ref={box} tabIndex={-1} hidden={hidden} onKeyDown={keys} onContextMenu={(event) => openMenu(event, null)}
        onDragOver={over} onDrop={dropped} onDragEnd={() => setDrop(null)} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDrop(null); }}>
        <Folder chatId={chatId} dir="" depth={0} folds={folds} marks={marks} tick={tick} poll={poll} changed={refresh} tree={tree} />
      </div>
      {menu && <FileMenu at={menu} items={menuItems(menu)} close={() => setMenu(null)} />}
      {naming && <NameBox key={naming.entry?.path ?? `${naming.dir}:${naming.isFolder}`} entry={naming.entry} isFolder={naming.entry ? naming.entry.dir : naming.isFolder}
        where={naming.entry ? naming.entry.path : naming.dir || 'In the project folder'} save={named} close={() => setNaming(null)} />}
      {info && <Properties info={info} close={() => setInfo(null)} />}
    </>
  );
}
