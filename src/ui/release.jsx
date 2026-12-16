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
      timer = setTimeout(look, status?.state === 'running' ? 800 : 2500);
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
              : <b role="status">{build.state === 'done' ? `Brewhouse ${build.version} is ready to publish` : `Stopped at ${STAGES[at][1]}`}</b>}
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
          {build.state === 'done' && (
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
