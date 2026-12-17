// Your profile page: who Latte and Mocha are signed in as, and how much of each limit is used.
import { usageLimits, resetText } from '../core/limits.js';
import { useEffect, useState } from 'react';
import { AGENTS, AI, NAME, cap } from './labels.js';
import { Character } from './characters.jsx';
import { GitHubTab } from './github.jsx';
import { Defaults } from './defaults.jsx';
import { Preferences } from './preferences.jsx';
import { Updates } from './update.jsx';
import { Versions } from './versions.jsx';
import { Guide } from './guide.jsx';
import { ThemesTab } from './themes.jsx';
import { useTheme, userPicture } from './theme.js';
import { confirmHere } from './dialog.jsx';

const api = window.relaydesk;
const TABS = ['Profile', 'Defaults', 'Preferences', 'Plugins', 'Devices', 'GitHub', ...(api.remote ? ['Guide', ...(window.brewhouseHost ? ['Versions'] : [])] : ['Themes', 'Guide', 'Updates'])];

// The sign-in check answers in words, for example "Signed in: a@b.com, plan max".
export const signedIn = (text) => /^Signed in: ([^,\n]+)(?:, plan ([^\n]+))?/.exec(text ?? '');

export const limitsOf = (s, agent, id) => usageLimits(agent, s.claudeLimits?.[id], s.checks[`${agent}:${id}`]);

export function Limits({ s, agent, id }) {
  const list = limitsOf(s, agent, id).filter(([, percent]) => typeof percent === 'number');
  if (!list.length) return <p className="muted">Limits appear after {NAME[agent]} replies.</p>;
  return list.map(([label, percent, resets]) => (
    <div className="limit" key={label}>
      <span>{label}</span>
      <progress max="100" value={percent} aria-label={label} />
      <span>{Math.round(percent)}% used</span>
      {resetText(resets) && <small>{resetText(resets)}</small>}
    </div>
  ));
}

// Your name, changed in place.
function YourName({ s, label }) {
  const [draft, setDraft] = useState(null);
  const save = () => { if (draft !== null) api.setName(draft); setDraft(null); };
  if (draft !== null) {
    return <input className="name-input" autoFocus aria-label="Your name" placeholder="You" maxLength={30} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={save}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') save(); if (e.key === 'Escape') setDraft(null); }} />;
  }
  return (
    <h2>{s.yourName || 'You'} {label && <span className="pill">{label}</span>} <button className="edit-name" title="Change your name" aria-label="Change your name" onClick={() => setDraft(s.yourName)}>✎</button></h2>
  );
}

const PhoneIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="3" width="10" height="18" rx="2.5" /><path d="M11 18h2" /></svg>;
const ComputerIcon = () => <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="11" rx="2" /><path d="M8 20h8m-4-4v4" /></svg>;

// The other devices that reach Brewhouse over Tailscale: phones, and computers in a browser. Off until turned on
// here. A browser elsewhere can look, but only the laptop can change who gets in.
function Devices({ s }) {
  const p = s.phone;
  const away = Boolean(api.remote);
  const [startup, setStartup] = useState(null); // whether Windows starts Brewhouse when you sign in
  const [keep, setKeep] = useState(null); // whether closing the window leaves Brewhouse running by the clock
  const [discord, setDiscord] = useState(null); // whether the playing song is shown on Discord
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!away) { api.getStartup().then(setStartup); api.getKeepRunning().then(setKeep); api.getDiscord().then(setDiscord); } }, []);
  if (!p) return null;
  const copy = () => { api.copy(p.url); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const remove = async (d) => {
    if (await confirmHere(`Remove ${d.name}?`, 'It can no longer reach Brewhouse until you pair it again.', 'Remove')) api.removePhone(d.id);
  };
  return (
    <>
      <p className="muted">Use Brewhouse from your phone or another computer, anywhere, over Tailscale. Your laptop does the work, so keep Brewhouse open.</p>
      {away && <div className="banner">You're on another device. Pairing, removing and these settings are changed on the laptop.</div>}
      {s.error && <div className="banner bad">{s.error}</div>}
      <div className="devices">
        <div>
          <h3>Access</h3>
          <label className="plugin">
            <span className="grow"><b>Let other devices in</b><small>{p.listening ? 'On. The laptop is kept awake.' : p.on ? 'Not running' : 'Off'}</small></span>
            <input type="checkbox" className="toggle" checked={p.on} disabled={away} onChange={(e) => api.setPhone(e.target.checked)} />
          </label>
          {p.error && <div className="banner bad">{p.error} {!away && <button onClick={() => api.setPhone(true)}>Try again</button>}</div>}
          {startup !== null && (
            <label className="plugin">
              <span className="grow"><b>Start Brewhouse with Windows</b><small>So the laptop comes back by itself after a restart or an update. Tailscale needs to start too.</small></span>
              <input type="checkbox" className="toggle" checked={startup} onChange={(e) => api.setStartup(e.target.checked).then(setStartup)} />
            </label>
          )}
          {keep !== null && (
            <label className="plugin">
              <span className="grow"><b>Keep running when I close the window</b><small>Brewhouse stays by the clock, so music, your phone and your other computer keep working. Quit it from there.</small></span>
              <input type="checkbox" className="toggle" checked={keep} onChange={(e) => api.setKeepRunning(e.target.checked).then(setKeep)} />
            </label>
          )}
          {discord !== null && (
            <>
              <h3>Discord</h3>
              <label className="plugin">
                <span className="grow"><b>Show what I’m listening to</b><small>Your friends see the song on your Discord profile while it plays. Needs the Discord app open on this computer.</small></span>
                <input type="checkbox" className="toggle" checked={discord} onChange={(e) => api.setDiscord(e.target.checked).then(setDiscord)} />
              </label>
            </>
          )}
          {p.listening && (
            <section className="profile-card pairing">
              <h3>Add a device</h3>
              <p>1. Turn Tailscale on there and open</p>
              <div className="address"><b className="phone-url">{p.url}</b><button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
              <p>2. Type a pairing code from this laptop. A phone gets the phone page; a computer gets the whole window.</p>
              {p.secure && <p>3. To keep it as an app, choose <b>Install app</b> in Chrome's ⋮ menu.</p>}
              {away ? null : p.code
                ? <><p className="phone-code" aria-live="polite">{p.code}</p><p className="muted">Works once, for 5 minutes.</p></>
                : <><button className="primary" onClick={api.phoneCode}>Make a pairing code</button><p className="muted">Windows asks for your PIN or password first.</p></>}
            </section>
          )}
        </div>
        <div>
          <h3>Paired devices{p.devices.length > 0 && <span className="pill">{p.devices.length}</span>}</h3>
          {!p.devices.length && <p className="muted">None yet.</p>}
          {p.devices.map((d) => (
            <div className="plugin device" key={d.id}>
              {/phone|iphone|ipad/i.test(d.name) ? <PhoneIcon /> : <ComputerIcon />}
              <span className="grow"><b>{d.name}</b>
                <small>Paired {new Date(d.added).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small>
                <small>{d.access === 'full' ? 'Can do everything, including files and terminals' : d.access === 'music' ? 'Music only' : 'Chat and board only'}</small></span>
              {!away && <button onClick={() => remove(d)}>Remove</button>}
            </div>
          ))}
          <p className="muted">Remove any device you lose or no longer use.</p>
        </div>
      </div>
    </>
  );
}

// Plugins with skills that Latte may use in Brewhouse. All are off until you turn them on.
function Plugins({ s }) {
  useEffect(() => { api.loadPlugins(); }, []);
  const { found, on } = s.plugins;
  const list = [...(found ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  const groups = [['Skills', list.filter((p) => !p.hooks)], ['Also run commands on their own', list.filter((p) => p.hooks)]];
  const row = (p) => {
    const [name, from] = p.id.split('@');
    return (
      <label className="plugin" key={p.id} title={p.about || p.id}>
        <span className="grow"><b>{cap(name.replace(/-/g, ' '))}</b><small>{p.about || `From ${from}`}</small></span>
        <input type="checkbox" className="toggle" checked={on.includes(p.id)} disabled={Boolean(s.running)} onChange={(e) => api.setPlugin(p.id, e.target.checked)} />
      </label>
    );
  };
  return (
    <>
      <p className="muted">The Claude plugins Latte may use here. Only turn on ones you trust. Mocha and Matcha don't use these.</p>
      {s.error && <div className="banner bad">{s.error}</div>}
      {!found && <p className="muted">Looking for your plugins…</p>}
      {found && !found.length && <p className="muted">No installed plugin with skills was found for this account.</p>}
      {groups.map(([title, plugins]) => plugins.length > 0 && (
        <section key={title}>
          <div className="plugin-head"><h3>{title}</h3><span className="muted">{plugins.filter((p) => on.includes(p.id)).length} of {plugins.length} on</span></div>
          {title !== 'Skills' && <p className="muted note">These can act without being asked and use more of your limit.</p>}
          <div className="plugin-grid">{plugins.map(row)}</div>
        </section>
      ))}
      <p className="muted">To use one, ask in your message, for example "use impeccable to review this page". Typed / commands don't work here.</p>
    </>
  );
}

// One card per sign-in: who it is, its plan and how much of each limit is used.
function Card({ s, agent, account, manage }) {
  const check = s.checks[`${agent}:${account.id}`];
  const found = signedIn(check);
  const inUse = s.chosen[agent] === account.id;
  return (
    <section className={inUse ? 'profile-card current' : 'profile-card'}>
      <div className="card-head">
        <Character who={agent} />
        <div className="grow">
          <b>{NAME[agent]}</b> <span className="pill">{account.label}</span>{inUse && <span className="in-use">Used in this chat</span>}
          <small>{found ? found[1] : check ?? 'Sign-in not checked yet'}</small>
          <small>{AI[agent]} · {account.name}</small>
        </div>
        {found?.[2] && <span className="plan-name">{cap(found[2])} plan</span>}
      </div>
      <Limits s={s} agent={agent} id={account.id} />
      <div className="card-foot">
        {agent !== 'agy' && <button className="link" onClick={() => api.openPage(`${agent}-usage`)}>My usage ↗</button>}
        {agent !== 'agy' && <button className="link" onClick={() => api.openPage(`${agent}-plans`)}>Compare plans ↗</button>}
        <span className="grow" />
        <button onClick={() => manage(agent)}>{s.folder && agent !== 'agy' ? '⇄ Switch' : 'Manage'}</button>
      </div>
    </section>
  );
}

export function Profile({ s, close, manage, start = 'Profile' }) {
  const [tab, setTab] = useState(start === 'Shortcuts' ? 'Guide' : start);
  useTheme();
  // Asks the official apps who is signed in. No message is sent, so no usage is spent.
  useEffect(() => {
    if (s.running) return;
    for (const agent of AGENTS) for (const a of s.accounts[agent]) if (!s.checks[`${agent}:${a.id}`]) api.checkAccount(agent, a.id);
  }, []);
  useEffect(() => {
    // An open window on top gets Esc first.
    const press = (e) => { if (e.key === 'Escape' && !document.querySelector('.overlay')) close(); };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  });
  const label = s.accounts.claude.find((a) => a.id === (s.chosen.claude ?? 'default'))?.label;
  return (
    <div className="profile">
      <nav>
        <img src={userPicture()} alt="" />
        {TABS.map((t) => <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}
        <button className="leave" onClick={close}>{s.folder ? '← Back to chat' : '← Back'}</button>
      </nav>
      <main>
        <div className="profile-inner" key={tab}>
          {tab !== 'Profile' && <h1>{tab}</h1>}
          {tab === 'Profile' && (
            <>
              <div className="me">
                <img src={userPicture()} alt="" />
                <div><YourName s={s} label={label} /><p className="muted">Brewhouse regular · {(s.projects ?? []).length} projects</p></div>
              </div>
              <div className="row"><h3 className="grow">Accounts</h3><button onClick={() => manage('claude')}>+ Add account</button></div>
              <div className="account-cards">
                {AGENTS.flatMap((agent) => s.accounts[agent].map((a) => <Card key={agent + a.id} s={s} agent={agent} account={a} manage={manage} />))}
              </div>
              {s.usage && <p className="muted">This Claude session: {s.usage.tokens.toLocaleString()} tokens{s.usage.cost === null ? '' : `, about $${s.usage.cost.toFixed(2)} at API prices`}.</p>}
              <p className="muted">The web pages show whichever account your browser is signed in to.</p>
            </>
          )}
          {tab === 'Defaults' && <Defaults s={s} />}
          {tab === 'Preferences' && <Preferences s={s} />}
          {tab === 'Plugins' && <Plugins s={s} />}
          {tab === 'Devices' && <Devices s={s} />}
          {tab === 'GitHub' && <GitHubTab s={s} />}
          {tab === 'Themes' && <ThemesTab />}
          {tab === 'Guide' && <Guide start={start === 'Shortcuts' ? 'Shortcuts' : 'How to'} />}
          {tab === 'Updates' && <Updates />}
          {tab === 'Versions' && <Versions />}
        </div>
      </main>
    </div>
  );
}
