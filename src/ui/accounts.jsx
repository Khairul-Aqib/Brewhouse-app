// The Accounts window: who each AI is signed in as, and switching between sign-ins.
import { useEffect, useState } from 'react';
import { Dialog, LabelSwitch } from './dialog.jsx';
import { limitsOf, signedIn } from './profile.jsx';
import { resetText } from '../core/limits.js';
import { AGENTS, AI, NAME, cap } from './labels.js';

const api = window.relaydesk;

// "5 hour limit" is written 5h beside its bar.
const shortLimit = (label) => label.replace(/^(\d+) (h|d).*$/, '$1$2');

// One sign-in on one line. Clicking it uses it for this chat; the rest is behind ⋯.
function AccountRow({ s, agent, account }) {
  const [more, setMore] = useState(false);
  const [draft, setDraft] = useState(account.name);
  const inUse = s.chosen[agent] === account.id;
  const check = s.checks[`${agent}:${account.id}`];
  const found = signedIn(check);
  const bars = limitsOf(s, agent, account.id).filter(([, percent]) => typeof percent === 'number');
  const busy = Boolean(s.running);
  const canRename = !busy && draft.trim() !== '' && draft.trim() !== account.name;
  return (
    <div className={inUse ? 'pick on' : 'pick'}>
      <div className="pick-line">
        <button type="button" className="pick-main" aria-pressed={inUse} disabled={!inUse && (busy || !s.folder)}
          title={inUse ? 'Used in this chat' : busy ? 'Wait for the reply to finish' : `Use for this chat`}
          onClick={() => { if (!inUse) api.chooseAccount(agent, account.id); }}>
          <span className="radio" aria-hidden="true" />
          <span className="grow">
            <b>{account.name}</b>{found?.[2] && <span className="tag">{cap(found[2])}</span>}
            <small>{[found ? found[1] : check?.split('\n')[0] ?? 'Sign-in not checked yet', account.label].join(' · ')}</small>
          </span>
          <span className="mini">
            {bars.length ? bars.map(([label, percent, resets]) => (
              <span key={label} title={[label, resetText(resets)].filter(Boolean).join('. ')}><span>{shortLimit(label)}</span><progress max="100" value={percent} aria-label={label} /><span>{Math.round(percent)}%</span></span>
            )) : <em>No usage yet</em>}
          </span>
        </button>
        <button type="button" className="pick-more" title="Manage" aria-label={`Manage ${account.name}`} aria-expanded={more} onClick={() => setMore(!more)}>⋯</button>
      </div>
      {more && (
        <div className="pick-manage">
          <form className="row rename" onSubmit={(e) => { e.preventDefault(); if (canRename) api.renameAccount(agent, account.id, draft.trim()); }}>
            <input className="grow" aria-label={`Name for ${account.name}`} maxLength={40} value={draft} disabled={busy} onChange={(e) => setDraft(e.target.value)} />
            <button type="submit" className="primary" disabled={!canRename}>Save name</button>
          </form>
          <div className="row">
            <LabelSwitch name={`Label for ${account.name}`} value={account.label} disabled={busy} pick={(v) => api.labelAccount(agent, account.id, v)} />
            <button onClick={() => api.signIn(agent, account.id)} disabled={busy}>Sign in</button>
            <button onClick={() => api.checkAccount(agent, account.id)} disabled={busy}>Check sign-in</button>
          </div>
          <p>Or paste this into PowerShell, finish signing in, then click "Check sign-in".</p>
          <pre className="command">{account.signIn}</pre>
        </div>
      )}
    </div>
  );
}

export function Accounts({ s, agent: first, close }) {
  const [agent, setAgent] = useState(first === 'agy' ? 'claude' : first); // which AI a new account is for
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [label, setLabel] = useState('Personal');
  const w = s.switching;
  const done = () => { if (w) api.cancelSwitch(); close(); };
  // Asks the official apps who is signed in. No message is sent, so no usage is spent.
  useEffect(() => {
    if (s.running) return;
    for (const who of AGENTS) for (const a of s.accounts[who]) if (!s.checks[`${who}:${a.id}`]) api.checkAccount(who, a.id);
  }, []);
  return (
    <Dialog close={done} who={w?.agent ?? agent} title={w ? `Switch to ${w.name} (${w.label})?` : 'Accounts'}
      sub={w ? `The chat continues in a new ${AI[w.agent]} session.` : 'Who each AI is signed in as.'}>
        {s.error && <div className="banner bad">{s.error}</div>}
        {w ? (
          <>
            <p>With your next message, this account will get the text below. Nothing is sent until you send a message.</p>
            <pre>{w.text}</pre>
            <ul className="notes">
              <li>Earlier messages are limited to {w.limit.toLocaleString()} characters. The oldest are left out first.</li>
              <li>The chat may contain private or work content, or secrets. Check that this account may receive it.</li>
              <li>This is not everything the AI can see. It can also read project files, and its app may load its own instructions.</li>
              <li>If you send other messages with the other AI first, those will be included too.</li>
            </ul>
            <div className="row end">
              <button onClick={api.cancelSwitch}>Cancel</button>
              <button className="primary" onClick={() => { api.confirmSwitch(); }}>Switch account</button>
            </div>
          </>
        ) : (
          <>
            {AGENTS.map((who) => (
              <div className="picks" key={who}>
                <h3>{NAME[who]} · {AI[who]}</h3>
                {s.accounts[who].map((a) => <AccountRow key={a.id} s={s} agent={who} account={a} />)}
              </div>
            ))}
            {!adding ? <button type="button" className="add-account" onClick={() => setAdding(true)}>+ Add an account</button> : (
              <form className="new-account" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { api.addAccount(agent, name, label); setName(''); setAdding(false); } }}>
                <div className="row">
                  <div className="switch" role="group" aria-label="Which AI">
                    {['claude', 'codex'].map((x) => <button type="button" key={x} className={agent === x ? 'on' : ''} aria-pressed={agent === x} onClick={() => setAgent(x)}>{NAME[x]}</button>)}
                  </div>
                  <LabelSwitch name="Account label" value={label} pick={setLabel} />
                </div>
                <div className="row">
                  <input className="grow" autoFocus placeholder="Name, for example Second" aria-label="Account name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
                  <button type="button" onClick={() => setAdding(false)}>Cancel</button>
                  <button type="submit" className="primary" disabled={!name.trim()}>Add</button>
                </div>
              </form>
            )}
          </>
        )}
    </Dialog>
  );
}
