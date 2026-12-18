// The right-hand panel: one line for each thing, opened with a click. Hidden, it becomes a slim rail of icons.
import { resetText } from '../core/limits.js';
import { useEffect, useState } from 'react';
import { Character } from './characters.jsx';
import { CacheCard, cacheState, minutes } from './cache.jsx';
import { Totals } from './changes.jsx';
import { RepoCard, useRepo } from './github.jsx';
import { AGENTS, NAME as NAMES, cap, modelLabel } from './labels.js';

const span = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const count = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const known = (n) => typeof n === 'number';
const HIGH = 80; // a limit this full is shown without being asked for

function Meter({ label, percent, resets }) {
  const when = resetText(resets);
  return (
    <div className="meter">
      <div><span>{label}</span><b>{known(percent) ? `${Math.round(percent)}%` : '–'}</b></div>
      <progress className={known(percent) && percent >= 60 ? 'high' : ''} max="100" value={known(percent) ? percent : 0} aria-label={label} />
      {when && <small>{when}</small>}
    </div>
  );
}

const STATUS = { working: 'Working', waiting: 'Needs you', done: 'Done', failed: 'Failed', stopped: 'Stopped', background: 'Started in background', unknown: 'Result unknown', resting: 'Resting' };
const MOOD = { working: 'working', waiting: 'waiting' };

// Model, tokens and cost, as far as each is known.
const figures = (model, tokens, cost) => [modelLabel(model?.replace(/^claude-/, '')), tokens ? `${count(tokens)} tokens` : null, known(cost) ? `$${cost.toFixed(2)}` : null].filter(Boolean).join(' · ');

// One piece of work: a short line, and the rest when clicked. There is no real percentage, so a running bar moves.
function Task({ task, name, status, took, detail, extra }) {
  const [open, setOpen] = useState(false);
  const resting = status === 'resting';
  const live = status === 'working' || status === 'waiting';
  const line = resting ? 'Resting' : live && task.now ? task.now : task.title;
  return (
    <button className={`task ${status}`} aria-expanded={resting ? undefined : open} onClick={() => setOpen(!open && !resting)}>
      <span className="task-top">
        <Character who={task.who} mood={MOOD[status] ?? 'idle'} />
        <span className="grow"><b>{name}</b><span className="what">{cap(line)}</span></span>
        <i className="dot" aria-hidden="true" />
      </span>
      {live && <i className="bar" aria-hidden="true" />}
      {!resting && <small>{[STATUS[status], took, cap(task.from)].filter(Boolean).join(' · ')}</small>}
      {open && !resting && (
        <span className="task-more">
          {line !== task.title && <span>{cap(task.title)}</span>}
          {detail && <small>{detail}</small>}
          {extra && <small>{extra}</small>}
        </span>
      )}
    </button>
  );
}

// A row that shows one fact and opens to show the rest.
function Fold({ icon, label, summary, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={open ? 'fold open' : 'fold'}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}><span className="fold-icon">{icon}</span><b>{label}</b><span className="fold-sum">{summary}</span></button>
      {open && <div className="fold-body">{children}</div>}
    </div>
  );
}

export function Panel({ s, open, smooth, toggle, showChanges, showReplay, showFiles, openGitHub }) {
  const repo = useRepo(s);
  const [now, setNow] = useState(Date.now());
  const [diff, setDiff] = useState(null);
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [pop, setPop] = useState(null); // which rail icon is showing its details
  const busy = s.tasks.some((t) => t.status === 'working');
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), busy ? 1000 : 20000);
    return () => clearInterval(timer);
  }, [busy, s.cache?.at]);
  // The totals are read again when a reply ends, which is when files have usually changed.
  const running = Boolean(s.running);
  useEffect(() => {
    if (running) return undefined;
    let current = true;
    window.relaydesk.changes().then((d) => { if (current) setDiff(d); });
    return () => { current = false; };
  }, [s.chatId, s.trusted, running]);
  useEffect(() => { setPop(null); }, [open, s.chatId]);
  useEffect(() => {
    if (!pop) return undefined;
    const away = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.rail')) setPop(null); };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', away);
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', away); };
  }, [pop]);

  const account = s.accounts?.claude?.find((a) => a.id === s.chosen?.claude);
  const took = (from, to) => span(Math.max(0, (to ?? now) - from));
  // Latte and Mocha each have one main card, for their latest message. Sub-agents get their own cards.
  // With nothing done yet, each still shows, resting.
  const main = AGENTS.map((who) => s.tasks.findLast((t) => t.who === who && !t.from) ?? { id: `rest-${who}`, who, title: 'Resting', resting: true });
  const subs = s.tasks.filter((t) => t.from).map((t, i, all) => ({ ...t, sub: all.slice(0, i + 1).filter((o) => o.who === t.who).length }));
  // Finished sub-agents from before the latest message are folded away.
  const since = Math.max(0, ...main.filter((t) => !t.resting).map((t) => t.startedAt));
  const shown = subs.filter((t) => t.status === 'working' || t.startedAt >= since);
  const older = subs.filter((t) => !shown.includes(t));
  // The message being answered waits when there is a question for you.
  const statusOf = (t) => (t.resting ? 'resting' : t.status === 'working' && s.approval && s.running?.agent === t.who && !t.from ? 'waiting' : t.status);
  const card = (t) => {
    const mine = !t.from && !t.resting;
    const detail = t.used ? figures(t.used.model, t.used.tokens, t.used.cost)
      : !mine ? '' : t.who === 'claude' ? figures(s.usage?.model, s.usage?.tokens, s.usage?.cost) : figures(s.used?.[t.who]?.model, t.tokens);
    return <Task key={t.id} task={t} name={t.label ?? (t.from ? `${NAMES[t.who]} · Sub-agent ${t.sub}` : NAMES[t.who])} status={statusOf(t)}
      took={t.resting ? null : took(t.startedAt, t.endedAt)} detail={detail} extra={mine && t.who === 'claude' && s.helpersAllowed ? 'Helper agents are on' : ''} />;
  };

  const cache = cacheState(s, now);
  const cacheWord = !cache ? 'Unknown' : cache.cold ? 'Cold' : `Warm · ${minutes(cache.left)}`;
  const cacheTone = cache ? (cache.cold ? 'cold' : 'warm') : '';
  const five = s.limits?.five?.percent;
  const others = [['Context', s.usage?.context], ['7 day limit', s.limits?.seven?.percent, s.limits?.seven?.resets]];
  const meters = (all) => (
    <>
      {account && <div className="acct"><small>Latte account</small><b>{account.name}</b></div>}
      <Meter label="5 hour limit" percent={five} resets={s.limits?.five?.resets} />
      {others.filter(([, percent]) => all || percent >= HIGH).map(([label, percent, resets]) => <Meter key={label} label={label} percent={percent} resets={resets} />)}
    </>
  );
  const changed = diff && !diff.error ? diff : null;

  if (!open) {
    const face = (t) => (
      <button key={t.who} className={`face ${statusOf(t)}`} title={`${NAMES[t.who]}: ${STATUS[statusOf(t)]}`} aria-expanded={pop === t.who} onClick={() => setPop(pop === t.who ? null : t.who)}>
        <Character who={t.who} mood={MOOD[statusOf(t)] ?? 'idle'} /><i className="dot" aria-hidden="true" />
      </button>
    );
    return (
      <div className={smooth ? 'rail smooth' : 'rail'}>
        <button className="rail-button" title="Open the panel (Ctrl+B)" aria-label="Open the panel" onClick={toggle}>«</button>
        {main.map(face)}
        <button className="rail-button bottom" title={repo?.git ? `${repo.repo || 'Repository'} on ${repo.branch}` : 'Repository'} aria-label="Repository" aria-expanded={pop === 'repo'} disabled={!s.folder} onClick={() => setPop(pop === 'repo' ? null : 'repo')}>⎇</button>
        <button className="rail-button" title="Files and editor (Ctrl+Shift+E)" aria-label="Files and editor" disabled={!s.folder} onClick={showFiles}>✎</button>
        <button className="rail-button" title="Changes (Ctrl+D)" aria-label="Changes" onClick={showChanges}>±</button>
        {s.edits > 0 && <button className="rail-button" title="Replay edits (Ctrl+E)" aria-label="Replay edits" onClick={showReplay}>▶</button>}
        <button className={`rail-button ${cacheTone}`} title={`Prompt cache: ${cacheWord}`} aria-label="Prompt cache" aria-expanded={pop === 'cache'} onClick={() => setPop(pop === 'cache' ? null : 'cache')}>☕</button>
        <button className={known(five) && five >= 60 ? 'ring high' : 'ring'} style={{ '--p': `${known(five) ? five : 0}%` }} title="Usage limits" aria-expanded={pop === 'limits'} onClick={() => setPop(pop === 'limits' ? null : 'limits')}>
          {known(five) ? `${Math.round(five)}%` : '–'}
        </button>
        <small>5 hour</small>
        {pop && (
          <div className={AGENTS.includes(pop) ? 'rail-pop' : 'rail-pop low'}>
            {AGENTS.includes(pop) && [main.find((t) => t.who === pop), ...shown.filter((t) => t.who === pop)].map(card)}
            {pop === 'repo' && (repo ? <RepoCard s={s} info={repo} showChanges={showChanges} openGitHub={openGitHub} /> : <p className="small">Trust this folder to see its repository.</p>)}
            {pop === 'cache' && <CacheCard s={s} />}
            {pop === 'limits' && meters(true)}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={smooth ? 'panel smooth' : 'panel'}>
      <div className="panel-head"><h2>Agents</h2><button className="rail-button" title="Hide the panel (Ctrl+B)" aria-label="Hide the panel" onClick={toggle}>»</button></div>
      <RepoCard s={s} info={repo} showChanges={showChanges} openGitHub={openGitHub} />
      {main.map(card)}
      {shown.map(card)}
      {older.length > 0 && (
        <details className="older">
          <summary>{older.length} earlier {older.length === 1 ? 'sub-agent' : 'sub-agents'}</summary>
          {older.map(card)}
        </details>
      )}

      <div className="panel-foot">
        {s.folder && (
          <div className="fold">
            <button title="Open the editor (Ctrl+Shift+E)" onClick={showFiles}><span className="fold-icon">✎</span><b>Files</b><span className="fold-sum">Ctrl+Shift+E ›</span></button>
          </div>
        )}
        <div className="fold">
          <button onClick={showChanges}><span className="fold-icon">±</span><b>Changes</b><span className="fold-sum">{changed && <Totals added={changed.added} removed={changed.removed} />} ›</span></button>
        </div>
        {s.edits > 0 && (
          <div className="fold">
            <button onClick={showReplay}><span className="fold-icon">▶</span><b>Replay</b><span className="fold-sum">{s.edits} {s.edits === 1 ? 'edit' : 'edits'} ›</span></button>
          </div>
        )}
        <Fold icon="☕" label="Cache" summary={<span className={`cache-state ${cacheTone}`}>{cacheWord}{s.warm ? ' · kept' : ''}</span>}>
          <CacheCard s={s} />
        </Fold>
        <button className="limits" aria-expanded={limitsOpen} title={account ? `Claude usage (${account.label})` : 'Claude usage'} onClick={() => setLimitsOpen(!limitsOpen)}>
          {meters(limitsOpen)}
          <small>{limitsOpen ? 'Show less' : others.map(([label, percent]) => `${label === 'Context' ? label : 'Week'} ${known(percent) ? `${Math.round(percent)}%` : '–'}`).join(' · ') + ' ›'}</small>
        </button>
      </div>
    </div>
  );
}
