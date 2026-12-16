// The page for choosing a project, shown when none is open.
import { useState } from 'react';
import { Character } from './characters.jsx';
import { ProjectBadge } from './sidebar.jsx';
import { NAME } from './labels.js';

const api = window.relaydesk;

// Choose or remove a project's picture. Shown on the tile and in the sidebar.
function PictureButton({ project }) {
  const [menu, setMenu] = useState(false);
  if (!project) return null;
  const choose = () => { setMenu(false); api.chooseProjectPicture(project.id); };
  return (
    <span className="picture-edit">
      <button type="button" title="Change picture" aria-label={`Change picture for ${project.name}`}
        onClick={(e) => { e.stopPropagation(); project.picture ? setMenu(!menu) : choose(); }}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="15" rx="3" /><circle cx="9" cy="11" r="2" /><path d="M21 17l-5-5-9 8" /></svg>
      </button>
      {menu && (
        <div className="menu" onMouseLeave={() => setMenu(false)}>
          <button onClick={choose}>Choose picture…</button>
          <button onClick={() => { setMenu(false); api.removeProjectPicture(project.id); }}>Use letter instead</button>
        </div>
      )}
    </span>
  );
}

// "Today", "Yesterday" or a date.
function day(at) {
  if (!at) return '';
  const date = new Date(at);
  const ago = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400000);
  return ago === 0 ? 'Today' : ago === 1 ? 'Yesterday' : date.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function ProjectPicker({ s }) {
  const projects = s.projects ?? [];
  const latest = projects.find((p) => !p.missing && p.chatCount > 0);
  const count = (n) => `${n} ${n === 1 ? 'chat' : 'chats'}`;
  return (
    <div className="picker">
      <div className="home">
        <div className="home-top">
          <Character who="app" />
          <div className="grow"><h1>Brewhouse</h1><p>Pull up a chair. Something good is brewing.</p></div>
          <button onClick={api.quickChat}>☕ Quick chat</button>
          <button className="primary" onClick={api.chooseFolder}>Open folder</button>
        </div>
        {s.damagedLocks && <div className="banner bad">A lock record is damaged, so sending is blocked: {s.damagedLocks.join(', ')}</div>}
        {s.error && <div className="banner bad">{s.error}</div>}
        {latest && (
          <button type="button" className="resume" autoFocus onClick={() => api.openProject(latest.id)}>
            <Character who={latest.lastAgent ?? 'app'} />
            <div className="grow">
              <small>Continue where you left off</small>
              <h2>{latest.name}</h2>
              <small>{[latest.lastTitle, NAME[latest.lastAgent], day(latest.updatedAt)].filter(Boolean).join(' · ')}</small>
            </div>
            <span className="go" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg></span>
          </button>
        )}
        <h3>{projects.length ? 'All projects' : 'A project is a folder. Open one to start.'}</h3>
        <div className="tiles">
          {projects.map((p) => (
            <div key={p.id} className="tile-wrap">
              <button className="tile" title={p.folder} onClick={() => api.openProject(p.id)} disabled={p.missing}>
                <ProjectBadge project={p} name={p.name} />
                <b>{p.name}</b>
                <span className="where">{p.folder}</span>
                <span className="meta"><span>{p.missing ? 'Folder not found' : count(p.chatCount)}</span><span>{day(p.updatedAt)}</span></span>
              </button>
              <PictureButton project={p} />
            </div>
          ))}
          <button className="tile add" onClick={api.chooseFolder}>+ Open another folder</button>
        </div>
      </div>
    </div>
  );
}
