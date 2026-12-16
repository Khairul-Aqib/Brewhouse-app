// Saved messages: the list above the message box, and where they are added and changed.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SAVED, savedFor } from '../core/saved.js';
import { Dialog, confirmHere } from './dialog.jsx';

const api = window.relaydesk;

// Set by "Add a saved message", so that Preferences opens scrolled down to them.
let wanted = false;
export const showSaved = () => { wanted = true; };

// The list that opens when the box starts with /. `onKeyDown` says whether it used the key.
export function useSaved({ list, text, setText, manage }) {
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false); // closed with Esc, until the box is emptied of its /
  const found = savedFor(list, text);
  useEffect(() => { setAt(0); if (!text.startsWith('/')) setShut(false); }, [text]);
  const open = found !== null && !shut;
  const picked = open ? Math.min(at, found.length - 1) : -1;
  const onKeyDown = (e) => {
    if (!open || e.nativeEvent.isComposing) return false;
    if (e.key === 'Escape') setShut(true);
    else if (!found.length) return false;
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') setAt((picked + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
    else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.ctrlKey) setText(`/${found[picked].name}`);
    else return false;
    e.preventDefault();
    return true;
  };
  const menu = open && (
    // Pressing in the list must not take the cursor out of the box.
    <div className="saved-pop" onMouseDown={(e) => e.preventDefault()}>
      {found.map((s, i) => (
        <button type="button" key={s.name} className={i === picked ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => setText(`/${s.name}`)}><b>/{s.name}</b><span>{s.text}</span></button>
      ))}
      {!list.length && <button type="button" className="manage" onClick={manage}><span>Add a saved message…</span></button>}
    </div>
  );
  return { menu, onKeyDown };
}

const PEN = 'M3 13l.8-3.2L10.6 3a1.4 1.4 0 0 1 2 0l.4.4a1.4 1.4 0 0 1 0 2L6.200 12.200 3 13zM9.500 4.200l2.300 2.300';
const BIN = 'M2.500 4.500h11M6 4.500V3h4v1.500M4 4.500l.7 9h6.600l.7-9M6.500 7v4M9.500 7v4';
const Icon = ({ d }) => <svg viewBox="0 0 16 16" aria-hidden="true"><path d={d} /></svg>;

// The popup for a new message, or for changing one (`at` is its place in the list, null for a new one).
function Editor({ list, draft, close }) {
  const [name, setName] = useState(draft.name);
  const [text, setText] = useState(draft.text);
  const plain = name.replace(/^[\s/]+/, '').trim().toLowerCase();
  const clash = list.some((s, i) => i !== draft.at && s.name.toLowerCase() === plain);
  const ready = Boolean(plain && text.trim() && !clash);
  const fresh = draft.at === null;
  const submit = (e) => {
    e.preventDefault();
    if (!ready) return;
    api.saveSaved(fresh ? [...list, { name, text }] : list.map((o, i) => (i === draft.at ? { name, text } : o)));
    close();
  };
  // Put on the page itself: inside the profile, which moves as it opens, it would not cover the window.
  return createPortal(
    <Dialog close={close} title={fresh ? 'New saved message' : 'Edit saved message'} sub="Type / in the message box to use it.">
      <form className="saved-fields" onSubmit={submit}>
        <label>Name<input autoFocus placeholder="wrap up" maxLength={SAVED.name} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Message<textarea rows={7} placeholder="What the AI is sent" maxLength={SAVED.text} value={text} onChange={(e) => setText(e.target.value)} /></label>
        {clash && <small>You already have one with that name.</small>}
        <div className="row end"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={!ready}>{fresh ? 'Add' : 'Save'}</button></div>
      </form>
    </Dialog>, document.body);
}

// Under everything on the Preferences tab.
export function SavedMessages({ list }) {
  const [draft, setDraft] = useState(null); // what the popup is open on: { at, name, text }
  const box = useRef(null);
  useEffect(() => { if (wanted) box.current.scrollIntoView({ block: 'nearest' }); wanted = false; }, []);
  const remove = async (s) => {
    if (!await confirmHere(`Delete “/${s.name}”?`, 'The saved message is removed.', 'Delete')) return;
    api.saveSaved(list.filter((o) => o.name !== s.name));
  };
  return (
    <section className="saved" ref={box}>
      <div className="saved-top">
        <div className="grow"><h2>Saved messages</h2><p className="muted">Type / in the message box to use one.</p></div>
        <button className="primary" disabled={list.length >= SAVED.count} onClick={() => setDraft({ at: null, name: '', text: '' })}>+ New message</button>
      </div>
      {list.map((s, i) => (
        <div className="saved-row" key={s.name}>
          <b>/{s.name}</b><span>{s.text}</span>
          <div className="saved-acts">
            <button title="Edit" aria-label={`Edit ${s.name}`} onClick={() => setDraft({ at: i, ...s })}><Icon d={PEN} /></button>
            <button className="bin" title="Delete" aria-label={`Delete ${s.name}`} onClick={() => remove(s)}><Icon d={BIN} /></button>
          </div>
        </div>
      ))}
      {draft && <Editor list={list} draft={draft} close={() => setDraft(null)} />}
    </section>
  );
}
