// One message in the chat.
import { memo, useState } from 'react';
import { userPicture } from './theme.js';
import { Markdown, links } from './markdown.jsx';
import { LimitCard } from './limit.jsx';
import { Picture } from './picture.jsx';
import { Video } from './video.jsx';
import { Character } from './characters.jsx';
import { Copy, Reply } from './copy.jsx';
import { splitQuote } from './quote.js';
import { AGENTS, AI, NAME, effortName, modelLabel } from './labels.js';

// Your own pictures go in assets/avatars (user.png, claude.png, codex.png). Without them, the drawn characters are shown.

// Whether you added a picture is found out once, when Brewhouse opens. Asking again for every message would
// flash a broken picture before the drawn character each time a chat is shown.
const noPicture = new Set();
const pictureOfWho = (who) => (who === 'user' ? userPicture() : `../../assets/avatars/${who}.png`);
for (const who of ['user', ...AGENTS]) {
  const image = new Image();
  image.onerror = () => noPicture.add(who);
  image.src = pictureOfWho(who);
}


function Avatar({ who }) {
  const [, redraw] = useState(0);
  if (who === 'app') return <Character who="app" className="avatar" />;
  if (noPicture.has(who)) return who === 'user' ? <span className="avatar letter user" aria-hidden="true">K</span> : <Character who={who} className="avatar" />;
  return <img key={who} className="avatar" src={pictureOfWho(who)} alt="" onError={() => { noPicture.add(who); redraw((n) => n + 1); }} />;
}

// "Work, Work" is shown once when the account's name and label are the same.
const shortAccount = (text) => text.replace(/^(.*), \1$/i, '$1');

// The window on this computer opens the file itself; a browser elsewhere asks the PC for it.
const videoSrc = (v, n, imageBase, index) => (window.relaydesk.remote && imageBase
  ? `/api/video/${imageBase.split('/').at(-2)}/${index}/${n}`
  : 'file:///' + v.path.replace(/\\/g, '/').split('/').map((part, i) => (i ? encodeURIComponent(part) : part)).join('/'));

function Line({ m, imageBase, index, reply, steps, live }) {
  // A long Brewhouse record shows its first line. The rest opens with a click.
  const lines = m.text.split('\n');
  const folded = m.from === 'app' && lines.length > 1;
  const { quote, rest } = m.from === 'user' ? splitQuote(m.text) : { quote: null, rest: m.text };
  const time = m.at ? new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  // Pointing at the time shows the day and date too.
  const when = m.at ? new Date(m.at).toLocaleString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  // Which AI, account, model and effort wrote a reply shows when you point at the name.
  const details = [AI[m.from], m.account && m.from !== 'user' && shortAccount(m.account), modelLabel(m.model), m.effort && m.from !== 'user' && `${effortName(m.effort)} effort`].filter(Boolean).join(' · ');
  const acts = m.from !== 'app' && reply && <span className="acts"><Reply onClick={() => reply(m)} /><Copy text={rest} label="Copy message" /></span>;
  return (
    <div className={`line from-${m.from}`} data-index={index}>
      <Avatar who={m.from} />
      <div className="stack">
      {/* Attached pictures sit in their own frame above the words. */}
      {m.images && <div className="pictures">{m.images.map((name) => <Picture key={name} src={imageBase + name} alt="Attached picture" />)}</div>}
      {m.files?.length > 0 && <div className="pictures">{m.files.map((name) => <span key={name} className="file">{name.replace(/^[0-9a-f]{8}-/, '')}</span>)}</div>}
      <div className={`msg from-${m.from}`}>
        {/* Your own messages are known by their side and picture, so they carry no name. */}
        {m.from !== 'user' && <div className="who"><span title={details || undefined}>{NAME[m.from]}</span></div>}
        {m.limit ? <LimitCard limit={{ ...m.limit, index }} live={live} />
          : folded
          ? <details><summary>{lines[0]}</summary><div className="body">{lines.slice(1).join('\n')}</div></details>
          : AI[m.from] ? <Markdown text={m.text} served={window.relaydesk.remote && imageBase ? `/api/picture/${imageBase.split('/').at(-2)}/${index}/r/` : null} /> : <>{quote && <div className="quote"><b>{quote.name}</b><span>{quote.words}</span></div>}<div className="body">{links(rest)}</div></>}
        {m.videos?.map((v, n) => <Video key={v.path} src={videoSrc(v, n, imageBase, index)} name={v.name} />)}
        {steps && <div className="foot">{steps}</div>}
      </div>
      {/* The time and buttons sit under the bubble, so a short message has a short bubble. */}
      {time && <div className="time">{m.from === 'user' ? <>{acts}<span title={when}>{time}</span></> : <><span title={when}>{time}</span>{acts}</>}</div>}
      </div>
    </div>
  );
}

// Drawn again only when something in it changed. Every update from the app brings new objects with the same content,
// and redrawing a long chat for each one, or for each letter typed, made the whole app slow.
export const Message = memo(Line, (a, b) => a.look === b.look && a.index === b.index && a.imageBase === b.imageBase && a.steps === b.steps && a.live === b.live
  && a.reply === b.reply && JSON.stringify(a.m) === JSON.stringify(b.m));
