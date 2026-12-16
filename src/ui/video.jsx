// A video named in a reply: watch it here, pin comments to moments, comment on the whole of it, and send them all
// to the AI as one message.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export const clock = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
const shape = (w, h) => (!w || !h ? '' : w >= h ? ' · 16:9' : ' · 9:16');

export function composeComments(name, notes, whole) {
  const lines = notes.filter((n) => n.text.trim()).sort((a, b) => a.at - b.at).map((n) => `- at ${clock(n.at)}: ${n.text.trim()}`);
  if (whole.trim()) lines.push(`- whole video: ${whole.trim()}`);
  return { count: lines.length, text: `Comments on ${name}:\n${lines.join('\n')}` };
}

// Comments not yet sent are kept, so closing the video does not lose them.
const load = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };

function Viewer({ src, name, close }) {
  const key = `video-comments:${name}`;
  const [notes, setNotes] = useState(() => load(key).notes ?? []);
  const [whole, setWhole] = useState(() => load(key).whole ?? '');
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [problem, setProblem] = useState('');
  const video = useRef(null);
  const added = useRef(null); // the note just added, which takes the cursor
  const { count, text } = composeComments(name, notes, whole);

  useEffect(() => {
    if (notes.length || whole) localStorage.setItem(key, JSON.stringify({ notes, whole }));
    else localStorage.removeItem(key);
  }, [key, notes, whole]);
  const toggle = () => (video.current.paused ? video.current.play().catch(() => {}) : video.current.pause());
  const seek = (s) => { video.current.currentTime = Math.max(0, Math.min(length, s)); setAt(video.current.currentTime); };
  useEffect(() => {
    const press = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); return close(); }
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range') return;
      if (e.key === ' ' && e.target.tagName !== 'BUTTON') toggle();
      else if (e.key === 'ArrowLeft') seek(video.current.currentTime - 2);
      else if (e.key === 'ArrowRight') seek(video.current.currentTime + 2);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  });
  const add = () => {
    video.current.pause();
    const id = Date.now();
    added.current = id;
    setNotes((now) => [...now, { id, at: video.current.currentTime, text: '' }].sort((a, b) => a.at - b.at));
  };
  const send = () => {
    const event = new CustomEvent('video-comments', { detail: { text }, cancelable: true });
    // The chat takes it by cancelling the event.
    if (window.dispatchEvent(event)) return setProblem('That could not be sent just now. Your comments are kept.');
    localStorage.removeItem(key);
    setNotes([]);
    setWhole('');
    close();
  };

  return createPortal(
    <div className="video-view" role="dialog" aria-label={name}>
      <header><b>{name}</b><button type="button" aria-label="Close the video" onClick={close}>✕</button></header>
      <div className="video-main">
        <div className="video-stage">
          <video ref={video} src={src} autoPlay onClick={toggle} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
            onError={() => setProblem('This video cannot be played here. It may be still being made, or use a format the window does not know.')} />
          <div className="video-bar">
            <i style={{ width: `${length ? (at / length) * 100 : 0}%` }} />
            {length > 0 && notes.map((n) => <u key={n.id} style={{ left: `${(n.at / length) * 100}%` }} />)}
            <input type="range" min="0" max={length || 0} step="0.05" value={at} aria-label="Position in the video" onChange={(e) => seek(Number(e.target.value))} />
          </div>
          <div className="video-time"><button type="button" aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>{playing ? '❚❚' : '▶'}</button><span>{clock(at)} · space to pause, ← → to step</span><span>{clock(length)}</span></div>
        </div>
        <aside>
          <h3>At a time</h3>
          <div className="video-notes">
            {notes.map((n) => (
              <div className="video-note" key={n.id}>
                <button type="button" title="Go to this moment" onClick={() => seek(n.at)}>{clock(n.at)}</button>
                <input type="text" value={n.text} maxLength={500} aria-label={`Comment at ${clock(n.at)}`} placeholder="What to change here"
                  ref={(box) => { if (box && added.current === n.id) { added.current = null; box.focus(); } }}
                  onChange={(e) => setNotes((now) => now.map((x) => (x.id === n.id ? { ...x, text: e.target.value } : x)))} />
                <button type="button" aria-label={`Remove the comment at ${clock(n.at)}`} onClick={() => setNotes((now) => now.filter((x) => x.id !== n.id))}>✕</button>
              </div>
            ))}
          </div>
          <button type="button" className="video-add" onClick={add}>+ Note at {clock(at)}</button>
          <h3>Whole video</h3>
          <textarea value={whole} maxLength={3000} rows={4} aria-label="Comment on the whole video" placeholder="Anything about all of it" onChange={(e) => setWhole(e.target.value)} />
          {problem && <p role="status">{problem}</p>}
          <button type="button" className="video-send" disabled={!count} onClick={send}>Send {count || ''} {count === 1 ? 'comment' : 'comments'}</button>
        </aside>
      </div>
    </div>, document.body);
}

export function Video({ src, name }) {
  const [open, setOpen] = useState(false);
  const [about, setAbout] = useState('');
  return (
    <>
      <button type="button" className="video-thumb" title={`Watch ${name}`} onClick={() => setOpen(true)}>
        <video src={`${src}#t=0.5`} preload="metadata" muted onLoadedMetadata={(e) => setAbout(`${clock(e.currentTarget.duration)}${shape(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}`)} />
        <i aria-hidden="true">▶</i>
        <em>{name}{about && ` · ${about}`}</em>
      </button>
      {open && <Viewer src={src} name={name} close={() => setOpen(false)} />}
    </>
  );
}
