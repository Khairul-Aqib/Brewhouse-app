// Shown in the installed app once a new version has downloaded. "Later" hides it until the next version or the next
// start. Closing Brewhouse does not install it.
import { useEffect, useState } from 'react';
import { Character } from './characters.jsx';

const api = window.relaydesk;

const MB = (bytes) => Math.round(bytes / 1048576);
function ago(at) {
  const minutes = Math.floor((Date.now() - at) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
}

// The Updates tab of the profile.
export function Updates() {
  const [u, setU] = useState(null);
  useEffect(() => {
    let gone = false;
    const look = () => api.updateStatus().then((found) => { if (!gone) setU(found); }, () => {});
    look();
    const timer = setInterval(look, 700);
    return () => { gone = true; clearInterval(timer); };
  }, []);
  if (!u) return null;
  const check = () => { api.updateCheck(); setU({ ...u, state: 'checking' }); };
  const here = `Brewhouse ${u.version}`;
  const shown = {
    source: ['idle', here, 'Running from source'],
    idle: ['idle', here, 'Not checked yet', <button onClick={check}>Check for updates</button>],
    current: ['idle', here, `You’re up to date · Last checked ${ago(u.checkedAt)}`, <button onClick={check}>Check for updates</button>],
    checking: ['working', here, 'Checking for updates…', <button disabled>Checking…</button>],
    downloading: ['working', `Downloading Brewhouse ${u.next}`, u.total ? `${u.percent}% · ${MB(u.transferred)} of ${MB(u.total)} MB` : 'Starting…'],
    ready: ['idle', `Brewhouse ${u.next} is ready`, `You’re on ${u.version}. Restart to use the new version.`, <button className="primary" onClick={() => api.updateRestart()}>Restart now</button>],
    error: ['waiting', here, 'Couldn’t check for updates. Check your connection.', <button onClick={check}>Try again</button>],
  }[u.state];
  if (!shown) return null;
  const [mood, title, sub, button] = shown;
  return (
    <>
      <section className="update-card">
        <Character who="claude" mood={mood} />
        <div className="update-words" role="status">
          <b>{title}</b>
          <small>{sub}</small>
          {u.state === 'downloading' && <div className="update-track"><i style={{ width: `${u.percent}%` }} /></div>}
        </div>
        {button}
      </section>
      {u.state !== 'source' && <p className="muted update-how">Brewhouse also checks by itself when it opens and every 4 hours.</p>}
      <p className="update-how"><button className="link" onClick={() => api.updateNotes()}>What’s new in this version ↗</button></p>
    </>
  );
}

export function UpdateReady() {
  const [version, setVersion] = useState('');
  const [later, setLater] = useState('');
  useEffect(() => {
    if (api.remote) return; // a browser on another computer has nothing to restart
    const look = () => api.updateReady().then(setVersion, () => {});
    look();
    const timer = setInterval(look, 10000);
    return () => clearInterval(timer);
  }, []);
  const shown = Boolean(version) && version !== later;
  useEffect(() => {
    if (!shown) return;
    // A web page in the browser panel is drawn over the window, so it holds still while this is up.
    window.dispatchEvent(new CustomEvent('music-panel', { detail: true }));
    return () => window.dispatchEvent(new CustomEvent('music-panel', { detail: false }));
  }, [shown]);
  if (!shown) return null;
  return (
    <aside className="update-pop" role="status" aria-label="Update ready">
      <div className="update-top">
        <Character who="claude" />
        <div>
          <b>A fresh brew is ready</b>
          <p>Brewhouse {version} has downloaded. Restart to use it.</p>
        </div>
      </div>
      <div className="update-acts">
        <button type="button" onClick={() => setLater(version)}>Later</button>
        <button type="button" className="go" onClick={() => api.updateRestart()}>Restart now</button>
      </div>
    </aside>
  );
}
