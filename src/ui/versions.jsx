// While working on another computer: the Brewhouse version there, and the one on the computer you are sitting at.
import { useEffect, useState } from 'react';
import { Character } from './characters.jsx';

const api = window.relaydesk;
const host = window.brewhouseHost;

function Icon({ label }) {
  return (
    <svg viewBox="0 0 24 22" width="16" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      {/laptop/i.test(label) ? <><rect x="4" y="3" width="16" height="12" rx="2" /><path d="M2 19h20" /></> : <><rect x="2" y="2" width="20" height="14" rx="2.5" /><path d="M8 20h8M12 16v4" /></>}
    </svg>
  );
}
function Card({ label, role, mood = 'idle', title, sub, button }) {
  return (
    <>
      <h4 className="version-of"><Icon label={label} />{label} · {role}</h4>
      <section className="update-card">
        <Character who="claude" mood={mood} />
        <div className="update-words" role="status"><b>{title}</b><small>{sub}</small></div>
        {button}
      </section>
    </>
  );
}

function thereCard(u) {
  if (!u) return { title: 'Brewhouse', sub: 'Asking for its version…' };
  const title = `Brewhouse ${u.version}`;
  if (u.state === 'source') return { title, sub: 'Running from your project folder' };
  if (u.state === 'ready') return { title, mood: 'waiting', sub: `${u.next} has downloaded. Press Restart now on that computer to install it.` };
  if (u.state === 'downloading') return { title, mood: 'working', sub: `Downloading ${u.next} · ${u.percent}%` };
  return { title, sub: u.state === 'current' ? 'Up to date' : 'Installed' };
}
function hereCard(u) {
  if (u === 'old') return { title: 'Brewhouse', sub: 'Update Brewhouse on this computer to see its version here.' };
  if (!u) return { title: 'Brewhouse', sub: 'Asking for its version…' };
  const title = `Brewhouse ${u.version}`;
  const check = (label) => <button type="button" onClick={() => host.updates.check()}>{label}</button>;
  return {
    source: { title, sub: 'Running from your project folder' },
    idle: { title, sub: 'Not checked yet', button: check('Check for updates') },
    current: { title, sub: 'You’re up to date', button: check('Check for updates') },
    checking: { title, mood: 'working', sub: 'Checking for updates…', button: <button type="button" disabled>Checking…</button> },
    downloading: { title, mood: 'working', sub: `Downloading ${u.next} · ${u.percent}%` },
    ready: { title: `Brewhouse ${u.next} is ready`, mood: 'waiting', sub: `This computer is on ${u.version}`, button: <button type="button" className="primary" onClick={() => host.updates.restart()}>Restart to update</button> },
    error: { title, mood: 'waiting', sub: 'Couldn’t check for updates. Check your connection.', button: check('Try again') },
  }[u.state] ?? { title, sub: '' };
}

export function Versions() {
  const [there, setThere] = useState(null);
  const [here, setHere] = useState(host.updates ? null : 'old');
  const [names, setNames] = useState({ here: 'This computer', there: 'Laptop' });
  useEffect(() => {
    let gone = false;
    host.computers().then((list) => {
      if (!gone && list?.computers) setNames({ here: list.here, there: list.computers.find((c) => c.id === list.current)?.label ?? 'Laptop' });
    }, () => {});
    const look = () => {
      api.updateStatus().then((u) => { if (!gone && u?.version) setThere(u); }, () => {});
      host.updates?.status().then((u) => { if (!gone && u) setHere(u); }, () => {});
    };
    look();
    const timer = setInterval(look, 1500);
    return () => { gone = true; clearInterval(timer); };
  }, []);
  return (
    <div className="versions">
      <Card label={names.there} role="where your work runs" {...thereCard(there)} button={<button type="button" onClick={() => api.restart()}>Restart</button>} />
      <Card label={names.here} role="what you’re sitting at" {...hereCard(here)} />
      <p className="muted update-how">Music and the browser come from the version you’re sitting at. Everything else comes from the {names.there.toLowerCase() === 'pc' ? 'PC' : names.there.toLowerCase()}’s.</p>
    </div>
  );
}
