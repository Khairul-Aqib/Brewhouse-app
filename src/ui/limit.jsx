// A usage limit was reached: the record in the chat, and the message waiting for the reset.
import { useEffect, useState } from 'react';
import { resetText } from '../core/limits.js';
import { NAME } from './labels.js';

const api = window.relaydesk;
const DAY = 86400000;

// Drawn again every half minute, so that the time left stays right.
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  return now;
}

const clock = (at) => new Date(at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (at) => `${new Date(at * 1000).toLocaleDateString([], { weekday: 'short' })} ${clock(at)}`;
const left = (at, now) => resetText(at, now).replace(/^Resets in /, 'in ');

// `live` is whether nothing has been said since, so the buttons still apply.
export function LimitCard({ limit, live }) {
  const now = useNow();
  const { agent, label, resets } = limit;
  const name = NAME[agent];
  const other = agent === 'codex' ? 'claude' : 'codex';
  const ahead = resets * 1000 > now;
  const soon = ahead && resets * 1000 - now < DAY;
  const when = !resets ? 'The reset time is not known.'
    : !ahead ? 'It has reset.'
      : soon ? `Resets at ${clock(resets)}, ${left(resets, now)}.` : `${resetText(resets, now)}.`;
  const wait = ahead && <button key="wait" className={soon ? 'primary' : undefined} onClick={() => api.sendLater(limit.index)}>{soon ? `Continue at ${clock(resets)}` : `Continue on ${day(resets)}`}</button>;
  const hand = <button key="hand" className={soon ? undefined : 'primary'} onClick={() => api.send(other, `Continue where ${name} left off.`, [])}>Hand to {NAME[other]} now</button>;
  return (
    <div className="limit-card">
      <b>{label ? `${name}'s ${label === '7 day limit' ? 'weekly limit' : label} is used up` : `${name} reached a usage limit`}</b>
      <i className="limit-bar" />
      <small>{when} The reply stopped partway.</small>
      {live && <div className="limit-acts">
        {soon ? [wait, hand] : [hand, wait]}
        {!ahead && <button onClick={() => api.send(agent, 'Continue where you left off.', [])}>{resets ? 'Continue now' : 'Try again'}</button>}
      </div>}
    </div>
  );
}

// Above the message box.
export function Later({ s }) {
  const now = useNow();
  const [draft, setDraft] = useState(null); // the words while you edit them
  const l = s.later;
  if (!l) return null;
  const name = NAME[l.agent];
  const at = l.at && l.at * 1000 - now < DAY ? `at ${clock(l.at)}` : l.at && `on ${day(l.at)}`;
  const save = async () => { await api.editLater(draft); setDraft(null); };
  return (
    <div className="queued later">
      <div className="grow">
        <b>{l.at ? `Sends to ${name} ${at}${l.at * 1000 > now ? ` \u00b7 ${left(l.at, now)}` : ''}` : `Scheduled for ${name}, waiting for you`}</b>
        {draft === null ? <div className="queued-text">{l.text}</div>
          : <textarea autoFocus aria-label="Scheduled message" value={draft} onChange={(e) => setDraft(e.target.value)} />}
      </div>
      {draft === null ? <>
        <button onClick={api.sendLaterNow} disabled={!!s.running || !s.trusted || !!s.lock || !!s.damagedLocks}>Send now</button>
        <button onClick={() => setDraft(l.text)}>Edit</button>
        <button className="quiet" onClick={api.cancelLater}>Cancel</button>
      </> : <>
        <button className="primary" onClick={save} disabled={!draft.trim()}>Save</button>
        <button className="quiet" onClick={() => setDraft(null)}>Discard</button>
      </>}
    </div>
  );
}
