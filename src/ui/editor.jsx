// The built-in editor. It takes the whole window; the chat stays as you left it underneath.
import { useEffect, useRef, useState } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { unifiedMergeView } from '@codemirror/merge';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { findBar } from './findBar.js';
import { openedHere } from './openPage.js';
import { ImageView, isImage } from './imageView.jsx';
import { FileMenu } from './fileMenu.jsx';
import { Shell } from './shell.jsx';
import { confirmHere } from './dialog.jsx';
import { FindFiles } from './findFiles.jsx';
import { folderMarks } from '../core/gitMarks.js';
import { movedPath } from '../core/movedPath.js';
import { FileTree } from './fileTree.jsx';

const api = window.relaydesk;
const isHtml = (path) => !api.remote && /\.html?$/i.test(path ?? '');
const STORE = 'editor';
// A file from outside the project is named by its full path; a project file by its path inside the project.
const isOutside = (path) => /^[A-Za-z]:\\/.test(path ?? '');
const nameOf = (path) => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
const lastTerm = new Map(); // folder -> the terminal tab you were on

function language(path) {
  const type = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (['js', 'mjs', 'cjs', 'jsx'].includes(type)) return javascript({ jsx: true });
  if (['ts', 'tsx', 'mts', 'cts'].includes(type)) return javascript({ jsx: type === 'tsx', typescript: true });
  return { css: css(), html: html(), htm: html(), json: json(), md: markdown(), py: python() }[type] ?? [];
}

// One button per change: put back what was committed. "Accept" would change nothing in the file, so there is none.
function undoOnly(type, action) {
  const button = document.createElement(type === 'reject' ? 'button' : 'span');
  if (type === 'reject') { button.type = 'button'; button.className = 'undo'; button.textContent = 'Undo this change'; button.onmousedown = action; }
  return button;
}

// A short label and colour for the kind of file, shown on its tab.
const kindOf = (path) => { const name = nameOf(path); const dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot + 1, dot + 4).toUpperCase() : '¶'; };
const KINDS = { JS: '#e5c07b', MJS: '#e5c07b', CJS: '#e5c07b', JSX: '#61afef', TS: '#61afef', TSX: '#61afef', CSS: '#c678dd', HTM: '#e2a56c', JSO: '#98c379', MD: '#9db4c8', PY: '#56b6c2' };
const kindColour = (path) => KINDS[kindOf(path)] ?? 'var(--mute)';

// Open files and unsaved text for each folder, kept so that a restart loses nothing.
const readStore = () => { try { return JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { return {}; } };
function writeStore(folder, tabs, active, docs) {
  const unsaved = Object.fromEntries(tabs.filter((p) => docs[p] && docs[p].text !== docs[p].saved).map((p) => [p, docs[p]]));
  try { localStorage.setItem(STORE, JSON.stringify({ ...readStore(), [folder]: { tabs, active, unsaved } })); } catch { /* the storage is full */ }
}

function Code({ path, doc, before, onText, line, jumped }) {
  const host = useRef(null);
  const view = useRef(null);
  const latest = useRef(onText);
  latest.current = onText;
  useEffect(() => {
    view.current = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: doc.text,
        extensions: [basicSetup, findBar, keymap.of([indentWithTab]), oneDark, language(path), EditorView.lineWrapping,
          before === null ? [] : unifiedMergeView({ original: before, mergeControls: undoOnly, gutter: true }),
          EditorView.updateListener.of((u) => { if (u.docChanged) latest.current(u.state.doc.toString()); })],
      }),
    });
    // A file that finishes loading must not take the typing away from the search box.
    if (document.activeElement?.type !== 'search') view.current.focus();
    return () => view.current.destroy();
  }, [path, before, doc.version]);
  useEffect(() => {
    if (!line) return;
    const state = view.current.state;
    const at = state.doc.line(Math.min(Math.max(1, line), state.doc.lines)).from;
    view.current.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'center' }) });
    jumped();
  }, [line, path, before, doc.version]);
  return <div className="code" ref={host} />;
}

export function Editor({ s, shown, close, name, term, setTerm, goto, gone, findAsked, findDone }) {
  const [side, setSide] = useState('files'); // or 'search'
  const [focusFind, setFocusFind] = useState(0);
  const find = () => { setSide('search'); setFocusFind(Date.now()); };
  const [jump, setJump] = useState(null); // the line to show once its file is on screen
  const kept = useRef(readStore()[s.folder]).current;
  const [tabs, setTabs] = useState(kept?.tabs ?? []);
  const [active, setActive] = useState(kept?.active ?? null);
  const [docs, setDocs] = useState(kept?.unsaved ?? {}); // path -> { text, saved, stamp, crlf, bom, version }
  const [errors, setErrors] = useState({}); // path -> why it cannot be shown
  const [stale, setStale] = useState({}); // path -> its file changed on disk while you had unsaved text
  const [folds, setFolds] = useState(() => new Set());
  const [marks, setMarks] = useState(() => ({ files: new Map(), folders: new Map(), ignored: new Set() })); // what Git says
  const [compare, setCompare] = useState(false);
  const [before, setBefore] = useState({ path: null, text: null });
  const [terms, setTerms] = useState(null); // numbers of this project's terminals; null until they are known
  const [activeTerm, setActiveTerm] = useState(() => lastTerm.get(s.folder) ?? 1);
  const [tick, setTick] = useState(0); // reloads the file list
  const [note, setNote] = useState('');
  const [about, setAbout] = useState(''); // the open picture's dimensions and size
  const [menu, setMenu] = useState(null); // a tab's right-click menu: { x, y, path }
  const now = useRef({});
  now.current = { tabs, active, docs, stale };
  const stampFor = (path) => (isOutside(path) ? api.outsideStamp(path) : api.fileStamp(s.chatId, path));
  const doc = active ? docs[active] : null;
  const dirty = (path) => Boolean(docs[path]) && docs[path].text !== docs[path].saved;
  const picture = isImage(active) && !dirty(active); // an SVG with text still unsaved from before stays as code

  useEffect(() => { writeStore(s.folder, tabs, active, docs); }, [s.folder, tabs, active, docs]);
  // The terminals keep running while you are in another project, so their tabs are asked for again.
  useEffect(() => {
    api.listShells(s.chatId).then((r) => {
      const open = Array.isArray(r) && r.length ? r : [1];
      setTerms(open);
      setActiveTerm((n) => (open.includes(n) ? n : open[0]));
    });
  }, []);
  useEffect(() => { lastTerm.set(s.folder, activeTerm); }, [s.folder, activeTerm]);

  const loading = useRef(new Set());
  const load = async (path) => {
    // Asked for twice at once, a file would be drawn twice and lose the place you were sent to.
    if (loading.current.has(path)) return undefined;
    loading.current.add(path);
    const r = await (isOutside(path) ? api.readOutside(path) : api.readFile(s.chatId, path)).finally(() => loading.current.delete(path));
    if (r.error) return setErrors((e) => ({ ...e, [path]: r.error }));
    setErrors(({ [path]: _, ...e }) => e);
    setStale(({ [path]: _, ...rest }) => rest);
    setDocs((d) => ({ ...d, [path]: { ...r, saved: r.text, version: (d[path]?.version ?? 0) + 1 } }));
    return r;
  };
  const pick = (path) => {
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setActive(path);
    setNote('');
    if (!docs[path] && !isImage(path)) load(path);
  };
  useEffect(() => { if (shown && active && !isImage(active) && !docs[active] && !errors[active]) load(active); }, [shown, active]);
  useEffect(() => { if (findAsked) { find(); findDone(); } }, [findAsked]);
  // A file pressed in the chat.
  useEffect(() => {
    if (!goto) return;
    pick(goto.path);
    setJump(goto.line ? { path: goto.path, line: goto.line } : null);
    gone();
  }, [goto?.n]);

  const shut = async (path) => {
    if (dirty(path) && !(await confirmHere('Close without saving?', `Your unsaved changes to ${path} will be lost.`, 'Close'))) return;
    const rest = tabs.filter((p) => p !== path);
    setTabs(rest);
    if (active === path) setActive(rest[Math.max(0, tabs.indexOf(path) - 1)] ?? null);
    setDocs(({ [path]: _, ...d }) => d);
    setErrors(({ [path]: _, ...e }) => e);
    setStale(({ [path]: _, ...rest2 }) => rest2);
  };

  // anyway: write over a newer version on disk. False when the text could not be saved.
  const save = async (anyway, path = now.current.active) => {
    const d = now.current.docs[path];
    if (!d || (d.text === d.saved && !anyway)) return true;
    const stamp = anyway ? await stampFor(path) : d.stamp;
    const file = { text: d.text, stamp, crlf: d.crlf, bom: d.bom };
    const r = await (isOutside(path) ? api.writeOutside(path, file) : api.writeFile(s.chatId, path, file));
    if (r.error) { setNote(r.error); return false; }
    if (r.conflict) { setStale((x) => ({ ...x, [path]: true })); return false; }
    setStale(({ [path]: _, ...x }) => x);
    setDocs((all) => ({ ...all, [path]: { ...all[path], saved: d.text, stamp: r.stamp } }));
    setNote('Saved');
    setTick((t) => t + 1);
    return true;
  };

  // The browser part loads the file from disk, so unsaved text is saved first.
  const preview = async (path) => {
    if (!(await save(false, path))) return setActive(path);
    openedHere({}, { file: `${s.folder}\\${path.replace(/\//g, '\\')}`, fresh: true });
  };

  // Follows the disk: an untouched file reloads by itself, and one with unsaved text only gets a warning.
  useEffect(() => {
    if (!shown) return;
    const check = async () => {
      const { active: path, docs: all } = now.current;
      const d = all[path];
      if (!d || (isImage(path) && d.text === d.saved)) return;
      const stamp = await stampFor(path);
      if (stamp === d.stamp) return;
      if (d.text !== d.saved || stamp === null) setStale((x) => (x[path] ? x : { ...x, [path]: true }));
      else if (now.current.docs[path]?.text === d.text) { await load(path); setTick((t) => t + 1); }
    };
    check();
    const timer = setInterval(check, 2000);
    return () => clearInterval(timer);
  }, [shown, active, s.chatId]);

  useEffect(() => {
    if (!shown) return;
    api.changedFiles(s.chatId).then(({ files = [], ignored = [] }) => setMarks({
      files: new Map(files.map((f) => [f.path, f])), folders: folderMarks(files), ignored: new Set(ignored),
    }));
  }, [shown, tick, Boolean(s.running)]);

  useEffect(() => { if (shown) setTick((t) => t + 1); }, [shown, Boolean(s.running)]);

  useEffect(() => {
    if (!compare || !active || isOutside(active)) return;
    let gone = false;
    api.committedFile(s.chatId, active).then((r) => {
      if (gone) return;
      setBefore({ path: active, text: r.text ?? null });
      setNote(r.error ?? (r.text === null || r.text === undefined ? 'There is no committed version of this file to compare with.' : ''));
    });
    return () => { gone = true; };
  }, [compare, active, tick]);

  useEffect(() => {
    if (!shown) return;
    const press = (e) => {
      // Ctrl+Tab is Show changes, wherever the cursor is.
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (doc && s.trusted && !isOutside(active)) { setNote(''); setCompare(!compare); }
        return;
      }
      // Ctrl+1 to 6 go to that terminal, opening it first if it does not exist yet. Ctrl+` hides the terminals.
      if (e.ctrlKey && !e.altKey && !e.shiftKey && /^[1-6]$/.test(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        const n = Number(e.key);
        if (!terms) return;
        if (!terms.includes(n)) setTerms([...terms, n].sort());
        setActiveTerm(n);
        setTerm(true);
        return;
      }
      const inTerminal = e.target.closest?.('.terminal');
      // The menu leaves the terminal's keys alone, so the two that leave it are handled here.
      if (inTerminal && e.ctrlKey && e.key === '`') { e.preventDefault(); e.stopPropagation(); return setTerm(false); }
      if (inTerminal && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); e.stopPropagation(); return close(); }
      if (inTerminal && e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); return find(); }
      if (inTerminal || !e.ctrlKey || e.altKey || e.shiftKey || e.key.toLowerCase() !== 's') return;
      e.preventDefault(); // otherwise Ctrl+S would hide the chat list
      save();
    };
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  });

  // A command in the terminal can add or commit files, so the marks are checked now and then.
  useEffect(() => {
    if (!shown || !term) return;
    const timer = setInterval(() => setTick((t) => t + 1), 5000);
    return () => clearInterval(timer);
  }, [shown, term]);

  const addTerm = () => {
    const next = [1, 2, 3, 4, 5, 6].find((id) => !terms.includes(id));
    if (!next) return;
    setTerms([...terms, next]);
    setActiveTerm(next);
  };
  // Ending a terminal stops whatever runs in it, such as a dev server.
  const endTerm = async (id) => {
    if (!(await confirmHere(`End terminal ${id}?`, 'Anything running in it stops.', 'End terminal'))) return;
    api.closeShell(s.chatId, id);
    const rest = terms.filter((t) => t !== id);
    if (!rest.length) { setTerms([1]); setActiveTerm(1); return setTerm(false); }
    setTerms(rest);
    if (activeTerm === id) setActiveTerm(rest[0]);
  };

  // Open tabs, unsaved text and open folders follow files that were renamed or moved, and close with deleted ones.
  const follow = (moves) => {
    const next = (path) => moves.reduce((at, m) => (at === null ? null : movedPath(at, m.from, m.to)), path);
    const keys = (all) => Object.fromEntries(Object.entries(all).map(([path, value]) => [next(path), value]).filter(([path]) => path !== null));
    const list = (all) => [...new Set(all.map(next).filter((path) => path !== null))];
    setTabs(list);
    setActive((path) => (path === null ? null : next(path) ?? list(now.current.tabs).at(-1) ?? null));
    setDocs(keys);
    setErrors(keys);
    setStale(keys);
    setFolds((all) => new Set(list([...all])));
  };

  const folderName = s.folder.split(/[\\/]/).filter(Boolean).at(-1);
  return (
    <div className="editor" hidden={!shown}>
      <aside className="files">
        <div className="files-head"><strong>{name ?? folderName}</strong><button title="Reload the list" aria-label="Reload the list" onClick={() => setTick((t) => t + 1)}>↻</button></div>
        <div className="side-pick">
          <button aria-pressed={side === 'files'} onClick={() => setSide('files')}>Files</button>
          <button aria-pressed={side === 'search'} title="Search in files (Ctrl+Shift+F)" onClick={find}>Search</button>
        </div>
        <div className="search-side" hidden={side !== 'search'}>
          <FindFiles chatId={s.chatId} asked={focusFind} open={(path, line) => { pick(path); setJump({ path, line }); }} />
        </div>
        <FileTree chatId={s.chatId} folder={s.folder} hidden={side !== 'files'} shown={shown} active={active} pick={pick}
          unsaved={() => tabs.filter(dirty)} follow={follow} folds={folds} setFolds={setFolds} marks={marks} tick={tick}
          refresh={() => setTick((t) => t + 1)} say={setNote} />
      </aside>
      <section className="editing">
        <div className="tabs">
          <button className="switch" title="Back to the chat (Ctrl+Shift+E)" onClick={close}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" /></svg>Chat
          </button>
          <span className="divide" aria-hidden="true" />
          {s.approval ? <button className="needs" onClick={close}>An AI needs your answer</button> : s.running ? <span className="muted">An AI is working…</span> : null}
          <div className="open-files">
            {tabs.map((path) => {
              const git = marks.files.get(path);
              return (
                <span key={path} onContextMenu={isHtml(path) ? (e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, path }); } : undefined} data-git={git?.mark} className={`tab${path === active ? ' on' : ''}${dirty(path) ? ' unsaved' : ''}`}>
                  <button title={git ? `${path}\n${git.note}` : path} onClick={() => { setActive(path); setNote(''); }}><i className="kind" aria-hidden="true" style={{ color: kindColour(path) }}>{kindOf(path)}</i><span className="name">{nameOf(path)}</span>{isOutside(path) && <span className="outside">Outside project</span>}{git && <em>{git.mark}</em>}</button>
                  <button className="shut" title={dirty(path) ? 'Not saved. Close' : 'Close'} aria-label={`Close ${path}`} onClick={() => shut(path)}><span className="x">✕</span><span className="mark">●</span></button>
                </span>
              );
            })}
          </div>
          {isHtml(active) && !errors[active] && (
            <button className="preview-icon" aria-label="Open in preview" title={dirty(active) ? 'Save and open in preview' : 'Open in preview'} onClick={() => preview(active)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></svg>
            </button>
          )}
          <button className="term-icon" aria-pressed={term} aria-label="Terminal" title="Terminal (Ctrl+1 to 6 open one, Ctrl+` hides)" onClick={() => setTerm(!term)}>&gt;_</button>
          {!picture && <>{!isOutside(active) && <button aria-pressed={compare} disabled={!doc || !s.trusted} title={s.trusted ? 'Show what changed since the last commit (Ctrl+Tab)' : 'Trust this folder first'} onClick={() => { setNote(''); setCompare(!compare); }}>{compare ? 'Hide changes' : 'Show changes'}</button>}
          <button className="primary" disabled={!active || !dirty(active)} title="Save (Ctrl+S)" onClick={() => save()}>Save</button></>}
        </div>
        {isOutside(active) && (
          <div className="outside-bar"><span>{active}</span><button onClick={() => api.revealOutside(active).catch(() => setNote('That file is no longer there.'))}>Show in File Explorer</button></div>
        )}
        {stale[active] && (
          <div className="banner bad">
            <span>This file changed on disk while you were editing it.</span>
            <button onClick={async () => { if (await confirmHere('Load the new version?', 'Your unsaved changes to this file will be lost.', 'Load it')) load(active); }}>Load the new version</button>
            <button onClick={() => save(true)}>Save mine over it</button>
          </div>
        )}
        {!active ? <p className="empty muted">Pick a file on the left.</p>
          : picture ? <ImageView key={active} chatId={s.chatId} folder={s.folder} path={active} shown={shown} about={setAbout} />
          : errors[active] ? <p className="empty muted">{errors[active]}</p>
          : doc && <Code key={active} path={active} doc={doc} before={compare && before.path === active ? before.text : null}
              line={jump?.path === active ? jump.line : null} jumped={() => setJump(null)}
              onText={(text) => { setNote(''); setDocs((d) => ({ ...d, [active]: { ...d[active], text } })); }} />}
        {shown && term && terms && <Shell chatId={s.chatId} terms={terms} active={activeTerm} setActive={setActiveTerm} add={addTerm} end={endTerm} close={() => setTerm(false)} />}
        <div className="status"><span>{note || active || ''}</span><span>{picture ? about : doc ? (dirty(active) ? 'Not saved · Ctrl+S' : 'Ctrl+F finds in the file') : ''}</span></div>
      </section>
      {menu && <FileMenu at={menu} items={[['Open in preview', () => preview(menu.path)]]} close={() => setMenu(null)} />}
    </div>
  );
}
