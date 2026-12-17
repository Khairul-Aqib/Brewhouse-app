// The list of chats beside the rail of projects.
import { createPortal } from 'react-dom';
import { ProjectSettings } from './projectSettings.jsx';
import { useEffect, useRef, useState } from 'react';
import { STATUS } from './labels.js';

const api = window.relaydesk;

// A menu stays wherever the pointer goes. A press outside its box, or Esc, shuts it.
function useMenu(open, setOpen) {
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !box.current.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', away);
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', away); };
  }, [open]);
  return box;
}

function ChatRow({ chat, active, busy, toChat }) {
  const [menu, setMenu] = useState(false);
  const row = useMenu(menu, setMenu);
  const [name, setName] = useState(null); // not null while renaming
  const finish = (keep) => { if (keep && name !== chat.title) api.renameChat(chat.id, name); setName(null); };
  return (
    <li className={active ? 'active' : ''} ref={row}>
      {name !== null
        ? <input autoFocus value={name} maxLength={80} aria-label="Chat name" onChange={(e) => setName(e.target.value)} onBlur={() => finish(true)}
            onKeyDown={(e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); }} />
        : <button className="open" title={chat.folder} disabled={busy && !active} onClick={() => { toChat?.(); if (!active) api.openChat(chat.id); }}>
            <span className="title">{chat.title}</span>
          </button>}
      <button className="more" aria-label={`Options for ${chat.title}`} aria-expanded={menu} onClick={() => setMenu(!menu)}>⋯</button>
      {menu && (
        <div className="menu">
          <button onClick={() => { setMenu(false); api.pinChat(chat.id, !chat.pinned); }}>{chat.pinned ? 'Unpin' : 'Pin'}</button>
          <button onClick={() => { setMenu(false); setName(chat.title); }}>Rename</button>
          <button disabled={busy} onClick={() => { setMenu(false); api.archiveChat(chat.id, !chat.archived); }}>{chat.archived ? 'Unarchive' : 'Archive'}</button>
          <button className="danger" disabled={busy} onClick={() => { setMenu(false); api.deleteChat(chat.id); }}>Delete…</button>
        </div>
      )}
    </li>
  );
}

// Your chosen picture, or the project's first letter on its colour.
export function ProjectBadge({ project, name, id }) {
  return project?.picture
    ? <span className="badge picture"><img src={project.picture} alt="" /></span>
    : <span className="badge" style={{ background: colourOf(project?.id ?? id) }}>{name[0]?.toUpperCase()}</span>;
}

// The project's name, and what it is doing if anything. Renaming changes only what Brewhouse shows.
function ProjectHeader({ s, project, folder, hide }) {
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState(null); // the name being typed
  const [menu, setMenu] = useState(false);
  const head = useMenu(menu, setMenu);
  const name = project?.name ?? folder;
  const save = () => { if (draft !== null && draft.trim() !== name) api.renameProject(project.id, draft); setDraft(null); };
  const pick = (run) => () => { setMenu(false); run(); };
  return (
    <div className="project-head" ref={head}>
      <div className="grow">
        {draft === null
          ? <b title={name}>{name}</b>
          : <input autoFocus aria-label="Project name" maxLength={60} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save}
              onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setDraft(null); }} />}
        {STATUS[project?.status] && <small className={`status ${project.status}`}>{STATUS[project.status]}</small>}
      </div>
      {project && <button title="Project options" aria-label="Project options" aria-expanded={menu} onClick={() => setMenu(!menu)}>⋯</button>}
      <button title="Hide the chat list (Ctrl+S)" aria-label="Hide the chat list" onClick={hide}>«</button>
      {menu && (
        <div className="menu">
          <button title={folder} onClick={pick(api.openFolder)}>Open in Explorer</button>
          <button onClick={pick(() => setDraft(name))}>Rename</button>
          <button onClick={pick(() => api.chooseProjectPicture(project.id))}>Choose picture…</button>
          {project.picture && <button onClick={pick(() => api.removeProjectPicture(project.id))}>Use letter instead</button>}
          <hr />
          <button onClick={pick(() => setSettings(true))}>Project settings…</button>
        </div>
      )}
      {settings && createPortal(<ProjectSettings s={s} name={name} close={() => setSettings(false)} />, document.body)}
    </div>
  );
}

// The chats of the project picked on the left.
export function Sidebar({ s, open, smooth, hide, boardOpen, toggleBoard, search, toChat }) {
  const all = (s.chats ?? []).filter((c) => !c.archived);
  const archived = (s.chats ?? []).filter((c) => c.archived);
  const groups = [['Pinned', all.filter((c) => c.pinned)], ['Recents', all.filter((c) => !c.pinned)]];
  const project = s.projects?.find((p) => p.folder.toLowerCase() === s.folder.toLowerCase());
  return (
    <aside className={[!open && 'closed', smooth && 'smooth'].filter(Boolean).join(' ') || undefined} inert={!open}>
      <ProjectHeader key={s.folder} s={s} project={project} folder={s.folder} hide={hide} />
      <button className="new-chat" title="New chat (Ctrl+N)" onClick={() => { toChat?.(); api.newChat(); }} disabled={!!s.running}><i aria-hidden="true">+</i>New chat</button>
      <button className="search-link" title="Search chats (Ctrl+F)" onClick={search}><i aria-hidden="true">⌕</i>Search</button>
      <button className={boardOpen ? 'board-link on' : 'board-link'} title="Project board (Ctrl+G)" aria-pressed={boardOpen} onClick={toggleBoard}><i aria-hidden="true">▦</i><span className="grow">Board</span>{s.board.some((c) => c.stage !== 'done') && <em>{s.board.filter((c) => c.stage !== 'done').length} open</em>}</button>
      {groups.map(([label, chats]) => chats.length > 0 && (
        <section key={label}>
          <h2>{label}</h2>
          <ul>{chats.map((c) => <ChatRow key={c.id} chat={c} active={c.id === s.chatId} busy={!!s.running} toChat={toChat} />)}</ul>
        </section>
      ))}
      {archived.length > 0 && (
        <details className="archived">
          <summary>Archived ({archived.length})</summary>
          <ul>{archived.map((c) => <ChatRow key={c.id} chat={c} active={c.id === s.chatId} busy={!!s.running} toChat={toChat} />)}</ul>
        </details>
      )}
    </aside>
  );
}

const TILE_COLOURS = ['#e3a56e', '#b5c99a', '#e59a8d', '#d9c18f', '#b9a8d6'];
// The same project always gets the same colour.
const colourOf = (id) => TILE_COLOURS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % TILE_COLOURS.length];
