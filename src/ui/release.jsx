// The card for "npm run release": a reward card with a stamp for each step, in the chat that started it.
import { useEffect, useState } from 'react';
import { Character } from './characters.jsx';
import { Stamp } from './steps.jsx';
import { NAME } from './labels.js';
import { Markdown } from './markdown.jsx';

const api = window.relaydesk;
const STAGES = [['tests', 'Tests'], ['app', 'App'], ['installer', 'Installer'], ['check', 'Check']];
const DOING = { tests: 'Running the tests', app: 'Building the app', installer: 'Making the installer', check: 'Checking the files' };
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function useRelease(chatId) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    let timer = null, gone = false;
    const look = async () => {
      const status = await api.releaseStatus(chatId).catch(() => null);
      if (gone) return;
      setFound(status && { ...status, chatId });
      timer = setTimeout(look, status?.state === 'running' || status?.publish?.state === 'uploading' ? 500 : 1500);
    };
    look();
    return () => { gone = true; clearTimeout(timer); };
  }, [chatId]);
  return found?.chatId === chatId ? found : null;
}

// A build belongs to the turn it was started in: after your last message, in the chat that is working or has replied since.
function belongs(build, messages, busy) {
  const time = (m) => Date.parse(m?.at) || 0;
  const asked = messages.findLast((m) => m.from === 'user');
  if (!asked || (time(asked) > build.startedAt && !asked.sending)) return false;
  return busy || time(messages.at(-1)) >= build.startedAt;
}

function Copy({ text, label }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t); }, [copied]);
  return <button type="button" onClick={() => { api.copy(text); setCopied(true); }}>{copied ? 'Copied' : label}</button>;
}

const mb = (bytes) => Math.round(bytes / 1048576);

// A finished build on this computer: publish it, watch it upload, and where it went.
function Publishing({ build, chatId }) {
  const p = build.publish;
  const [notes, setNotes] = useState(null); // your edited notes; null while they are as written
  const [editing, setEditing] = useState(false);
  const [asked, setAsked] = useState(false); // pressed, and the first answer is not back yet
  const [problem, setProblem] = useState('');
  useEffect(() => { setAsked(false); }, [p.state, p.error]);
  const text = notes ?? build.notes;
  const publish = async () => {
    setAsked(true); setEditing(false); setProblem('');
    const r = await api.releasePublish(chatId, text);
    if (r?.error) { setProblem(r.error); setAsked(false); }
  };
  if (p.state === 'published') {
    return (
      <>
        <div className="release-note">Installed copies of Brewhouse will offer the update.</div>
        <div className="release-acts">
          <button type="button" onClick={() => api.releaseOpen(chatId, 'published')}>View on GitHub</button>
          <Copy text={p.download} label="Copy download link" />
          <span>v{build.version}</span>
        </div>
      </>
    );
  }
  if (p.state === 'uploading') {
    const total = p.files.reduce((n, f) => n + f.size, 0) || 1;
    const sent = p.files.reduce((n, f) => n + f.sent, 0);
    const current = p.files.find((f) => f.sent < f.size);
    return (
      <>
        <div className="release-up-bar"><i style={{ width: `${(sent / total) * 100}%` }} /></div>
        <div className="release-up">
          {p.files.map((f) => (
            <div key={f.name} className={f.sent >= f.size ? 'finished' : f === current ? 'now-up' : ''}>
              <span>{f.sent >= f.size ? '✓ ' : f === current ? '↑ ' : ''}{f.name}</span>
              <span>{f.sent >= f.size ? 'done' : f !== current ? 'waiting' : f.size > 1048576 ? `${mb(f.sent)} of ${mb(f.size)} MB` : 'uploading'}</span>
            </div>
          ))}
        </div>
        <div className="release-note">No one gets the update until all three files are up.</div>
        <div className="release-acts"><button type="button" disabled={p.finishing} onClick={() => api.releaseCancel(chatId)}>Cancel</button></div>
      </>
    );
  }
  return (
    <>
      <div className="release-notes-head"><b>Release notes</b><button type="button" onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Edit'}</button></div>
      {editing
        ? <textarea className="release-notes release-edit" autoFocus aria-label="Release notes" maxLength={20000} value={text} onChange={(e) => setNotes(e.target.value)} />
        : <div className="release-notes">{text ? <Markdown text={text} /> : 'No notes yet.'}</div>}
      <div className="release-note">Brewhouse-Setup.exe{build.size ? ` · ${mb(build.size)} MB` : ''}, plus 2 update files</div>
      {(problem || p.state === 'failed') && <pre className="release-error" role="alert">{problem || p.error}</pre>}
      <div className="release-acts">
        <button type="button" className="go" disabled={asked || !text.trim()} onClick={publish}>{!text.trim() && notes === null ? 'Writing notes…' : p.state === 'failed' ? 'Try again' : `Publish ${build.version}`}</button>
        <button type="button" onClick={() => api.releaseOpen(chatId, 'folder')}>Open folder</button>
        {p.state === 'failed' && <button type="button" onClick={() => api.releaseOpen(chatId, 'page')}>GitHub release page</button>}
        <span>v{build.version}</span>
      </div>
    </>
  );
}
const HEADLINE = { uploading: (v) => `Publishing Brewhouse ${v}…`, published: (v) => `Brewhouse ${v} is published` };

export function Release({ chatId, messages, running, busy }) {
  const build = useRelease(chatId);
  const [now, setNow] = useState(Date.now);
  const [logOpen, setLogOpen] = useState(false);
  const live = build?.state === 'running';
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [live]);
  if (!build || !belongs(build, messages, busy)) return null;

  const at = STAGES.findIndex(([key]) => key === build.stage);
  const status = (i) => (build.state === 'done' || i < at ? 'finished' : i > at ? 'empty' : live ? 'waiting' : 'failed');
  // How far along, from how long each step took last time. A step running long waits just short of full.
  const stageDone = Math.min(0.95, Math.max(0, now - build.stageAt) / 1000 / build.expected[build.stage]);
  const total = STAGES.reduce((n, [key]) => n + build.expected[key], 0);
  const before = STAGES.slice(0, at).reduce((n, [key]) => n + build.expected[key], 0);
  const passed = before + stageDone * build.expected[build.stage];
  const left = Math.round((total - passed) / 5) * 5;
  const agent = running?.agent ?? messages.findLast((m) => ['claude', 'codex', 'agy'].includes(m.from))?.from ?? 'claude';

  return (
    <div className={`line from-${agent} release-line`}>
      <Character who={agent} className="avatar" mood={live ? 'working' : build.state === 'done' ? 'idle' : 'waiting'} />
      <div className="stack">
        <div className={`msg from-${agent} release-card`}>
          <div className="who">{NAME[agent]}<span className="clock">{clock((live ? now : build.endedAt ?? build.stageAt) - build.startedAt)}</span></div>
          <div className="now">
            <Stamp status={live ? 'waiting' : build.state === 'done' ? 'finished' : 'failed'} />
            {live ? <span className="doing" role="status">Brewing Brewhouse {build.version}…</span>
              : <b role="status">{build.state === 'done' ? (HEADLINE[build.publish?.state]?.(build.version) ?? `Brewhouse ${build.version} is ready to publish`) : `Stopped at ${STAGES[at][1]}`}</b>}
            {live && <span className="release-pct">{Math.floor((passed / total) * 100)}%</span>}
          </div>
          <div className="punch">
            {STAGES.map(([key, name], i) => (
              <div key={key} className={status(i)}>
                {status(i) === 'empty'
                  ? <svg className="stamp empty" viewBox="0 0 24 24" role="img" aria-label="Not started"><circle cx="12" cy="12" r="10" /></svg>
                  : <Stamp status={status(i)} />}
                {name}
              </div>
            ))}
          </div>
          {live && (
            <>
              <div className="release-seg" aria-hidden="true">
                {STAGES.map(([key], i) => <i key={key} className={status(i)} style={i === at ? { '--f': `${stageDone * 100}%` } : undefined} />)}
              </div>
              <div className="release-note">{DOING[build.stage]} · {left > 5 ? `about ${left < 60 ? `${left}s` : `${Math.round(left / 60)} min`} left` : 'almost done'}</div>
            </>
          )}
          {build.state === 'done' && build.publish && !api.remote && <Publishing key={build.version} build={build} chatId={chatId} />}
          {build.state === 'done' && (!build.publish || api.remote) && (
            <>
              <div className="release-path"><code>{build.folder}</code><Copy text={build.folder} label="Copy path" /></div>
              <div className="release-files">
                <span>Brewhouse-Setup.exe{build.size ? ` · ${Math.round(build.size / 1048576)} MB` : ''}</span><span>Brewhouse-Setup.exe.blockmap</span><span>latest.yml</span>
              </div>
              {build.notes && (
                <>
                  <div className="release-notes-head"><b>Release notes</b><Copy text={build.notes} label="Copy notes" /></div>
                  <div className="release-notes"><Markdown text={build.notes} /></div>
                </>
              )}
              <div className="release-acts">
                <button type="button" className="go" onClick={() => api.releaseOpen(chatId, 'folder')}>Open folder</button>
                <button type="button" onClick={() => api.releaseOpen(chatId, 'page')}>GitHub release page</button>
                <span>v{build.version}</span><Copy text={`v${build.version}`} label="Copy tag" />
              </div>
            </>
          )}
          {build.state === 'failed' && (
            <>
              <pre className="release-error">{build.error}</pre>
              {logOpen && <pre className="release-log">{build.log || 'There is no log.'}</pre>}
              <div className="release-acts">
                <button type="button" aria-expanded={logOpen} onClick={() => setLogOpen(!logOpen)}>{logOpen ? 'Hide full log' : 'Show full log'}</button>
                <span>Still on {build.previous}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
