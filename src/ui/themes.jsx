// The Themes tab of the profile page.
import { useEffect, useRef, useState } from 'react';
import { Character } from './characters.jsx';
import { applyTheme, useTheme, userPicture } from './theme.js';
import { confirmHere } from './dialog.jsx';

const api = window.relaydesk;
const COLOURS = [['bg', 'Background'], ['panel', 'Panels'], ['text', 'Text'], ['accent', 'Accent'], ['mine', 'Your messages'], ['ai', 'AI messages']];
const AGENTS = [['claude', 'Latte'], ['codex', 'Mocha'], ['agy', 'Matcha']];
const MOODS = [['idle', 'Idle'], ['working', 'Working'], ['waiting', 'Waiting']];

export function ThemesTab() {
  const state = useTheme();
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(null); // edits shown at once, saved a moment later
  const timer = useRef(null);
  const unsaved = useRef(null);
  const call = async (...args) => {
    const r = await api.theme(...args);
    if (r?.error) setError(r.error);
    else if (r) { setError(''); applyTheme(r); }
    return r;
  };
  const flush = async () => {
    clearTimeout(timer.current);
    const waiting = unsaved.current;
    unsaved.current = null;
    if (waiting) await call('save', waiting.id, waiting);
  };
  useEffect(() => () => { flush(); }, []);
  if (!state) return <p className="muted">Loading…</p>;

  const saved = state.list.find((t) => t.id === state.active);
  const theme = draft?.id === state.active ? draft : saved;
  const change = (fields) => {
    const next = { ...theme, ...fields };
    setDraft(next);
    unsaved.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 250);
  };
  const go = async (...args) => { await flush(); setDraft(null); await call(...args); };
  const remove = async () => {
    if (await confirmHere(`Delete ${theme.name}?`, 'The theme and its pictures are removed. This cannot be undone.', 'Delete')) go('remove', theme.id);
  };
  const picture = (key, label) => (
    <div className="theme-pic" key={key}>
      {state.pictures[key] ? <img src={state.pictures[key]} alt="" /> : key === 'avatar' ? <img src={userPicture()} alt="" /> : key === 'background' ? <span className="theme-none" /> : <Character who={key.split('-')[0]} mood={key.split('-')[1]} />}
      {label && <small>{label}</small>}
      <div>
        <button onClick={() => go('picture', theme.id, key)}>{state.pictures[key] ? 'Change' : 'Choose'}</button>
        {state.pictures[key] && <button onClick={() => go('clear', theme.id, key)}>Reset</button>}
      </div>
    </div>
  );

  return (
    <div className="themes">
      <p className="muted">Themes are saved on this computer, apart from the app, so updates don’t change them.</p>
      {error && <div className="banner bad">{error}</div>}
      <div className="theme-list">
        {state.list.map((t) => (
          <button key={t.id} className={t.id === state.active ? 'theme-card on' : 'theme-card'} onClick={() => go('use', t.id)}>
            <span className="theme-swatch">{['bg', 'panel', 'mine', 'accent'].map((k) => <i key={k} style={{ background: (t.id === theme.id ? theme : t).colours[k] }} />)}</span>
            {t.id === theme.id ? theme.name : t.name}
          </button>
        ))}
      </div>
      <div className="theme-acts">
        <button className="primary" onClick={() => go('new', theme.id)}>+ New theme from {theme.name}</button>
        <button onClick={() => go('import')}>Import</button>
        {theme.own && <button onClick={() => go('export', theme.id)}>Export</button>}
        {theme.own && <button onClick={remove}>Delete</button>}
        {state.active !== 'espresso' && <button onClick={() => go('use', 'espresso')}>Reset to default</button>}
      </div>
      {!theme.own && <p className="muted">This one is built in. Make a new theme from it to change colours, pictures and names.</p>}
      {theme.own && (
        <>
          <h3>Name</h3>
          <input className="theme-name" aria-label="Theme name" maxLength={40} value={theme.name} onChange={(e) => change({ name: e.target.value })} />
          <h3>Colours</h3>
          <div className="theme-colours">
            {COLOURS.map(([key, label]) => (
              <label key={key}><input type="color" value={theme.colours[key]} onChange={(e) => change({ colours: { ...theme.colours, [key]: e.target.value } })} />{label}</label>
            ))}
          </div>
          <h3>Background picture</h3>
          <div className="theme-row">
            {picture('background')}
            {state.pictures.background && (
              <div className="theme-sliders">
                <label>Dim <input type="range" min="0" max="100" value={theme.dim} onChange={(e) => change({ dim: Number(e.target.value) })} /><span>{theme.dim}%</span></label>
                <label>Blur <input type="range" min="0" max="30" value={theme.blur} onChange={(e) => change({ blur: Number(e.target.value) })} /><span>{theme.blur}px</span></label>
              </div>
            )}
          </div>
          <h3>Agents</h3>
          {AGENTS.map(([who, usual]) => (
            <div className="theme-agent" key={who}>
              <label>Name<input maxLength={24} placeholder={usual} value={theme.names[who]} onChange={(e) => change({ names: { ...theme.names, [who]: e.target.value } })} /></label>
              <div className="theme-moods">{MOODS.map(([mood, label]) => picture(`${who}-${mood}`, label))}</div>
            </div>
          ))}
          <p className="muted">A picture set for Idle is also used for Working and Waiting until those have their own. To call an agent with @, keep using Latte, Mocha or Matcha.</p>
          <h3>Your avatar</h3>
          <div className="theme-row">{picture('avatar')}</div>
        </>
      )}
    </div>
  );
}
