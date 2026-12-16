// The "last time" card above the message box.
import { useEffect, useState } from 'react';
import { checkinDue } from '../core/checkin.js';
import { Character } from './characters.jsx';

const ROWS = [['left', 'Where you left off'], ['next', 'Next step'], ['question', 'Open question']];

// "asked" is you opening it from the Chat menu; otherwise it shows by itself after some hours away.
export function CheckIn({ note, asked, close, dismiss, save, use }) {
  const [draft, setDraft] = useState(null);
  const [, look] = useState(0);
  // The window can sit untouched for hours, so it looks again now and then.
  useEffect(() => { const timer = setInterval(() => look((n) => n + 1), 60000); return () => clearInterval(timer); }, []);
  // Enter saves and Esc cancels.
  const keys = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); save(draft); setDraft(null); }
    if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); }
  };
  if (!draft && !asked && !checkinDue(note)) return null;
  if (!draft && !note) {
    return <section className="checkin"><div className="top"><Character who="app" className="avatar" /><b className="grow">Last time</b><button type="button" className="shut" aria-label="Close" onClick={close}>✕</button></div><p className="muted">No note yet. An AI writes one when it finishes a piece of work.</p></section>;
  }
  return (
    <section className="checkin" aria-label="Last time">
      <div className="top">
        <Character who="app" className="avatar" /><b className="grow">Last time</b>
        <small>{new Date(note.at).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</small>
        <button type="button" className="shut" title="Dismiss" aria-label="Dismiss" onClick={() => { setDraft(null); dismiss(); }}>✕</button>
      </div>
      <dl>
        {ROWS.filter(([key]) => draft || note[key]).map(([key, label]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{draft ? <textarea rows={1} aria-label={label} maxLength={240} autoFocus={key === 'left'} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} onKeyDown={keys} /> : note[key]}</dd>
          </div>
        ))}
      </dl>
      <div className="row">
        {draft ? (
          <>
            <button type="button" className="primary" onClick={() => { save(draft); setDraft(null); }}>Save</button>
            <button type="button" onClick={() => setDraft(null)}>Cancel</button>
            <small className="muted">Enter saves · Esc cancels</small>
          </>
        ) : (
          <>
            {note.next && <button type="button" className="primary" onClick={() => use(note.next)}>Do the next step</button>}
            <button type="button" onClick={() => setDraft({ left: note.left, next: note.next, question: note.question })}>Edit</button>
          </>
        )}
      </div>
    </section>
  );
}
