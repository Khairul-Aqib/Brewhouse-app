// Windows over the app: the frame they share, yes or no questions, and a two-way switch.
import { useEffect, useRef, useState } from 'react';
import { Character } from './characters.jsx';

const api = window.relaydesk;

// A window over the app. Esc or a press outside the box closes it.
export function Dialog({ close, who = 'app', title, sub, children }) {
  const box = useRef(null);
  useEffect(() => {
    const press = (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      if (box.current.querySelector('.dropdown')) return; // an open list shuts first
      if ([...document.querySelectorAll('.overlay')].at(-1) === box.current) close();
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  });
  // mousedown on the dimmed area only, so selecting text and letting go outside does not close it.
  return (
    <div className="overlay" ref={box} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={title}>
        <header className="dialog-head">
          <Character who={who} />
          <div className="grow"><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
          <button type="button" className="x" aria-label="Close" title="Close" onClick={close}>✕</button>
        </header>
        {children}
      </div>
    </div>
  );
}

// Yes or no questions, from the app or from this window, one at a time. The first button cancels.
// With only one button it is a notice.
export let askHere = () => {};
// Instead of the browser's own pop-ups.
export const tell = (message, detail) => askHere({ message, detail, buttons: ['OK'], answer: () => {} });
export const confirmHere = (message, detail, yes) => new Promise((done) => askHere({ message, detail, buttons: ['Cancel', yes], answer: (r) => done(r === 1) }));
export function Questions() {
  const [list, setList] = useState([]);
  useEffect(() => {
    askHere = (question) => setList((now) => [...now, question]);
    api.onAsk?.((q) => askHere({ ...q, answer: (response) => api.asked(q.id, response) }));
    // The browser's connection (bridge.js) is outside the window, so it asks by an event.
    const say = (e) => tell(e.detail.message, e.detail.detail);
    window.addEventListener('brewhouse-say', say);
    return () => window.removeEventListener('brewhouse-say', say);
  }, []);
  const q = list[0];
  if (!q) return null;
  const answer = (response) => { setList((now) => now.slice(1)); q.answer(response); };
  return (
    <Dialog key={q.id ?? q.message} close={() => answer(0)} title={q.message}>
      {q.detail && <p className="question">{q.detail}</p>}
      <div className="row end">
        <button autoFocus className={q.buttons.length === 1 ? 'primary' : ''} onClick={() => answer(0)}>{q.buttons[0]}</button>
        {q.buttons.length > 1 && <button className={q.danger ? 'primary danger' : 'primary'} onClick={() => answer(1)}>{q.buttons[1]}</button>}
      </div>
    </Dialog>
  );
}

// Personal or Work, as two buttons side by side.
export function LabelSwitch({ name, value, pick, disabled }) {
  return (
    <div className="switch" role="group" aria-label={name}>
      {['Personal', 'Work'].map((v) => (
        <button type="button" key={v} className={value === v ? 'on' : ''} aria-pressed={value === v} disabled={disabled} onClick={() => pick(v)}>{v}</button>
      ))}
    </div>
  );
}
