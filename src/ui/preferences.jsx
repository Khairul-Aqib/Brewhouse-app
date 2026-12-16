// The Preferences tab: your own writing, with ready-made answer styles, rules and routines beside it.
import { useEffect, useRef, useState } from 'react';
import { ANSWERS, ACTIONS, ROUTINES, LIMITS } from '../core/preferences.js';
import { confirmHere } from './dialog.jsx';
import { SavedMessages } from './saved.jsx';

const api = window.relaydesk;
const PATHS = {
  commit: <><circle cx="15" cy="15" r="5" /><path d="M3 15h7M20 15h7" /></>,
  delete: <path d="M7 9h16M12 9V6h6v3M9 9l1 15h10l1-15" />,
  mockups: <path d="M5 6h20v18H5zM5 12h20M13 12v12" />,
  tests: <path d="M12 5v7L6 24h18l-6-12V5M10 5h10" />,
  wrapup: <path d="M6 16l6 6 12-13" />,
  morning: <><circle cx="15" cy="15" r="5" /><path d="M15 4v3M15 23v3M4 15h3M23 15h3M7 7l2 2M21 21l2 2M23 7l-2 2M9 21l-2 2" /></>,
  own: <path d="M7 23l1-5L20 6l4 4L12 22z" />,
};
const Icon = ({ name, on }) => <span className={on ? 'pref-icon on' : 'pref-icon'}><svg viewBox="0 0 30 30" aria-hidden="true">{PATHS[name]}</svg></span>;
const Switch = ({ on, label, change }) => <input type="checkbox" className="toggle" aria-label={label} checked={on} onChange={(e) => change(e.target.checked)} />;

// Saves as you pause, and at once when you leave the box or the page.
function Writing({ s }) {
  const [value, setValue] = useState(s.preferences);
  const latest = useRef(value);
  const sent = useRef(s.preferences);
  latest.current = value;
  const save = () => {
    const text = latest.current.trim();
    if (text !== sent.current) { sent.current = text; api.savePreferences(text); }
  };
  useEffect(() => { const timer = setTimeout(save, 900); return () => clearTimeout(timer); }, [value]);
  useEffect(() => save, []);
  // Changed from another device, with nothing of yours waiting here.
  useEffect(() => {
    if (latest.current.trim() === sent.current && s.preferences !== sent.current) setValue(s.preferences);
    sent.current = s.preferences;
  }, [s.preferences]);
  const length = value.trim().length;
  return (
    <section className="pref-paper">
      <h2>Anything else</h2>
      <textarea aria-label="Your own instructions for every AI" maxLength={4000} value={value} onChange={(e) => setValue(e.target.value)} onBlur={save}
        placeholder={'Write anything else they should follow. For example:\n- Call the test project "Testing".'} />
      <footer>
        <progress max="4000" value={length} aria-label="Space used" />
        <span className="grow">{length} of 4000 · no passwords or keys</span>
        <span>{value.trim() === s.preferences ? '✓ Saved' : 'Saving…'}</span>
      </footer>
    </section>
  );
}

// The card that is open for changes. Routines have a trigger word and one step per line; rules have one box.
function Editor({ draft, set, routine, named, onSave, onCancel, extra }) {
  const ready = (!named || draft.title.trim()) && draft.text.trim() && (!routine || draft.trigger.trim());
  return (
    <div className="pref-editor" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
      {named && <label>NAME<input autoFocus maxLength={LIMITS.title} value={draft.title} onChange={(e) => set({ ...draft, title: e.target.value })} /></label>}
      {routine && <label>RUNS WHEN YOU SAY<input maxLength={LIMITS.trigger} value={draft.trigger} onChange={(e) => set({ ...draft, trigger: e.target.value })} /></label>}
      <label>{routine ? `STEPS, ONE PER LINE (UP TO ${LIMITS.steps})` : 'WHAT THEY ARE TOLD'}
        <textarea autoFocus={!named} rows={routine ? 7 : 3} maxLength={routine ? LIMITS.steps * LIMITS.step : LIMITS.say} value={draft.text} onChange={(e) => set({ ...draft, text: e.target.value })} />
      </label>
      <div className="row">
        <button className="primary" disabled={!ready} onClick={onSave}>Save</button>
        <button onClick={onCancel}>Cancel</button>
        <span className="grow" />
        {extra}
      </div>
    </div>
  );
}

export function Preferences({ s }) {
  const p = s.prefs;
  const [tab, setTab] = useState('answers');
  const [open, setOpen] = useState(null); // the card being edited, with its unsaved words
  const save = (change) => api.savePreferenceCards({ ...p, ...change });
  const card = (id, change) => save({ cards: { ...p.cards, [id]: { ...p.cards[id], ...change } } });
  const own = (id, change) => save({ own: p.own.map((c) => (c.id === id ? { ...c, ...change } : c)) });
  const routine = tab === 'routines';
  const ready = routine ? ROUTINES : ACTIONS;
  const mine = p.own.filter((c) => c.kind === (routine ? 'routine' : 'action'));
  const onCount = (list, kind) => list.filter((c) => p.cards[c.id]?.on).length + p.own.filter((c) => c.kind === kind && c.on).length;
  const counts = { answers: Object.keys(p.choices).length, actions: onCount(ACTIONS, 'action'), routines: onCount(ROUTINES, 'routine') };
  const close = () => setOpen(null);
  const set = (draft) => setOpen({ ...open, draft });
  const begin = (id, title, trigger, text) => setOpen({ id, draft: { title, trigger, text } });
  const saveOpen = (custom) => {
    const { id, draft } = open;
    const fields = routine ? { trigger: draft.trigger, steps: draft.text.split('\n') } : { say: draft.text };
    if (id === 'new') save({ own: [...p.own, { id: `own-${Date.now().toString(36)}`, kind: routine ? 'routine' : 'action', title: draft.title, on: true, ...fields }] });
    else if (custom) own(id, { title: draft.title, ...fields });
    else card(id, fields);
    close();
  };
  const remove = async (c) => {
    if (!await confirmHere(`Delete “${c.title}”?`, 'The card and its words are removed.', 'Delete')) return;
    close();
    save({ own: p.own.filter((o) => o.id !== c.id) });
  };

  const shown = (c, custom) => {
    const change = custom ? {} : p.cards[c.id] ?? {};
    const on = custom ? c.on : Boolean(change.on);
    const trigger = change.trigger ?? c.trigger;
    const steps = change.steps ?? c.steps;
    const say = change.say ?? c.say;
    const editing = open?.id === c.id;
    const reworded = Boolean(change.say || change.steps || change.trigger);
    return (
      <div key={c.id} className={on || editing ? 'pref-card on' : 'pref-card'}>
        <div className="pref-top">
          <Icon name={custom ? 'own' : c.icon} on={on} />
          <div className="grow">
            <b>{c.title}</b>
            <small>{routine ? <>Runs when you say <em>{trigger}</em></> : custom ? 'Your own rule.' : c.sub}</small>
          </div>
          {!editing && <button className="pref-link" aria-label={`Edit ${c.title}`} onClick={() => begin(c.id, c.title, trigger ?? '', routine ? steps.join('\n') : say)}>Edit</button>}
          <Switch on={on} label={c.title} change={(v) => (custom ? own(c.id, { on: v }) : card(c.id, { on: v }))} />
        </div>
        {editing && (
          <Editor draft={open.draft} set={set} routine={routine} named={custom} onSave={() => saveOpen(custom)} onCancel={close}
            extra={custom
              ? <button className="pref-link" onClick={() => remove(c)}>Delete</button>
              : reworded && <button className="pref-link" onClick={() => { card(c.id, { say: undefined, steps: undefined, trigger: undefined }); close(); }}>Reset to original</button>} />
        )}
        {!open && routine && <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
        {!open && !routine && <p className="pref-like">{custom ? say : <>{c.hear} <b>{c.like}</b>{reworded && <i> (from the original wording)</i>}</>}</p>}
      </div>
    );
  };

  return (
    <>
      <p className="muted">Latte, Mocha and Matcha follow these in every project, from your next message.</p>
      {s.error && <div className="banner bad">{s.error}</div>}
      <div className="pref-split">
        <Writing s={s} />
        <div className="pref-side">
          <div className="pref-tabs" role="tablist">
            {['answers', 'actions', 'routines'].map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); close(); }}>
                {t[0].toUpperCase() + t.slice(1)}{counts[t] > 0 && ` · ${counts[t]}`}
              </button>
            ))}
          </div>
          {tab === 'answers' && ANSWERS.map((q) => {
            const picked = q.options.find((o) => o.id === p.choices[q.id]);
            return (
              <div key={q.id} className="pref-card">
                <b>{q.ask}</b>
                <div className="seg" role="group" aria-label={q.ask}>
                  {q.options.map((o) => (
                    <button key={o.id} className={picked?.id === o.id ? 'on' : ''} aria-pressed={picked?.id === o.id}
                      onClick={() => save({ choices: { ...p.choices, [q.id]: picked?.id === o.id ? '' : o.id } })}>{o.label}</button>
                  ))}
                </div>
                <p className="pref-like">{picked ? <>Like: <b>{picked.like}</b></> : 'Not set. Each barista answers their own way.'}</p>
              </div>
            );
          })}
          {tab !== 'answers' && (
            <>
              {ready.map((c) => shown(c, false))}
              {mine.map((c) => shown(c, true))}
              {open?.id === 'new' && <div className="pref-card on"><Editor draft={open.draft} set={set} routine={routine} named onSave={() => saveOpen(true)} onCancel={close} /></div>}
              {open?.id !== 'new' && p.own.length < LIMITS.own && <button className="pref-own" onClick={() => begin('new', '', '', '')}>+ Make your own{routine ? ' routine' : ''}</button>}
            </>
          )}
        </div>
      </div>
      <SavedMessages list={s.saved} />
    </>
  );
}
