import { here } from './here.js';
import { userPicture, useTheme } from './theme.js';
// Every project as its picture, down the far left. Drag to reorder; drop one onto another to group them.
// A dot says which one is working or waiting for you.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { arrange, moveRail, ungroup } from '../core/rail.js';
import { AI, STATUS } from './labels.js';
import { ProjectBadge } from './sidebar.jsx';
import { carryProject } from './railDrag.js';

const api = window.relaydesk;
const URGENT = ['needs', 'failed', 'working', 'done'];
const newId = () => `g${crypto.randomUUID()}`;
const CLOSED = { height: '42px', paddingTop: '0px', paddingBottom: '0px', overflow: 'hidden' }; // a group folded to its one button
const RING = 'brewhouse-rail-ring';
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The first click opens at once. Clicks that follow within the pause are not all opened one after the other:
// only the last of them is, when the pause is over. Opening a project is a lot of work for the app and the window.
const PAUSE = 150;
let pausing = false;
let waiting = null;
function openProject(id) {
  if (pausing) { waiting = id; return; }
  api.openProject(id);
  pausing = true;
  setTimeout(() => {
    pausing = false;
    const next = waiting;
    waiting = null;
    if (next) openProject(next);
  }, PAUSE);
}

// The right-click menu: the same moves without dragging.
function RailMenu({ menu, items, save, close, project, remove }) {
  const group = items.find((item) => item.id === menu.id);
  const [name, setName] = useState(group?.name ?? '');
  const box = useRef(null);
  useEffect(() => {
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.current.contains(e.target)) close(); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', away);
    box.current.querySelector('input, button')?.focus();
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', away); };
  }, []);
  const parent = items.find((item) => item.projects?.includes(menu.id));
  const beside = parent ? parent.projects : items.map((item) => item.id ?? item);
  const at = beside.indexOf(menu.id);
  const run = (next) => () => { save(next()); close(); };
  const rename = () => save(items.map((item) => (item.id === menu.id ? { ...item, name } : item)));
  return (
    <div className="menu rail-menu" ref={box} style={{ left: menu.x, top: Math.min(menu.y, window.innerHeight - 240) }}>
      {group && <input aria-label="Group name" placeholder="Group name" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} onBlur={rename}
        onKeyDown={(e) => { if (e.key === 'Enter') { rename(); close(); } }} />}
      <button disabled={at <= 0} onClick={run(() => moveRail(items, menu.id, beside[at - 1], 'before'))}>Move up</button>
      <button disabled={at < 0 || at >= beside.length - 1} onClick={run(() => moveRail(items, menu.id, beside[at + 1], 'after'))}>Move down</button>
      {group && <button onClick={run(() => ungroup(items, menu.id))}>Ungroup</button>}
      {!group && parent && <button onClick={run(() => moveRail(items, menu.id, parent.id, 'after'))}>Remove from group</button>}
      {!group && !parent && <button onClick={run(() => items.map((item) => (item === menu.id ? { id: newId(), name: '', open: true, projects: [item] } : item)))}>Put in a new group</button>}
      {project && !api.remote && <>
        <hr />
        <button className="danger-item" disabled={project.status === 'working' || project.status === 'needs'}
          title={project.status === 'working' || project.status === 'needs' ? 'An AI is still working in this project' : undefined}
          onClick={() => { remove(project); close(); }}>Delete project…</button>
      </>}
    </div>
  );
}

// Asks before a project is taken out of Brewhouse. Its chats only go too if the box is ticked.
function DeleteProject({ project, close }) {
  const [chats, setChats] = useState(false);
  const cancel = useRef(null);
  useEffect(() => {
    cancel.current.focus();
    const key = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  const n = project.chatCount;
  return createPortal(
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog delete-project" role="dialog" aria-modal="true" aria-label={`Delete ${project.name}?`}>
        <h2>Delete {project.name}?</h2>
        <p>It will be removed from Brewhouse. The folder and files on your PC are not touched.</p>
        {n > 0 && (
          <label className={chats ? 'delete-chats on' : 'delete-chats'}>
            <input type="checkbox" checked={chats} onChange={(e) => setChats(e.target.checked)} />
            <span>Also delete its {n === 1 ? 'chat' : `${n} chats`}
              <small>{chats ? "This can't be undone" : `Left off, ${n === 1 ? 'it comes' : 'they come'} back if you open the folder again`}</small></span>
          </label>
        )}
        <div className="delete-buttons">
          <button type="button" ref={cancel} onClick={close}>Cancel</button>
          <button type="button" className="go" onClick={() => { close(); api.removeProject(project.id, chats); }}>{chats ? 'Delete project and chats' : 'Delete project'}</button>
        </div>
      </div>
    </div>, document.body);
}

export function Projects({ s, agent, openProfile, toggleChats, music }) {
  const account = s.accounts?.[agent]?.find((a) => a.id === s.chosen?.[agent]);
  const who = account ? `Your profile · ${account.name} · ${AI[agent]} · ${account.label}` : 'Your profile';
  const here = s.folder?.toLowerCase();
  const [menu, setMenu] = useState(null);
  const [removing, setRemoving] = useState(null);
  const drag = useRef(null);
  useEffect(() => () => drag.current?.(), []);
  // New projects follow the arranged ones, by name.
  const byName = [...(s.projects ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const found = new Map(byName.map((p) => [p.id, p]));
  const items = arrange(s.rail, byName.map((p) => p.id));
  const save = (next) => api.saveRail(next);
  // Ctrl+1 to 9 open the projects in the order down the rail, those in a group included. While the files are
  // open, the editor takes Ctrl+1 to 6 for its terminals before this hears them.
  const order = items.flatMap((item) => (typeof item === 'string' ? [item] : item.projects));
  useEffect(() => {
    const press = (e) => {
      if (e.defaultPrevented || !e.ctrlKey || e.altKey || e.shiftKey || e.repeat || !/^[1-9]$/.test(e.key)
        || e.target.closest?.('.terminal') || document.querySelector('.overlay')) return;
      const p = found.get(order[Number(e.key) - 1]);
      if (!p) return;
      e.preventDefault();
      if (!p.missing && p.folder.toLowerCase() !== here) openProject(p.id);
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  });
  const lift = (id) => (e) => {
    if (e.button !== 0) return;
    drag.current?.();
    drag.current = carryProject(e, id, (over, where) => save(moveRail(items, id, over, where, newId())));
  };
  const openMenu = (id) => (e) => { e.preventDefault(); setMenu({ id, x: e.clientX, y: e.clientY }); };

  // A group grows out of its button and folds back into it. Only a change animates, not the first drawing.
  const boxes = useRef(new Map());
  const wasOpen = useRef(new Map());
  useLayoutEffect(() => {
    const groups = items.filter((item) => typeof item !== 'string');
    for (const { id, open } of groups) {
      const box = boxes.current.get(id);
      if (!box || !wasOpen.current.has(id) || wasOpen.current.get(id) === open) continue;
      for (const running of box.getAnimations()) running.cancel();
      if (still()) continue;
      if (open) {
        box.animate([{ ...CLOSED, backgroundColor: 'transparent' }, { height: `${box.offsetHeight}px`, overflow: 'hidden' }], { duration: 220, easing: EASE });
        [...box.children].slice(1).forEach((child, i) => child.animate([{ opacity: 0, transform: 'translateY(-8px) scale(0.85)' }, { opacity: 1, transform: 'none' }],
          { duration: 200, delay: 30 + i * 30, easing: EASE, fill: 'backwards' }));
      } else box.firstElementChild.animate([{ opacity: 0.3, transform: 'scale(0.8)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: EASE });
    }
    wasOpen.current = new Map(groups.map((g) => [g.id, g.open]));
  });
  // The white ring is its own element, so it slides from the old project to the new one instead of jumping.
  // It starts from where it is drawn right now, so a second click mid-slide carries on smoothly.
  // Opening a project can draw once with none selected. The ring waits where it was instead of hiding at once,
  // so it still slides from the old project.
  const ring = useRef(null);
  const hiding = useRef(0);
  useEffect(() => () => clearTimeout(hiding.current), []);
  useLayoutEffect(() => {
    const el = ring.current;
    const target = el?.parentElement.querySelector('button.project.on');
    if (!el) return;
    clearTimeout(hiding.current);
    if (!target) { hiding.current = setTimeout(() => { el.style.opacity = '0'; }, 400); return; }
    const left = target.offsetLeft, top = target.offsetTop;
    // Every other draw leaves the ring alone: starting over would cancel a slide that is only just under way.
    if (el.style.opacity === '1' && el.style.left === `${left}px` && el.style.top === `${top}px`) return;
    // Where the ring was drawn is kept for a moment outside this component too, so that the slide still
    // happens if the rail is drawn afresh as the project opens.
    const shown = el.style.opacity === '1';
    const from = shown ? el.getBoundingClientRect() : null;
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(RING)); } catch { /* none kept */ }
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.opacity = '1';
    try { sessionStorage.setItem(RING, JSON.stringify({ left, top, at: Date.now() })); } catch { /* not kept */ }
    for (const running of el.getAnimations()) running.cancel();
    let dx = 0, dy = 0;
    if (from) {
      const to = el.getBoundingClientRect();
      dx = from.left - to.left; dy = from.top - to.top;
    } else if (saved && Date.now() - saved.at < 3000) { dx = saved.left - left; dy = saved.top - top; }
    if ((dx || dy) && !still()) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 260, easing: EASE });
  });
  // Closing folds first and then saves, as the projects inside are gone once it is saved.
  const toggle = async (g) => {
    const box = boxes.current.get(g.id);
    if (g.open && box && !still()) {
      const folding = box.animate([{ height: `${box.offsetHeight}px`, overflow: 'hidden' }, { ...CLOSED, backgroundColor: 'transparent' }], { duration: 180, easing: EASE, fill: 'forwards' });
      // A window that is out of sight draws no frames, so the save does not wait for the end for ever.
      await Promise.race([folding.finished.catch(() => {}), new Promise((done) => setTimeout(done, 250))]);
    }
    save(items.map((item) => (item.id === g.id ? { ...g, open: !g.open } : item)));
  };

  const project = (id, inGroup) => {
    const p = found.get(id);
    const on = p.folder.toLowerCase() === here;
    const n = order.indexOf(id) + 1; // its Ctrl number
    const title = [p.name, p.missing ? 'Folder not found' : STATUS[p.status], n <= 9 && `Ctrl+${n}`].filter(Boolean).join(' · ');
    return (
      <button key={p.id} data-rail={p.id} data-grouped={inGroup || undefined} className={on ? 'project on' : 'project'} title={title} aria-label={title} aria-current={on || undefined}
        aria-disabled={p.missing || undefined} onPointerDown={lift(p.id)} onContextMenu={openMenu(p.id)} onClick={() => { if (!p.missing) (on ? toggleChats() : openProject(p.id)); }}>
        <ProjectBadge project={p} name={p.name} />
        {p.status && <i className={`project-dot ${p.status}`} />}
      </button>
    );
  };

  const group = (g) => {
    const inside = g.projects.map((id) => found.get(id));
    const status = URGENT.find((x) => inside.some((p) => p.status === x));
    const on = !g.open && inside.some((p) => p.folder.toLowerCase() === here);
    const title = `${g.name || inside.map((p) => p.name).join(', ')} · ${g.open ? 'Close' : 'Open'} group`;
    return (
      <div key={g.id} className={g.open ? 'rail-group open' : 'rail-group'} ref={(box) => { if (box) boxes.current.set(g.id, box); }}>
        <button data-rail={g.id} data-group className={on ? 'project folder on' : 'project folder'} title={title} aria-label={title} aria-expanded={g.open}
          onPointerDown={lift(g.id)} onContextMenu={openMenu(g.id)} onClick={() => toggle(g)}>
          {g.open
            ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
            : <span className="minis">{inside.slice(0, 4).map((p) => <ProjectBadge key={p.id} project={p} name={p.name} />)}</span>}
          {!g.open && status && <i className={`project-dot ${status}`} />}
        </button>
        {g.open && g.projects.map((id) => project(id, true))}
      </div>
    );
  };

  useTheme();
  return (
    <nav className="projects" aria-label="Projects" onClickCapture={(e) => { if (music?.open && !e.target.closest('[data-music]')) music.close(); }}>
      <div className="projects-list">
        {items.map((item) => (typeof item === 'string' ? project(item) : group(item)))}
        <i className="rail-ring" ref={ring} aria-hidden="true" />
      </div>
      {menu && <RailMenu key={menu.id} menu={menu} items={items} save={save} close={() => setMenu(null)} project={found.get(menu.id)} remove={setRemoving} />}
      {removing && <DeleteProject project={removing} close={() => setRemoving(null)} />}
      <button className="project add" title="Open folder (Ctrl+O)" aria-label="Open folder" onClick={api.chooseFolder}>+</button>
      <button className="project add" title="Quick chat (Ctrl+Q)" aria-label="Quick chat" onClick={api.quickChat}>☕</button>
      {music && here && <button data-music className={music.open ? 'project add music-tile on' : 'project add music-tile'} title="Music · Ctrl+M" aria-label="Music" aria-pressed={music.open} onClick={music.toggle}>♫</button>}
      <button className="project me" title={who} aria-label={who} onClick={openProfile}><img src={userPicture()} alt="" /></button>
    </nav>
  );
}
