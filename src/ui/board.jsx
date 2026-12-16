// The project's board: a small popup of what is left to do, shared by all of its chats. Completed cards
// leave the list and are kept below with the day they were completed.
import { useEffect, useRef, useState } from 'react';
import { bullets } from './bullets.js';
import { carry } from './drag.js';

const api = window.relaydesk;
// What the popup lists. "review" is work that is built and not tried yet: it stays under Ongoing, tagged.
const SECTIONS = [['doing', 'Ongoing', ['doing', 'review']], ['todo', 'To do', ['todo']]];
const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

function Editor({ card, save, remove, cancel }) {
  const [title, setTitle] = useState(card.title);
  const [note, setNote] = useState(card.note);
  const [sure, setSure] = useState(false);
  const submit = () => { if (title.trim()) save({ ...card, title: title.trim(), note: note.trim() }); };
  const keys = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); cancel(); }
    if (e.key === 'Enter' && (e.target.tagName === 'INPUT' || e.ctrlKey)) submit();
  };
  return (
    <div className="kcard editing" onKeyDown={keys}>
      <input autoFocus aria-label="Card title" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea aria-label="Card details" placeholder="Details (optional). Start a line with - for a bullet." onKeyDown={(e) => bullets(e, !e.ctrlKey)} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row">
        <button className="primary" disabled={!title.trim()} onClick={submit}>Save</button>
        <button onClick={cancel}>Cancel</button>
        <span className="grow" />
        <button onClick={() => (sure ? remove() : setSure(true))}>{sure ? 'Delete for good?' : 'Delete'}</button>
      </div>
    </div>
  );
}

function Add({ add }) {
  const [title, setTitle] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (title.trim()) { add(title.trim()); setTitle(''); } }}>
      <input aria-label="New card" placeholder="+ Add a card" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} />
    </form>
  );
}

export function Board({ s, close, toChat }) {
  const [editing, setEditing] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const [over, setOver] = useState(null); // where the carried card would land: { stage, before }
  const [held, setHeld] = useState(null); // the card being carried
  const drag = useRef(null);
  useEffect(() => () => drag.current?.(), []);
  const [ready, setReady] = useState(false); // from now on, a card that appears has moved or been added
  useEffect(() => { const timer = setTimeout(() => setReady(true), 100); return () => clearTimeout(timer); }, []);
  const cards = s.board;
  const store = (next) => api.saveBoard(s.chatId, next);
  // Puts a card at the end of a stage, or just before another card.
  const move = (id, stage, before) => {
    const card = cards.find((c) => c.id === id);
    if (!card || id === before) return;
    const rest = cards.filter((c) => c.id !== id);
    const at = before ? rest.findIndex((c) => c.id === before) : rest.length;
    // Reordering under Ongoing does not take the "to try" tag off.
    rest.splice(at, 0, { ...card, stage: stage === 'doing' && card.stage === 'review' ? 'review' : stage });
    return store(rest);
  };
  // Buttons on a card keep working; anywhere else picks it up.
  const pickUp = (id) => (e) => {
    if (e.button !== 0 || e.target.closest('.kcard-tools, .tick')) return;
    drag.current?.(); // a card still landing is put down first
    drag.current = carry(e, id, {
      lift: setHeld,
      over: (spot) => setOver((now) => (now?.stage === spot?.stage && now?.before === spot?.before ? now : spot)),
      drop: move,
      rest: () => setHeld(null),
    });
  };
  // Escape or a click anywhere else closes the popup.
  useEffect(() => {
    const press = (e) => { if (e.key === 'Escape' && !document.querySelector('.overlay')) close(); };
    const outside = (e) => { if (e.button === 0 && !e.target.closest('.board, .board-link, .menubar, .overlay')) close(); };
    window.addEventListener('keydown', press);
    window.addEventListener('pointerdown', outside);
    return () => { window.removeEventListener('keydown', press); window.removeEventListener('pointerdown', outside); };
  });
  // Newest first. Cards completed before dates were kept have none, and come last.
  const done = cards.filter((c) => c.stage === 'done').sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));
  const editor = (card) => (
    <Editor key={card.id} card={card} cancel={() => setEditing(null)}
      save={(next) => { setEditing(null); store(cards.map((c) => (c.id === next.id ? next : c))); }}
      remove={() => { setEditing(null); store(cards.filter((c) => c.id !== card.id)); }} />
  );
  return (
    <div className={ready ? 'board ready' : 'board'} role="dialog" aria-label="Project board">
      <div className="board-top"><h1 className="grow">Board</h1><button aria-label="Close the board" onClick={close}>✕</button></div>
      {s.error && <div className="banner bad">{s.error}</div>}
      <div className="stages">
        {SECTIONS.map(([stage, label, holds]) => {
          const mine = cards.filter((c) => holds.includes(c.stage));
          return (
            <section key={stage} data-stage={stage} className={over?.stage === stage ? 'stage over' : 'stage'}>
              <h2><i className={`stage-dot ${stage}`} />{label}<em>{mine.length}</em></h2>
              {mine.map((card) => (editing === card.id ? editor(card) : (
                <article key={card.id} data-id={card.id} onPointerDown={pickUp(card.id)}
                  className={['kcard', held === card.id && 'held', over?.before === card.id && 'before'].filter(Boolean).join(' ')}>
                  <button className="tick" title="Mark completed" aria-label={`Mark completed: ${card.title}`} onClick={() => move(card.id, 'done')} />
                  <button className="kcard-text" onClick={() => setEditing(card.id)}>
                    <b>{card.title}{card.stage === 'review' && <em className="to-try">to try</em>}</b>
                    {card.note && <span>{card.note}</span>}
                  </button>
                  <div className="kcard-tools">
                    {stage === 'todo'
                      ? <button title="Move to Ongoing" aria-label="Move to Ongoing" onClick={() => move(card.id, 'doing')}>↑</button>
                      : <button title="Move back to To do" aria-label="Move back to To do" onClick={() => move(card.id, 'todo')}>↓</button>}
                    <button title="Put this card in the message box" aria-label="Send to chat" onClick={() => { if (stage === 'todo') move(card.id, 'doing'); toChat(card); }}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 2.5h10a1.5 1.5 0 0 1 1.500 1.5v6a1.5 1.5 0 0 1-1.500 1.500H8l-3.500 3v-3H3A1.5 1.5 0 0 1 1.500 10V4A1.5 1.5 0 0 1 3 2.5Z" /></svg></button>
                  </div>
                </article>
              )))}
              {!mine.length && <p className="none">{stage === 'doing' ? 'Nothing ongoing.' : 'Nothing waiting.'}</p>}
              {over?.stage === stage && !over.before && <div className="drop-line" />}
            </section>
          );
        })}
        <Add add={(title) => store([...cards, { id: crypto.randomUUID(), title, note: '', stage: 'todo' }])} />
        {showDone && done.length > 0 && (
          <ul className="completed">
            {done.map((card) => (editing === card.id ? <li key={card.id}>{editor(card)}</li> : (
              <li key={card.id}>
                <button className="kcard-text" onClick={() => setEditing(card.id)}>• {card.title}{card.doneAt && <span> ({day(card.doneAt)})</span>}</button>
                <button className="back" title="Put back in To do" aria-label={`Put back in To do: ${card.title}`} onClick={() => move(card.id, 'todo')}>↩</button>
              </li>
            )))}
          </ul>
        )}
      </div>
      {done.length > 0 && (
        <button className="completed-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
          <span className="grow">✓ {done.length} completed</span><span>{showDone ? 'Hide' : 'Show ›'}</span>
        </button>
      )}
    </div>
  );
}
