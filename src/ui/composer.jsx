import { useLayoutEffect, useRef } from 'react';
import { hasMention, mentions } from './mentions.jsx';
import { capitalNames } from '../core/addressed.js';
import { IMAGE_LIMIT } from '../core/attachLimit.js';
import { bullets } from './bullets.js';
import { coldText } from './cache.jsx';
import { Character } from './characters.jsx';
import { Popover } from './popover.jsx';
import { Picture } from './picture.jsx';
import { Later } from './limit.jsx';
import { useSaved } from './saved.jsx';
import { AGENTS, AI, NAME, effortName, modelLabel } from './labels.js';
import { splitQuote, withQuote } from './quote.js';

const api = window.relaydesk;

// The message box, with the queued message and pasted pictures above it.
export function Composer({ replyTo, cancelReply, s, agent, setAgent, text, setText, images, setImages, attach, dropping, paste, send, queue, canSend, cold, coldSend, terminalOpen, toggleTerminal, open }) {
  const q = s.queued;
  const chooser = useRef(null);
  const edit = async () => { const queued = q.text; const next = await api.unqueue(); if (!next.queued) setText((t) => (t ? `${queued}\n\n${t}` : queued)); };
  const current = s.accounts?.[agent]?.find((a) => a.id === s.chosen?.[agent]);
  const picked = s.model?.[agent] ?? '';
  const used = s.used?.[agent]; // what the AI last reported
  const modelName = modelLabel(used?.model ?? s.models?.[agent]?.models?.find((m) => m.id === picked)?.name ?? (picked || 'Default'));
  const effortLevel = used?.effort ?? s.effort?.[agent] ?? '';
  // A text box cannot colour part of its words, so while a name is mentioned the same words are drawn behind it.
  const box = useRef(null);
  const behind = useRef(null);
  const coloured = hasMention(text);
  const follow = () => { if (behind.current) { behind.current.style.width = `${box.current.clientWidth}px`; behind.current.scrollTop = box.current.scrollTop; } };
  useLayoutEffect(follow);
  const saved = useSaved({ list: s.saved, text, setText, manage: () => open('saved') });
  return (
    <footer>
      <Later key={s.chatId} s={s} />
      {q && (
        <div className="queued">
          <div className="grow">
            <b>{q.held ? 'Queued, waiting for you' : q.now ? `Slipping in at ${NAME[q.agent]}'s next step` : `Queued for ${NAME[q.agent]}`}</b>
            <div className="queued-text">{q.text}</div>
          </div>
          {!q.now && (!s.running || s.running.agent === q.agent) && <button onClick={api.sendQueuedNow} disabled={q.held && (!s.trusted || !!s.lock || !!s.damagedLocks)}>Send now</button>}
          <button onClick={edit}>Edit</button>
          <button onClick={api.unqueue}>Remove</button>
        </div>
      )}
      {images.length > 0 && (
        <div className="pictures">
          {images.map((image, n) => (
            <figure key={n}>{image.url ? <Picture src={image.url} alt="Attached picture" /> : <span className="file">{image.name}</span>}<button onClick={() => setImages(images.filter((_, i) => i !== n))} aria-label={`Remove ${image.name || 'picture'}`}>✕</button></figure>
          ))}
          {s.running && <span>Attachments can't be queued. Send them when the reply finishes.</span>}
        </div>
      )}
      {coldSend && !s.running && <div className="banner">{coldText(cold)}</div>}
        {replyTo && (
          <div className="replying">
            <div className="quote grow"><b>Replying to {splitQuote(withQuote(replyTo, '')).quote.name}</b><span>{splitQuote(withQuote(replyTo, '')).quote.words}</span></div>
            <button type="button" title="Cancel the reply (Esc)" aria-label="Cancel the reply" onClick={cancelReply}>✕</button>
          </div>
        )}
      {saved.menu}
      <div className={dropping ? 'composer dropping' : 'composer'}>
        <div className="writing">
        {coloured && <div className="behind" ref={behind} aria-hidden="true">{mentions(text)}{'\n'}</div>}
        <textarea ref={box} className={coloured ? 'see-through' : undefined} onScroll={follow} onPaste={paste} value={text} placeholder={dropping ? 'Drop to attach' : s.running ? `Enter queues a message for ${NAME[s.running.agent]}` : `Message ${NAME[agent]}`} onChange={(e) => {
            const el = e.target;
            const next = e.nativeEvent.isComposing ? el.value : capitalNames(el.value, true);
            if (next !== el.value) { // the cursor stays where it was
              const at = el.selectionStart + next.length - el.value.length;
              el.value = next;
              el.setSelectionRange(at, at);
            }
            setText(next);
          }}
          onKeyDown={(e) => {
            // Enter sends or queues. Ctrl+Enter or Shift+Enter makes a new line.
            // With a queued message and an empty box, Ctrl+Enter sends it now.
            if (saved.onKeyDown(e)) return;
            if (bullets(e, e.shiftKey || e.ctrlKey)) return;
            if (e.key === 'Escape' && replyTo) { e.preventDefault(); cancelReply(); return; }
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (e.ctrlKey && q && !text.trim()) { if (!e.repeat) api.sendQueuedNow(); }
            else if (e.ctrlKey) document.execCommand('insertText', false, '\n');
            else if (!e.repeat) (s.running ? queue : send)();
          }} />
        </div>
        <div className="toolbar">
          <input ref={chooser} type="file" multiple hidden onChange={(e) => { attach([...e.target.files]); e.target.value = ''; }} />
          <button type="button" className="attach" title={`Attach files (up to ${IMAGE_LIMIT})`} aria-label="Attach files" onClick={() => chooser.current.click()} disabled={images.length >= IMAGE_LIMIT}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5 12.2 19.3a5 5 0 0 1-7-7L13 4.4a3.3 3.3 0 0 1 4.7 4.7l-7.8 7.8a1.7 1.7 0 0 1-2.4-2.4l7.1-7.1" /></svg>
          </button>
          <div className="who-pick">
            <Popover title="Who to message" disabled={!!s.running} label={<><Character who={agent} />{NAME[agent]} <span className="caret">▾</span></>}>
              {AGENTS.map((a) => (
                <button key={a} aria-pressed={agent === a} onClick={() => setAgent(a)}>
                  <Character who={a} /><span className="grow"><b>{NAME[a]}</b><small>{AI[a]}</small></span>{agent === a && <span className="tick">✓</span>}
                </button>
              ))}
            </Popover>
          </div>
          <Popover title="Account, model, effort and notes" label={<>{modelName === 'Default' ? `${AI[agent]} default` : modelName}{effortLevel ? ` · ${effortName(effortLevel)}` : ''} <span className="caret">▾</span></>}>
            <button onClick={() => open('accounts')} disabled={!!s.running}><span className="grow">Account</span><em>{current ? (current.name === current.label ? current.name : `${current.name} (${current.label})`) : 'Not found'}</em></button>
            <button onClick={() => open('models')} disabled={!!s.running}><span className="grow">Model</span><em>{modelName}</em></button>
            {agent !== 'agy' && <button onClick={() => open('efforts')} disabled={!!s.running}><span className="grow">Effort</span><em>{effortName(effortLevel)}</em></button>}
            <button onClick={() => open('notes')} disabled={!!s.running}><span className="grow">Handoff notes</span><em>{s.notes ? 'Saved' : ''}</em></button>
            {agent === 'claude' && <button onClick={() => api.setHelpers(!s.helpersAllowed)} disabled={!!s.running} title="Latte may start helper agents for big jobs. They can use much more of your limit."><span className="grow">Helper agents</span><em>{s.helpersAllowed ? 'On' : 'Off'}</em></button>}
            {agent === 'claude' && s.browserAvailable && <button onClick={() => api.setBrowser(!s.browserAllowed)} disabled={!!s.running} title={`${NAME.claude} may open and test pages on this computer, such as your dev server, in a browser of its own. It adds tools to every message, so it is off until you turn it on.`}><span className="grow">{NAME.claude}’s browser <span className="row-tag">localhost only</span></span><em>{s.browserAllowed ? 'On' : 'Off'}</em></button>}
            <hr />
            <button onClick={() => api.freshSession(agent)} disabled={!!s.running || !s.sessions[agent]}>Fresh session for {NAME[agent]}</button>
            {s.terminal && <button onClick={() => toggleTerminal()}>{terminalOpen ? 'Hide' : 'Show'} Latte’s terminal</button>}
          </Popover>
          {agent === 'claude' && <button className={s.auto ? 'chip auto-on' : 'chip'} onClick={() => api.setAuto(!s.auto)} disabled={!!s.running}
            title={s.auto ? 'Claude runs many actions without asking. Click for Manual.' : 'Claude asks before changing things. Click for Auto.'}>{s.auto ? 'Auto' : 'Manual'}</button>}
          <span className="grow" />
          {s.running && text.trim() && !images.length && <button className="chip" onClick={queue} disabled={s.running.stopping}>Queue</button>}
          {s.running ? <button className="round stop" title="Stop" aria-label="Stop" onClick={api.stop} disabled={s.running.stopping}>■</button>
            : <button className="round primary" title="Send" aria-label="Send" onClick={send} disabled={!canSend}>↑</button>}
        </div>
      </div>
    </footer>
  );
}
